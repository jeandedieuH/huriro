/**
 * Worker role: pg-boss queue + the transactional-outbox drain (§4.3, §19.1).
 *
 * pg-boss manages its own `pgboss` schema and needs DDL rights — it connects
 * with the admin URL. Job HANDLERS do tenant work through the huriro_app pool
 * inside withWorkspace, same as the API (§12.4).
 */
import { isUuid, type Sql, withSystem, withWorkspace } from '@huriro/db'
import axios from 'axios'
import { PgBoss } from 'pg-boss'
import { resolveRootEnvelopeSecret } from '../api/crypto'
import type { DnsResolver } from '../api/egress'
import { log, outboxDeadLetters, outboxDeadLettersTotal, outboxLag } from '../api/observability'
import type { EmailPipeline } from '../email'
import { sweepExpiredApprovals } from '../modules/agents'
import { type GatewayDeps, processEmbeddingOutboxEvent, runEmbeddingBackfillOnce } from '../modules/ai'
import {
	executeDueAutomationRuns,
	processAutomationOutboxEvent,
	retryFailedAutomationRunsOnce,
	runAutomationCronOnce
} from '../modules/automations'
import { runAvailabilitySweepOnce } from '../modules/availability'
import {
	type BillingModuleConfig,
	captureDailyBillingUsageOnce,
	reconcileFlutterwaveIntentsOnce,
	runMomoPassLifecycleOnce
} from '../modules/billing'
import {
	processChatLinkPreviewOutboxEvent,
	runChatSavedRemindersOnce,
	runChatScheduledMessagesOnce
} from '../modules/chat'
import { runDocMaintenanceOnce, runDocVerificationExpiryCheckOnce } from '../modules/docs'
import { type BlobStorage, processFileQuarantineOutboxEvent } from '../modules/files'
import {
	type GithubApiClient,
	processGithubOutboundOutboxEvent,
	processPendingGithubWebhooksOnce
} from '../modules/integrations'
import {
	type MailModuleConfig,
	processMailOutboxEvent,
	readWorkspaceCursor,
	runMailFollowupsOnce,
	runMailSnoozeWakeupOnce,
	runRetentionSweep,
	sendDueDraft,
	syncAccount
} from '../modules/mail'
import {
	type MeetingsModuleConfig,
	runCalendarSyncSweepOnce,
	runIdleMeetingsSweepOnce,
	runMeetingRemindersOnce
} from '../modules/meetings'
import {
	dispatchInstantNotificationEmails,
	dispatchMobilePushNotifications,
	dispatchWebPushNotifications,
	type EmailTransport,
	type ExpoPushConfig,
	processNotificationOutboxEvent,
	runEmailDigestOnce,
	type VapidConfig
} from '../modules/notifications'
import { processSearchOutboxEvent } from '../modules/search'
import { runCycleMaintenanceOnce, runTaskRecurrenceOnce, runTriageWakeOnce } from '../modules/tasks'
import { enqueueWebhookDeliveriesForOutboxEvent, processDueWebhookDeliveriesOnce } from '../modules/webhooks'
import type { RealtimePubSub } from '../realtime/pubsub'
import { processEmailLifecycleOutboxEvent } from './email-lifecycle'

export interface DrainOutboxOptions {
	readonly blobStorage?: BlobStorage | undefined
	readonly clamavHost?: string | undefined
	readonly clamavPort?: number | undefined
	readonly rootSecret?: string | undefined
	readonly githubClient?: GithubApiClient | undefined
	readonly vapid?: VapidConfig | undefined
	readonly expoPush?: ExpoPushConfig | undefined
	readonly email?: EmailPipeline | undefined
	readonly publicBaseUrl?: string | undefined
	readonly egressFetch?: typeof fetch | undefined
	readonly egressResolver?: DnsResolver | undefined
	readonly mail?: Partial<MailModuleConfig> | undefined
	/** When set, only this workspace's rows are claimed — used by tests so one
	 * fixture's drain doesn't chew through every other test's backlog. */
	readonly onlyWorkspaceId?: string | undefined
	readonly presence?: import('../realtime/presence-registry').PresenceRegistry
	/** Attempt budget before a failing row is dead-lettered (§5.5). Test seam;
	 * production uses OUTBOX_MAX_ATTEMPTS. */
	readonly maxAttempts?: number | undefined
	/** Base for the capped exponential backoff between attempts. Test seam —
	 * pass 0 so drained rows are due again immediately. */
	readonly backoffBaseMs?: number | undefined
	readonly mode?: 'selfhost' | 'cloud' | undefined
	readonly ai?:
		| {
				readonly vercelAiGatewayApiKey?: string | undefined
				readonly vercelAiGatewayUrl?: string | undefined
				readonly aiCostMultiplier?: number | undefined
				readonly cloudEmbeddingCharCap?: number | undefined
		  }
		| undefined
}

export interface WorkerDeps extends DrainOutboxOptions {
	readonly adminUrl: string
	readonly app: Sql
	readonly pubsub?: RealtimePubSub
	readonly presence?: import('../realtime/presence-registry').PresenceRegistry
	readonly heartbeatUrl?: string | undefined
	readonly outboxIntervalMs?: number
	readonly emailTransport?: EmailTransport | undefined
	readonly smtp?: { readonly host?: string; readonly port?: number; readonly from?: string } | undefined
	readonly mailSyncIntervalSeconds?: number | undefined
	readonly billing?: BillingModuleConfig | undefined
	readonly meetings?: MeetingsModuleConfig | undefined
}

const OUTBOX_BATCH = 200

/** Dead-letter policy (§5.5): after OUTBOX_MAX_ATTEMPTS failures a row leaves
 * the retry loop and waits for operator replay — never silently dropped. With
 * the 10s→1h capped backoff below the budget spans roughly 17 hours, so
 * transient outages (deploys, ClamAV restarts, webhook endpoint flaps) recover
 * on their own while genuinely poisoned events stop retrying forever. */
export const OUTBOX_MAX_ATTEMPTS = 25
const OUTBOX_BACKOFF_BASE_MS = 10_000
const OUTBOX_BACKOFF_CAP_MS = 3_600_000

/** Capped exponential backoff with ±20% jitter, where `attempts` is the
 * failure count AFTER incrementing (first failure → base delay). A base of 0
 * makes every retry due immediately — the deterministic mode tests use. */
export function outboxBackoffMs(attempts: number, baseMs: number, capMs = OUTBOX_BACKOFF_CAP_MS): number {
	const exp = Math.min(baseMs * 2 ** Math.max(0, attempts - 1), capMs)
	if (exp <= 0) return 0
	return Math.round(exp * (0.8 + Math.random() * 0.4))
}

interface PendingOutboxRow {
	readonly id: string
	readonly workspaceId: string | null
	readonly eventType: string
	readonly payload: Record<string, unknown>
	readonly attempts: number
	readonly changedAt: string
}

/**
 * Drain pending outbox rows: dispatch to search, notifications, webhook
 * enqueueing, and file quarantine inside `withWorkspace`, then run external
 * HTTP consumers (`chat-unfurl`, `github-outbound`, `web-push`) outside DB tx locks.
 */
export async function drainOutboxOnce(
	app: Sql,
	pubsub?: RealtimePubSub,
	opts?: DrainOutboxOptions
): Promise<number> {
	// Due = unpublished, not dead-lettered, and past its backoff-scheduled
	// next_attempt_at. Dead letters stay in the table (§5.5 — no silent drops)
	// but out of this scan until an operator replays them.
	const rows = await app.begin(async (tx) => {
		const picked = opts?.onlyWorkspaceId
			? await tx<PendingOutboxRow[]>`
				SELECT id, workspace_id AS "workspaceId", event_type AS "eventType", payload, attempts,
					created_at::text AS "changedAt"
				FROM outbox
				WHERE published_at IS NULL
					AND dead_lettered_at IS NULL
					AND (next_attempt_at IS NULL OR next_attempt_at <= now())
					AND workspace_id = ${opts.onlyWorkspaceId}
				ORDER BY created_at ASC
				LIMIT ${OUTBOX_BATCH}
				FOR UPDATE SKIP LOCKED
			`
			: await tx<PendingOutboxRow[]>`
				SELECT id, workspace_id AS "workspaceId", event_type AS "eventType", payload, attempts,
					created_at::text AS "changedAt"
				FROM outbox
				WHERE published_at IS NULL
					AND dead_lettered_at IS NULL
					AND (next_attempt_at IS NULL OR next_attempt_at <= now())
				ORDER BY created_at ASC
				LIMIT ${OUTBOX_BATCH}
				FOR UPDATE SKIP LOCKED
			`
		return picked
	})

	if (rows.length === 0) return 0

	const rootSecret =
		opts?.rootSecret ??
		resolveRootEnvelopeSecret(undefined, { allowDevFallback: (opts?.mode ?? 'selfhost') !== 'cloud' })
	const scanOpts = {
		...(opts?.clamavHost ? { clamavHost: opts.clamavHost } : {}),
		...(opts?.clamavPort ? { clamavPort: opts.clamavPort } : {})
	}
	const mailDeps =
		opts?.blobStorage && opts.mail
			? {
					storage: opts.blobStorage,
					cfg: {
						rootSecret,
						mode: opts.mode ?? 'selfhost',
						maxMessageBytes: opts.mail.maxMessageBytes ?? 52_428_800,
						undoSendSeconds: opts.mail.undoSendSeconds ?? 10,
						inboundDomain: opts.mail.inboundDomain,
						publicBaseUrl: opts.mail.publicBaseUrl,
						gmailClientId: opts.mail.gmailClientId,
						gmailClientSecret: opts.mail.gmailClientSecret,
						msClientId: opts.mail.msClientId,
						msClientSecret: opts.mail.msClientSecret,
						smtpRelay: opts.mail.smtpRelay,
						...(opts.egressFetch ? { fetchImpl: opts.egressFetch } : {}),
						...(opts.egressResolver ? { resolver: opts.egressResolver } : {})
					} satisfies MailModuleConfig
				}
			: null
	let processedCount = 0
	const cursorsToPublish = new Map<string, number>()

	for (const row of rows) {
		try {
			if (row.workspaceId) {
				const actorId =
					typeof row.payload['actorId'] === 'string' && isUuid(row.payload['actorId'])
						? row.payload['actorId']
						: undefined
				const txResult = await withWorkspace(
					app,
					actorId ? { workspaceId: row.workspaceId, userId: actorId } : { workspaceId: row.workspaceId },
					async (tx) => {
						await processSearchOutboxEvent(tx, row)
						const automationRunRefs = await processAutomationOutboxEvent(tx, row, opts?.mode ?? 'selfhost')
						const notifRes = await processNotificationOutboxEvent(tx, row, opts?.presence)
						await enqueueWebhookDeliveriesForOutboxEvent(tx, row)
						if (opts?.blobStorage) {
							await processFileQuarantineOutboxEvent(tx, row, opts.blobStorage, scanOpts)
						}
						// ADR-0037: mail ingestion writes change-feed hint rows inside
						// this same tx; the allocated cursor must ride the post-commit
						// publish or connected clients never learn inbound mail arrived.
						const mailRes = mailDeps ? await processMailOutboxEvent(tx, row, mailDeps) : null
						await tx`
						INSERT INTO processed_events (consumer, event_id)
						VALUES ('outbox-drain', ${row.id})
						ON CONFLICT (consumer, event_id) DO NOTHING
					`
						await tx`UPDATE outbox SET published_at = now() WHERE id = ${row.id}`
						return { ...notifRes, mailCursor: mailRes?.cursor ?? null, automationRunRefs }
					}
				)
				const publishCursor = Math.max(txResult.cursor ?? 0, txResult.mailCursor ?? 0)
				if (publishCursor > 0) {
					const prev = cursorsToPublish.get(row.workspaceId)
					cursorsToPublish.set(
						row.workspaceId,
						prev === undefined ? publishCursor : Math.max(prev, publishCursor)
					)
				}

				if (txResult.automationRunRefs.length > 0) {
					await executeDueAutomationRuns(app, {
						runIds: txResult.automationRunRefs,
						batchSize: txResult.automationRunRefs.length
					}).catch((err) => log.warn({ err, outboxId: row.id }, 'automation executor failed'))
				}

				if (txResult.pendingWebPush.length > 0 && opts?.vapid) {
					await dispatchWebPushNotifications(app, row.workspaceId, txResult.pendingWebPush, {
						vapid: opts.vapid,
						fetchImpl: opts.egressFetch,
						resolver: opts.egressResolver
					}).catch((err) => log.warn({ err, outboxId: row.id }, 'web push dispatch error'))
				}

				if (txResult.pendingMobilePush.length > 0 && opts?.expoPush) {
					await dispatchMobilePushNotifications(app, row.workspaceId, txResult.pendingMobilePush, {
						expo: opts.expoPush,
						fetchImpl: opts.egressFetch,
						resolver: opts.egressResolver
					}).catch((err) => log.warn({ err, outboxId: row.id }, 'mobile push dispatch error'))
				}

				if (txResult.pendingEmail.length > 0 && opts?.email?.configured) {
					await dispatchInstantNotificationEmails(app, row.workspaceId, txResult.pendingEmail, {
						email: opts.email
					}).catch((err) => log.warn({ err, outboxId: row.id }, 'instant email dispatch error'))
				}

				await processEmailLifecycleOutboxEvent(app, row, {
					email: opts?.email
				}).catch((err) => log.warn({ err, outboxId: row.id }, 'lifecycle email consumer failed'))

				await processChatLinkPreviewOutboxEvent(
					app,
					row,
					{
						fetchImpl: opts?.egressFetch,
						resolver: opts?.egressResolver
					},
					pubsub
				).catch((err) => log.warn({ err, outboxId: row.id }, 'chat link preview unfurl failed'))

				await processGithubOutboundOutboxEvent(app, row, {
					rootSecret,
					githubClient: opts?.githubClient,
					fetchImpl: opts?.egressFetch,
					resolver: opts?.egressResolver
				}).catch((err) => log.warn({ err, outboxId: row.id }, 'github outbound sync error'))

				// AI embeddings ride the same row (§11.1): re-embeds changed chunks
				// only when the workspace has AI enabled + a provider configured.
				await processEmbeddingOutboxEvent(app, row, {
					sql: app,
					rootSecret,
					mode: opts?.mode ?? 'selfhost',
					...(opts?.egressFetch ? { fetcher: opts.egressFetch } : {}),
					...(opts?.egressResolver ? { resolver: opts.egressResolver } : {}),
					...(opts?.ai?.vercelAiGatewayApiKey
						? { vercelAiGatewayApiKey: opts.ai.vercelAiGatewayApiKey }
						: {}),
					...(opts?.ai?.vercelAiGatewayUrl ? { vercelAiGatewayUrl: opts.ai.vercelAiGatewayUrl } : {}),
					...(opts?.ai?.aiCostMultiplier !== undefined ? { aiCostMultiplier: opts.ai.aiCostMultiplier } : {}),
					...(opts?.ai?.cloudEmbeddingCharCap !== undefined
						? { cloudEmbeddingCharCap: opts.ai.cloudEmbeddingCharCap }
						: {})
				}).catch((err) => log.warn({ err, outboxId: row.id }, 'embedding consumer failed'))
			} else {
				await app.begin(async (tx) => {
					await tx`
						INSERT INTO processed_events (consumer, event_id)
						VALUES ('outbox-drain', ${row.id})
						ON CONFLICT (consumer, event_id) DO NOTHING
					`
					await tx`UPDATE outbox SET published_at = now() WHERE id = ${row.id}`
				})
			}
			processedCount++
		} catch (err) {
			// These UPDATEs run in autocommit AFTER the consumer tx has rolled
			// back, so the attempt/dead-letter bookkeeping survives the failure
			// it records. Exhausting the attempt budget dead-letters the row:
			// it stays in outbox with payload + error for the operator dead-letter
			// view (`huriro dead-letters`) and is re-armed only by replay (§5.5).
			const msg = err instanceof Error ? err.message : String(err)
			const maxAttempts = opts?.maxAttempts ?? OUTBOX_MAX_ATTEMPTS
			const newAttempts = row.attempts + 1
			if (newAttempts >= maxAttempts) {
				log.error(
					{ err, outboxId: row.id, eventType: row.eventType, attempts: newAttempts },
					'outbox event dead-lettered'
				)
				outboxDeadLettersTotal.inc({ event_type: row.eventType })
				await app`
					UPDATE outbox
					SET attempts = ${newAttempts},
						last_error = ${msg},
						last_attempt_at = now(),
						next_attempt_at = NULL,
						dead_lettered_at = now()
					WHERE id = ${row.id} AND dead_lettered_at IS NULL
				`.catch(() => {})
			} else {
				log.error({ err, outboxId: row.id, eventType: row.eventType }, 'outbox consumer failed')
				const retryAt = new Date(
					Date.now() + outboxBackoffMs(newAttempts, opts?.backoffBaseMs ?? OUTBOX_BACKOFF_BASE_MS)
				)
				await app`
					UPDATE outbox
					SET attempts = ${newAttempts},
						last_error = ${msg},
						last_attempt_at = now(),
						next_attempt_at = ${retryAt}
					WHERE id = ${row.id}
				`.catch(() => {})
			}
		}
	}

	if (pubsub) {
		for (const [wsId, cursor] of cursorsToPublish.entries()) {
			await pubsub.publishCursor(wsId, cursor).catch(() => {})
		}
	}

	if (processedCount > 0) log.info({ count: processedCount }, 'outbox drained')
	return processedCount
}

async function updateLagMetric(app: Sql) {
	// Dead letters are terminal, not lag: they would pin the alert forever even
	// though the drain is healthy. They get their own gauge instead (§20.1).
	const [row] = await app<{ pending: number; dead: number }[]>`
		SELECT
			count(*) FILTER (WHERE dead_lettered_at IS NULL)::int AS pending,
			count(*) FILTER (WHERE dead_lettered_at IS NOT NULL)::int AS dead
		FROM outbox
		WHERE published_at IS NULL
	`
	outboxLag.set(row?.pending ?? 0)
	outboxDeadLetters.set(row?.dead ?? 0)
}

/**
 * Re-arm dead-lettered outbox rows for another round of draining (§5.5 replay):
 * clears the terminal marker and resets the attempt budget/backoff, so the row
 * is due immediately. Idempotent — replaying an already-replayed or unknown id
 * simply matches nothing. `ids === undefined` replays every dead letter;
 * an empty array replays none. Returns the number of rows re-armed.
 */
export async function replayDeadLetterEvents(app: Sql, ids?: readonly string[]): Promise<number> {
	if (ids !== undefined && ids.length === 0) return 0
	const rows = ids
		? await app<{ id: string }[]>`
			UPDATE outbox
			SET dead_lettered_at = NULL, attempts = 0, last_error = NULL, next_attempt_at = NULL
			WHERE dead_lettered_at IS NOT NULL AND id = ANY(${[...ids]}::uuid[])
			RETURNING id
		`
		: await app<{ id: string }[]>`
			UPDATE outbox
			SET dead_lettered_at = NULL, attempts = 0, last_error = NULL, next_attempt_at = NULL
			WHERE dead_lettered_at IS NOT NULL
			RETURNING id
		`
	return rows.length
}

export async function startWorker(deps: WorkerDeps): Promise<{ stop(): Promise<void> }> {
	const boss = new PgBoss({ connectionString: deps.adminUrl })
	boss.on('error', (err: Error) => log.error({ err }, 'pg-boss error'))
	await boss.start()

	const rootSecret =
		deps.rootSecret ??
		resolveRootEnvelopeSecret(undefined, { allowDevFallback: (deps.mode ?? 'selfhost') !== 'cloud' })

	const aiGatewayDeps: GatewayDeps = {
		sql: deps.app,
		rootSecret,
		mode: deps.mode ?? 'selfhost',
		...(deps.egressFetch ? { fetcher: deps.egressFetch } : {}),
		...(deps.egressResolver ? { resolver: deps.egressResolver } : {}),
		...(deps.ai?.vercelAiGatewayApiKey ? { vercelAiGatewayApiKey: deps.ai.vercelAiGatewayApiKey } : {}),
		...(deps.ai?.vercelAiGatewayUrl ? { vercelAiGatewayUrl: deps.ai.vercelAiGatewayUrl } : {}),
		...(deps.ai?.aiCostMultiplier !== undefined ? { aiCostMultiplier: deps.ai.aiCostMultiplier } : {}),
		...(deps.ai?.cloudEmbeddingCharCap !== undefined
			? { cloudEmbeddingCharCap: deps.ai.cloudEmbeddingCharCap }
			: {})
	}

	await boss.createQueue('outbox-drain')
	await boss.schedule('outbox-drain', '*/5 * * * * *', {}, { tz: 'UTC' })
	await boss.work('outbox-drain', async () => {
		await drainOutboxOnce(deps.app, deps.pubsub, deps)
		await updateLagMetric(deps.app)
	})

	// Spillover/crash recovery for automation runs left status='running'; normal
	// execution happens immediately after each outbox row commits.
	await boss.createQueue('automation-runs')
	await boss.schedule('automation-runs', '*/30 * * * * *', {}, { tz: 'UTC' })
	await boss.work('automation-runs', async () => {
		await executeDueAutomationRuns(deps.app)
	})

	await boss.createQueue('automation-cron')
	await boss.schedule('automation-cron', '0 * * * * *', {}, { tz: 'UTC' })
	await boss.work('automation-cron', async () => {
		await runAutomationCronOnce(deps.app, new Date(), deps.mode ?? 'selfhost')
	})

	await boss.createQueue('doc-versions-thin')
	await boss.schedule('doc-versions-thin', '0 * * * *', {}, { tz: 'UTC' })
	await boss.work('doc-versions-thin', async () => {
		const res = await withSystem(deps.app, (tx) => runDocMaintenanceOnce(tx))
		if (res.thinnedVersions > 0 || res.deletedTickets > 0) {
			log.info(res, 'doc version retention & ticket cleanup completed')
		}
	})

	await boss.createQueue('doc-verification-expiry')
	await boss.schedule('doc-verification-expiry', '0 * * * *', {}, { tz: 'UTC' })
	await boss.work('doc-verification-expiry', async () => {
		const res = await runDocVerificationExpiryCheckOnce(deps.app, deps.pubsub)
		if (res.staleMarked > 0 || res.warningsSent > 0) {
			log.info(res, 'doc verification freshness sweep completed')
		}
	})

	await boss.createQueue('webhook-deliver')
	await boss.schedule('webhook-deliver', '* * * * *', {}, { tz: 'UTC' })
	await boss.work('webhook-deliver', async () => {
		await processDueWebhookDeliveriesOnce(deps.app, {
			rootSecret,
			fetchImpl: deps.egressFetch,
			resolver: deps.egressResolver
		})
	})

	await boss.createQueue('github-sync-inbound')
	await boss.schedule('github-sync-inbound', '* * * * *', {}, { tz: 'UTC' })
	await boss.work('github-sync-inbound', async () => {
		await processPendingGithubWebhooksOnce(deps.app, {
			rootSecret,
			pubsub: deps.pubsub
		})
	})

	// Snoozed triage tasks past triage_snoozed_until flip back to pending (§3.1).
	await boss.createQueue('tasks-triage-wake')
	await boss.schedule('tasks-triage-wake', '* * * * *', {}, { tz: 'UTC' })
	await boss.work('tasks-triage-wake', async () => {
		const res = await runTriageWakeOnce(deps.app)
		if (res.woken > 0) log.info({ woken: res.woken }, 'triage snooze wake')
	})

	// Nightly cycle engine (§3.3): activate due cycles, complete expired ones
	// with rollover, pre-create upcoming windows, snapshot active-cycle burnup.
	await boss.createQueue('tasks-cycle-maintenance')
	await boss.schedule('tasks-cycle-maintenance', '0 2 * * *', {}, { tz: 'UTC' })
	await boss.work('tasks-cycle-maintenance', async () => {
		const res = await runCycleMaintenanceOnce(deps.app)
		if (res.activated + res.completed + res.created + res.snapshotted > 0) {
			log.info(res, 'cycle maintenance completed')
		}
	})

	// T4.2 recurring tasks: idempotent occurrence generation with catch-up rule.
	await boss.createQueue('tasks-recurrence-generate')
	await boss.schedule('tasks-recurrence-generate', '* * * * *', {}, { tz: 'UTC' })
	await boss.work('tasks-recurrence-generate', async () => {
		const res = await runTaskRecurrenceOnce(deps.app)
		if (res.generated > 0 || res.skipped > 0) {
			log.info(res, 'task recurrence generation completed')
		}
	})

	// T4.7 retry failed automation runs whose rule configured maxRetries.
	await boss.createQueue('automations-retry')
	await boss.schedule('automations-retry', '* * * * *', {}, { tz: 'UTC' })
	await boss.work('automations-retry', async () => {
		const res = await retryFailedAutomationRunsOnce(deps.app)
		if (res.retried > 0) log.info(res, 'automation runs retried')
	})

	// Pending agent approvals past expires_at flip to 'expired' (§13.5).
	await boss.createQueue('agent-approvals-expire')
	await boss.schedule('agent-approvals-expire', '* * * * *', {}, { tz: 'UTC' })
	await boss.work('agent-approvals-expire', async () => {
		const expired = await sweepExpiredApprovals(deps.app)
		if (expired > 0) log.info({ expired }, 'agent approvals expired')
	})

	// Cloud embedding-model switch backfill (ADR-0043). Claims pending items for
	// the running switch; failure retries are tracked per item in the table.
	await boss.createQueue('ai-embedding-backfill')
	await boss.schedule('ai-embedding-backfill', '*/30 * * * * *', {}, { tz: 'UTC' })
	await boss.work('ai-embedding-backfill', async () => {
		if ((deps.mode ?? 'selfhost') !== 'cloud') return
		const res = await runEmbeddingBackfillOnce(deps.app, aiGatewayDeps)
		if (res.processed > 0) log.info(res, 'embedding backfill sweep completed')
	})

	// M11 chat scheduler + saved-item reminders. Discovery helpers are narrow
	// SECURITY DEFINER projections; tenant writes still run inside withWorkspace.
	await boss.createQueue('chat-scheduled-due')
	await boss.schedule('chat-scheduled-due', '*/15 * * * * *', {}, { tz: 'UTC' })
	await boss.work('chat-scheduled-due', async () => {
		const sent = await runChatScheduledMessagesOnce(deps.app)
		if (sent > 0) log.info({ sent }, 'chat scheduled messages sent')
	})

	await boss.createQueue('chat-saved-reminders')
	await boss.schedule('chat-saved-reminders', '*/30 * * * * *', {}, { tz: 'UTC' })
	await boss.work('chat-saved-reminders', async () => {
		const reminded = await runChatSavedRemindersOnce(deps.app)
		if (reminded > 0) log.info({ reminded }, 'chat saved reminders delivered')
	})

	await boss.createQueue('availability-sweep')
	await boss.schedule('availability-sweep', '* * * * *', {}, { tz: 'UTC' })
	await boss.work('availability-sweep', async () => {
		const swept = await runAvailabilitySweepOnce(deps.app, deps.pubsub)
		if (swept.expired > 0 || swept.started > 0 || swept.ended > 0) {
			log.info({ ...swept }, 'availability sweep applied transitions')
		}
	})

	await boss.createQueue('notification-email-digest')
	await boss.schedule('notification-email-digest', '*/15 * * * *', {}, { tz: 'UTC' })
	await boss.work('notification-email-digest', async () => {
		await runEmailDigestOnce(deps.app, {
			transport: deps.emailTransport,
			smtp: deps.smtp,
			...(deps.email !== undefined ? { email: deps.email } : {}),
			...(deps.publicBaseUrl !== undefined ? { baseUrl: deps.publicBaseUrl } : {}),
			...(deps.presence !== undefined ? { presence: deps.presence } : {})
		})
	})

	// ---- M5 shared inbox (§14.7) ----
	const mailWorkerDeps =
		deps.blobStorage && deps.mail
			? {
					storage: deps.blobStorage,
					cfg: {
						rootSecret,
						mode: deps.mode ?? 'selfhost',
						maxMessageBytes: deps.mail.maxMessageBytes ?? 52_428_800,
						undoSendSeconds: deps.mail.undoSendSeconds ?? 10,
						inboundDomain: deps.mail.inboundDomain,
						publicBaseUrl: deps.mail.publicBaseUrl,
						gmailClientId: deps.mail.gmailClientId,
						gmailClientSecret: deps.mail.gmailClientSecret,
						msClientId: deps.mail.msClientId,
						msClientSecret: deps.mail.msClientSecret,
						smtpRelay: deps.mail.smtpRelay,
						...(deps.egressFetch ? { fetchImpl: deps.egressFetch } : {}),
						...(deps.egressResolver ? { resolver: deps.egressResolver } : {})
					} satisfies MailModuleConfig
				}
			: null

	if (mailWorkerDeps) {
		// Connected-mailbox sync (IMAP/Graph poll + Gmail backstop). The helper
		// throttles by last_synced_at so a 1-minute tick is safe at any interval.
		await boss.createQueue('mail-account-sync')
		await boss.schedule('mail-account-sync', '* * * * *', {}, { tz: 'UTC' })
		await boss.work('mail-account-sync', async () => {
			const md = mailWorkerDeps
			const due = await withSystem(
				deps.app,
				(tx) =>
					tx<{ id: string; workspaceId: string }[]>`
						SELECT id, workspace_id AS "workspaceId" FROM list_mail_accounts_for_sync()
					`
			)
			for (const acct of due) {
				const syncResult = await withWorkspace(deps.app, { workspaceId: acct.workspaceId }, async (tx) => {
					return syncAccount(tx, acct.workspaceId, acct.id, md)
				}).catch(async (err) => {
					log.warn({ err, accountId: acct.id }, 'mail account sync failed')
					const detail = 'Mailbox sync failed. Check the connection in Mail settings and try again.'
					await withWorkspace(
						deps.app,
						{ workspaceId: acct.workspaceId },
						(tx) =>
							tx`
							UPDATE mail_accounts
							SET status = 'error', status_detail = ${detail}
							WHERE workspace_id = ${acct.workspaceId} AND id = ${acct.id}
						`
					).catch(() => {})
					return null
				})
				// ADR-0037: inbound poll wrote change-feed hints inside the tx —
				// publish the cursor post-commit so connected clients refetch.
				if (syncResult && syncResult.cursor !== null && deps.pubsub) {
					await deps.pubsub.publishCursor(acct.workspaceId, syncResult.cursor).catch(() => {})
				}
			}
		})

		// Undo-send: drafts past scheduled_send_at go out for real (§14.5).
		await boss.createQueue('mail-outbound-due')
		await boss.schedule('mail-outbound-due', '*/15 * * * * *', {}, { tz: 'UTC' })
		await boss.work('mail-outbound-due', async () => {
			const md = mailWorkerDeps
			const due = await withSystem(
				deps.app,
				(tx) =>
					tx<{ id: string; workspaceId: string }[]>`
						SELECT id, workspace_id AS "workspaceId" FROM list_mail_drafts_due_for_send()
					`
			)
			for (const d of due) {
				const sentCursor = await withWorkspace(deps.app, { workspaceId: d.workspaceId }, async (tx) => {
					const sent = await sendDueDraft(tx, d.workspaceId, d.id, md)
					// ADR-0037: a successful send wrote a conversation hint inside this
					// tx — capture the allocated cursor for post-commit publish.
					return sent ? readWorkspaceCursor(tx, d.workspaceId) : null
				}).catch((err) => {
					log.warn({ err, draftId: d.id }, 'outbound mail send failed')
					return null
				})
				if (sentCursor !== null && deps.pubsub) {
					await deps.pubsub.publishCursor(d.workspaceId, sentCursor).catch(() => {})
				}
			}
		})

		// M11 follow-up reminders: wake snoozed/pending threads when customer
		// silence reaches the sender-chosen follow-up deadline.
		await boss.createQueue('mail-followups-due')
		await boss.schedule('mail-followups-due', '*/30 * * * * *', {}, { tz: 'UTC' })
		await boss.work('mail-followups-due', async () => {
			const woken = await runMailFollowupsOnce(deps.app, deps.pubsub)
			if (woken > 0) log.info({ woken }, 'mail follow-ups woke conversations')
		})

		// Reopen snoozed conversations once snoozed_until passes.
		await boss.createQueue('mail-snooze-wakeup')
		await boss.schedule('mail-snooze-wakeup', '*/30 * * * * *', {}, { tz: 'UTC' })
		await boss.work('mail-snooze-wakeup', async () => {
			const woken = await runMailSnoozeWakeupOnce(deps.app, deps.pubsub)
			if (woken > 0) log.info({ woken }, 'mail snooze wakeup reopened conversations')
		})

		// Retention sweep (§14.7): hourly, per workspace with retention configured.
		await boss.createQueue('mail-retention')
		await boss.schedule('mail-retention', '5 * * * *', {}, { tz: 'UTC' })
		await boss.work('mail-retention', async () => {
			const md = mailWorkerDeps
			const workspaces = await withSystem(
				deps.app,
				(tx) =>
					tx<{ workspaceId: string }[]>`
						SELECT DISTINCT workspace_id AS "workspaceId"
						FROM mail_inboxes
						WHERE COALESCE((settings->>'retentionDays')::int, 0) > 0
					`
			)
			for (const ws of workspaces) {
				await withWorkspace(deps.app, { workspaceId: ws.workspaceId }, (tx) =>
					runRetentionSweep(tx, ws.workspaceId, md.storage)
				).catch((err) => log.warn({ err, workspaceId: ws.workspaceId }, 'mail retention sweep failed'))
			}
		})
	}

	// Dead-man switch: page the operator if the worker loop goes quiet (§20.4).
	if (deps.mode === 'cloud') {
		const billingCfg: BillingModuleConfig = deps.billing ?? {
			mode: 'cloud',
			...(deps.egressFetch ? { fetchImpl: deps.egressFetch } : {}),
			...(deps.egressResolver ? { resolver: deps.egressResolver } : {})
		}

		await boss.createQueue('billing-usage-snapshot')
		await boss.schedule('billing-usage-snapshot', '0 1 * * *', {}, { tz: 'UTC' })
		await boss.work('billing-usage-snapshot', async () => {
			const count = await captureDailyBillingUsageOnce(deps.app)
			if (count > 0) log.info({ workspaces: count }, 'daily billing usage snapshot captured')
		})

		await boss.createQueue('billing-flw-reconcile')
		await boss.schedule('billing-flw-reconcile', '*/30 * * * * *', {}, { tz: 'UTC' })
		await boss.work('billing-flw-reconcile', async () => {
			const settled = await reconcileFlutterwaveIntentsOnce(deps.app, billingCfg)
			if (settled > 0) log.info({ settled }, 'flutterwave intents reconciled')
		})

		await boss.createQueue('billing-pass-lifecycle')
		await boss.schedule('billing-pass-lifecycle', '15 * * * *', {}, { tz: 'UTC' })
		await boss.work('billing-pass-lifecycle', async () => {
			const updated = await runMomoPassLifecycleOnce(deps.app)
			if (updated > 0) log.info({ updated }, 'momo pass lifecycle sweep updated workspaces')
		})
	}

	const meetingsCfg: MeetingsModuleConfig = deps.meetings ?? {
		mode: deps.mode ?? 'selfhost',
		rootSecret: resolveRootEnvelopeSecret(deps.rootSecret, {
			allowDevFallback: (deps.mode ?? 'selfhost') !== 'cloud'
		}),
		publicBaseUrl: deps.publicBaseUrl,
		...(deps.egressFetch ? { fetchImpl: deps.egressFetch } : {}),
		...(deps.egressResolver ? { resolver: deps.egressResolver } : {})
	}

	await boss.createQueue('meetings-idle-sweep')
	await boss.schedule('meetings-idle-sweep', '*/5 * * * *', {}, { tz: 'UTC' })
	await boss.work('meetings-idle-sweep', async () => {
		const closed = await runIdleMeetingsSweepOnce(deps.app, meetingsCfg)
		if (closed > 0) log.info({ closed }, 'idle meetings/huddles closed')
	})

	await boss.createQueue('meetings-reminders')
	await boss.schedule('meetings-reminders', '* * * * *', {}, { tz: 'UTC' })
	await boss.work('meetings-reminders', async () => {
		const reminded = await runMeetingRemindersOnce(deps.app)
		if (reminded > 0) log.info({ reminded }, 'scheduled meeting reminders queued')
	})

	await boss.createQueue('meetings-calendar-sync')
	await boss.schedule('meetings-calendar-sync', '*/5 * * * *', {}, { tz: 'UTC' })
	await boss.work('meetings-calendar-sync', async () => {
		const synced = await runCalendarSyncSweepOnce(deps.app, meetingsCfg)
		if (synced > 0) log.info({ synced }, 'calendar connections delta-synced')
	})

	const heartbeatMs = 60_000
	const heartbeat = deps.heartbeatUrl
		? setInterval(() => {
				if (deps.heartbeatUrl) {
					axios.get(deps.heartbeatUrl).catch((err) => log.warn({ err }, 'heartbeat ping failed'))
				}
			}, heartbeatMs)
		: null

	await updateLagMetric(deps.app)
	log.info(
		{
			queues: [
				'outbox-drain',
				'doc-versions-thin',
				'webhook-deliver',
				'github-sync-inbound',
				'notification-email-digest',
				'mail-account-sync',
				'mail-outbound-due',
				'mail-followups-due',
				'mail-snooze-wakeup',
				'mail-retention'
			]
		},
		'worker started'
	)

	return {
		stop: async () => {
			if (heartbeat) clearInterval(heartbeat)
			await boss.stop({ graceful: true, timeout: 10_000 })
		}
	}
}

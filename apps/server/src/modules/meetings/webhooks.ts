/**
 * GetStream Video webhook ingestion & participant-minute metering (ADR-0039).
 *
 * - Mandatory on Cloud (verified with STREAM_WEBHOOK_SECRET).
 * - Optional on Self-Host BYOK (verified against workspace webhook secret if configured).
 * - Idempotent via `stream_webhook_events` + `meeting_usage_ledger` unique index.
 */
import { isUuid, type Sql, withSystem, withWorkspace } from '@huriro/db'
import { evaluateMeetingQuota, type MeetingTier } from '@huriro/domain'
import { isWorkspaceLimitsExempt } from '../../api/entitlements'
import { HttpError } from '../../api/error'
import { type MeetingsModuleConfig, resolveStreamCredentials } from './byok'
import { MEETINGS_EVENTS } from './events'
import { emitMeetingAuditAndOutbox } from './repo'
import { verifyStreamWebhookSignature } from './stream-provider'

interface StreamWebhookPayload {
	readonly type?: string
	readonly created_at?: string
	readonly call_cid?: string
	readonly session_id?: string
	readonly participant?: {
		readonly user?: { readonly id?: string }
		readonly joined_at?: string
		readonly left_at?: string
	}
	readonly duration_seconds?: number
	readonly custom?: {
		readonly workspace_id?: string
		readonly meeting_id?: string
	}
}

export function extractWorkspaceIdFromCallCid(callCid: string | undefined): string | null {
	if (!callCid) return null
	const parts = callCid.split(':')
	const callId = parts[1] ?? parts[0] ?? ''
	// Current format: exactly 64 hex chars — workspace UUID (first 32) +
	// meeting UUID (last 32), both without dashes. The legacy `ws_<32>_<32>`
	// shape exceeded Stream's 64-character call-ID limit but is still parsed
	// here so historical webhook/event payloads remain attributable.
	const compactMatch = /^([0-9a-f]{32})[0-9a-f]{32}$/i.exec(callId)
	const legacyMatch = /^ws_([0-9a-f]{32})_[0-9a-f]{32}$/i.exec(callId)
	const hex = compactMatch?.[1] ?? legacyMatch?.[1]
	if (!hex) return null
	const normalized = hex.toLowerCase()
	const uuid = `${normalized.slice(0, 8)}-${normalized.slice(8, 12)}-${normalized.slice(12, 16)}-${normalized.slice(16, 20)}-${normalized.slice(20, 32)}`
	return isUuid(uuid) ? uuid : null
}

export async function ingestStreamWebhook(
	sql: Sql,
	args: {
		readonly rawBody: string
		readonly signatureHeader: string | null
		readonly cfg: MeetingsModuleConfig
	}
): Promise<{ readonly accepted: boolean; readonly deduplicated: boolean }> {
	let parsed: StreamWebhookPayload
	try {
		parsed = JSON.parse(args.rawBody) as StreamWebhookPayload
	} catch {
		throw new HttpError(400, 'validation_failed', 'Malformed GetStream webhook JSON')
	}

	const eventType = parsed.type?.trim() ?? ''
	if (!eventType) {
		throw new HttpError(400, 'validation_failed', 'GetStream webhook missing type')
	}

	const workspaceId =
		(parsed.custom?.workspace_id && isUuid(parsed.custom.workspace_id) ? parsed.custom.workspace_id : null) ??
		extractWorkspaceIdFromCallCid(parsed.call_cid)

	// Resolve signing secret: Cloud global secret or self-host workspace secret.
	let signingSecret = args.cfg.streamWebhookSecret ?? null
	if (!signingSecret && args.cfg.mode === 'selfhost' && workspaceId) {
		signingSecret = await withWorkspace(sql, { workspaceId }, async (tx) => {
			const creds = await resolveStreamCredentials(tx, workspaceId, args.cfg)
			return creds?.webhookSecret ?? null
		})
	}
	if (!signingSecret || !verifyStreamWebhookSignature(signingSecret, args.rawBody, args.signatureHeader)) {
		throw new HttpError(401, 'webhook_signature_invalid', 'Invalid GetStream webhook signature')
	}

	const participantId = parsed.participant?.user?.id ?? 'session'
	const eventId = `stream:${eventType}:${parsed.session_id ?? parsed.call_cid ?? 'unknown'}:${participantId}:${parsed.created_at ?? '0'}`

	const inserted = await withSystem(sql, async (tx) => {
		const rows = await tx<{ providerEventId: string }[]>`
			INSERT INTO stream_webhook_events (provider_event_id, event_type, workspace_id, payload)
			VALUES (${eventId}, ${eventType}, ${workspaceId}, ${tx.json(parsed as never)})
			ON CONFLICT (provider_event_id) DO NOTHING
			RETURNING provider_event_id AS "providerEventId"
		`
		return rows.length > 0
	})
	if (!inserted) return { accepted: true, deduplicated: true }

	if (!workspaceId) {
		await withSystem(
			sql,
			(tx) =>
				tx`
					UPDATE stream_webhook_events
					SET processed_at = now(), last_error = 'No workspace_id resolved'
					WHERE provider_event_id = ${eventId}
				`
		)
		return { accepted: true, deduplicated: false }
	}

	await withWorkspace(sql, { workspaceId }, async (tx) => {
		const callCid = parsed.call_cid ?? ''
		const [meeting] = await tx<
			{
				id: string
				tier: 'voice' | 'video'
				status: string
				channelId: string | null
				messageId: string | null
			}[]
		>`
			SELECT id, tier, status, channel_id AS "channelId", message_id AS "messageId"
			FROM meetings
			WHERE workspace_id = ${workspaceId} AND external_call_cid = ${callCid}
			LIMIT 1
		`
		if (!meeting) return

		if (eventType === 'call.session_participant_left' && parsed.session_id) {
			const joinedMs = parsed.participant?.joined_at ? Date.parse(parsed.participant.joined_at) : Number.NaN
			const leftMs = parsed.participant?.left_at ? Date.parse(parsed.participant.left_at) : Date.now()
			const secondsConsumed =
				typeof parsed.duration_seconds === 'number' && Number.isFinite(parsed.duration_seconds)
					? Math.max(1, Math.round(parsed.duration_seconds))
					: Number.isFinite(joinedMs)
						? Math.max(1, Math.round((leftMs - joinedMs) / 1000))
						: 60
			const minutesBilled = Math.max(1, Math.ceil(secondsConsumed / 60))

			const ledgerInserted = await tx<{ id: string }[]>`
				INSERT INTO meeting_usage_ledger (
					workspace_id, meeting_id, provider_session_id, participant_key,
					media_tier, seconds_consumed, minutes_billed, source, billing_period_start
				)
				VALUES (
					${workspaceId}, ${meeting.id}, ${parsed.session_id}, ${participantId},
					${meeting.tier}, ${secondsConsumed}, ${minutesBilled}, 'webhook', date_trunc('month', now())
				)
				ON CONFLICT (workspace_id, provider_session_id, participant_key) DO NOTHING
				RETURNING id
			`
			if (ledgerInserted.length > 0 && args.cfg.mode === 'cloud') {
				await accrueCloudAddonMinutes(tx, workspaceId, meeting.id, meeting.tier, minutesBilled)
			}
		}

		if (eventType === 'call.session_ended' && meeting.status === 'active') {
			await tx`
				UPDATE meetings
				SET status = 'ended', ended_at = now(), version = version + 1
				WHERE workspace_id = ${workspaceId} AND id = ${meeting.id} AND status = 'active'
			`
			await tx`
				UPDATE meeting_public_codes
				SET status = 'ended'
				WHERE workspace_id = ${workspaceId} AND meeting_id = ${meeting.id}
			`
			if (meeting.messageId) {
				await tx`
					UPDATE chat_messages
					SET metadata = ${tx.json({ huddleId: meeting.id, status: 'ended' } as never)}
					WHERE workspace_id = ${workspaceId} AND id = ${meeting.messageId}
				`
			}
			await emitMeetingAuditAndOutbox(tx, {
				workspaceId,
				actorType: 'system',
				action: 'meetings.session.ended_by_webhook',
				targetType: 'meeting',
				targetId: meeting.id,
				eventType: MEETINGS_EVENTS.MeetingEnded,
				payload: { workspaceId, meetingId: meeting.id, channelId: meeting.channelId }
			})
		}
	})

	await withSystem(
		sql,
		(tx) =>
			tx`
				UPDATE stream_webhook_events
				SET processed_at = now(), last_error = NULL
				WHERE provider_event_id = ${eventId}
			`
	)
	return { accepted: true, deduplicated: false }
}

async function accrueCloudAddonMinutes(
	tx: Parameters<Parameters<typeof withWorkspace>[2]>[0],
	workspaceId: string,
	meetingId: string,
	mediaTier: MeetingTier,
	minutesBilled: number
): Promise<void> {
	const limitsExempt = await isWorkspaceLimitsExempt(tx, workspaceId)
	const audioDelta = mediaTier === 'voice' ? minutesBilled : 0
	const videoDelta = mediaTier === 'video' ? minutesBilled : 0

	// Always ensure a billing_addon_subscriptions row exists so Pro/Business plan-included
	// calling minutes are metered even when no standalone add-on was purchased.
	await tx`
		INSERT INTO billing_addon_subscriptions (workspace_id, usage_period_start)
		VALUES (${workspaceId}, date_trunc('month', now()))
		ON CONFLICT (workspace_id) DO NOTHING
	`

	if (limitsExempt) {
		await tx`
			UPDATE billing_addon_subscriptions
			SET
				period_minutes_used = period_minutes_used + ${minutesBilled},
				period_audio_minutes_used = period_audio_minutes_used + ${audioDelta},
				period_video_minutes_used = period_video_minutes_used + ${videoDelta},
				usage_period_start = COALESCE(usage_period_start, date_trunc('month', now())),
				version = version + 1
			WHERE workspace_id = ${workspaceId}
		`
		return
	}

	const [sub] = await tx<
		{
			plan: 'free' | 'pro' | 'business' | 'enterprise'
			status: string
			provider: string
			gracePeriodEndsAt: string | null
			manualOverrideExpiresAt: string | null
		}[]
	>`
		SELECT
			plan,
			status,
			provider,
			grace_period_ends_at::text AS "gracePeriodEndsAt",
			manual_override_expires_at::text AS "manualOverrideExpiresAt"
		FROM billing_subscriptions
		WHERE workspace_id = ${workspaceId}
	`

	const [addon] = await tx<
		{
			id: string
			addonTier: 'none' | 'voice' | 'video'
			addonStatus: 'inactive' | 'active' | 'past_due' | 'canceled'
			monthlyIncludedMinutes: number
			periodMinutesUsed: number
			periodAudioMinutesUsed: number
			periodVideoMinutesUsed: number
			topupMinutesBalance: number
			warned80PctAt: string | null
			capped100PctAt: string | null
			usagePeriodStart: string | null
		}[]
	>`
		SELECT
			id,
			addon_tier AS "addonTier",
			status AS "addonStatus",
			monthly_included_minutes AS "monthlyIncludedMinutes",
			period_minutes_used AS "periodMinutesUsed",
			period_audio_minutes_used AS "periodAudioMinutesUsed",
			period_video_minutes_used AS "periodVideoMinutesUsed",
			topup_minutes_balance AS "topupMinutesBalance",
			warned_80_pct_at::text AS "warned80PctAt",
			capped_100_pct_at::text AS "capped100PctAt",
			usage_period_start::text AS "usagePeriodStart"
		FROM billing_addon_subscriptions
		WHERE workspace_id = ${workspaceId}
		FOR UPDATE
	`
	if (!addon) return

	const nowMs = Date.now()
	const currentMonthPrefix = new Date(nowMs).toISOString().slice(0, 7)
	const rollMonth =
		addon.addonStatus !== 'active' &&
		addon.usagePeriodStart != null &&
		addon.usagePeriodStart.slice(0, 7) !== currentMonthPrefix

	const baseAudioUsed = rollMonth ? 0 : addon.periodAudioMinutesUsed
	const baseVideoUsed = rollMonth ? 0 : addon.periodVideoMinutesUsed
	const basePeriodUsed = rollMonth ? 0 : addon.periodMinutesUsed
	const baseWarnedAt = rollMonth ? null : addon.warned80PctAt
	const baseCappedAt = rollMonth ? null : addon.capped100PctAt

	const manualExpiresMs = sub?.manualOverrideExpiresAt ? Date.parse(sub.manualOverrideExpiresAt) : Number.NaN
	const manualExpired =
		sub?.provider === 'manual' && Number.isFinite(manualExpiresMs) && manualExpiresMs <= nowMs
	const graceEndsMs = sub?.gracePeriodEndsAt ? Date.parse(sub.gracePeriodEndsAt) : Number.NaN
	const workspacePlan = manualExpired ? 'free' : (sub?.plan ?? 'free')
	const workspacePlanStatus = manualExpired ? 'canceled' : (sub?.status ?? 'active')
	const workspacePlanGracePeriodActive = !manualExpired && Number.isFinite(graceEndsMs) && graceEndsMs > nowMs

	// Evaluate remaining included monthly allowance for this tier BEFORE this call so overflow drains top-up cleanly.
	const beforeEval = evaluateMeetingQuota({
		mode: 'cloud',
		byokConfigured: false,
		limitsExempt: false,
		workspacePlan,
		workspacePlanStatus,
		workspacePlanGracePeriodActive,
		addonTier: addon.addonTier,
		addonStatus: addon.addonStatus,
		monthlyIncludedMinutes: addon.monthlyIncludedMinutes,
		periodMinutesUsed: basePeriodUsed,
		periodAudioMinutesUsed: baseAudioUsed,
		periodVideoMinutesUsed: baseVideoUsed,
		topupMinutesBalance: 0,
		requestedTier: mediaTier
	})
	const includedRemainingBefore = beforeEval.remainingMinutes
	const topupConsumed = Math.max(0, minutesBilled - includedRemainingBefore)

	const nextAudioUsed = baseAudioUsed + audioDelta
	const nextVideoUsed = baseVideoUsed + videoDelta
	const nextPeriodUsed = nextAudioUsed + nextVideoUsed
	const nextTopup = Math.max(0, addon.topupMinutesBalance - topupConsumed)

	const afterEval = evaluateMeetingQuota({
		mode: 'cloud',
		byokConfigured: false,
		limitsExempt: false,
		workspacePlan,
		workspacePlanStatus,
		workspacePlanGracePeriodActive,
		addonTier: addon.addonTier,
		addonStatus: addon.addonStatus,
		monthlyIncludedMinutes: addon.monthlyIncludedMinutes,
		periodMinutesUsed: nextPeriodUsed,
		periodAudioMinutesUsed: nextAudioUsed,
		periodVideoMinutesUsed: nextVideoUsed,
		topupMinutesBalance: nextTopup,
		requestedTier: mediaTier
	})

	const crossed80 = !baseWarnedAt && afterEval.warn80Pct
	const crossed100 = !baseCappedAt && afterEval.capped100Pct
	const nextWarnedIso = baseWarnedAt ?? (crossed80 ? new Date(nowMs).toISOString() : null)
	const nextCappedIso = afterEval.capped100Pct ? (baseCappedAt ?? new Date(nowMs).toISOString()) : null

	await tx`
		UPDATE billing_addon_subscriptions
		SET
			period_minutes_used = ${nextPeriodUsed},
			period_audio_minutes_used = ${nextAudioUsed},
			period_video_minutes_used = ${nextVideoUsed},
			topup_minutes_balance = ${nextTopup},
			usage_period_start = CASE
				WHEN ${rollMonth} OR usage_period_start IS NULL THEN date_trunc('month', now())
				ELSE usage_period_start
			END,
			warned_80_pct_at = ${nextWarnedIso}::timestamptz,
			capped_100_pct_at = ${nextCappedIso}::timestamptz,
			version = version + 1
		WHERE workspace_id = ${workspaceId} AND id = ${addon.id}
	`

	if (crossed80) {
		await emitMeetingAuditAndOutbox(tx, {
			workspaceId,
			actorType: 'system',
			action: 'meetings.quota.warned_80',
			targetType: 'billing_addon_subscription',
			targetId: addon.id,
			eventType: MEETINGS_EVENTS.QuotaWarned80,
			payload: {
				workspaceId,
				meetingId,
				mediaTier,
				periodMinutesUsed: nextPeriodUsed,
				totalPool: afterEval.totalPoolMinutes
			}
		})
	}
	if (crossed100) {
		await emitMeetingAuditAndOutbox(tx, {
			workspaceId,
			actorType: 'system',
			action: 'meetings.quota.capped_100',
			targetType: 'billing_addon_subscription',
			targetId: addon.id,
			eventType: MEETINGS_EVENTS.QuotaCapped100,
			payload: {
				workspaceId,
				meetingId,
				mediaTier,
				periodMinutesUsed: nextPeriodUsed,
				totalPool: afterEval.totalPoolMinutes
			}
		})
	}
}

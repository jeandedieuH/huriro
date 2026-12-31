/**
 * The Elysia app composition (api role). Chained construction preserves the
 * app type for Eden — per elysiajs skill: hooks/plugins before routes,
 * `.listen()` lives in the process entrypoint only.
 */
import { createHash, randomUUID } from 'node:crypto'
import { openapi } from '@elysia/openapi'
import { problem } from '@huriro/contracts'
import { pendingMigrations, type Sql, withSystem } from '@huriro/db'
import { Elysia } from 'elysia'
import type { EmailPipeline } from '../email'
import { adminModule, adminPublicModule } from '../modules/admin'
import { agentsModule } from '../modules/agents'
import { mcpEndpoint } from '../modules/agents/mcp'
import { aiModule } from '../modules/ai'
import {
	automationsModule,
	dryRunAutomationRuleInTx,
	listAutomationRules,
	requireAutomationPermission
} from '../modules/automations'
import { availabilityModule } from '../modules/availability'
import { type BillingModuleConfig, billingModule, billingWebhookPublicModule } from '../modules/billing'
import { chatModule, sendMessage } from '../modules/chat'
import { docDatabasesModule } from '../modules/doc-databases'
import { type CollabDirectBridge, docsModule, docsPublicModule } from '../modules/docs'
import {
	type BlobStorage,
	filesModule,
	getFilesByIdsForAttachment,
	isMissingBlobError,
	MemoryBlobStorage,
	scanBufferForMalware,
	sniffContentType,
	stripImageMetadata
} from '../modules/files'
import { governanceModule } from '../modules/governance'
import { graphModule, resolveEntityCards, restoreEntityLink } from '../modules/graph'
import {
	type Auth,
	identityModule,
	scimAdminModule,
	scimProvisioningModule,
	ssoAdminModule,
	ssoPublicModule
} from '../modules/identity'
import { importsModule } from '../modules/imports'
import { type GithubApiClient, githubWebhookPublicModule, integrationsModule } from '../modules/integrations'
import { type MailModuleConfig, mailModule } from '../modules/mail'
import {
	type MeetingsModuleConfig,
	meetingsModule,
	meetingsPublicModule,
	streamWebhookPublicModule
} from '../modules/meetings'
import { notificationsModule, type VapidConfig } from '../modules/notifications'
import { searchModule } from '../modules/search'
import { syncModule } from '../modules/sync'
import { createTask, deleteTask, tasksModule, tasksPublicModule } from '../modules/tasks'
import { setupStatus, tenancyModule, workspaceDerive } from '../modules/tenancy'
import { webhooksModule } from '../modules/webhooks'
import type { PresenceRegistry } from '../realtime/presence-registry'
import type { RealtimePubSub } from '../realtime/pubsub'
import { readWorkspaceCursor } from './changelog'
import { assertCookieCsrf } from './context'
import { resolveRootEnvelopeSecret } from './crypto'
import type { DnsResolver } from './egress'
import { HttpError, toProblem } from './error'
import { LLMS_TXT } from './llms-txt.gen'
import { log, metrics, observability } from './observability'
import { ApiRateLimiter } from './rate-limit'

export interface AppDeps {
	readonly sql: Sql
	readonly migrationsDir: string
	readonly mode: 'selfhost' | 'cloud'
	readonly env?: 'development' | 'production' | 'test' | undefined
	readonly adminDevBypassMfa?: boolean | undefined
	readonly adminOrigin?: string | undefined
	readonly auth: Auth | null
	readonly pubsub?: RealtimePubSub
	readonly presence?: PresenceRegistry
	readonly collabBridge?: CollabDirectBridge
	readonly collabTicketSecret?: string
	/** Public origins allowed to call cookie-authed mutations — [HURIRO_URL]. */
	readonly allowedOrigins?: readonly string[]
	readonly blobStorage?: BlobStorage
	readonly clamavHost?: string | undefined
	readonly clamavPort?: number | undefined
	readonly rootSecret?: string | undefined
	readonly githubAppWebhookSecret?: string | undefined
	readonly githubClient?: GithubApiClient | undefined
	readonly vapid?: VapidConfig | undefined
	readonly egressFetch?: typeof fetch | undefined
	readonly egressResolver?: DnsResolver | undefined
	readonly mail?: Partial<MailModuleConfig> | undefined
	readonly billing?: Partial<BillingModuleConfig> | undefined
	readonly meetings?: Partial<MeetingsModuleConfig> | undefined
	readonly ai?:
		| {
				readonly vercelAiGatewayApiKey?: string | undefined
				readonly vercelAiGatewayUrl?: string | undefined
				readonly aiCostMultiplier?: number | undefined
				readonly cloudEmbeddingCharCap?: number | undefined
		  }
		| undefined
	readonly email?: EmailPipeline | undefined
	readonly readOnly?: boolean | undefined
	readonly isReadOnly?: (() => boolean) | undefined
	readonly valkeyConfigured?: boolean | undefined
	readonly rateLimitPerMinute?: number | undefined
}

function rateLimitKeyForRequest(request: Request): string {
	const testUser = request.headers.get('x-test-user-id')
	if (testUser) return `test:${testUser}`
	const authHeader = request.headers.get('authorization')
	if (authHeader) {
		return `auth:${createHash('sha256').update(authHeader).digest('hex').slice(0, 16)}`
	}
	const cookie = request.headers.get('cookie')
	if (cookie) {
		return `cookie:${createHash('sha256').update(cookie).digest('hex').slice(0, 16)}`
	}
	const fwd = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
	const realIp = request.headers.get('x-real-ip')?.trim()
	return `ip:${fwd || realIp || 'local'}`
}

export function createApp(deps: AppDeps) {
	const { sql, migrationsDir, mode, auth, pubsub, collabBridge, collabTicketSecret } = deps
	const blobStorage = deps.blobStorage ?? new MemoryBlobStorage()
	const rootSecret =
		deps.rootSecret ??
		resolveRootEnvelopeSecret(undefined, {
			allowDevFallback: mode !== 'cloud' && deps.env !== 'production'
		})
	const scanOpts = {
		...(deps.clamavHost ? { clamavHost: deps.clamavHost } : {}),
		...(deps.clamavPort ? { clamavPort: deps.clamavPort } : {})
	}
	const integrationOpts = {
		rootSecret,
		...(deps.githubAppWebhookSecret ? { globalWebhookSecret: deps.githubAppWebhookSecret } : {}),
		...(deps.githubClient ? { githubClient: deps.githubClient } : {}),
		...(deps.egressFetch ? { fetchImpl: deps.egressFetch } : {}),
		...(deps.egressResolver ? { resolver: deps.egressResolver } : {})
	}
	const webhookOpts = {
		rootSecret,
		mode,
		...(deps.egressFetch ? { fetchImpl: deps.egressFetch } : {}),
		...(deps.egressResolver ? { resolver: deps.egressResolver } : {})
	}
	const mailCfg: MailModuleConfig = {
		rootSecret,
		mode,
		collabTicketSecret: deps.collabTicketSecret,
		maxMessageBytes: deps.mail?.maxMessageBytes ?? 52_428_800,
		undoSendSeconds: deps.mail?.undoSendSeconds ?? 10,
		inboundDomain: deps.mail?.inboundDomain,
		publicBaseUrl: deps.mail?.publicBaseUrl ?? deps.allowedOrigins?.[0],
		gmailClientId: deps.mail?.gmailClientId,
		gmailClientSecret: deps.mail?.gmailClientSecret,
		msClientId: deps.mail?.msClientId,
		msClientSecret: deps.mail?.msClientSecret,
		smtpRelay: deps.mail?.smtpRelay,
		...(deps.egressFetch ? { fetchImpl: deps.egressFetch } : {}),
		...(deps.egressResolver ? { resolver: deps.egressResolver } : {})
	}
	const billingCfg: BillingModuleConfig = {
		mode,
		...(deps.billing?.workspacePriceUsdCents !== undefined
			? { workspacePriceUsdCents: deps.billing.workspacePriceUsdCents }
			: {}),
		...(deps.billing?.workspaceAnnualUsdCents !== undefined
			? { workspaceAnnualUsdCents: deps.billing.workspaceAnnualUsdCents }
			: {}),
		...(deps.billing?.voiceAddonUsdCents !== undefined
			? { voiceAddonUsdCents: deps.billing.voiceAddonUsdCents }
			: {}),
		...(deps.billing?.voiceAnnualUsdCents !== undefined
			? { voiceAnnualUsdCents: deps.billing.voiceAnnualUsdCents }
			: {}),
		...(deps.billing?.voiceIncludedMinutes !== undefined
			? { voiceIncludedMinutes: deps.billing.voiceIncludedMinutes }
			: {}),
		...(deps.billing?.videoAddonUsdCents !== undefined
			? { videoAddonUsdCents: deps.billing.videoAddonUsdCents }
			: {}),
		...(deps.billing?.videoAnnualUsdCents !== undefined
			? { videoAnnualUsdCents: deps.billing.videoAnnualUsdCents }
			: {}),
		...(deps.billing?.videoIncludedMinutes !== undefined
			? { videoIncludedMinutes: deps.billing.videoIncludedMinutes }
			: {}),
		...(deps.billing?.topupPackUsdCents !== undefined
			? { topupPackUsdCents: deps.billing.topupPackUsdCents }
			: {}),
		...(deps.billing?.topupPackMinutes !== undefined
			? { topupPackMinutes: deps.billing.topupPackMinutes }
			: {}),
		...(deps.billing?.aiStarterUsdCents !== undefined
			? { aiStarterUsdCents: deps.billing.aiStarterUsdCents }
			: {}),
		...(deps.billing?.aiStarterAnnualUsdCents !== undefined
			? { aiStarterAnnualUsdCents: deps.billing.aiStarterAnnualUsdCents }
			: {}),
		...(deps.billing?.aiStarterCredits !== undefined
			? { aiStarterCredits: deps.billing.aiStarterCredits }
			: {}),
		...(deps.billing?.aiProUsdCents !== undefined ? { aiProUsdCents: deps.billing.aiProUsdCents } : {}),
		...(deps.billing?.aiProAnnualUsdCents !== undefined
			? { aiProAnnualUsdCents: deps.billing.aiProAnnualUsdCents }
			: {}),
		...(deps.billing?.aiProCredits !== undefined ? { aiProCredits: deps.billing.aiProCredits } : {}),
		...(deps.billing?.aiTopupUsdCents !== undefined ? { aiTopupUsdCents: deps.billing.aiTopupUsdCents } : {}),
		...(deps.billing?.aiTopupCredits !== undefined ? { aiTopupCredits: deps.billing.aiTopupCredits } : {}),
		...(deps.billing?.fxApiUrl ? { fxApiUrl: deps.billing.fxApiUrl } : {}),
		...(deps.billing?.usdToRwfFallback !== undefined
			? { usdToRwfFallback: deps.billing.usdToRwfFallback }
			: {}),
		...(deps.billing?.fallbackRatesByCurrency
			? { fallbackRatesByCurrency: deps.billing.fallbackRatesByCurrency }
			: {}),
		...(deps.billing?.fxConverter ? { fxConverter: deps.billing.fxConverter } : {}),
		...(deps.billing?.polarProvider ? { polarProvider: deps.billing.polarProvider } : {}),
		...(deps.billing?.polarApiUrl ? { polarApiUrl: deps.billing.polarApiUrl } : {}),
		...(deps.billing?.polarAccessToken ? { polarAccessToken: deps.billing.polarAccessToken } : {}),
		...(deps.billing?.polarWebhookSecret ? { polarWebhookSecret: deps.billing.polarWebhookSecret } : {}),
		...(deps.billing?.polarProductId ? { polarProductId: deps.billing.polarProductId } : {}),
		...(deps.billing?.polarProAnnualProductId
			? { polarProAnnualProductId: deps.billing.polarProAnnualProductId }
			: {}),
		...(deps.billing?.polarVoiceAddonProductId
			? { polarVoiceAddonProductId: deps.billing.polarVoiceAddonProductId }
			: {}),
		...(deps.billing?.polarVoiceAnnualProductId
			? { polarVoiceAnnualProductId: deps.billing.polarVoiceAnnualProductId }
			: {}),
		...(deps.billing?.polarVideoAddonProductId
			? { polarVideoAddonProductId: deps.billing.polarVideoAddonProductId }
			: {}),
		...(deps.billing?.polarVideoAnnualProductId
			? { polarVideoAnnualProductId: deps.billing.polarVideoAnnualProductId }
			: {}),
		...(deps.billing?.polarTopupProductId ? { polarTopupProductId: deps.billing.polarTopupProductId } : {}),
		...(deps.billing?.polarAiStarterProductId
			? { polarAiStarterProductId: deps.billing.polarAiStarterProductId }
			: {}),
		...(deps.billing?.polarAiStarterAnnualProductId
			? { polarAiStarterAnnualProductId: deps.billing.polarAiStarterAnnualProductId }
			: {}),
		...(deps.billing?.polarAiProProductId ? { polarAiProProductId: deps.billing.polarAiProProductId } : {}),
		...(deps.billing?.polarAiProAnnualProductId
			? { polarAiProAnnualProductId: deps.billing.polarAiProAnnualProductId }
			: {}),
		...(deps.billing?.polarAiTopupProductId
			? { polarAiTopupProductId: deps.billing.polarAiTopupProductId }
			: {}),
		...(deps.billing?.flutterwaveApiUrl ? { flutterwaveApiUrl: deps.billing.flutterwaveApiUrl } : {}),
		...(deps.billing?.flutterwaveSecretKey
			? { flutterwaveSecretKey: deps.billing.flutterwaveSecretKey }
			: {}),
		...(deps.billing?.flutterwavePublicKey
			? { flutterwavePublicKey: deps.billing.flutterwavePublicKey }
			: {}),
		...(deps.billing?.flutterwaveEnabledCountries
			? { flutterwaveEnabledCountries: deps.billing.flutterwaveEnabledCountries }
			: {}),
		...(deps.egressFetch ? { fetchImpl: deps.egressFetch } : {}),
		...(deps.egressResolver ? { resolver: deps.egressResolver } : {})
	}
	const meetingsCfg: MeetingsModuleConfig = {
		mode,
		rootSecret,
		...(collabTicketSecret ? { collabTicketSecret } : {}),
		publicBaseUrl: deps.meetings?.publicBaseUrl ?? deps.allowedOrigins?.[0],
		...(deps.meetings?.streamApiKey ? { streamApiKey: deps.meetings.streamApiKey } : {}),
		...(deps.meetings?.streamApiSecret ? { streamApiSecret: deps.meetings.streamApiSecret } : {}),
		...(deps.meetings?.streamWebhookSecret ? { streamWebhookSecret: deps.meetings.streamWebhookSecret } : {}),
		...(deps.meetings?.cloudMaxParticipants !== undefined
			? { cloudMaxParticipants: deps.meetings.cloudMaxParticipants }
			: {}),
		...(deps.meetings?.googleCalendarClientId
			? { googleCalendarClientId: deps.meetings.googleCalendarClientId }
			: {}),
		...(deps.meetings?.googleCalendarClientSecret
			? { googleCalendarClientSecret: deps.meetings.googleCalendarClientSecret }
			: {}),
		...(deps.meetings?.microsoftCalendarClientId
			? { microsoftCalendarClientId: deps.meetings.microsoftCalendarClientId }
			: {}),
		...(deps.meetings?.microsoftCalendarClientSecret
			? { microsoftCalendarClientSecret: deps.meetings.microsoftCalendarClientSecret }
			: {}),
		...(deps.egressFetch ? { fetchImpl: deps.egressFetch } : {}),
		...(deps.egressResolver ? { resolver: deps.egressResolver } : {})
	}
	const rateLimiter = new ApiRateLimiter({ limitPerMinute: deps.rateLimitPerMinute ?? 600 })
	let maintenanceCache: { value: boolean; expiresAt: number } | null = null
	const invalidateMaintenanceCache = () => {
		maintenanceCache = null
	}
	async function isRuntimeMaintenanceReadOnly(): Promise<boolean> {
		if (deps.readOnly || deps.isReadOnly?.()) return true
		const now = Date.now()
		if (maintenanceCache && maintenanceCache.expiresAt > now) {
			return maintenanceCache.value
		}
		try {
			const val = await withSystem(sql, async (tx) => {
				const [row] = await tx<{ value: unknown }[]>`
					SELECT value FROM instance_settings WHERE key = 'maintenance_read_only'
				`
				return row?.value === true
			})
			maintenanceCache = { value: val, expiresAt: now + 5_000 }
			return val
		} catch {
			return false
		}
	}

	async function checkReadiness() {
		let database = false
		let migrationsPending = -1
		try {
			await sql`SELECT 1`
			database = true
			migrationsPending = (await pendingMigrations(sql, migrationsDir)).length
		} catch (err) {
			log.warn({ err }, 'readiness check failed')
		}
		const ready = database && migrationsPending === 0
		if (!ready) throw new HttpError(503, 'internal', 'Not ready', 'See /metrics and logs')
		return { ready, checks: { database, migrationsPending } }
	}

	const base = new Elysia({ name: 'huriro.api' })
		.use(observability)
		.onAfterHandle(({ set }) => {
			// Security headers closing M0 threat-model open risk #4 (§12.6).
			set.headers['x-content-type-options'] = 'nosniff'
			set.headers['x-frame-options'] = 'DENY'
			set.headers['referrer-policy'] = 'strict-origin-when-cross-origin'
			set.headers['permissions-policy'] = 'camera=(), microphone=(), geolocation=()'
		})
		// ---- error contract: everything out the door is problem+json (§16.2) ----
		.onError(({ error, store, request, set }) => {
			const path = new URL(request.url).pathname
			const { status, body } = toProblem(
				error,
				(store as { requestId?: string }).requestId ?? 'req_unknown',
				path,
				log
			)
			set.status = status
			set.headers['content-type'] = 'application/problem+json'
			if (error instanceof HttpError && error.headers) {
				for (const [name, value] of Object.entries(error.headers)) {
					set.headers[name] = value
				}
			}
			return body
		})
		.use(
			openapi({
				// Dotted agent tool names (e.g. tasks.get) look like static file
				// paths to the OpenAPI plugin's default filter — keep them all,
				// but exclude the non-API /llms.txt manifest route.
				exclude: { staticFile: false, paths: ['/llms.txt'] },
				documentation: {
					info: { title: 'Huriro API', version: '0.1.0', description: 'Workspace platform API (v1)' },
					tags: [
						{ name: 'identity', description: 'Authentication providers and sessions' },
						{ name: 'tenancy', description: 'Workspaces, membership, bootstrap, ACLs' },
						{ name: 'tasks', description: 'Projects, statuses, labels, cycles, tasks, views' },
						{
							name: 'automations',
							description: 'Workflow automation rules, runs, simulation, YAML portability'
						},
						{
							name: 'docs',
							description: 'Collaborative doc tree, CRDT tickets, versions, anchored comments'
						},
						{ name: 'sync', description: 'Change log delta, snapshots, batch mutations, realtime tickets' },
						{ name: 'search', description: 'Unified workspace FTS + trigram search' },
						{ name: 'notifications', description: 'In-app, email digest, and Web Push notifications' },
						{ name: 'imports', description: 'Linear, GitHub, Notion, Markdown, Slack, Jira importers' },
						{ name: 'chat', description: 'Channels, DMs, threads, reactions, and per-channel feeds' },
						{
							name: 'meetings',
							description: 'GetStream voice huddles, video meetings, waiting rooms & calendar sync'
						},
						{ name: 'files', description: 'Two-phase malware-quarantined attachment uploads' },
						{ name: 'webhooks', description: 'Signed outbound webhooks with retry and replay' },
						{ name: 'integrations', description: 'GitHub App two-way task synchronization' },
						{ name: 'agents', description: 'Agent principals (human-managed)' },
						{ name: 'approvals', description: 'Human approval decisions for R2 agent calls' },
						{ name: 'agent', description: 'Agent tool surface — OAuth bearer, audience-separated (§13)' },
						{ name: 'ai', description: 'AI gateway — provider config, summaries, semantic search (§11)' },
						{ name: 'mail', description: 'Shared inbox — accounts, conversations, drafts (§14)' },
						{ name: 'governance', description: 'GDPR workspace exports and self-service erasure (§22.2)' },
						{ name: 'billing', description: 'Cloud workspace subscriptions and metering (§2.5, §23 M6)' },
						{
							name: 'graph',
							description: 'Unified cross-entity links, traversal, and hover peek cards (§7.1)'
						}
					]
				}
			})
		)
		// ---- infra endpoints (no auth, no tenant context) ----
		.get('/health', { detail: { hide: true } }, () => ({ status: 'ok' as const }))
		.get('/healthz', { detail: { hide: true } }, () => ({ status: 'ok' as const }))
		.get('/ready', checkReadiness)
		.get('/readyz', { detail: { hide: true } }, checkReadiness)
		.get('/metrics', async ({ set }) => {
			set.headers['content-type'] = metrics.contentType
			return await metrics.metrics()
		})
		// ---- feature flags (ADR-0013: typed, server-evaluated; read-only here) ----
		.get('/api/v1/flags', async () => {
			const rows = await withSystem(
				sql,
				(tx) =>
					tx<{ key: string; enabled: boolean; rollout: number }[]>`
						SELECT key, enabled, rollout FROM feature_flags ORDER BY key
					`
			)
			return Object.fromEntries(rows.map((r) => [r.key, { enabled: r.enabled, rollout: r.rollout }]))
		})
		// 1 Elysia instance = 1 controller (elysiajs.com/essential/best-practice):
		// each module derives its workspace context via `workspaceDerive`.
		.group('/api/v1', (api) =>
			api
				// Unauthenticated webhook receivers verify HMAC signatures before CSRF/workspace guards.
				.use(githubWebhookPublicModule(sql, integrationOpts))
				.use(billingWebhookPublicModule(sql, billingCfg))
				.use(streamWebhookPublicModule(sql, meetingsCfg))
				.use(meetingsPublicModule(sql, meetingsCfg))
				.use(docsPublicModule(sql, { blobStorage, collabBridge, rootSecret }))
				.use(tasksPublicModule(sql))
				// Global read-only maintenance guard, rate limiting, and CSRF gate (§12.6, §20.3).
				.onBeforeHandle(async ({ request, set }) => {
					const path = new URL(request.url).pathname
					const method = request.method.toUpperCase()
					if (
						!['GET', 'HEAD', 'OPTIONS'].includes(method) &&
						!path.startsWith('/api/v1/admin/') &&
						(await isRuntimeMaintenanceReadOnly())
					) {
						throw new HttpError(
							503,
							'read_only_mode',
							'Instance is in read-only maintenance mode',
							'Writes are temporarily paused while maintenance completes.',
							undefined,
							{ 'retry-after': '60' }
						)
					}
					const rl = rateLimiter.check(rateLimitKeyForRequest(request))
					set.headers['x-ratelimit-limit'] = String(rl.limit)
					set.headers['x-ratelimit-remaining'] = String(rl.remaining)
					if (!rl.allowed) {
						throw new HttpError(
							429,
							'rate_limited',
							'Too many requests',
							'API rate limit exceeded; retry after the window resets.',
							undefined,
							{
								'retry-after': String(rl.resetSeconds),
								'x-ratelimit-limit': String(rl.limit),
								'x-ratelimit-remaining': '0'
							}
						)
					}
					if (
						path === '/api/v1/integrations/github/webhook' ||
						path === '/api/v1/billing/webhooks/polar' ||
						path === '/api/v1/webhooks/stream'
					) {
						return
					}
					// Mail webhooks, SCIM bearer ingress, SAML ACS form POSTs, public docs unlock, and public meeting guest waiting rooms do not rely on cookie CSRF tokens.
					if (
						path.startsWith('/api/v1/mail/inbound/') ||
						path.startsWith('/api/v1/mail/webhook/') ||
						path.startsWith('/api/v1/public/docs/') ||
						path.startsWith('/api/v1/public/intake/') ||
						path.startsWith('/api/v1/public/roadmaps/') ||
						path.startsWith('/api/v1/public/meetings/') ||
						path.startsWith('/api/v1/scim/v2/') ||
						(path.startsWith('/api/v1/identity/sso/') && path.endsWith('/acs'))
					) {
						return
					}
					assertCookieCsrf(request, deps.allowedOrigins)
				})
				.use(
					identityModule(auth, {
						sql,
						media: {
							storage: blobStorage,
							sniffContentType,
							stripImageMetadata,
							scanBufferForMalware,
							isMissingBlobError,
							scanOpts
						}
					})
				)
				.use(
					ssoPublicModule(sql, {
						rootSecret,
						mode,
						baseUrl: (auth?.options?.baseURL as string | undefined) ?? deps.allowedOrigins?.[0],
						...(deps.egressFetch ? { fetcher: deps.egressFetch } : {}),
						...(deps.egressResolver ? { resolver: deps.egressResolver } : {})
					})
				)
				.use(ssoAdminModule(workspaceDerive(sql, auth), rootSecret, mode))
				.use(scimAdminModule(workspaceDerive(sql, auth), mode))
				.use(scimProvisioningModule(sql, mode))
				.use(tenancyModule(sql, mode, auth, pubsub, { email: deps.email }))
				.use(tasksModule(sql, auth, pubsub, restoreEntityLink))
				.use(automationsModule(sql, auth, mode))
				.use(availabilityModule(sql, auth, pubsub, { presence: deps.presence }))
				.use(
					docsModule(
						sql,
						auth,
						pubsub,
						collabBridge,
						collabTicketSecret,
						{
							...(deps.egressFetch ? { fetcher: deps.egressFetch } : {}),
							...(deps.egressResolver ? { resolver: deps.egressResolver } : {})
						},
						{
							resolveBoardCards: resolveEntityCards,
							mode,
							tasksSeam: { createTask, deleteTask },
							blobStorage
						}
					)
				)
				.use(docDatabasesModule(sql, auth, pubsub))
				.use(graphModule(sql, auth, pubsub, { collabBridge }))
				.use(syncModule(sql, auth, pubsub))
				.use(searchModule(sql, auth))
				.use(filesModule(sql, auth, blobStorage, scanOpts, mode))
				.use(chatModule(sql, auth, pubsub, { enabled: true, meetingsConfig: meetingsCfg }))
				.use(
					meetingsModule(sql, auth, meetingsCfg, {
						pubsub,
						email: deps.email,
						// Mirror in-meeting chat messages & attachments into the attached channel/DM/thread
						// inside the same DB tx without introducing a meetings -> chat circular import.
						mirrorMeetingChatToChannel: async (tx, actor, input) => {
							let threadParentId: string | undefined
							if (input.messageId) {
								const [anchor] = await tx<
									{ id: string; threadParentId: string | null; deletedAt: string | null }[]
								>`
									SELECT id, thread_parent_id AS "threadParentId", deleted_at::text AS "deletedAt"
									FROM chat_messages
									WHERE workspace_id = ${actor.workspaceId}
										AND channel_id = ${input.channelId}
										AND id = ${input.messageId}
									LIMIT 1
								`
								if (anchor && !anchor.deletedAt) {
									threadParentId = anchor.threadParentId ?? anchor.id
								}
							}
							let effectiveBodyText = input.bodyText.trim()
							if (!effectiveBodyText && input.attachmentFileIds && input.attachmentFileIds.length > 0) {
								const files = await getFilesByIdsForAttachment(tx, actor.workspaceId, input.attachmentFileIds)
								effectiveBodyText = files.map((file) => file.filename).join(', ') || 'Shared an attachment'
							}
							const sent = await sendMessage(tx, actor, input.channelId, {
								bodyText: effectiveBodyText,
								...(threadParentId ? { threadParentId, broadcastToChannel: true } : {}),
								...(input.attachmentFileIds && input.attachmentFileIds.length > 0
									? { attachmentFileIds: [...input.attachmentFileIds] }
									: {})
							})
							const cursor = await readWorkspaceCursor(tx, actor.workspaceId)
							return { channelMessageId: sent.data.id, cursor }
						}
					})
				)
				.use(
					notificationsModule(sql, auth, pubsub, {
						...(deps.vapid ? { vapid: deps.vapid } : {}),
						...(deps.egressResolver ? { resolver: deps.egressResolver } : {}),
						...(deps.email ? { email: deps.email } : {})
					})
				)
				.use(
					importsModule(sql, auth, pubsub, {
						rootSecret,
						blobStorage,
						...(deps.egressFetch ? { egressFetch: deps.egressFetch } : {}),
						...(deps.egressResolver ? { egressResolver: deps.egressResolver } : {}),
						...(collabBridge ? { collabBridge } : {})
					})
				)
				.use(webhooksModule(sql, auth, webhookOpts))
				.use(integrationsModule(sql, auth, integrationOpts))
				.use(
					agentsModule(
						sql,
						auth,
						{
							baseUrl: (auth?.options?.baseURL as string | undefined) ?? deps.allowedOrigins?.[0] ?? '',
							mode,
							...(collabBridge ? { collabBridge } : {}),
							automations: {
								listRules: listAutomationRules,
								requirePermission: requireAutomationPermission,
								dryRunRuleInTx: dryRunAutomationRuleInTx
							},
							meetings: meetingsCfg
						},
						pubsub
					)
				)
				.use(
					aiModule(
						sql,
						auth,
						{
							sql,
							rootSecret,
							mode,
							baseUrl: (auth?.options?.baseURL as string | undefined) ?? deps.allowedOrigins?.[0],
							...(deps.egressFetch ? { fetcher: deps.egressFetch } : {}),
							...(deps.egressResolver ? { resolver: deps.egressResolver } : {}),
							...(deps.ai?.vercelAiGatewayApiKey
								? { vercelAiGatewayApiKey: deps.ai.vercelAiGatewayApiKey }
								: {}),
							...(deps.ai?.vercelAiGatewayUrl ? { vercelAiGatewayUrl: deps.ai.vercelAiGatewayUrl } : {}),
							...(deps.ai?.aiCostMultiplier !== undefined
								? { aiCostMultiplier: deps.ai.aiCostMultiplier }
								: {}),
							...(deps.ai?.cloudEmbeddingCharCap !== undefined
								? { cloudEmbeddingCharCap: deps.ai.cloudEmbeddingCharCap }
								: {})
						},
						collabBridge,
						meetingsCfg
					)
				)
				.use(mailModule(sql, auth, blobStorage, mailCfg, pubsub, deps.presence))
				.use(governanceModule(sql, auth, blobStorage, pubsub, { email: deps.email, mode }))
				.use(billingModule(sql, auth, billingCfg))
				.use(
					mode === 'cloud'
						? new Elysia({ name: 'huriro.adminGroup' })
								.use(
									adminPublicModule({
										sql,
										auth,
										mode,
										env: deps.env,
										devBypassMfa: deps.adminDevBypassMfa,
										adminOrigin: deps.adminOrigin,
										billing: billingCfg,
										meetings: meetingsCfg,
										blobStorage,
										email: deps.email,
										aiConfigured: Boolean(deps.ai?.vercelAiGatewayApiKey),
										aiDefaults: {
											...(deps.ai?.aiCostMultiplier !== undefined
												? { costMultiplier: deps.ai.aiCostMultiplier }
												: {}),
											...(deps.ai?.cloudEmbeddingCharCap !== undefined
												? { embeddingCharCap: deps.ai.cloudEmbeddingCharCap }
												: {})
										},
										valkeyConfigured: deps.valkeyConfigured,
										publicBaseUrl: deps.allowedOrigins?.[0],
										onMaintenanceChanged: invalidateMaintenanceCache
									})
								)
								.use(
									adminModule({
										sql,
										auth,
										mode,
										env: deps.env,
										devBypassMfa: deps.adminDevBypassMfa,
										adminOrigin: deps.adminOrigin,
										billing: billingCfg,
										meetings: meetingsCfg,
										blobStorage,
										email: deps.email,
										aiConfigured: Boolean(deps.ai?.vercelAiGatewayApiKey),
										aiDefaults: {
											...(deps.ai?.aiCostMultiplier !== undefined
												? { costMultiplier: deps.ai.aiCostMultiplier }
												: {}),
											...(deps.ai?.cloudEmbeddingCharCap !== undefined
												? { embeddingCharCap: deps.ai.cloudEmbeddingCharCap }
												: {})
										},
										valkeyConfigured: deps.valkeyConfigured,
										publicBaseUrl: deps.allowedOrigins?.[0],
										onMaintenanceChanged: invalidateMaintenanceCache
									})
								)
						: new Elysia({ name: 'huriro.adminDisabled' })
				)
		)

	// /mcp lives at the app root (not under /api/v1): the OAuth resource URI is
	// <base>/mcp and the MCP transport is a JSON-RPC surface, not REST.
	const withMcp = auth
		? base.use(
				mcpEndpoint(sql, auth, {
					baseUrl: (auth.options?.baseURL as string | undefined) ?? deps.allowedOrigins?.[0] ?? '',
					requestStateSecret: collabTicketSecret ?? '',
					hasCollabBridge: collabBridge !== undefined,
					...(collabBridge ? { collabBridge } : {}),
					automations: {
						listRules: listAutomationRules,
						requirePermission: requireAutomationPermission,
						dryRunRuleInTx: dryRunAutomationRuleInTx
					},
					meetings: meetingsCfg
				})
			)
		: base

	// Public agent-facing manifest: the generated llms.txt (§16.4, genapi).
	const llmsRoute = new Elysia({ name: 'huriro.llms' }).get(
		'/llms.txt',
		() => new Response(LLMS_TXT, { headers: { 'content-type': 'text/plain; charset=utf-8' } })
	)
	const withLlms = withMcp.use(llmsRoute)

	// better-auth mounts its own router at /api/auth/* when configured — it
	// owns its response shapes there; /api/v1 keeps the problem+json contract.
	// Mount at root: Elysia .mount strips the mount prefix from the forwarded
	// path, while better-auth's router matches its own basePath (/api/auth).
	if (!auth) return withLlms

	const authHandler = async (request: Request): Promise<Response> => {
		const { pathname } = new URL(request.url)
		if (request.method === 'POST' && pathname.startsWith('/api/auth/sign-up')) {
			const { configured } = await setupStatus(sql)
			if (!configured) {
				const requestId = request.headers.get('x-request-id') ?? `req_${randomUUID()}`
				const body = problem({
					status: 403,
					code: 'setup_required',
					title: 'Instance setup must be completed before creating accounts',
					detail: 'Complete first-run setup at /setup with the one-time setup token first.',
					instance: pathname,
					requestId
				})
				return new Response(JSON.stringify(body), {
					status: 403,
					headers: {
						'content-type': 'application/problem+json',
						'x-request-id': requestId,
						'x-content-type-options': 'nosniff',
						'x-frame-options': 'DENY',
						'referrer-policy': 'strict-origin-when-cross-origin',
						'permissions-policy': 'camera=(), microphone=(), geolocation=()'
					}
				})
			}
		}
		const response = await auth.handler(request)
		// bearer() mirrors the session cookie into a JS-readable `set-auth-token`
		// response header. Web sessions must stay HttpOnly; mobile reads the
		// token from the auth JSON body (`token` / get-session) instead.
		response.headers.delete('set-auth-token')
		const exposed = response.headers.get('access-control-expose-headers')
		if (exposed) {
			const remaining = exposed
				.split(',')
				.map((h) => h.trim())
				.filter((h) => h && h.toLowerCase() !== 'set-auth-token')
			if (remaining.length > 0) response.headers.set('access-control-expose-headers', remaining.join(', '))
			else response.headers.delete('access-control-expose-headers')
		}
		return response
	}

	return withLlms.mount(authHandler)
}

export type ApiApp = ReturnType<typeof createApp>

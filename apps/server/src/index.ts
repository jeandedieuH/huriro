/**
 * huriro — one binary, three roles, operator CLI (ADR-0018, §19.2).
 *
 *   huriro serve --role=api|worker|realtime|all
 *   huriro init [--domain …]      huriro doctor
 *   huriro migrate                huriro create-admin --email …
 *   huriro backup [--verify]      huriro restore <file> --yes
 *   huriro genenv [--check]       huriro health
 */
import { createAppPool, createOwnerPool, migrate, migrationsDir } from '@huriro/db'
import { inAotBuild } from 'elysia'
import { createAotBuildApp } from './api/aot-app'
import { createApp } from './api/app'
import { resolveRootEnvelopeSecret } from './api/crypto'
import { log } from './api/observability'
import { doctor } from './cli/doctor'
import { genenv } from './cli/genenv'
import { init } from './cli/init'
import {
	adminBootstrapTokenCmd,
	backup,
	billingCmd,
	createAdmin,
	deadLettersCmd,
	health,
	migrateCmd,
	restore,
	settingsCmd,
	setupTokenCmd
} from './cli/ops'
import { provisionDatabaseRoles, provisionDbCmd } from './cli/provision-db'
import { waitForDatabase } from './cli/wait-for-db'
import { createEmailPipelineFromConfig } from './email'
import { loadEnv } from './env'
import { resolveStaticDir, startUnifiedServer } from './http-server'
import { ensureAdminBootstrapToken } from './modules/admin'
import { resolvePublicDocHeadMetadata } from './modules/docs'
import { FilesystemBlobStorage, S3BlobStorage } from './modules/files'
import { createAuth, ensureAgentOAuthSeed } from './modules/identity'
import { ensureBootstrapSetupToken } from './modules/tenancy'
import {
	createCollabRuntime,
	createPresenceRegistry,
	createRealtimeHandler,
	type SocketData
} from './realtime'
import {
	InProcessPubSub,
	PostgresNotifyPubSub,
	type RealtimePubSub,
	ResilientPubSub,
	ValkeyPubSub
} from './realtime/pubsub'
import { startWorker } from './worker'

const USAGE = `huriro <command>

  serve --role=api|worker|realtime|all   run services (default: all)
  init [--domain D] [--dir P]            write secrets, .env, Caddyfile, setup token
  doctor                                 preflight checks with fix hints
  provision-db                           create/update least-privilege Postgres roles
  migrate                                apply pending migrations (advisory-locked)
  setup-token                            generate/rotate one-time setup token (before setup)
  admin-bootstrap-token                  generate/rotate one-time Cloud admin bootstrap token
  create-admin --email E [--name N] [--role R] [--password P]  grant instance/platform admin
  backup [--out DIR] [--verify]          pg_dump to file; --verify restores into scratch db
  restore <file> --yes                   pg_restore over DATABASE_ADMIN_URL's db
  genenv [--check]                       emit .env.example from the env schema
  health                                 exit 0 iff the app db answers (container healthcheck)
  settings [list] | get K | set K V      inspect/flip instance settings (workspace_creation)
  billing reconcile --tx-ref <ref>       pull-verify & settle a Flutterwave intent
  dead-letters [--limit N]               list outbox events parked in dead-letter state (§5.5)
  dead-letters show <id>                 print one dead letter's full payload + error
  dead-letters replay <id> | --all       re-arm dead letters for another round of draining
`

async function main() {
	const [cmd, ...args] = process.argv.slice(2)
	switch (cmd) {
		case 'serve':
			return serve(args)
		case 'init':
			return init(args)
		case 'doctor':
			return doctor(args)
		case 'provision-db':
			return provisionDbCmd()
		case 'migrate':
			return migrateCmd(args)
		case 'setup-token':
			return setupTokenCmd()
		case 'admin-bootstrap-token':
			return adminBootstrapTokenCmd()
		case 'create-admin':
			return createAdmin(args)
		case 'backup':
			return backup(args)
		case 'restore':
			return restore(args)
		case 'genenv':
			return genenv(args)
		case 'settings':
			return settingsCmd(args)
		case 'billing':
			return billingCmd(args)
		case 'dead-letters':
			return deadLettersCmd(args)
		case 'health':
			return health()
		case undefined:
		case 'help':
		case '--help':
			console.log(USAGE)
			return
		default:
			console.error(`unknown command: ${cmd}\n${USAGE}`)
			process.exit(1)
	}
}

function parseRole(args: string[]): string {
	for (let i = 0; i < args.length; i++) {
		const arg = args[i]
		if (arg === '--role' && args[i + 1]) return args[i + 1]!
		if (arg?.startsWith('--role=')) return arg.slice('--role='.length)
	}
	return 'all'
}

async function serve(args: string[]) {
	const role = parseRole(args)
	if (!['api', 'worker', 'realtime', 'all'].includes(role)) {
		console.error(`--role must be api|worker|realtime|all, got "${role}"`)
		process.exit(1)
	}

	const env = await loadEnv()
	log.info({ role, env: env.HURIRO_ENV, mode: env.HURIRO_MODE }, 'huriro starting')

	// Migrations & role provisioning run under advisory locks (§19.2) — every
	// replica converges safely. Wait for Postgres first since Swarm / PaaS
	// orchestrators start dependencies concurrently without health gating.
	const admin = createOwnerPool(env.databaseAdminUrl, { max: 2 })
	await waitForDatabase(admin, {
		onRetry: (attempt, err) =>
			log.warn(
				{ attempt, err: err instanceof Error ? err.message : String(err) },
				'waiting for postgres to accept connections'
			)
	})
	if (env.autoProvisionRoles && env.provisionedAppDbPassword && env.provisionedAuthDbPassword) {
		await provisionDatabaseRoles(admin, {
			appPassword: env.provisionedAppDbPassword,
			authPassword: env.provisionedAuthDbPassword
		})
	}
	const applied = await migrate(admin, migrationsDir)
	if (applied.length > 0) log.info({ applied: applied.map((m) => m.name) }, 'migrations applied')

	if (role === 'api' || role === 'all') {
		// Never print plaintext setup tokens into non-TTY/production container logs;
		// operators supply HURIRO_SETUP_TOKEN(_FILE) / HURIRO_SETUP_TOKEN_HASH(_FILE)
		// or run `huriro setup-token` in an interactive shell.
		const allowAutoGenerate = env.HURIRO_ENV !== 'production' && Boolean(process.stdout.isTTY)
		const bootstrap = await ensureBootstrapSetupToken(admin, {
			suppliedToken: env.setupToken,
			suppliedTokenHash: env.setupTokenHash,
			allowAutoGenerate
		})
		if (bootstrap.status === 'generated') {
			console.log(
				[
					'',
					`First-run setup is not complete yet. Open ${env.HURIRO_URL}/setup`,
					'ONE-TIME SETUP TOKEN (shown once; only its sha256 is stored):',
					`  ${bootstrap.token}`,
					''
				].join('\n')
			)
		} else if (bootstrap.status === 'provisioned') {
			log.info(
				{ setupUrl: `${env.HURIRO_URL}/setup` },
				'first-run setup pending — setup token provisioned from environment/secret file (not logged)'
			)
		} else if (bootstrap.status === 'existing') {
			log.info(
				{ setupUrl: `${env.HURIRO_URL}/setup` },
				'first-run setup pending — use the configured setup token (or run `huriro setup-token` in an interactive shell to rotate)'
			)
		} else if (bootstrap.status === 'missing') {
			log.warn(
				{ setupUrl: `${env.HURIRO_URL}/setup` },
				'first-run setup pending with no setup token configured — set HURIRO_SETUP_TOKEN(_FILE) or HURIRO_SETUP_TOKEN_HASH(_FILE), or run `huriro setup-token` interactively to issue a one-time token'
			)
		}

		if (env.HURIRO_MODE === 'cloud') {
			const adminBootstrap = await ensureAdminBootstrapToken(admin, {
				suppliedToken: env.adminBootstrapToken,
				suppliedTokenHash: env.adminBootstrapTokenHash,
				allowAutoGenerate
			})
			const adminConsoleUrl = (env.HURIRO_ADMIN_ORIGIN ?? 'http://localhost:3300').replace(/\/+$/, '')
			if (adminBootstrap.status === 'generated') {
				console.log(
					[
						'',
						`Cloud admin bootstrap is pending. Open ${adminConsoleUrl}`,
						'ONE-TIME ADMIN BOOTSTRAP TOKEN (shown once; only its sha256 is stored):',
						`  ${adminBootstrap.token}`,
						''
					].join('\n')
				)
			} else if (adminBootstrap.status === 'provisioned') {
				log.info(
					{ adminConsoleUrl },
					'cloud admin bootstrap pending — token provisioned from environment/secret file (not logged)'
				)
			} else if (adminBootstrap.status === 'existing') {
				log.info(
					{ adminConsoleUrl },
					'cloud admin bootstrap pending — use the configured bootstrap token (or run `huriro admin-bootstrap-token` to rotate)'
				)
			} else if (adminBootstrap.status === 'missing') {
				log.warn(
					{ adminConsoleUrl },
					'cloud admin bootstrap pending with no token configured — set HURIRO_ADMIN_BOOTSTRAP_TOKEN(_FILE) or run `huriro admin-bootstrap-token`'
				)
			}
		}
	}

	const app = createAppPool(env.databaseUrl, { max: 10 })
	const stoppers: (() => Promise<void> | void)[] = []

	let pubsub: RealtimePubSub
	if (role === 'all') {
		pubsub = new InProcessPubSub()
	} else {
		const pgPubSub = new PostgresNotifyPubSub(app)
		await pgPubSub.startListening()
		pubsub = pgPubSub
	}
	if (env.VALKEY_URL) {
		const valkey = new ValkeyPubSub(env.VALKEY_URL)
		await valkey.connect().catch((err) => {
			log.warn({ err }, 'valkey unavailable on startup; continuing with fallback pubsub')
		})
		pubsub = new ResilientPubSub(valkey, pubsub)
	}
	stoppers.push(() => pubsub.close())
	const presenceBinding = createPresenceRegistry(pubsub)
	stoppers.push(() => presenceBinding.stop())

	const auth =
		role === 'api' || role === 'realtime' || role === 'all'
			? createAuth(env, { email: createEmailPipelineFromConfig(env) })
			: null
	if (auth) await ensureAgentOAuthSeed(auth)
	const emailPipeline = createEmailPipelineFromConfig(env)
	const collabTicketSecret = env.betterAuthSecret ?? env.secretKey ?? 'huriro-dev-collab'
	const rootSecret = resolveRootEnvelopeSecret(env.secretKey)
	const blobStorage =
		env.BLOB_STORE === 's3'
			? new S3BlobStorage({
					endpoint: env.S3_ENDPOINT!,
					bucket: env.S3_BUCKET!,
					accessKeyId: env.S3_ACCESS_KEY!,
					secretAccessKey: env.s3SecretKey!,
					region: env.S3_REGION
				})
			: new FilesystemBlobStorage(env.BLOB_DIR)
	if (blobStorage instanceof S3BlobStorage) {
		// Fail fast on a missing/misconfigured bucket. Otherwise every mail sync
		// and quarantine event retries until dead-lettered with an opaque S3 error.
		try {
			await blobStorage.checkBucket()
		} catch (err) {
			log.error({ err, bucket: env.S3_BUCKET, endpoint: env.S3_ENDPOINT }, 'blob storage bucket unavailable')
			throw new Error(
				`Blob storage bucket "${env.S3_BUCKET}" is unreachable at ${env.S3_ENDPOINT}: ${
					err instanceof Error ? err.message : String(err)
				}. Create the bucket or fix S3_BUCKET/S3_ENDPOINT before starting.`
			)
		}
	}
	const vapid =
		env.VAPID_PUBLIC_KEY && env.vapidPrivateKey
			? {
					publicKey: env.VAPID_PUBLIC_KEY,
					privateKey: env.vapidPrivateKey,
					subject: env.VAPID_SUBJECT
				}
			: undefined
	const smtp = (() => {
		if (env.smtpUrl) {
			try {
				const u = new URL(env.smtpUrl)
				return {
					host: env.SMTP_HOST ?? u.hostname,
					port: env.SMTP_PORT ?? (u.port ? Number.parseInt(u.port, 10) : u.protocol === 'smtps:' ? 465 : 587),
					secure: env.SMTP_SECURE ?? u.protocol === 'smtps:',
					...(env.SMTP_USER || u.username ? { user: env.SMTP_USER ?? decodeURIComponent(u.username) } : {}),
					...((env.smtpPass ?? (u.password ? decodeURIComponent(u.password) : undefined))
						? { pass: env.smtpPass ?? decodeURIComponent(u.password) }
						: {}),
					from: env.emailFrom
				}
			} catch {
				return {
					host: env.SMTP_HOST ?? env.smtpUrl,
					...(env.SMTP_PORT !== undefined ? { port: env.SMTP_PORT } : {}),
					...(env.SMTP_SECURE !== undefined ? { secure: env.SMTP_SECURE } : {}),
					...(env.SMTP_USER ? { user: env.SMTP_USER } : {}),
					...(env.smtpPass ? { pass: env.smtpPass } : {}),
					from: env.emailFrom
				}
			}
		}
		if (env.SMTP_HOST) {
			return {
				host: env.SMTP_HOST,
				port: env.SMTP_PORT ?? (env.SMTP_SECURE ? 465 : 587),
				secure: env.SMTP_SECURE ?? env.SMTP_PORT === 465,
				...(env.SMTP_USER ? { user: env.SMTP_USER } : {}),
				...(env.smtpPass ? { pass: env.smtpPass } : {}),
				from: env.emailFrom
			}
		}
		return { from: env.emailFrom }
	})()
	const mailConfig = (() => {
		let smtpRelay: { host: string; port: number; secure: boolean; user?: string; pass?: string } | undefined
		if ('host' in smtp && smtp.host) {
			const secure = smtp.secure ?? smtp.port === 465
			smtpRelay = {
				host: smtp.host,
				port: smtp.port ?? (secure ? 465 : 587),
				secure,
				...(smtp.user ? { user: smtp.user } : {}),
				...(smtp.pass ? { pass: smtp.pass } : {})
			}
		}
		return {
			inboundDomain: env.MAIL_INBOUND_DOMAIN,
			publicBaseUrl: env.HURIRO_URL,
			maxMessageBytes: env.MAIL_MAX_MESSAGE_BYTES,
			undoSendSeconds: env.MAIL_UNDO_SEND_SECONDS,
			...(env.GMAIL_CLIENT_ID || env.GOOGLE_CLIENT_ID
				? { gmailClientId: env.GMAIL_CLIENT_ID ?? env.GOOGLE_CLIENT_ID }
				: {}),
			...(env.gmailClientSecret || env.googleClientSecret
				? { gmailClientSecret: env.gmailClientSecret ?? env.googleClientSecret }
				: {}),
			...(env.MICROSOFT_CLIENT_ID ? { msClientId: env.MICROSOFT_CLIENT_ID } : {}),
			...(env.msClientSecret ? { msClientSecret: env.msClientSecret } : {}),
			...(smtpRelay ? { smtpRelay } : {})
		}
	})()
	const collab =
		role === 'realtime' || role === 'all'
			? createCollabRuntime({ sql: app, pubsub, ticketSecret: collabTicketSecret })
			: undefined
	const expoPush = {
		endpoint: env.EXPO_PUSH_ENDPOINT,
		...(env.expoPushAccessToken ? { accessToken: env.expoPushAccessToken } : {})
	}

	const enabledCountries = env.FLUTTERWAVE_ENABLED_COUNTRIES
		? env.FLUTTERWAVE_ENABLED_COUNTRIES.split(',')
				.map((s) => s.trim().toUpperCase())
				.filter(Boolean)
		: undefined
	let fallbackRatesByCurrency: Record<string, number> | undefined
	if (env.BILLING_FX_FALLBACKS_JSON) {
		try {
			fallbackRatesByCurrency = JSON.parse(env.BILLING_FX_FALLBACKS_JSON) as Record<string, number>
		} catch {
			// Ignore malformed optional fallback JSON.
		}
	}
	const billingConfig = {
		mode: env.HURIRO_MODE,
		workspacePriceUsdCents: env.BILLING_WORKSPACE_PRICE_USD_CENTS,
		workspaceAnnualUsdCents: env.BILLING_WORKSPACE_ANNUAL_USD_CENTS,
		businessPriceUsdCents: env.BILLING_BUSINESS_PRICE_USD_CENTS,
		businessAnnualUsdCents: env.BILLING_BUSINESS_ANNUAL_USD_CENTS,
		voiceAddonUsdCents: env.BILLING_VOICE_ADDON_USD_CENTS,
		voiceAnnualUsdCents: env.BILLING_VOICE_ANNUAL_USD_CENTS,
		voiceIncludedMinutes: env.BILLING_VOICE_INCLUDED_MINUTES,
		videoAddonUsdCents: env.BILLING_VIDEO_ADDON_USD_CENTS,
		videoAnnualUsdCents: env.BILLING_VIDEO_ANNUAL_USD_CENTS,
		videoIncludedMinutes: env.BILLING_VIDEO_INCLUDED_MINUTES,
		topupPackUsdCents: env.BILLING_TOPUP_PACK_USD_CENTS,
		topupPackMinutes: env.BILLING_TOPUP_PACK_MINUTES,
		aiStarterUsdCents: env.BILLING_AI_STARTER_USD_CENTS,
		aiStarterAnnualUsdCents: env.BILLING_AI_STARTER_ANNUAL_USD_CENTS,
		aiStarterCredits: env.BILLING_AI_STARTER_CREDITS,
		aiProUsdCents: env.BILLING_AI_PRO_USD_CENTS,
		aiProAnnualUsdCents: env.BILLING_AI_PRO_ANNUAL_USD_CENTS,
		aiProCredits: env.BILLING_AI_PRO_CREDITS,
		aiTopupUsdCents: env.BILLING_AI_TOPUP_USD_CENTS,
		aiTopupCredits: env.BILLING_AI_TOPUP_CREDITS,
		fxApiUrl: env.BILLING_FX_API_URL,
		usdToRwfFallback: env.BILLING_USD_TO_RWF_FALLBACK,
		...(fallbackRatesByCurrency ? { fallbackRatesByCurrency } : {}),
		polarApiUrl: env.POLAR_API_URL,
		polarAccessToken: env.polarAccessToken,
		polarWebhookSecret: env.polarWebhookSecret,
		polarProductId: env.POLAR_PRODUCT_ID,
		polarProAnnualProductId: env.POLAR_PRO_ANNUAL_PRODUCT_ID,
		polarBusinessProductId: env.POLAR_BUSINESS_PRODUCT_ID,
		polarBusinessAnnualProductId: env.POLAR_BUSINESS_ANNUAL_PRODUCT_ID,
		polarVoiceAddonProductId: env.POLAR_VOICE_ADDON_PRODUCT_ID,
		polarVoiceAnnualProductId: env.POLAR_VOICE_ANNUAL_PRODUCT_ID,
		polarVideoAddonProductId: env.POLAR_VIDEO_ADDON_PRODUCT_ID,
		polarVideoAnnualProductId: env.POLAR_VIDEO_ANNUAL_PRODUCT_ID,
		polarTopupProductId: env.POLAR_TOPUP_PRODUCT_ID,
		polarAiStarterProductId: env.POLAR_AI_STARTER_PRODUCT_ID,
		polarAiStarterAnnualProductId: env.POLAR_AI_STARTER_ANNUAL_PRODUCT_ID,
		polarAiProProductId: env.POLAR_AI_PRO_PRODUCT_ID,
		polarAiProAnnualProductId: env.POLAR_AI_PRO_ANNUAL_PRODUCT_ID,
		polarAiTopupProductId: env.POLAR_AI_TOPUP_PRODUCT_ID,
		flutterwaveApiUrl: env.FLUTTERWAVE_API_URL,
		flutterwaveSecretKey: env.flutterwaveSecretKey,
		flutterwavePublicKey: env.FLUTTERWAVE_PUBLIC_KEY,
		...(enabledCountries ? { flutterwaveEnabledCountries: enabledCountries } : {})
	}

	const realtimeHandler =
		role === 'realtime' || role === 'all'
			? createRealtimeHandler({
					sql: app,
					auth,
					pubsub,
					presence: presenceBinding.registry,
					allowedOrigins: [env.HURIRO_URL],
					...(collab ? { collab } : {})
				})
			: undefined
	if (realtimeHandler) stoppers.push(() => realtimeHandler.stop())

	if (role === 'api' || role === 'all') {
		// Identity lives behind a flag-free factory — better-auth needs the
		// DB pool, so it constructs after migration (the auth schema exists).
		const apiApp = createApp({
			sql: app,
			migrationsDir,
			mode: env.HURIRO_MODE,
			env: env.HURIRO_ENV,
			adminDevBypassMfa: env.HURIRO_ENV === 'development' && env.HURIRO_ADMIN_DEV_BYPASS_MFA,
			adminOrigin: env.HURIRO_ADMIN_ORIGIN,
			auth,
			pubsub,
			presence: presenceBinding.registry,
			collabTicketSecret,
			blobStorage,
			rootSecret,
			email: emailPipeline,
			readOnly: env.HURIRO_READ_ONLY,
			valkeyConfigured: Boolean(env.VALKEY_URL),
			rateLimitPerMinute: env.API_RATE_LIMIT_PER_MINUTE,
			billing: billingConfig,
			ai: {
				...(env.vercelAiGatewayApiKey ? { vercelAiGatewayApiKey: env.vercelAiGatewayApiKey } : {}),
				vercelAiGatewayUrl: env.VERCEL_AI_GATEWAY_URL,
				aiCostMultiplier: env.BILLING_AI_COST_MULTIPLIER,
				cloudEmbeddingCharCap: env.AI_CLOUD_EMBEDDING_MONTHLY_CHAR_CAP
			},
			meetings: {
				publicBaseUrl: env.HURIRO_URL,
				streamApiKey: env.STREAM_API_KEY,
				streamApiSecret: env.streamApiSecret,
				streamWebhookSecret: env.streamWebhookSecret,
				cloudMaxParticipants: env.MEETINGS_CLOUD_MAX_PARTICIPANTS,
				googleCalendarClientId: env.GOOGLE_CALENDAR_CLIENT_ID,
				googleCalendarClientSecret: env.googleCalendarClientSecret,
				microsoftCalendarClientId: env.MICROSOFT_CALENDAR_CLIENT_ID,
				microsoftCalendarClientSecret: env.microsoftCalendarClientSecret
			},
			...(env.CLAMAV_HOST ? { clamavHost: env.CLAMAV_HOST, clamavPort: env.CLAMAV_PORT } : {}),
			...(env.githubAppWebhookSecret ? { githubAppWebhookSecret: env.githubAppWebhookSecret } : {}),
			...(vapid ? { vapid } : {}),
			mail: mailConfig,
			allowedOrigins: [
				new URL(env.HURIRO_URL).origin,
				...(env.HURIRO_ADMIN_ORIGIN ? [new URL(env.HURIRO_ADMIN_ORIGIN).origin] : []),
				...(env.HURIRO_MODE === 'cloud' && env.HURIRO_ENV === 'development' && !env.HURIRO_ADMIN_ORIGIN
					? ['http://localhost:3300', 'http://127.0.0.1:3300']
					: [])
			],
			...(collab ? { collabBridge: collab.bridge } : {})
		})
		const staticDir = resolveStaticDir(env.HURIRO_STATIC_DIR)
		const httpServer = startUnifiedServer({
			port: env.PORT,
			app: apiApp,
			staticDir,
			realtime: role === 'all' ? realtimeHandler : undefined,
			resolvePublicDocHead: (workspaceSlug, publicSlug) =>
				resolvePublicDocHeadMetadata(app, workspaceSlug, publicSlug)
		})
		stoppers.push(() => httpServer.stop())
		log.info({ port: httpServer.port, staticServed: Boolean(staticDir) }, 'api listening')
	}
	if (role === 'worker' || role === 'all') {
		const worker = await startWorker({
			adminUrl: env.databaseAdminUrl,
			app,
			mode: env.HURIRO_MODE,
			pubsub,
			presence: presenceBinding.registry,
			heartbeatUrl: env.HEARTBEAT_URL,
			blobStorage,
			rootSecret,
			email: emailPipeline,
			publicBaseUrl: env.HURIRO_URL,
			smtp,
			mail: mailConfig,
			mailSyncIntervalSeconds: env.MAIL_SYNC_INTERVAL_SECONDS,
			billing: billingConfig,
			ai: {
				...(env.vercelAiGatewayApiKey ? { vercelAiGatewayApiKey: env.vercelAiGatewayApiKey } : {}),
				vercelAiGatewayUrl: env.VERCEL_AI_GATEWAY_URL,
				aiCostMultiplier: env.BILLING_AI_COST_MULTIPLIER,
				cloudEmbeddingCharCap: env.AI_CLOUD_EMBEDDING_MONTHLY_CHAR_CAP
			},
			meetings: {
				mode: env.HURIRO_MODE,
				rootSecret,
				publicBaseUrl: env.HURIRO_URL,
				streamApiKey: env.STREAM_API_KEY,
				streamApiSecret: env.streamApiSecret,
				streamWebhookSecret: env.streamWebhookSecret,
				cloudMaxParticipants: env.MEETINGS_CLOUD_MAX_PARTICIPANTS,
				googleCalendarClientId: env.GOOGLE_CALENDAR_CLIENT_ID,
				googleCalendarClientSecret: env.googleCalendarClientSecret,
				microsoftCalendarClientId: env.MICROSOFT_CALENDAR_CLIENT_ID,
				microsoftCalendarClientSecret: env.microsoftCalendarClientSecret
			},
			expoPush,
			...(env.CLAMAV_HOST ? { clamavHost: env.CLAMAV_HOST, clamavPort: env.CLAMAV_PORT } : {}),
			...(vapid ? { vapid } : {})
		})
		stoppers.push(() => worker.stop())
	}
	if (realtimeHandler && (role === 'realtime' || (role === 'all' && env.WS_PORT !== env.PORT))) {
		const wsServer = Bun.serve<SocketData>({
			port: env.WS_PORT,
			fetch: realtimeHandler.fetch,
			websocket: realtimeHandler.websocket
		})
		stoppers.push(() => {
			wsServer.stop(true)
		})
		log.info({ port: wsServer.port }, 'realtime signal + collab server listening')
	}

	// Graceful shutdown: stop accepting work, drain pools (§19.1).
	const shutdown = async (signal: string) => {
		log.info({ signal }, 'shutting down')
		let failed = false
		for (const stop of stoppers) {
			try {
				await stop()
			} catch (err) {
				failed = true
				log.error({ err }, 'shutdown stopper failed')
			}
		}
		await app.end()
		await admin.end()
		process.exit(failed ? 1 : 0)
	}
	process.on('SIGINT', () => void shutdown('SIGINT'))
	process.on('SIGTERM', () => void shutdown('SIGTERM'))
}

// AOT capture entry (elysia/plugin/aot/bun dry-runs this module at build time):
// the build-time-only stub app registers the same route set as `serve`.
export const app = inAotBuild() ? createAotBuildApp() : undefined

if (import.meta.main) {
	main().catch((err) => {
		console.error(err instanceof Error ? err.message : err)
		process.exit(1)
	})
}

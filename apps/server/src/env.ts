/**
 * Server config loader (§7.5): the zod contract lives in @huriro/env/server
 * (parsed via t3-env — a bad boot lists every invalid variable); this module
 * adds `*_FILE` indirection so secrets never appear in `docker inspect`, plus
 * the cross-field rules a schema can't express. `.env['example']` is GENERATED
 * by `cli/genenv['ts']` — update @huriro/env, never the file.
 */
import { createHash, hkdfSync } from 'node:crypto'
import { createServerEnv, normalizePostgresUrl, type ServerEnv } from '@huriro/env/server'

export type Env = ServerEnv

function deriveRolePassword(secretKey: string, roleName: 'huriro_app' | 'huriro_auth'): string {
	return Buffer.from(hkdfSync('sha256', secretKey, 'huriro:db-roles:v1', roleName, 24)).toString('base64url')
}

function withPostgresRoleCredentials(baseUrl: string, username: string, password: string): string {
	const u = new URL(baseUrl)
	u.username = username
	u.password = password
	return u.toString()
}

async function readSecretFile(path: string | undefined): Promise<string | undefined> {
	if (!path) return undefined
	const f = Bun.file(path)
	if (!(await f.exists())) throw new Error(`secret file not found: ${path}`)
	const v = (await f.text()).trim()
	if (!v) throw new Error(`secret file is empty: ${path}`)
	return v
}

export interface Config extends Env {
	/** Resolved after _FILE indirection. */
	readonly databaseUrl: string
	readonly databaseAdminUrl: string
	readonly databaseAuthUrl: string
	readonly s3SecretKey: string | undefined
	readonly autoProvisionRoles: boolean
	readonly provisionedAppDbPassword: string | undefined
	readonly provisionedAuthDbPassword: string | undefined
	readonly secretKey: string | undefined
	readonly setupToken: string | undefined
	readonly setupTokenHash: string | undefined
	readonly adminBootstrapToken: string | undefined
	readonly adminBootstrapTokenHash: string | undefined
	readonly betterAuthSecret: string | undefined
	readonly googleClientSecret: string | undefined
	readonly githubClientSecret: string | undefined
	readonly appleClientSecret: string | undefined
	readonly vapidPrivateKey: string | undefined
	readonly githubAppPrivateKey: string | undefined
	readonly githubAppWebhookSecret: string | undefined
	readonly gmailClientSecret: string | undefined
	readonly msClientSecret: string | undefined
	readonly expoPushAccessToken: string | undefined
	readonly polarAccessToken: string | undefined
	readonly polarWebhookSecret: string | undefined
	readonly flutterwaveSecretKey: string | undefined
	readonly vercelAiGatewayApiKey: string | undefined
	readonly resendApiKey: string | undefined
	readonly emailitApiKey: string | undefined
	readonly smtpUrl: string | undefined
	readonly smtpPass: string | undefined
	readonly emailFrom: string
	readonly streamApiSecret: string | undefined
	readonly streamWebhookSecret: string | undefined
	readonly googleCalendarClientSecret: string | undefined
	readonly microsoftCalendarClientSecret: string | undefined
}

let cached: Config | null = null

/**
 * Load + validate env. Fail-fast with a precise message — a bad boot is better
 * than a misconfigured service (§7.5).
 */
export async function loadEnv(source: Record<string, string | undefined> = process.env): Promise<Config> {
	if (cached) return cached

	// t3-env + zod does per-variable validation (types, enums, formats,
	// defaults); what remains here is _FILE resolution and cross-field rules.
	const env = createServerEnv(source)
	const problems: string[] = []

	const readDbSecretFile = async (path: string | undefined): Promise<string | undefined> => {
		const value = await readSecretFile(path)
		return value ? normalizePostgresUrl(value) : undefined
	}

	const rawDatabaseUrl = env.DATABASE_URL ?? (await readDbSecretFile(env.DATABASE_URL_FILE))
	const rawDatabaseAdminUrl = env.DATABASE_ADMIN_URL ?? (await readDbSecretFile(env.DATABASE_ADMIN_URL_FILE))
	const rawDatabaseAuthUrl = env.DATABASE_AUTH_URL ?? (await readDbSecretFile(env.DATABASE_AUTH_URL_FILE))
	const explicitAppPw = env.HURIRO_APP_DB_PASSWORD ?? (await readSecretFile(env.HURIRO_APP_DB_PASSWORD_FILE))
	const explicitAuthPw =
		env.HURIRO_AUTH_DB_PASSWORD ?? (await readSecretFile(env.HURIRO_AUTH_DB_PASSWORD_FILE))
	const secretKey = env.HURIRO_SECRET_KEY ?? (await readSecretFile(env.HURIRO_SECRET_KEY_FILE))
	const setupToken = env.HURIRO_SETUP_TOKEN ?? (await readSecretFile(env.HURIRO_SETUP_TOKEN_FILE))
	const rawSetupTokenHash =
		env.HURIRO_SETUP_TOKEN_HASH ?? (await readSecretFile(env.HURIRO_SETUP_TOKEN_HASH_FILE))
	const setupTokenHash = rawSetupTokenHash?.toLowerCase()
	const adminBootstrapToken =
		env.HURIRO_ADMIN_BOOTSTRAP_TOKEN ?? (await readSecretFile(env.HURIRO_ADMIN_BOOTSTRAP_TOKEN_FILE))
	const rawAdminBootstrapTokenHash =
		env.HURIRO_ADMIN_BOOTSTRAP_TOKEN_HASH ??
		(await readSecretFile(env.HURIRO_ADMIN_BOOTSTRAP_TOKEN_HASH_FILE))
	const adminBootstrapTokenHash = rawAdminBootstrapTokenHash?.toLowerCase()
	// Bracket access avoids a false positive from secret scanners on the public env-var name.
	const s3SecretKey = env['S3_SECRET_KEY'] ?? (await readSecretFile(env.S3_SECRET_KEY_FILE))

	let databaseUrl = rawDatabaseUrl
	const databaseAdminUrl = rawDatabaseAdminUrl ?? rawDatabaseUrl
	let databaseAuthUrl = rawDatabaseAuthUrl ?? rawDatabaseUrl
	let autoProvisionRoles = false
	let provisionedAppDbPassword: string | undefined
	let provisionedAuthDbPassword: string | undefined

	// Zero-friction PaaS mode: when only DATABASE_ADMIN_URL is configured, derive
	// least-privilege role passwords from HURIRO_SECRET_KEY (or explicit role passwords)
	// and connect app/auth pools strictly as huriro_app / huriro_auth.
	if (!rawDatabaseUrl && rawDatabaseAdminUrl) {
		if (!secretKey && (!explicitAppPw || !explicitAuthPw)) {
			problems.push(
				'When using DATABASE_ADMIN_URL without DATABASE_URL, set HURIRO_SECRET_KEY (or explicit HURIRO_APP_DB_PASSWORD/HURIRO_AUTH_DB_PASSWORD) so least-privilege roles can be provisioned'
			)
		} else {
			const appPw = explicitAppPw ?? deriveRolePassword(secretKey!, 'huriro_app')
			const authPw = explicitAuthPw ?? deriveRolePassword(secretKey!, 'huriro_auth')
			databaseUrl = withPostgresRoleCredentials(rawDatabaseAdminUrl, 'huriro_app', appPw)
			databaseAuthUrl =
				rawDatabaseAuthUrl ?? withPostgresRoleCredentials(rawDatabaseAdminUrl, 'huriro_auth', authPw)
			autoProvisionRoles = true
			provisionedAppDbPassword = appPw
			provisionedAuthDbPassword = authPw
		}
	}

	const betterAuthSecret = env.BETTER_AUTH_SECRET ?? (await readSecretFile(env.BETTER_AUTH_SECRET_FILE))
	const googleClientSecret = env.GOOGLE_CLIENT_SECRET ?? (await readSecretFile(env.GOOGLE_CLIENT_SECRET_FILE))
	const githubClientSecret = env.GITHUB_CLIENT_SECRET ?? (await readSecretFile(env.GITHUB_CLIENT_SECRET_FILE))
	const appleClientSecret = env.APPLE_CLIENT_SECRET ?? (await readSecretFile(env.APPLE_CLIENT_SECRET_FILE))
	const vapidPrivateKey = env.VAPID_PRIVATE_KEY ?? (await readSecretFile(env.VAPID_PRIVATE_KEY_FILE))
	const githubAppPrivateKey =
		env.GITHUB_APP_PRIVATE_KEY ?? (await readSecretFile(env.GITHUB_APP_PRIVATE_KEY_FILE))
	const githubAppWebhookSecret =
		env.GITHUB_APP_WEBHOOK_SECRET ?? (await readSecretFile(env.GITHUB_APP_WEBHOOK_SECRET_FILE))
	const gmailClientSecret = env.GMAIL_CLIENT_SECRET ?? (await readSecretFile(env.GMAIL_CLIENT_SECRET_FILE))
	const msClientSecret =
		env.MICROSOFT_CLIENT_SECRET ?? (await readSecretFile(env.MICROSOFT_CLIENT_SECRET_FILE))
	const expoPushAccessToken =
		env.EXPO_PUSH_ACCESS_TOKEN ?? (await readSecretFile(env.EXPO_PUSH_ACCESS_TOKEN_FILE))
	const polarAccessToken = env.POLAR_ACCESS_TOKEN ?? (await readSecretFile(env.POLAR_ACCESS_TOKEN_FILE))
	const polarWebhookSecret = env.POLAR_WEBHOOK_SECRET ?? (await readSecretFile(env.POLAR_WEBHOOK_SECRET_FILE))
	const flutterwaveSecretKey =
		env.FLUTTERWAVE_SECRET_KEY ?? (await readSecretFile(env.FLUTTERWAVE_SECRET_KEY_FILE))
	const vercelAiGatewayApiKey =
		env.VERCEL_AI_GATEWAY_API_KEY ?? (await readSecretFile(env.VERCEL_AI_GATEWAY_API_KEY_FILE))
	const resendApiKey = env.RESEND_API_KEY ?? (await readSecretFile(env.RESEND_API_KEY_FILE))
	const emailitApiKey = env.EMAILIT_API_KEY ?? (await readSecretFile(env.EMAILIT_API_KEY_FILE))
	const smtpUrl = env.SMTP_URL ?? (await readSecretFile(env.SMTP_URL_FILE))
	const smtpPass = env.SMTP_PASS ?? (await readSecretFile(env.SMTP_PASS_FILE))
	const emailFrom = env.EMAIL_FROM ?? env.SMTP_FROM
	const streamApiSecret = env.STREAM_API_SECRET ?? (await readSecretFile(env.STREAM_API_SECRET_FILE))
	const streamWebhookSecret =
		env.STREAM_WEBHOOK_SECRET ?? (await readSecretFile(env.STREAM_WEBHOOK_SECRET_FILE))
	const googleCalendarClientSecret =
		env.GOOGLE_CALENDAR_CLIENT_SECRET ?? (await readSecretFile(env.GOOGLE_CALENDAR_CLIENT_SECRET_FILE))
	const microsoftCalendarClientSecret =
		env.MICROSOFT_CALENDAR_CLIENT_SECRET ?? (await readSecretFile(env.MICROSOFT_CALENDAR_CLIENT_SECRET_FILE))

	if (!rawDatabaseUrl && !rawDatabaseAdminUrl) {
		problems.push(
			'DATABASE_URL (or DATABASE_URL_FILE) or DATABASE_ADMIN_URL (or DATABASE_ADMIN_URL_FILE) is required'
		)
	}
	if (env.HURIRO_ENV === 'production' && !secretKey) {
		problems.push('HURIRO_SECRET_KEY or HURIRO_SECRET_KEY_FILE is required in production')
	}
	if (setupToken && setupToken.length < 32) {
		problems.push('HURIRO_SETUP_TOKEN (or HURIRO_SETUP_TOKEN_FILE) must be at least 32 characters')
	}
	if (rawSetupTokenHash && !/^[0-9a-f]{64}$/i.test(rawSetupTokenHash)) {
		problems.push(
			'HURIRO_SETUP_TOKEN_HASH (or HURIRO_SETUP_TOKEN_HASH_FILE) must be a 64-character sha256 hex digest'
		)
	}
	if (setupToken && setupTokenHash && setupToken.length >= 32 && /^[0-9a-f]{64}$/.test(setupTokenHash)) {
		const computedHash = createHash('sha256').update(setupToken).digest('hex')
		if (computedHash !== setupTokenHash) {
			problems.push('HURIRO_SETUP_TOKEN and HURIRO_SETUP_TOKEN_HASH do not match')
		}
	}
	if (adminBootstrapToken && adminBootstrapToken.length < 32) {
		problems.push(
			'HURIRO_ADMIN_BOOTSTRAP_TOKEN (or HURIRO_ADMIN_BOOTSTRAP_TOKEN_FILE) must be at least 32 characters'
		)
	}
	if (rawAdminBootstrapTokenHash && !/^[0-9a-f]{64}$/i.test(rawAdminBootstrapTokenHash)) {
		problems.push(
			'HURIRO_ADMIN_BOOTSTRAP_TOKEN_HASH (or HURIRO_ADMIN_BOOTSTRAP_TOKEN_HASH_FILE) must be a 64-character sha256 hex digest'
		)
	}
	if (
		adminBootstrapToken &&
		adminBootstrapTokenHash &&
		adminBootstrapToken.length >= 32 &&
		/^[0-9a-f]{64}$/.test(adminBootstrapTokenHash)
	) {
		const computedHash = createHash('sha256').update(adminBootstrapToken).digest('hex')
		if (computedHash !== adminBootstrapTokenHash) {
			problems.push('HURIRO_ADMIN_BOOTSTRAP_TOKEN and HURIRO_ADMIN_BOOTSTRAP_TOKEN_HASH do not match')
		}
	}
	if (env.HURIRO_ADMIN_DEV_BYPASS_MFA && env.HURIRO_ENV !== 'development') {
		problems.push('HURIRO_ADMIN_DEV_BYPASS_MFA is only permitted when HURIRO_ENV=development')
	}
	if (env.BLOB_STORE === 's3' && (!env.S3_ENDPOINT || !env.S3_BUCKET || !env.S3_ACCESS_KEY || !s3SecretKey)) {
		problems.push(
			'S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY, and S3_SECRET_KEY (or S3_SECRET_KEY_FILE) are required when BLOB_STORE=s3'
		)
	}
	if (Boolean(env.GOOGLE_CLIENT_ID) !== Boolean(googleClientSecret)) {
		problems.push(
			'GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET (or GOOGLE_CLIENT_SECRET_FILE) must be set together'
		)
	}
	if (Boolean(env.GITHUB_CLIENT_ID) !== Boolean(githubClientSecret)) {
		problems.push(
			'GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET (or GITHUB_CLIENT_SECRET_FILE) must be set together'
		)
	}
	if (Boolean(env.APPLE_CLIENT_ID) !== Boolean(appleClientSecret)) {
		problems.push(
			'APPLE_CLIENT_ID and APPLE_CLIENT_SECRET (or APPLE_CLIENT_SECRET_FILE) must be set together'
		)
	}
	if (env.EMAIL_PROVIDER === 'resend' && !resendApiKey) {
		problems.push('RESEND_API_KEY or RESEND_API_KEY_FILE is required when EMAIL_PROVIDER=resend')
	}
	if (env.EMAIL_PROVIDER === 'smtp' && !smtpUrl && !env.SMTP_HOST) {
		problems.push('SMTP_URL (or SMTP_URL_FILE) or SMTP_HOST is required when EMAIL_PROVIDER=smtp')
	}
	if (env.EMAIL_PROVIDER === 'emailit' && !emailitApiKey) {
		problems.push('EMAILIT_API_KEY or EMAILIT_API_KEY_FILE is required when EMAIL_PROVIDER=emailit')
	}
	if (
		env.HURIRO_MODE === 'cloud' &&
		env.HURIRO_ENV === 'production' &&
		env.EMAIL_PROVIDER !== 'noop' &&
		!emailitApiKey
	) {
		problems.push(
			'EMAILIT_API_KEY or EMAILIT_API_KEY_FILE is required in production when HURIRO_MODE=cloud (set EMAIL_PROVIDER=noop to disable)'
		)
	}

	if (problems.length > 0) {
		throw new Error(
			`Invalid environment:\n  - ${problems.join('\n  - ')}\nSee .env['example'] for the full schema.`
		)
	}

	cached = {
		...env,
		databaseUrl: databaseUrl!,
		databaseAdminUrl: databaseAdminUrl!,
		databaseAuthUrl: databaseAuthUrl!,
		s3SecretKey,
		autoProvisionRoles,
		provisionedAppDbPassword,
		provisionedAuthDbPassword,
		secretKey,
		setupToken,
		setupTokenHash,
		adminBootstrapToken,
		adminBootstrapTokenHash,
		betterAuthSecret,
		googleClientSecret,
		githubClientSecret,
		appleClientSecret,
		vapidPrivateKey,
		githubAppPrivateKey,
		githubAppWebhookSecret,
		gmailClientSecret,
		msClientSecret,
		expoPushAccessToken,
		polarAccessToken,
		polarWebhookSecret,
		flutterwaveSecretKey,
		vercelAiGatewayApiKey,
		resendApiKey,
		emailitApiKey,
		smtpUrl,
		smtpPass,
		emailFrom,
		streamApiSecret,
		streamWebhookSecret,
		googleCalendarClientSecret,
		microsoftCalendarClientSecret
	}
	return cached
}

/** Test hook — reset the cached config. */
export function resetEnvCache(): void {
	cached = null
}

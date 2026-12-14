import { afterEach, describe, expect, it } from 'bun:test'
import { createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadEnv, resetEnvCache } from './env'

const BASE_ENV: Record<string, string> = {
	HURIRO_ENV: 'production',
	HURIRO_URL: 'https://app.example.com',
	HURIRO_SECRET_KEY: 'a-very-secure-secret-key-at-least-32-chars'
}

describe('loadEnv PaaS DB provisioning and S3 secrets', () => {
	let tempDir: string | undefined

	afterEach(async () => {
		resetEnvCache()
		if (tempDir) {
			await rm(tempDir, { recursive: true, force: true })
			tempDir = undefined
		}
	})

	it('derives least-privilege huriro_app and huriro_auth URLs when only DATABASE_ADMIN_URL is given', async () => {
		const cfg = await loadEnv({
			...BASE_ENV,
			DATABASE_ADMIN_URL: 'postgres://postgres:supersecret@db.internal:5432/huriro?sslmode=require'
		})

		expect(cfg.autoProvisionRoles).toBe(true)
		expect(cfg.provisionedAppDbPassword).toBeTruthy()
		expect(cfg.provisionedAuthDbPassword).toBeTruthy()
		expect(cfg.provisionedAppDbPassword).not.toBe(cfg.provisionedAuthDbPassword)

		const appUrl = new URL(cfg.databaseUrl)
		expect(appUrl.username).toBe('huriro_app')
		expect(appUrl.password).toBe(cfg.provisionedAppDbPassword!)
		expect(appUrl.hostname).toBe('db.internal')
		expect(appUrl.searchParams.get('sslmode')).toBe('require')

		const authUrl = new URL(cfg.databaseAuthUrl)
		expect(authUrl.username).toBe('huriro_auth')
		expect(authUrl.password).toBe(cfg.provisionedAuthDbPassword!)
		expect(cfg.databaseAdminUrl).toContain('postgres:supersecret@db.internal')
	})

	it('preserves explicit DATABASE_URL without enabling autoProvisionRoles', async () => {
		const cfg = await loadEnv({
			...BASE_ENV,
			DATABASE_URL: 'postgres://huriro_app:pw1@postgres:5432/huriro',
			DATABASE_ADMIN_URL: 'postgres://huriro:pw2@postgres:5432/huriro',
			DATABASE_AUTH_URL: 'postgres://huriro_auth:pw3@postgres:5432/huriro'
		})

		expect(cfg.autoProvisionRoles).toBe(false)
		expect(cfg.databaseUrl).toBe('postgres://huriro_app:pw1@postgres:5432/huriro')
		expect(cfg.databaseAuthUrl).toBe('postgres://huriro_auth:pw3@postgres:5432/huriro')
	})

	it('rejects DATABASE_ADMIN_URL without secret key or explicit role passwords', async () => {
		await expect(
			loadEnv({
				HURIRO_ENV: 'development',
				DATABASE_ADMIN_URL: 'postgres://postgres:pw@localhost:5432/huriro'
			})
		).rejects.toThrow('When using DATABASE_ADMIN_URL without DATABASE_URL')
	})

	it('resolves S3_SECRET_KEY_FILE when BLOB_STORE=s3', async () => {
		tempDir = await mkdtemp(join(tmpdir(), 'huriro-env-test-'))
		const s3SecretPath = join(tempDir, 's3_secret_key')
		await writeFile(s3SecretPath, 's3-secret-from-file\n', 'utf8')

		const cfg = await loadEnv({
			...BASE_ENV,
			DATABASE_ADMIN_URL: 'postgres://postgres:pw@postgres:5432/huriro',
			BLOB_STORE: 's3',
			S3_ENDPOINT: 'https://r2.example.com',
			S3_BUCKET: 'huriro-files',
			S3_ACCESS_KEY: 'access-key-id',
			S3_SECRET_KEY_FILE: s3SecretPath,
			S3_REGION: 'auto'
		})

		expect(cfg.BLOB_STORE).toBe('s3')
		expect(cfg.s3SecretKey).toBe('s3-secret-from-file')
		expect(cfg.S3_REGION).toBe('auto')
	})

	it('fails fast when BLOB_STORE=s3 is missing credentials', async () => {
		await expect(
			loadEnv({
				...BASE_ENV,
				DATABASE_ADMIN_URL: 'postgres://postgres:pw@postgres:5432/huriro',
				BLOB_STORE: 's3',
				S3_ENDPOINT: 'https://r2.example.com',
				S3_BUCKET: 'huriro-files'
			})
		).rejects.toThrow('S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY, and S3_SECRET_KEY')
	})

	it('normalizes DATABASE_ADMIN_URL when password contains URL-reserved characters', async () => {
		const rawPassword = 'ab/cd+ef=g@h?i#j'
		const cfg = await loadEnv({
			...BASE_ENV,
			DATABASE_ADMIN_URL: `postgres://huriro:${rawPassword}@postgres:5432/huriro`
		})

		const adminUrl = new URL(cfg.databaseAdminUrl)
		expect(decodeURIComponent(adminUrl.password)).toBe(rawPassword)
		expect(adminUrl.hostname).toBe('postgres')
		expect(adminUrl.pathname).toBe('/huriro')

		const appUrl = new URL(cfg.databaseUrl)
		expect(appUrl.username).toBe('huriro_app')
		expect(appUrl.hostname).toBe('postgres')

		const authUrl = new URL(cfg.databaseAuthUrl)
		expect(authUrl.username).toBe('huriro_auth')
		expect(authUrl.hostname).toBe('postgres')
	})

	it('does not double-encode an already percent-encoded DATABASE_ADMIN_URL password', async () => {
		const encodedUrl = 'postgres://huriro:ab%2Fcd%2Bef%3Dg%40h@postgres:5432/huriro'
		const cfg = await loadEnv({
			...BASE_ENV,
			DATABASE_ADMIN_URL: encodedUrl
		})

		expect(cfg.databaseAdminUrl).toBe(encodedUrl)
		expect(decodeURIComponent(new URL(cfg.databaseAdminUrl).password)).toBe('ab/cd+ef=g@h')
	})

	it('rejects genuinely malformed DATABASE_ADMIN_URL', async () => {
		await expect(
			loadEnv({
				...BASE_ENV,
				DATABASE_ADMIN_URL: 'not-a-url'
			})
		).rejects.toThrow('Invalid environment variables')
	})

	it('resolves HURIRO_SETUP_TOKEN_FILE and HURIRO_SETUP_TOKEN_HASH_FILE and checks consistency', async () => {
		tempDir = await mkdtemp(join(tmpdir(), 'huriro-env-setup-'))
		const token = 'operator-setup-token-from-secret-file-32'
		const hash = createHash('sha256').update(token).digest('hex')
		const tokenPath = join(tempDir, 'setup_token')
		const hashPath = join(tempDir, 'setup_token_hash')
		await writeFile(tokenPath, `${token}\n`, 'utf8')
		await writeFile(hashPath, `${hash.toUpperCase()}\n`, 'utf8')

		const cfg = await loadEnv({
			...BASE_ENV,
			DATABASE_ADMIN_URL: 'postgres://postgres:pw@postgres:5432/huriro',
			HURIRO_SETUP_TOKEN_FILE: tokenPath,
			HURIRO_SETUP_TOKEN_HASH_FILE: hashPath
		})
		expect(cfg.setupToken).toBe(token)
		expect(cfg.setupTokenHash).toBe(hash)

		resetEnvCache()
		const shortTokenPath = join(tempDir, 'short_setup_token')
		await writeFile(shortTokenPath, 'too-short\n', 'utf8')
		await expect(
			loadEnv({
				...BASE_ENV,
				DATABASE_ADMIN_URL: 'postgres://postgres:pw@postgres:5432/huriro',
				HURIRO_SETUP_TOKEN_FILE: shortTokenPath
			})
		).rejects.toThrow('HURIRO_SETUP_TOKEN (or HURIRO_SETUP_TOKEN_FILE) must be at least 32 characters')

		resetEnvCache()
		const badHashPath = join(tempDir, 'bad_setup_token_hash')
		await writeFile(badHashPath, 'not-a-hex-digest\n', 'utf8')
		await expect(
			loadEnv({
				...BASE_ENV,
				DATABASE_ADMIN_URL: 'postgres://postgres:pw@postgres:5432/huriro',
				HURIRO_SETUP_TOKEN_HASH_FILE: badHashPath
			})
		).rejects.toThrow('64-character sha256 hex digest')

		resetEnvCache()
		const mismatchHashPath = join(tempDir, 'mismatch_setup_token_hash')
		await writeFile(mismatchHashPath, `${'a'.repeat(64)}\n`, 'utf8')
		await expect(
			loadEnv({
				...BASE_ENV,
				DATABASE_ADMIN_URL: 'postgres://postgres:pw@postgres:5432/huriro',
				HURIRO_SETUP_TOKEN_FILE: tokenPath,
				HURIRO_SETUP_TOKEN_HASH_FILE: mismatchHashPath
			})
		).rejects.toThrow('HURIRO_SETUP_TOKEN and HURIRO_SETUP_TOKEN_HASH do not match')
	})

	it('resolves admin bootstrap token files and rejects HURIRO_ADMIN_DEV_BYPASS_MFA outside development', async () => {
		tempDir = await mkdtemp(join(tmpdir(), 'huriro-env-admin-bootstrap-'))
		const token = 'operator-admin-bootstrap-token-32-chars'
		const hash = createHash('sha256').update(token).digest('hex')
		const tokenPath = join(tempDir, 'admin_bootstrap_token')
		const hashPath = join(tempDir, 'admin_bootstrap_token_hash')
		await writeFile(tokenPath, `${token}\n`, 'utf8')
		await writeFile(hashPath, `${hash.toUpperCase()}\n`, 'utf8')

		const cfg = await loadEnv({
			...BASE_ENV,
			DATABASE_ADMIN_URL: 'postgres://postgres:pw@postgres:5432/huriro',
			HURIRO_ADMIN_BOOTSTRAP_TOKEN_FILE: tokenPath,
			HURIRO_ADMIN_BOOTSTRAP_TOKEN_HASH_FILE: hashPath
		})
		expect(cfg.adminBootstrapToken).toBe(token)
		expect(cfg.adminBootstrapTokenHash).toBe(hash)

		resetEnvCache()
		await expect(
			loadEnv({
				...BASE_ENV,
				DATABASE_ADMIN_URL: 'postgres://postgres:pw@postgres:5432/huriro',
				HURIRO_ADMIN_DEV_BYPASS_MFA: 'true'
			})
		).rejects.toThrow('HURIRO_ADMIN_DEV_BYPASS_MFA is only permitted when HURIRO_ENV=development')

		resetEnvCache()
		const devCfg = await loadEnv({
			HURIRO_ENV: 'development',
			HURIRO_URL: 'http://localhost:3000',
			DATABASE_URL: 'postgres://huriro_app:pw@localhost:5432/huriro',
			HURIRO_ADMIN_DEV_BYPASS_MFA: 'true'
		})
		expect(devCfg.HURIRO_ADMIN_DEV_BYPASS_MFA).toBe(true)
	})
})

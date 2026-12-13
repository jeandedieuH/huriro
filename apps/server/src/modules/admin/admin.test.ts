import { describe, expect, test } from 'bun:test'
import type { Sql } from '@huriro/db'
import type { PlatformAdminRole } from '@huriro/domain'
import { createApp } from '../../api/app'
import type { Auth } from '../identity'

interface StubAdminUser {
	readonly userId: string
	readonly email: string
	readonly sessionId: string
	readonly isAdmin: boolean
	readonly role: PlatformAdminRole | null
	readonly mfaEnabled: boolean
	readonly passkeyCount: number
	readonly stepUpExpiresAt: string | null
}

function createAdminTestSql(user: StubAdminUser, onAudit?: (action: string) => void): Sql {
	const txFn = async (strings: TemplateStringsArray, ...values: unknown[]): Promise<unknown[]> => {
		const q = strings.join(' ? ').replace(/\s+/g, ' ').trim()
		if (q.startsWith('SELECT set_config')) return []
		if (q.includes('is_user_banned(')) return [{ banned: false }]
		if (q.includes('FROM admin_get_self_posture(')) {
			return [
				{
					userId: user.userId,
					email: user.email,
					displayName: 'Admin Tester',
					isAdmin: user.isAdmin,
					role: user.role,
					mfaEnabled: user.mfaEnabled,
					passkeyCount: user.passkeyCount,
					bannedAt: null,
					stepUpExpiresAt: user.stepUpExpiresAt
				}
			]
		}
		if (q.includes('admin_write_audit_log(')) {
			onAudit?.(String(values[1] ?? ''))
			return [{ id: crypto.randomUUID() }]
		}
		if (q.includes('admin_upsert_instance_setting(')) {
			return [{ data: { before: false, after: true } }]
		}
		if (q.includes('admin_overview_kpis()')) {
			return [
				{
					data: {
						workspaces: {
							totalWorkspaces: 10,
							freeWorkspaces: 7,
							proWorkspaces: 2,
							enterpriseWorkspaces: 1,
							suspendedWorkspaces: 0,
							deletedWorkspaces: 0,
							newWorkspaces7d: 2
						},
						billing: {
							baseMrrCents: 2000,
							meetingsMrrCents: 500,
							aiMrrCents: 1000,
							totalMrrCents: 3500,
							pastDueWorkspaces: 0,
							manualOverrideWorkspaces: 1
						},
						users: {
							totalUsers: 25,
							signups24h: 2,
							signups7d: 6,
							mfaEnabledUsers: 12,
							bannedUsers: 0
						},
						ai30d: {
							creditsConsumed30d: 1000,
							providerCostMicros30d: 600_000
						},
						meetings: { activeCloudMeetings: 1, periodMinutesUsed: 45 },
						queues: {
							deadLetterCount: 0,
							failedWebhookCount: 0,
							pendingMomoIntents: 0,
							totalStorageBytes: 1024
						},
						series14d: []
					}
				}
			]
		}
		return []
	}
	const txObj = Object.assign(txFn, {
		json: (v: unknown) => v
	})
	return Object.assign(txObj, {
		begin: async <T>(fn: (tx: typeof txObj) => Promise<T>): Promise<T> => fn(txObj)
	}) as unknown as Sql
}

function createFakeAuth(user: StubAdminUser | null): Auth {
	return {
		options: { baseURL: 'https://app.huriro.xyz', socialProviders: {} },
		handler: async () => new Response('Not Found', { status: 404 }),
		api: {
			getSession: async () =>
				user
					? {
							user: { id: user.userId, email: user.email, name: 'Admin Tester', bannedAt: null },
							session: { id: user.sessionId }
						}
					: null
		}
	} as unknown as Auth
}

const ADMIN_ID = '01950000-0000-7000-8000-000000000001'
const TARGET_ID = '01950000-0000-7000-8000-000000000099'

describe('cloud admin backoffice gates & RBAC', () => {
	test('selfhost mode never mounts /api/v1/admin/* (returns 404)', async () => {
		const user: StubAdminUser = {
			userId: ADMIN_ID,
			email: 'ops@huriro.xyz',
			sessionId: 'sess_1',
			isAdmin: true,
			role: 'super_admin',
			mfaEnabled: true,
			passkeyCount: 0,
			stepUpExpiresAt: null
		}
		const app = createApp({
			sql: createAdminTestSql(user),
			migrationsDir: '.',
			mode: 'selfhost',
			auth: createFakeAuth(user)
		})
		const res = await app.handle(new Request('http://t/api/v1/admin/me'))
		expect(res.status).toBe(404)
	})

	test('cloud mode requires authentication (401)', async () => {
		const user: StubAdminUser = {
			userId: ADMIN_ID,
			email: 'ops@huriro.xyz',
			sessionId: 'sess_1',
			isAdmin: true,
			role: 'super_admin',
			mfaEnabled: true,
			passkeyCount: 0,
			stepUpExpiresAt: null
		}
		const app = createApp({
			sql: createAdminTestSql(user),
			migrationsDir: '.',
			mode: 'cloud',
			auth: createFakeAuth(null)
		})
		const res = await app.handle(new Request('http://t/api/v1/admin/me'))
		expect(res.status).toBe(401)
	})

	test('non-admin user is rejected with 403 admin_forbidden', async () => {
		const user: StubAdminUser = {
			userId: ADMIN_ID,
			email: 'customer@example.com',
			sessionId: 'sess_1',
			isAdmin: false,
			role: null,
			mfaEnabled: true,
			passkeyCount: 1,
			stepUpExpiresAt: null
		}
		const app = createApp({
			sql: createAdminTestSql(user),
			migrationsDir: '.',
			mode: 'cloud',
			auth: createFakeAuth(user)
		})
		const res = await app.handle(new Request('http://t/api/v1/admin/me'))
		expect(res.status).toBe(403)
		const body = (await res.json()) as { code?: string }
		expect(body.code).toBe('admin_forbidden')
	})

	test('admin without TOTP or passkey is rejected with 403 mfa_required', async () => {
		const user: StubAdminUser = {
			userId: ADMIN_ID,
			email: 'ops@huriro.xyz',
			sessionId: 'sess_1',
			isAdmin: true,
			role: 'super_admin',
			mfaEnabled: false,
			passkeyCount: 0,
			stepUpExpiresAt: null
		}
		const app = createApp({
			sql: createAdminTestSql(user),
			migrationsDir: '.',
			mode: 'cloud',
			auth: createFakeAuth(user)
		})
		const res = await app.handle(new Request('http://t/api/v1/admin/me'))
		expect(res.status).toBe(403)
		const body = (await res.json()) as { code?: string }
		expect(body.code).toBe('mfa_required')
	})

	test('auditor can read overview with computed AI margin but cannot mutate', async () => {
		const user: StubAdminUser = {
			userId: ADMIN_ID,
			email: 'audit@huriro.xyz',
			sessionId: 'sess_1',
			isAdmin: true,
			role: 'auditor',
			mfaEnabled: false,
			passkeyCount: 1,
			stepUpExpiresAt: new Date(Date.now() + 600_000).toISOString()
		}
		const app = createApp({
			sql: createAdminTestSql(user),
			migrationsDir: '.',
			mode: 'cloud',
			auth: createFakeAuth(user)
		})
		const okRes = await app.handle(new Request('http://t/api/v1/admin/overview'))
		expect(okRes.status).toBe(200)
		const overview = (await okRes.json()) as {
			ai30d: { retailValueMicros30d: number; grossMarginPct: number }
		}
		expect(overview.ai30d.retailValueMicros30d).toBe(1_000_000)
		expect(overview.ai30d.grossMarginPct).toBe(40)

		const denyRes = await app.handle(
			new Request(`http://t/api/v1/admin/users/${TARGET_ID}/ban`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ reason: 'Abuse reported by safety team' })
			})
		)
		expect(denyRes.status).toBe(403)
		expect(((await denyRes.json()) as { code?: string }).code).toBe('admin_forbidden')
	})

	test('Tier-1 action requires fresh MFA step-up (403 mfa_step_up_required) and >= 8 char reason (422)', async () => {
		const user: StubAdminUser = {
			userId: ADMIN_ID,
			email: 'ops@huriro.xyz',
			sessionId: 'sess_1',
			isAdmin: true,
			role: 'super_admin',
			mfaEnabled: true,
			passkeyCount: 0,
			stepUpExpiresAt: null
		}
		const app = createApp({
			sql: createAdminTestSql(user),
			migrationsDir: '.',
			mode: 'cloud',
			auth: createFakeAuth(user)
		})

		const shortReason = await app.handle(
			new Request(`http://t/api/v1/admin/workspaces/${TARGET_ID}/suspend`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ reason: 'short' })
			})
		)
		expect(shortReason.status).toBe(422)

		const noStepUp = await app.handle(
			new Request(`http://t/api/v1/admin/workspaces/${TARGET_ID}/suspend`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ reason: 'Phishing incident ticket #1234' })
			})
		)
		expect(noStepUp.status).toBe(403)
		expect(((await noStepUp.json()) as { code?: string }).code).toBe('mfa_step_up_required')
	})

	test('maintenance readOnly mode blocks regular mutations but allows admin settings writes', async () => {
		const audited: string[] = []
		const user: StubAdminUser = {
			userId: ADMIN_ID,
			email: 'ops@huriro.xyz',
			sessionId: 'sess_1',
			isAdmin: true,
			role: 'super_admin',
			mfaEnabled: true,
			passkeyCount: 0,
			stepUpExpiresAt: new Date(Date.now() + 600_000).toISOString()
		}
		const app = createApp({
			sql: createAdminTestSql(user, (action) => audited.push(action)),
			migrationsDir: '.',
			mode: 'cloud',
			readOnly: true,
			auth: createFakeAuth(user)
		})

		const blockedCustomerWrite = await app.handle(
			new Request('http://t/api/v1/workspaces', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ name: 'Acme', slug: 'acme' })
			})
		)
		expect(blockedCustomerWrite.status).toBe(503)
		expect(((await blockedCustomerWrite.json()) as { code?: string }).code).toBe('read_only_mode')

		const adminBypass = await app.handle(
			new Request('http://t/api/v1/admin/settings/maintenance_read_only', {
				method: 'PUT',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ value: false, reason: 'Completing database maintenance window' })
			})
		)
		expect(adminBypass.status).toBe(200)
		expect(audited).toContain('admin.setting.update')
	})
})

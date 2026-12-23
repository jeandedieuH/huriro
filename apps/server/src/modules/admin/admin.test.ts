import { describe, expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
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
		if (q.includes('admin_set_workspace_limits_exemption(')) {
			const exempt = Boolean(values[1])
			const expiresAt = values[2] ? String(values[2]) : null
			const reason = String(values[3] ?? '')
			return [
				{
					data: {
						before: {
							limitsExempt: false,
							limitsExemptAt: null,
							limitsExemptExpiresAt: null,
							limitsExemptReason: null,
							limitsExemptBy: null
						},
						after: {
							limitsExempt: exempt,
							limitsExemptAt: exempt ? new Date().toISOString() : null,
							limitsExemptExpiresAt: exempt ? expiresAt : null,
							limitsExemptReason: exempt ? reason : null,
							limitsExemptBy: exempt ? user.userId : null
						}
					}
				}
			]
		}
		if (q.includes('admin_overview_kpis()')) {
			return [
				{
					data: {
						workspaces: {
							totalWorkspaces: 10,
							freeWorkspaces: 7,
							proWorkspaces: 2,
							businessWorkspaces: 0,
							enterpriseWorkspaces: 1,
							suspendedWorkspaces: 0,
							deletedWorkspaces: 0,
							newWorkspaces7d: 2,
							limitsExemptWorkspaces: 0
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
const TEST_ROOT_SECRET = 't'.repeat(48)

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
			rootSecret: TEST_ROOT_SECRET,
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
			rootSecret: TEST_ROOT_SECRET,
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
			rootSecret: TEST_ROOT_SECRET,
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
			rootSecret: TEST_ROOT_SECRET,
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
			rootSecret: TEST_ROOT_SECRET,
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
			rootSecret: TEST_ROOT_SECRET,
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

	test('HURIRO_ADMIN_DEV_BYPASS_MFA works only in development and rejects production', async () => {
		const user: StubAdminUser = {
			userId: ADMIN_ID,
			email: 'dev-ops@huriro.xyz',
			sessionId: 'sess_1',
			isAdmin: true,
			role: 'super_admin',
			mfaEnabled: false,
			passkeyCount: 0,
			stepUpExpiresAt: null
		}

		const devApp = createApp({
			sql: createAdminTestSql(user),
			migrationsDir: '.',
			mode: 'cloud',
			rootSecret: TEST_ROOT_SECRET,
			env: 'development',
			adminDevBypassMfa: true,
			auth: createFakeAuth(user)
		})
		const devRes = await devApp.handle(new Request('http://t/api/v1/admin/me'))
		expect(devRes.status).toBe(200)
		const devBody = (await devRes.json()) as { mfaBypassedInDev?: boolean }
		expect(devBody.mfaBypassedInDev).toBe(true)

		const prodApp = createApp({
			sql: createAdminTestSql(user),
			migrationsDir: '.',
			mode: 'cloud',
			rootSecret: TEST_ROOT_SECRET,
			env: 'production',
			adminDevBypassMfa: true,
			auth: createFakeAuth(user)
		})
		const prodRes = await prodApp.handle(new Request('http://t/api/v1/admin/me'))
		expect(prodRes.status).toBe(403)
		expect(((await prodRes.json()) as { code?: string }).code).toBe('mfa_required')
	})

	test('bootstrap status/completion and invite lifecycle enforce tokens, modes, and RBAC', async () => {
		const bootstrapToken = 'bootstrap-secret-token-value-123456'
		const bootstrapHash = createHash('sha256').update(bootstrapToken).digest('hex')
		let activeAdminCount = 0
		const invites = new Map<
			string,
			{
				id: string
				email: string
				role: PlatformAdminRole
				tokenHash: string
				expiresAt: string
				acceptedAt: string | null
				revokedAt: string | null
				createdAt: string
			}
		>()
		const audited: string[] = []

		const sqlFn = async (strings: TemplateStringsArray, ...values: unknown[]): Promise<unknown[]> => {
			const q = strings.join(' ? ').replace(/\s+/g, ' ').trim()
			if (q.startsWith('SELECT set_config')) return []
			if (q.includes('is_user_banned(')) return [{ banned: false }]
			if (q.includes('FROM admin_get_self_posture(')) {
				return [
					{
						userId: ADMIN_ID,
						email: 'ops@huriro.xyz',
						displayName: 'Admin Tester',
						isAdmin: true,
						role: 'super_admin',
						mfaEnabled: true,
						passkeyCount: 0,
						bannedAt: null,
						stepUpExpiresAt: new Date(Date.now() + 600_000).toISOString()
					}
				]
			}
			if (q.includes('FROM admin_bootstrap_status()')) {
				return [
					{
						needsBootstrap: activeAdminCount === 0,
						activeAdminCount,
						hasBootstrapToken: activeAdminCount === 0
					}
				]
			}
			if (q.includes('admin_verify_bootstrap_token(')) {
				if (activeAdminCount > 0) return [{ data: { status: 'already_bootstrapped' } }]
				return [{ data: { status: values[0] === bootstrapHash ? 'valid' : 'invalid' } }]
			}
			if (q.includes('admin_complete_bootstrap(')) {
				if (activeAdminCount > 0) throw new Error('admin_already_bootstrapped')
				if (values[1] !== bootstrapHash) throw new Error('invalid_bootstrap_token')
				activeAdminCount = 1
				return [{ userId: String(values[0] ?? ADMIN_ID) }]
			}
			if (q.includes('admin_create_invite(')) {
				const id = '01950000-0000-7000-8000-000000000777'
				const rec = {
					id,
					email: String(values[0]),
					role: values[1] as PlatformAdminRole,
					tokenHash: String(values[2]),
					expiresAt: String(values[3]),
					acceptedAt: null,
					revokedAt: null,
					createdAt: new Date().toISOString()
				}
				invites.set(id, rec)
				return [
					{
						data: {
							id: rec.id,
							email: rec.email,
							role: rec.role,
							expiresAt: rec.expiresAt,
							createdAt: rec.createdAt
						}
					}
				]
			}
			if (q.includes('FROM admin_list_invites()')) {
				return [...invites.values()].map((i) => ({
					id: i.id,
					email: i.email,
					role: i.role,
					invitedBy: ADMIN_ID,
					invitedByEmail: 'ops@huriro.xyz',
					reason: 'Onboarding SRE',
					expiresAt: i.expiresAt,
					acceptedAt: i.acceptedAt,
					revokedAt: i.revokedAt,
					createdAt: i.createdAt
				}))
			}
			if (q.includes('admin_revoke_invite(')) {
				const inv = invites.get(String(values[0]))
				if (!inv || inv.acceptedAt || inv.revokedAt) return [{ data: null }]
				inv.revokedAt = new Date().toISOString()
				return [{ data: { id: inv.id, email: inv.email, role: inv.role } }]
			}
			if (q.includes('FROM admin_peek_invite(')) {
				const inv = [...invites.values()].find(
					(i) => i.tokenHash === String(values[0]) && !i.acceptedAt && !i.revokedAt
				)
				if (!inv) return []
				return [
					{
						id: inv.id,
						email: inv.email,
						role: inv.role,
						expiresAt: inv.expiresAt,
						userExists: false
					}
				]
			}
			if (q.includes('admin_accept_invite(')) {
				const inv = [...invites.values()].find(
					(i) => i.tokenHash === String(values[0]) && !i.acceptedAt && !i.revokedAt
				)
				if (!inv) return [{ data: null }]
				inv.acceptedAt = new Date().toISOString()
				const resolvedId = values[1] ? String(values[1]) : '01950000-0000-7000-8000-000000000222'
				return [{ data: { userId: resolvedId, email: inv.email, role: inv.role } }]
			}
			if (q.includes('admin_write_audit_log(')) {
				audited.push(String(values[1] ?? ''))
				return [{ id: crypto.randomUUID() }]
			}
			return []
		}
		const txObj = Object.assign(sqlFn, { json: (v: unknown) => v })
		const customSql = Object.assign(txObj, {
			begin: async <T>(fn: (tx: typeof txObj) => Promise<T>): Promise<T> => fn(txObj)
		}) as unknown as Sql

		const authStub = {
			options: { baseURL: 'https://app.huriro.xyz', socialProviders: {} },
			handler: async () => new Response('Not Found', { status: 404 }),
			api: {
				getSession: async () => ({
					user: { id: ADMIN_ID, email: 'ops@huriro.xyz', name: 'Admin Tester', bannedAt: null },
					session: { id: 'sess_1' }
				}),
				signInEmail: async () => {
					throw new Error('not registered yet')
				},
				signUpEmail: async ({ body }: { body: { email: string } }) => ({
					user: {
						id: body.email === 'first@huriro.xyz' ? ADMIN_ID : TARGET_ID,
						email: body.email
					}
				})
			}
		} as unknown as Auth

		// Selfhost returns 404 for bootstrap endpoints too.
		const selfhostApp = createApp({
			sql: customSql,
			migrationsDir: '.',
			mode: 'selfhost',
			auth: authStub
		})
		expect((await selfhostApp.handle(new Request('http://t/api/v1/admin/bootstrap/status'))).status).toBe(404)

		const app = createApp({
			sql: customSql,
			migrationsDir: '.',
			mode: 'cloud',
			rootSecret: TEST_ROOT_SECRET,
			env: 'development',
			adminOrigin: 'https://admin.huriro.xyz',
			auth: authStub
		})

		const statusRes = await app.handle(new Request('http://t/api/v1/admin/bootstrap/status'))
		expect(statusRes.status).toBe(200)
		expect(await statusRes.json()).toEqual({
			needsBootstrap: true,
			hasBootstrapToken: true,
			devBypassMfa: false
		})

		const badBootstrap = await app.handle(
			new Request('http://t/api/v1/admin/bootstrap', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					token: 'wrong-bootstrap-token-12345',
					email: 'first@huriro.xyz',
					displayName: 'First Admin',
					password: 'Password123!'
				})
			})
		)
		expect(badBootstrap.status).toBe(403)
		expect(((await badBootstrap.json()) as { code?: string }).code).toBe('invalid_bootstrap_token')

		const okBootstrap = await app.handle(
			new Request('http://t/api/v1/admin/bootstrap', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					token: bootstrapToken,
					email: 'first@huriro.xyz',
					displayName: 'First Admin',
					password: 'Password123!'
				})
			})
		)
		expect(okBootstrap.status).toBe(200)
		expect(await okBootstrap.json()).toEqual({
			userId: ADMIN_ID,
			email: 'first@huriro.xyz',
			role: 'super_admin'
		})

		const secondBootstrap = await app.handle(
			new Request('http://t/api/v1/admin/bootstrap', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					token: bootstrapToken,
					email: 'second@huriro.xyz',
					displayName: 'Second Admin',
					password: 'Password123!'
				})
			})
		)
		expect(secondBootstrap.status).toBe(409)
		expect(((await secondBootstrap.json()) as { code?: string }).code).toBe('admin_already_bootstrapped')

		// Create invite -> preview -> accept
		const createInvRes = await app.handle(
			new Request('http://t/api/v1/admin/team/invites', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					email: 'sre@huriro.xyz',
					role: 'support',
					expiresInHours: 48,
					reason: 'Onboarding new SRE staff member'
				})
			})
		)
		expect(createInvRes.status).toBe(200)
		const createdInvite = (await createInvRes.json()) as { invitePath: string; inviteUrl: string }
		expect(createdInvite.inviteUrl).toStartWith('https://admin.huriro.xyz/accept-invite?token=')
		const inviteToken = new URL(createdInvite.inviteUrl).searchParams.get('token')!
		expect(audited).toContain('admin.team.invite_created')

		const listInvRes = await app.handle(new Request('http://t/api/v1/admin/team/invites'))
		expect(listInvRes.status).toBe(200)
		expect(((await listInvRes.json()) as { data: unknown[] }).data).toHaveLength(1)

		const previewRes = await app.handle(
			new Request('http://t/api/v1/admin/invites/preview', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ token: inviteToken })
			})
		)
		expect(previewRes.status).toBe(200)
		expect(await previewRes.json()).toMatchObject({
			email: 'sre@huriro.xyz',
			role: 'support',
			userExists: false
		})

		const acceptRes = await app.handle(
			new Request('http://t/api/v1/admin/invites/accept', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					token: inviteToken,
					displayName: 'SRE Member',
					password: 'StrongPassword123!'
				})
			})
		)
		expect(acceptRes.status).toBe(200)
		expect(await acceptRes.json()).toEqual({
			userId: TARGET_ID,
			email: 'sre@huriro.xyz',
			role: 'support'
		})

		// Reusing an already accepted invite returns 404.
		const reuseRes = await app.handle(
			new Request('http://t/api/v1/admin/invites/preview', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ token: inviteToken })
			})
		)
		expect(reuseRes.status).toBe(404)

		// Existing 2FA-enabled user (signInEmail returns { twoFactorRedirect: true }) accepts invite cleanly.
		const twoFactorAuthStub = {
			options: { baseURL: 'https://app.huriro.xyz', socialProviders: {} },
			handler: async () => new Response('Not Found', { status: 404 }),
			api: {
				getSession: async () => ({
					user: { id: ADMIN_ID, email: 'ops@huriro.xyz', name: 'Admin Tester', bannedAt: null },
					session: { id: 'sess_1' }
				}),
				signInEmail: async () => ({ twoFactorRedirect: true }),
				signUpEmail: async () => {
					throw new Error('should not call signUpEmail for existing 2FA user')
				}
			}
		} as unknown as Auth
		const mfaApp = createApp({
			sql: customSql,
			migrationsDir: '.',
			mode: 'cloud',
			rootSecret: TEST_ROOT_SECRET,
			env: 'development',
			adminOrigin: 'https://admin.huriro.xyz',
			auth: twoFactorAuthStub
		})
		const mfaInvRes = await mfaApp.handle(
			new Request('http://t/api/v1/admin/team/invites', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					email: 'mfa.existing@huriro.xyz',
					role: 'billing_ops',
					reason: 'Existing 2FA user joining billing ops'
				})
			})
		)
		expect(mfaInvRes.status).toBe(200)
		const mfaInviteUrl = ((await mfaInvRes.json()) as { inviteUrl: string }).inviteUrl
		const mfaToken = new URL(mfaInviteUrl).searchParams.get('token')!
		const mfaAcceptRes = await mfaApp.handle(
			new Request('http://t/api/v1/admin/invites/accept', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					token: mfaToken,
					password: 'ExistingStrongPassword123!'
				})
			})
		)
		expect(mfaAcceptRes.status).toBe(200)
		expect(await mfaAcceptRes.json()).toEqual({
			userId: '01950000-0000-7000-8000-000000000222',
			email: 'mfa.existing@huriro.xyz',
			role: 'billing_ops'
		})
	})

	test('workspace limits-exemption is strictly super_admin only, requires Tier-1 step-up, validates expiry/reason, and logs audit', async () => {
		const audited: string[] = []
		const url = `http://t/api/v1/admin/workspaces/${TARGET_ID}/limits-exemption`

		// Non-super_admin roles are forbidden even with fresh step-up.
		for (const role of ['billing_ops', 'support', 'auditor'] as const) {
			const staff: StubAdminUser = {
				userId: ADMIN_ID,
				email: `${role}@huriro.xyz`,
				sessionId: 'sess_1',
				isAdmin: true,
				role,
				mfaEnabled: true,
				passkeyCount: 0,
				stepUpExpiresAt: new Date(Date.now() + 600_000).toISOString()
			}
			const app = createApp({
				sql: createAdminTestSql(staff),
				migrationsDir: '.',
				mode: 'cloud',
				rootSecret: TEST_ROOT_SECRET,
				env: 'production',
				adminOrigin: 'https://admin.huriro.xyz',
				auth: createFakeAuth(staff)
			})
			const res = await app.handle(
				new Request(url, {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({ exempt: true, reason: 'Enterprise pilot agreement' })
				})
			)
			expect(res.status).toBe(403)
			expect(((await res.json()) as { code?: string }).code).toBe('admin_forbidden')
		}

		// super_admin without fresh step-up receives 403 mfa_step_up_required.
		const noStepUp: StubAdminUser = {
			userId: ADMIN_ID,
			email: 'founder@huriro.xyz',
			sessionId: 'sess_1',
			isAdmin: true,
			role: 'super_admin',
			mfaEnabled: true,
			passkeyCount: 0,
			stepUpExpiresAt: null
		}
		const noStepUpApp = createApp({
			sql: createAdminTestSql(noStepUp),
			migrationsDir: '.',
			mode: 'cloud',
			rootSecret: TEST_ROOT_SECRET,
			env: 'production',
			adminOrigin: 'https://admin.huriro.xyz',
			auth: createFakeAuth(noStepUp)
		})
		const noStepRes = await noStepUpApp.handle(
			new Request(url, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ exempt: true, reason: 'Enterprise pilot agreement' })
			})
		)
		expect(noStepRes.status).toBe(403)
		expect(((await noStepRes.json()) as { code?: string }).code).toBe('mfa_step_up_required')

		// super_admin with fresh step-up: validates reason/expiry, grants permanent & timed exemptions, and revokes.
		const superAdmin: StubAdminUser = {
			...noStepUp,
			stepUpExpiresAt: new Date(Date.now() + 600_000).toISOString()
		}
		const app = createApp({
			sql: createAdminTestSql(superAdmin, (action) => audited.push(action)),
			migrationsDir: '.',
			mode: 'cloud',
			rootSecret: TEST_ROOT_SECRET,
			env: 'production',
			adminOrigin: 'https://admin.huriro.xyz',
			auth: createFakeAuth(superAdmin)
		})

		const shortReasonRes = await app.handle(
			new Request(url, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ exempt: true, reason: 'short' })
			})
		)
		expect(shortReasonRes.status).toBe(422)

		const pastExpiryRes = await app.handle(
			new Request(url, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					exempt: true,
					expiresAt: '2020-01-01T00:00:00.000Z',
					reason: 'Testing expired date validation'
				})
			})
		)
		expect(pastExpiryRes.status).toBe(422)

		const grantRes = await app.handle(
			new Request(url, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					exempt: true,
					expiresAt: null,
					reason: 'Strategic design partner permanent exemption'
				})
			})
		)
		expect(grantRes.status).toBe(200)
		expect(await grantRes.json()).toMatchObject({ workspaceId: TARGET_ID, exempt: true })
		expect(audited).toContain('admin.workspace.limits_exempt')

		const futureExpiry = new Date(Date.now() + 7 * 86_400_000).toISOString()
		const timedRes = await app.handle(
			new Request(url, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					exempt: true,
					expiresAt: futureExpiry,
					reason: '7-day migration exemption window'
				})
			})
		)
		expect(timedRes.status).toBe(200)

		const revokeRes = await app.handle(
			new Request(url, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					exempt: false,
					reason: 'Pilot period concluded cleanly'
				})
			})
		)
		expect(revokeRes.status).toBe(200)
		expect(await revokeRes.json()).toMatchObject({ workspaceId: TARGET_ID, exempt: false })
		expect(audited).toContain('admin.workspace.limits_exempt_revoke')
	})
})

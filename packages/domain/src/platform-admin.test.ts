import { describe, expect, test } from 'bun:test'
import {
	canPlatformAdmin,
	isPlatformAdminRole,
	isValidAdminReason,
	listPermissionsForRole,
	PLATFORM_ADMIN_PERMISSIONS,
	PLATFORM_ADMIN_ROLES,
	requiresStepUp
} from './platform-admin'

describe('platform-admin RBAC matrix', () => {
	test('super_admin holds every defined permission', () => {
		for (const perm of PLATFORM_ADMIN_PERMISSIONS) {
			expect(canPlatformAdmin('super_admin', perm)).toBe(true)
		}
		expect(listPermissionsForRole('super_admin').length).toBe(PLATFORM_ADMIN_PERMISSIONS.length)
	})

	test('billing_ops can reconcile, override plans, and grant credits/minutes, but not ban users or edit flags/team', () => {
		expect(canPlatformAdmin('billing_ops', 'billing.reconcile')).toBe(true)
		expect(canPlatformAdmin('billing_ops', 'billing.override')).toBe(true)
		expect(canPlatformAdmin('billing_ops', 'billing.grant_credits')).toBe(true)
		expect(canPlatformAdmin('billing_ops', 'billing.grant_minutes')).toBe(true)
		expect(canPlatformAdmin('billing_ops', 'billing.extend_grace')).toBe(true)

		expect(canPlatformAdmin('billing_ops', 'users.ban')).toBe(false)
		expect(canPlatformAdmin('billing_ops', 'workspaces.suspend')).toBe(false)
		expect(canPlatformAdmin('billing_ops', 'workspaces.exempt_limits')).toBe(false)
		expect(canPlatformAdmin('billing_ops', 'flags.write')).toBe(false)
		expect(canPlatformAdmin('billing_ops', 'team.write')).toBe(false)
		expect(canPlatformAdmin('billing_ops', 'ai.read')).toBe(true)
		expect(canPlatformAdmin('billing_ops', 'ai.write')).toBe(false)
	})

	test('support can suspend workspaces, manage user sessions/MFA/bans, and terminate calls, but not comp plans or write flags', () => {
		expect(canPlatformAdmin('support', 'workspaces.suspend')).toBe(true)
		expect(canPlatformAdmin('support', 'users.revoke_sessions')).toBe(true)
		expect(canPlatformAdmin('support', 'users.reset_mfa')).toBe(true)
		expect(canPlatformAdmin('support', 'users.ban')).toBe(true)
		expect(canPlatformAdmin('support', 'meetings.terminate')).toBe(true)
		expect(canPlatformAdmin('support', 'billing.extend_grace')).toBe(true)

		expect(canPlatformAdmin('support', 'workspaces.delete')).toBe(false)
		expect(canPlatformAdmin('support', 'workspaces.exempt_limits')).toBe(false)
		expect(canPlatformAdmin('support', 'billing.override')).toBe(false)
		expect(canPlatformAdmin('support', 'billing.grant_credits')).toBe(false)
		expect(canPlatformAdmin('support', 'flags.write')).toBe(false)
		expect(canPlatformAdmin('support', 'ai.write')).toBe(false)
		expect(canPlatformAdmin('support', 'ai.read')).toBe(true)
		expect(canPlatformAdmin('support', 'settings.write')).toBe(false)
		expect(canPlatformAdmin('support', 'team.write')).toBe(false)
	})

	test('auditor is strictly read-only plus audit export', () => {
		expect(canPlatformAdmin('auditor', 'overview.read')).toBe(true)
		expect(canPlatformAdmin('auditor', 'audit.read')).toBe(true)
		expect(canPlatformAdmin('auditor', 'audit.export')).toBe(true)
		expect(canPlatformAdmin('auditor', 'team.read')).toBe(true)
		expect(canPlatformAdmin('auditor', 'ai.read')).toBe(true)

		for (const writePerm of [
			'workspaces.suspend',
			'workspaces.delete',
			'workspaces.exempt_limits',
			'billing.reconcile',
			'billing.override',
			'users.ban',
			'users.reset_mfa',
			'flags.write',
			'ai.write',
			'settings.write',
			'ops.replay_dead_letters',
			'team.write'
		] as const) {
			expect(canPlatformAdmin('auditor', writePerm)).toBe(false)
		}
	})

	test('Tier-1 actions require step-up and valid reason length >= 8', () => {
		expect(requiresStepUp('workspaces.suspend')).toBe(true)
		expect(requiresStepUp('workspaces.exempt_limits')).toBe(true)
		expect(requiresStepUp('users.ban')).toBe(true)
		expect(requiresStepUp('billing.override')).toBe(true)
		expect(requiresStepUp('settings.write')).toBe(true)
		expect(requiresStepUp('ai.write')).toBe(true)
		expect(requiresStepUp('team.write')).toBe(true)
		expect(requiresStepUp('overview.read')).toBe(false)
		expect(requiresStepUp('users.revoke_sessions')).toBe(false)

		expect(isValidAdminReason('too short')).toBe(true)
		expect(isValidAdminReason('   abc  ')).toBe(false)
		expect(isValidAdminReason('12345678')).toBe(true)
		expect(isPlatformAdminRole('super_admin')).toBe(true)
		expect(isPlatformAdminRole('unknown')).toBe(false)
		expect(PLATFORM_ADMIN_ROLES).toHaveLength(4)
	})
})

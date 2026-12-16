/**
 * Pure Cloud Platform Admin RBAC & Tier-1 step-up policy (ADR-0041).
 * Zero I/O, clock, randomness, or database dependencies.
 */

export const PLATFORM_ADMIN_ROLES = ['super_admin', 'billing_ops', 'support', 'auditor'] as const
export type PlatformAdminRole = (typeof PLATFORM_ADMIN_ROLES)[number]

export const PLATFORM_ADMIN_PERMISSIONS = [
	'overview.read',
	'workspaces.read',
	'workspaces.suspend',
	'workspaces.delete',
	'workspaces.exempt_limits',
	'billing.read',
	'billing.reconcile',
	'billing.override',
	'billing.grant_credits',
	'billing.grant_minutes',
	'billing.extend_grace',
	'users.read',
	'users.revoke_sessions',
	'users.reset_password',
	'users.reset_mfa',
	'users.ban',
	'meetings.read',
	'meetings.terminate',
	'flags.read',
	'flags.write',
	'ai.read',
	'ai.write',
	'settings.read',
	'settings.write',
	'ops.read',
	'ops.replay_dead_letters',
	'audit.read',
	'audit.export',
	'team.read',
	'team.write'
] as const

export type PlatformAdminPermission = (typeof PLATFORM_ADMIN_PERMISSIONS)[number]

export const TIER1_ADMIN_PERMISSIONS: ReadonlySet<PlatformAdminPermission> = new Set([
	'workspaces.suspend',
	'workspaces.delete',
	'workspaces.exempt_limits',
	'billing.override',
	'billing.grant_credits',
	'billing.grant_minutes',
	'users.reset_mfa',
	'users.ban',
	'ai.write',
	'settings.write',
	'team.write'
])

const ALL_PERMS = new Set<PlatformAdminPermission>(PLATFORM_ADMIN_PERMISSIONS)

const ROLE_PERMISSION_MAP: Record<PlatformAdminRole, ReadonlySet<PlatformAdminPermission>> = {
	super_admin: ALL_PERMS,
	billing_ops: new Set([
		'overview.read',
		'workspaces.read',
		'users.read',
		'billing.read',
		'billing.reconcile',
		'billing.override',
		'billing.grant_credits',
		'billing.grant_minutes',
		'billing.extend_grace',
		'meetings.read',
		'flags.read',
		'ai.read',
		'settings.read',
		'ops.read',
		'audit.read'
	]),
	support: new Set([
		'overview.read',
		'workspaces.read',
		'workspaces.suspend',
		'users.read',
		'users.revoke_sessions',
		'users.reset_password',
		'users.reset_mfa',
		'users.ban',
		'billing.read',
		'billing.extend_grace',
		'meetings.read',
		'meetings.terminate',
		'flags.read',
		'ai.read',
		'settings.read',
		'ops.read',
		'audit.read'
	]),
	auditor: new Set([
		'overview.read',
		'workspaces.read',
		'users.read',
		'billing.read',
		'meetings.read',
		'flags.read',
		'ai.read',
		'settings.read',
		'ops.read',
		'audit.read',
		'audit.export',
		'team.read'
	])
}

export const MIN_ADMIN_REASON_LENGTH = 8
export const STEP_UP_TTL_SECONDS = 15 * 60

export function isPlatformAdminRole(value: unknown): value is PlatformAdminRole {
	return typeof value === 'string' && (PLATFORM_ADMIN_ROLES as readonly string[]).includes(value)
}

export function canPlatformAdmin(
	role: PlatformAdminRole | null | undefined,
	permission: PlatformAdminPermission
): boolean {
	if (!role) return false
	return ROLE_PERMISSION_MAP[role]?.has(permission) ?? false
}

export function listPermissionsForRole(role: PlatformAdminRole): readonly PlatformAdminPermission[] {
	return [...ROLE_PERMISSION_MAP[role]]
}

export function requiresStepUp(permission: PlatformAdminPermission): boolean {
	return TIER1_ADMIN_PERMISSIONS.has(permission)
}

export function isValidAdminReason(reason: unknown): reason is string {
	return typeof reason === 'string' && reason.trim().length >= MIN_ADMIN_REASON_LENGTH
}

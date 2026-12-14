import type { Queryable } from '@huriro/db'
import {
	type BillingPlanKind,
	type BillingStatusKind,
	type DeploymentMode,
	type EntitlementCheckResult,
	resolveWorkspaceEntitlements,
	SELFHOST_ENTITLEMENTS,
	type WorkspaceEntitlements
} from '@huriro/domain'
import { HttpError } from './error'

interface SubscriptionEntitlementRow {
	readonly plan: BillingPlanKind
	readonly status: BillingStatusKind
	readonly provider: string
	readonly gracePeriodEndsAt: string | null
	readonly manualOverrideExpiresAt: string | null
	readonly manualSeatLimitOverride: number | null
	readonly manualStorageLimitBytesOverride: number | null
}

/**
 * Returns true when a workspace has an active (non-expired) super-admin limit exemption.
 */
export async function isWorkspaceLimitsExempt(tx: Queryable, workspaceId: string): Promise<boolean> {
	const [row] = await tx<{ exempt: boolean }[]>`
		SELECT (
			limits_exempt = true
			AND (limits_exempt_expires_at IS NULL OR limits_exempt_expires_at > now())
		) AS exempt
		FROM workspaces
		WHERE id = ${workspaceId}
		LIMIT 1
	`
	return Boolean(row?.exempt)
}

/**
 * Resolves effective workspace entitlements from `mode` and `billing_subscriptions`.
 * Always returns uncapped entitlements in `selfhost` mode or when a workspace has an active limit exemption.
 */
export async function getWorkspaceEntitlements(
	tx: Queryable,
	workspaceId: string,
	mode: DeploymentMode = 'selfhost'
): Promise<WorkspaceEntitlements> {
	if (mode !== 'cloud') {
		return SELFHOST_ENTITLEMENTS
	}

	if (await isWorkspaceLimitsExempt(tx, workspaceId)) {
		return resolveWorkspaceEntitlements({
			mode: 'cloud',
			plan: 'enterprise',
			status: 'active',
			limitsExempt: true
		})
	}

	const [row] = await tx<SubscriptionEntitlementRow[]>`
		SELECT
			plan,
			status,
			provider,
			grace_period_ends_at::text AS "gracePeriodEndsAt",
			manual_override_expires_at::text AS "manualOverrideExpiresAt",
			manual_seat_limit_override AS "manualSeatLimitOverride",
			manual_storage_limit_bytes_override::double precision AS "manualStorageLimitBytesOverride"
		FROM billing_subscriptions
		WHERE workspace_id = ${workspaceId}
	`
	if (!row) {
		return resolveWorkspaceEntitlements({
			mode: 'cloud',
			plan: 'free',
			status: 'active',
			gracePeriodActive: false
		})
	}

	const manualExpiresMs = row.manualOverrideExpiresAt ? Date.parse(row.manualOverrideExpiresAt) : Number.NaN
	const manualExpired =
		row.provider === 'manual' && Number.isFinite(manualExpiresMs) && manualExpiresMs <= Date.now()
	const effectivePlan: BillingPlanKind = manualExpired ? 'free' : row.plan
	const effectiveStatus: BillingStatusKind = manualExpired ? 'canceled' : row.status

	const graceEndsMs = row.gracePeriodEndsAt ? Date.parse(row.gracePeriodEndsAt) : Number.NaN
	const gracePeriodActive = Number.isFinite(graceEndsMs) && graceEndsMs > Date.now()
	return resolveWorkspaceEntitlements({
		mode: 'cloud',
		plan: effectivePlan,
		status: effectiveStatus,
		gracePeriodActive,
		manualSeatLimitOverride: manualExpired ? null : row.manualSeatLimitOverride,
		manualStorageLimitBytesOverride: manualExpired ? null : row.manualStorageLimitBytesOverride
	})
}

/** Throws a structured 402 RFC 9457 problem+json error if an entitlement check fails. */
export function assertEntitlement(result: EntitlementCheckResult): void {
	if (result.allowed) return
	throw new HttpError(
		402,
		result.code,
		result.reason,
		'Upgrade your workspace plan in Web Billing to unlock higher limits.',
		{
			limit: result.limit,
			...(result.current !== undefined ? { current: result.current } : {}),
			upgradeUrl: '/settings?section=billing'
		}
	)
}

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
	readonly gracePeriodEndsAt: string | null
}

/**
 * Resolves effective workspace entitlements from `mode` and `billing_subscriptions`.
 * Always returns uncapped entitlements in `selfhost` mode.
 */
export async function getWorkspaceEntitlements(
	tx: Queryable,
	workspaceId: string,
	mode: DeploymentMode = 'selfhost'
): Promise<WorkspaceEntitlements> {
	if (mode !== 'cloud') {
		return SELFHOST_ENTITLEMENTS
	}

	const [row] = await tx<SubscriptionEntitlementRow[]>`
		SELECT
			plan,
			status,
			grace_period_ends_at::text AS "gracePeriodEndsAt"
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

	const graceEndsMs = row.gracePeriodEndsAt ? Date.parse(row.gracePeriodEndsAt) : Number.NaN
	const gracePeriodActive = Number.isFinite(graceEndsMs) && graceEndsMs > Date.now()
	return resolveWorkspaceEntitlements({
		mode: 'cloud',
		plan: row.plan,
		status: row.status,
		gracePeriodActive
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

/**
 * Pure Cloud vs. Self-Hosted workspace entitlements & Free-tier limits (§2.5).
 * No I/O, clock, randomness, or database dependencies.
 */

export type DeploymentMode = 'selfhost' | 'cloud'
export type BillingPlanKind = 'free' | 'pro' | 'business' | 'enterprise'
export type BillingStatusKind = 'active' | 'trialing' | 'past_due' | 'canceled' | 'incomplete'

export interface WorkspaceEntitlements {
	readonly mode: DeploymentMode
	readonly effectivePlan: BillingPlanKind | 'selfhost'
	readonly limitsExempt: boolean
	readonly isSoftFrozen: boolean
	readonly inGracePeriod: boolean
	readonly seatLimit: number | null
	readonly storageLimitBytes: number | null
	readonly maxFileBytes: number
	readonly mailInboxesLimit: number | null
	readonly mailAccountsLimit: number | null
	readonly mailSlasAndMacros: boolean
	readonly automationRulesLimit: number | null
	readonly automationRunsPerMonth: number | null
	readonly webhooksLimit: number | null
	readonly apiKeysLimit: number | null
	readonly agentPrincipalsLimit: number | null
	readonly docHistoryDays: number | null
	readonly auditLogDays: number | null
	readonly auditExport: boolean
	readonly ssoScim: boolean
	readonly customRoles: boolean
	readonly legalHolds: boolean
	readonly passwordPublicShares: boolean
}

export interface EntitlementResolutionInput {
	readonly mode: DeploymentMode
	readonly plan: BillingPlanKind
	readonly status: BillingStatusKind
	readonly limitsExempt?: boolean | undefined
	readonly gracePeriodActive?: boolean
	readonly manualSeatLimitOverride?: number | null | undefined
	readonly manualStorageLimitBytesOverride?: number | null | undefined
}

export type EntitlementDenialCode =
	| 'seat_limit_exceeded'
	| 'storage_limit_exceeded'
	| 'file_size_limit_exceeded'
	| 'mail_inbox_limit_exceeded'
	| 'mail_account_limit_exceeded'
	| 'automation_rule_limit_exceeded'
	| 'automation_run_limit_exceeded'
	| 'webhook_limit_exceeded'
	| 'api_key_limit_exceeded'
	| 'agent_limit_exceeded'
	| 'plan_upgrade_required'

export type EntitlementCheckResult =
	| { readonly allowed: true }
	| {
			readonly allowed: false
			readonly code: EntitlementDenialCode
			readonly reason: string
			readonly limit: number | boolean
			readonly current?: number
	  }

export const CLOUD_FREE_LIMITS: WorkspaceEntitlements = {
	mode: 'cloud',
	effectivePlan: 'free',
	limitsExempt: false,
	isSoftFrozen: false,
	inGracePeriod: false,
	seatLimit: 5,
	storageLimitBytes: 1_073_741_824, // 1 GiB
	maxFileBytes: 10_485_760, // 10 MiB
	mailInboxesLimit: 1,
	mailAccountsLimit: 1,
	mailSlasAndMacros: false,
	automationRulesLimit: 3,
	automationRunsPerMonth: 250,
	webhooksLimit: 2,
	apiKeysLimit: 2,
	agentPrincipalsLimit: 1,
	docHistoryDays: 14,
	auditLogDays: 7,
	auditExport: false,
	ssoScim: false,
	customRoles: false,
	legalHolds: false,
	passwordPublicShares: false
}

export const CLOUD_PRO_LIMITS: WorkspaceEntitlements = {
	mode: 'cloud',
	effectivePlan: 'pro',
	limitsExempt: false,
	isSoftFrozen: false,
	inGracePeriod: false,
	seatLimit: 25,
	storageLimitBytes: 107_374_182_400, // 100 GiB
	maxFileBytes: 26_214_400, // 25 MiB
	mailInboxesLimit: null,
	mailAccountsLimit: null,
	mailSlasAndMacros: true,
	automationRulesLimit: null,
	automationRunsPerMonth: 10_000,
	webhooksLimit: 25,
	apiKeysLimit: null,
	agentPrincipalsLimit: null,
	docHistoryDays: null,
	auditLogDays: 365,
	auditExport: true,
	ssoScim: true,
	customRoles: true,
	legalHolds: true,
	passwordPublicShares: true
}

export const CLOUD_BUSINESS_LIMITS: WorkspaceEntitlements = {
	mode: 'cloud',
	effectivePlan: 'business',
	limitsExempt: false,
	isSoftFrozen: false,
	inGracePeriod: false,
	seatLimit: null,
	storageLimitBytes: 536_870_912_000, // 500 GiB
	maxFileBytes: 26_214_400, // 25 MiB
	mailInboxesLimit: null,
	mailAccountsLimit: null,
	mailSlasAndMacros: true,
	automationRulesLimit: null,
	automationRunsPerMonth: 50_000,
	webhooksLimit: 100,
	apiKeysLimit: null,
	agentPrincipalsLimit: null,
	docHistoryDays: null,
	auditLogDays: null,
	auditExport: true,
	ssoScim: true,
	customRoles: true,
	legalHolds: true,
	passwordPublicShares: true
}

export const CLOUD_ENTERPRISE_LIMITS: WorkspaceEntitlements = {
	mode: 'cloud',
	effectivePlan: 'enterprise',
	limitsExempt: false,
	isSoftFrozen: false,
	inGracePeriod: false,
	seatLimit: null,
	storageLimitBytes: 10_995_116_277_760, // 10 TiB
	maxFileBytes: 26_214_400, // 25 MiB
	mailInboxesLimit: null,
	mailAccountsLimit: null,
	mailSlasAndMacros: true,
	automationRulesLimit: null,
	automationRunsPerMonth: null,
	webhooksLimit: null,
	apiKeysLimit: null,
	agentPrincipalsLimit: null,
	docHistoryDays: null,
	auditLogDays: null,
	auditExport: true,
	ssoScim: true,
	customRoles: true,
	legalHolds: true,
	passwordPublicShares: true
}

export const CLOUD_EXEMPT_ENTITLEMENTS: WorkspaceEntitlements = {
	mode: 'cloud',
	effectivePlan: 'enterprise',
	limitsExempt: true,
	isSoftFrozen: false,
	inGracePeriod: false,
	seatLimit: null,
	storageLimitBytes: null,
	maxFileBytes: 26_214_400, // 25 MiB transport ceiling stays enforced
	mailInboxesLimit: null,
	mailAccountsLimit: null,
	mailSlasAndMacros: true,
	automationRulesLimit: null,
	automationRunsPerMonth: null,
	webhooksLimit: null,
	apiKeysLimit: null,
	agentPrincipalsLimit: null,
	docHistoryDays: null,
	auditLogDays: null,
	auditExport: true,
	ssoScim: true,
	customRoles: true,
	legalHolds: true,
	passwordPublicShares: true
}

export const SELFHOST_ENTITLEMENTS: WorkspaceEntitlements = {
	mode: 'selfhost',
	effectivePlan: 'selfhost',
	limitsExempt: false,
	isSoftFrozen: false,
	inGracePeriod: false,
	seatLimit: null,
	storageLimitBytes: null,
	maxFileBytes: 26_214_400,
	mailInboxesLimit: null,
	mailAccountsLimit: null,
	mailSlasAndMacros: true,
	automationRulesLimit: null,
	automationRunsPerMonth: null,
	webhooksLimit: null,
	apiKeysLimit: null,
	agentPrincipalsLimit: null,
	docHistoryDays: null,
	auditLogDays: null,
	auditExport: true,
	ssoScim: true,
	customRoles: true,
	legalHolds: true,
	passwordPublicShares: true
}

/** Resolves effective workspace entitlements from deployment mode, plan, and billing status. */
export function resolveWorkspaceEntitlements(input: EntitlementResolutionInput): WorkspaceEntitlements {
	if (input.mode === 'selfhost') {
		return SELFHOST_ENTITLEMENTS
	}
	if (input.limitsExempt) {
		return CLOUD_EXEMPT_ENTITLEMENTS
	}

	const inGrace = input.status === 'past_due' && Boolean(input.gracePeriodActive)
	const paidActive =
		(input.plan === 'pro' || input.plan === 'business' || input.plan === 'enterprise') &&
		(input.status === 'active' || input.status === 'trialing' || inGrace)

	if (!paidActive) {
		return {
			...CLOUD_FREE_LIMITS,
			isSoftFrozen: input.plan !== 'free' || input.status === 'past_due' || input.status === 'canceled',
			inGracePeriod: false
		}
	}

	const base =
		input.plan === 'enterprise'
			? CLOUD_ENTERPRISE_LIMITS
			: input.plan === 'business'
				? CLOUD_BUSINESS_LIMITS
				: CLOUD_PRO_LIMITS
	return {
		...base,
		seatLimit:
			input.manualSeatLimitOverride !== null && input.manualSeatLimitOverride !== undefined
				? input.manualSeatLimitOverride
				: base.seatLimit,
		storageLimitBytes:
			input.manualStorageLimitBytesOverride !== null && input.manualStorageLimitBytesOverride !== undefined
				? input.manualStorageLimitBytesOverride
				: base.storageLimitBytes,
		inGracePeriod: inGrace
	}
}

/** Checks whether adding `additionalSeats` stays within the workspace seat limit. */
export function checkSeatLimit(
	entitlements: WorkspaceEntitlements,
	occupiedSeats: number,
	additionalSeats = 1
): EntitlementCheckResult {
	if (entitlements.seatLimit === null) return { allowed: true }
	if (occupiedSeats + additionalSeats <= entitlements.seatLimit) {
		return { allowed: true }
	}
	const reason =
		entitlements.effectivePlan === 'free'
			? `Workspace seat limit (${entitlements.seatLimit}) reached. Upgrade to Pro ($15/mo for 25 seats) or Business ($50/mo for unlimited seats).`
			: entitlements.effectivePlan === 'pro'
				? `Workspace seat limit (${entitlements.seatLimit}) reached. Upgrade to Business ($50/mo) for unlimited seats.`
				: `Workspace seat limit (${entitlements.seatLimit}) reached. Upgrade your plan for more seats.`
	return {
		allowed: false,
		code: 'seat_limit_exceeded',
		reason,
		limit: entitlements.seatLimit,
		current: occupiedSeats
	}
}

/** Checks both per-file size limit and total workspace storage capacity. */
export function checkStorageAndFileLimit(
	entitlements: WorkspaceEntitlements,
	currentStorageBytes: number,
	incomingFileBytes: number
): EntitlementCheckResult {
	if (incomingFileBytes > entitlements.maxFileBytes) {
		const maxMb = Math.round(entitlements.maxFileBytes / (1024 * 1024))
		return {
			allowed: false,
			code: 'file_size_limit_exceeded',
			reason: `File exceeds the ${maxMb} MB maximum file size for your current plan.`,
			limit: entitlements.maxFileBytes,
			current: incomingFileBytes
		}
	}
	if (
		entitlements.storageLimitBytes !== null &&
		currentStorageBytes + incomingFileBytes > entitlements.storageLimitBytes
	) {
		const limitGb = (entitlements.storageLimitBytes / 1_073_741_824).toFixed(0)
		return {
			allowed: false,
			code: 'storage_limit_exceeded',
			reason: `Workspace storage limit (${limitGb} GB) reached. Upgrade to Pro (100 GB) or Business (500 GB) for more storage.`,
			limit: entitlements.storageLimitBytes,
			current: currentStorageBytes
		}
	}
	return { allowed: true }
}

/** Generic numeric cap check (mail inboxes, automations, webhooks, API keys, agents). */
export function checkNumericLimit(
	limit: number | null,
	currentCount: number,
	code: Exclude<
		EntitlementDenialCode,
		'seat_limit_exceeded' | 'storage_limit_exceeded' | 'file_size_limit_exceeded' | 'plan_upgrade_required'
	>,
	label: string,
	additional = 1
): EntitlementCheckResult {
	if (limit === null) return { allowed: true }
	if (currentCount + additional <= limit) return { allowed: true }
	return {
		allowed: false,
		code,
		reason: `${label} limit (${limit}) reached on your current plan. Upgrade to Pro or Business to unlock higher limits.`,
		limit,
		current: currentCount
	}
}

/** Checks whether a boolean gated feature is enabled under current entitlements. */
export function checkFeatureEnabled(enabled: boolean, featureName: string): EntitlementCheckResult {
	if (enabled) return { allowed: true }
	return {
		allowed: false,
		code: 'plan_upgrade_required',
		reason: `${featureName} requires an active Huriro Cloud Pro, Business, or Enterprise plan.`,
		limit: false
	}
}

import { describe, expect, test } from 'bun:test'
import {
	checkFeatureEnabled,
	checkNumericLimit,
	checkSeatLimit,
	checkStorageAndFileLimit,
	resolveWorkspaceEntitlements
} from './entitlements'

describe('workspace entitlements', () => {
	test('selfhost is always uncapped regardless of plan/status', () => {
		const ent = resolveWorkspaceEntitlements({ mode: 'selfhost', plan: 'free', status: 'canceled' })
		expect(ent.effectivePlan).toBe('selfhost')
		expect(ent.seatLimit).toBeNull()
		expect(ent.storageLimitBytes).toBeNull()
		expect(ent.ssoScim).toBe(true)
		expect(checkSeatLimit(ent, 9999).allowed).toBe(true)
		expect(checkStorageAndFileLimit(ent, 999_999_999_999, 25_000_000).allowed).toBe(true)
	})

	test('cloud free enforces 3 seats (incl. owner), 1 GB storage, 10 MB file, and feature caps', () => {
		const ent = resolveWorkspaceEntitlements({ mode: 'cloud', plan: 'free', status: 'active' })
		expect(ent.seatLimit).toBe(3)
		expect(ent.storageLimitBytes).toBe(1_073_741_824)
		expect(ent.maxFileBytes).toBe(10_485_760)
		expect(ent.ssoScim).toBe(false)
		expect(ent.customRoles).toBe(false)
		expect(ent.legalHolds).toBe(false)
		expect(ent.passwordPublicShares).toBe(false)

		expect(checkSeatLimit(ent, 2, 1).allowed).toBe(true)
		expect(checkSeatLimit(ent, 3, 1)).toMatchObject({ allowed: false, code: 'seat_limit_exceeded' })
		expect(checkSeatLimit(ent, 3, 1)).toMatchObject({
			reason: expect.stringContaining('$15/mo')
		})

		expect(checkStorageAndFileLimit(ent, 0, 11_000_000)).toMatchObject({
			allowed: false,
			code: 'file_size_limit_exceeded'
		})
		expect(checkStorageAndFileLimit(ent, 1_073_000_000, 1_000_000)).toMatchObject({
			allowed: false,
			code: 'storage_limit_exceeded'
		})
		expect(
			checkNumericLimit(ent.automationRulesLimit, 3, 'automation_rule_limit_exceeded', 'Automation rules')
		).toMatchObject({
			allowed: false,
			code: 'automation_rule_limit_exceeded'
		})
		expect(checkFeatureEnabled(ent.ssoScim, 'Enterprise SSO & SCIM')).toMatchObject({
			allowed: false,
			code: 'plan_upgrade_required'
		})
	})

	test('cloud pro grace period preserves entitlements, expired past_due triggers soft freeze', () => {
		const grace = resolveWorkspaceEntitlements({
			mode: 'cloud',
			plan: 'pro',
			status: 'past_due',
			gracePeriodActive: true
		})
		expect(grace.effectivePlan).toBe('pro')
		expect(grace.inGracePeriod).toBe(true)
		expect(grace.isSoftFrozen).toBe(false)
		expect(grace.seatLimit).toBe(25)
		expect(checkSeatLimit(grace, 25, 1)).toMatchObject({
			allowed: false,
			code: 'seat_limit_exceeded',
			reason: expect.stringContaining('Business ($50/mo)')
		})

		const frozen = resolveWorkspaceEntitlements({
			mode: 'cloud',
			plan: 'pro',
			status: 'past_due',
			gracePeriodActive: false
		})
		expect(frozen.effectivePlan).toBe('free')
		expect(frozen.isSoftFrozen).toBe(true)
		expect(frozen.seatLimit).toBe(3)
	})

	test('cloud business and enterprise provide unlimited seats and scaled quotas', () => {
		const business = resolveWorkspaceEntitlements({
			mode: 'cloud',
			plan: 'business',
			status: 'active'
		})
		expect(business.effectivePlan).toBe('business')
		expect(business.seatLimit).toBeNull()
		expect(business.storageLimitBytes).toBe(536_870_912_000)
		expect(business.automationRunsPerMonth).toBe(50_000)
		expect(business.webhooksLimit).toBe(100)
		expect(business.auditLogDays).toBeNull()
		expect(business.ssoScim).toBe(true)
		expect(checkSeatLimit(business, 10_000, 1).allowed).toBe(true)

		const enterprise = resolveWorkspaceEntitlements({
			mode: 'cloud',
			plan: 'enterprise',
			status: 'active'
		})
		expect(enterprise.effectivePlan).toBe('enterprise')
		expect(enterprise.seatLimit).toBeNull()
		expect(enterprise.storageLimitBytes).toBe(10_995_116_277_760)
		expect(checkSeatLimit(enterprise, 100_000, 1).allowed).toBe(true)
	})

	test('manual seat and storage overrides apply on active paid plans', () => {
		const comp = resolveWorkspaceEntitlements({
			mode: 'cloud',
			plan: 'pro',
			status: 'active',
			manualSeatLimitOverride: 250,
			manualStorageLimitBytesOverride: 500_000_000_000
		})
		expect(comp.seatLimit).toBe(250)
		expect(comp.storageLimitBytes).toBe(500_000_000_000)
	})

	test('cloud limitsExempt unlocks all commercial caps and features while preserving 25 MiB file ceiling', () => {
		const exempt = resolveWorkspaceEntitlements({
			mode: 'cloud',
			plan: 'free',
			status: 'canceled',
			limitsExempt: true
		})
		expect(exempt.limitsExempt).toBe(true)
		expect(exempt.effectivePlan).toBe('enterprise')
		expect(exempt.isSoftFrozen).toBe(false)
		expect(exempt.seatLimit).toBeNull()
		expect(exempt.storageLimitBytes).toBeNull()
		expect(exempt.maxFileBytes).toBe(26_214_400)
		expect(exempt.mailInboxesLimit).toBeNull()
		expect(exempt.automationRulesLimit).toBeNull()
		expect(exempt.automationRunsPerMonth).toBeNull()
		expect(exempt.webhooksLimit).toBeNull()
		expect(exempt.apiKeysLimit).toBeNull()
		expect(exempt.agentPrincipalsLimit).toBeNull()
		expect(exempt.ssoScim).toBe(true)
		expect(exempt.legalHolds).toBe(true)
		expect(checkSeatLimit(exempt, 50_000, 1).allowed).toBe(true)
		expect(checkStorageAndFileLimit(exempt, 100_000_000_000_000, 20_000_000).allowed).toBe(true)
		expect(checkStorageAndFileLimit(exempt, 0, 30_000_000)).toMatchObject({
			allowed: false,
			code: 'file_size_limit_exceeded'
		})
	})
})

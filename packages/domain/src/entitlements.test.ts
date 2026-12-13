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

	test('cloud free enforces 5 seats, 1 GB storage, 10 MB file, and feature caps', () => {
		const ent = resolveWorkspaceEntitlements({ mode: 'cloud', plan: 'free', status: 'active' })
		expect(ent.seatLimit).toBe(5)
		expect(ent.storageLimitBytes).toBe(1_073_741_824)
		expect(ent.maxFileBytes).toBe(10_485_760)
		expect(ent.ssoScim).toBe(false)
		expect(ent.customRoles).toBe(false)
		expect(ent.legalHolds).toBe(false)
		expect(ent.passwordPublicShares).toBe(false)

		expect(checkSeatLimit(ent, 4, 1).allowed).toBe(true)
		expect(checkSeatLimit(ent, 5, 1)).toMatchObject({ allowed: false, code: 'seat_limit_exceeded' })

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
		expect(grace.seatLimit).toBe(100)

		const frozen = resolveWorkspaceEntitlements({
			mode: 'cloud',
			plan: 'pro',
			status: 'past_due',
			gracePeriodActive: false
		})
		expect(frozen.effectivePlan).toBe('free')
		expect(frozen.isSoftFrozen).toBe(true)
		expect(frozen.seatLimit).toBe(5)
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
})

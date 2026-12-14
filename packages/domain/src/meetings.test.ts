import { describe, expect, test } from 'bun:test'
import { resolveEffectiveAvailability } from './availability'
import {
	canTransitionGuestRequest,
	computeSafeMaxDurationSeconds,
	evaluateMeetingQuota,
	findActiveCalendarBusyBlock,
	resolveMediaTierEntitlement
} from './meetings'

describe('evaluateMeetingQuota', () => {
	test('selfhost relies on BYOK configuration only', () => {
		expect(
			evaluateMeetingQuota({
				mode: 'selfhost',
				byokConfigured: false,
				workspacePlan: 'free',
				workspacePlanStatus: 'active',
				addonTier: 'none',
				addonStatus: 'inactive',
				monthlyIncludedMinutes: 0,
				periodMinutesUsed: 0,
				topupMinutesBalance: 0,
				requestedTier: 'video'
			})
		).toMatchObject({ allowed: false, reason: 'byok_unconfigured' })

		expect(
			evaluateMeetingQuota({
				mode: 'selfhost',
				byokConfigured: true,
				workspacePlan: 'free',
				workspacePlanStatus: 'active',
				addonTier: 'none',
				addonStatus: 'inactive',
				monthlyIncludedMinutes: 0,
				periodMinutesUsed: 0,
				topupMinutesBalance: 0,
				requestedTier: 'video'
			})
		).toMatchObject({ allowed: true, reason: 'ok', effectiveTierLimit: 'byok' })
	})

	test('cloud allows free workspaces with active addon and blocks missing/lower add-on tiers', () => {
		expect(
			evaluateMeetingQuota({
				mode: 'cloud',
				byokConfigured: false,
				workspacePlan: 'free',
				workspacePlanStatus: 'active',
				addonTier: 'video',
				addonStatus: 'active',
				monthlyIncludedMinutes: 1000,
				periodMinutesUsed: 0,
				topupMinutesBalance: 0,
				requestedTier: 'voice'
			})
		).toMatchObject({ allowed: true, reason: 'ok', remainingMinutes: 1000 })

		expect(
			evaluateMeetingQuota({
				mode: 'cloud',
				byokConfigured: false,
				workspacePlan: 'free',
				workspacePlanStatus: 'active',
				addonTier: 'none',
				addonStatus: 'inactive',
				monthlyIncludedMinutes: 0,
				periodMinutesUsed: 0,
				topupMinutesBalance: 0,
				requestedTier: 'voice'
			})
		).toMatchObject({ allowed: false, reason: 'addon_required' })

		expect(
			evaluateMeetingQuota({
				mode: 'cloud',
				byokConfigured: false,
				workspacePlan: 'pro',
				workspacePlanStatus: 'active',
				addonTier: 'voice',
				addonStatus: 'active',
				monthlyIncludedMinutes: 2500,
				periodMinutesUsed: 100,
				topupMinutesBalance: 0,
				requestedTier: 'video'
			})
		).toMatchObject({ allowed: false, reason: 'video_addon_required' })

		expect(computeSafeMaxDurationSeconds(100, 4)).toBe(1500)
		expect(computeSafeMaxDurationSeconds(2, 5)).toBe(300)
	})

	test('cloud computes 80% warning and 100% hard cap including top-up balance', () => {
		const warned = evaluateMeetingQuota({
			mode: 'cloud',
			byokConfigured: false,
			workspacePlan: 'pro',
			workspacePlanStatus: 'active',
			addonTier: 'video',
			addonStatus: 'active',
			monthlyIncludedMinutes: 1000,
			periodMinutesUsed: 800,
			topupMinutesBalance: 0,
			requestedTier: 'video'
		})
		expect(warned.allowed).toBe(true)
		expect(warned.warn80Pct).toBe(true)
		expect(warned.capped100Pct).toBe(false)
		expect(warned.remainingMinutes).toBe(200)

		const unlockedByTopup = evaluateMeetingQuota({
			mode: 'cloud',
			byokConfigured: false,
			workspacePlan: 'pro',
			workspacePlanStatus: 'active',
			addonTier: 'video',
			addonStatus: 'active',
			monthlyIncludedMinutes: 1000,
			periodMinutesUsed: 1000,
			topupMinutesBalance: 500,
			requestedTier: 'video'
		})
		expect(unlockedByTopup.allowed).toBe(true)
		expect(unlockedByTopup.remainingMinutes).toBe(500)

		const exhausted = evaluateMeetingQuota({
			mode: 'cloud',
			byokConfigured: false,
			workspacePlan: 'pro',
			workspacePlanStatus: 'active',
			addonTier: 'video',
			addonStatus: 'active',
			monthlyIncludedMinutes: 1000,
			periodMinutesUsed: 1500,
			topupMinutesBalance: 500,
			requestedTier: 'video'
		})
		expect(exhausted.allowed).toBe(false)
		expect(exhausted.reason).toBe('quota_exhausted')
		expect(exhausted.capped100Pct).toBe(true)
	})

	test('cloud limitsExempt allows voice and video calls without add-on or minute balance', () => {
		expect(
			evaluateMeetingQuota({
				mode: 'cloud',
				byokConfigured: false,
				limitsExempt: true,
				workspacePlan: 'free',
				workspacePlanStatus: 'canceled',
				addonTier: 'none',
				addonStatus: 'inactive',
				monthlyIncludedMinutes: 0,
				periodMinutesUsed: 5000,
				topupMinutesBalance: 0,
				requestedTier: 'video'
			})
		).toMatchObject({
			allowed: true,
			reason: 'ok',
			effectiveTierLimit: 'video',
			warn80Pct: false,
			capped100Pct: false
		})
	})
})

describe('resolveMediaTierEntitlement & waiting room', () => {
	test('voice blocks camera/screenshare/external guests; video caps 720p/1080p', () => {
		expect(resolveMediaTierEntitlement('voice')).toEqual({
			callType: 'huriro_voice',
			allowAudio: true,
			allowCamera: false,
			allowScreenShare: false,
			allowExternalGuests: false,
			maxCameraHeight: 0,
			maxScreenShareHeight: 0
		})
		expect(resolveMediaTierEntitlement('video')).toEqual({
			callType: 'huriro_video',
			allowAudio: true,
			allowCamera: true,
			allowScreenShare: true,
			allowExternalGuests: true,
			maxCameraHeight: 720,
			maxScreenShareHeight: 1080
		})
	})

	test('guest waiting room state transitions are monotonic', () => {
		expect(canTransitionGuestRequest('waiting', 'admitted')).toBe(true)
		expect(canTransitionGuestRequest('waiting', 'denied')).toBe(true)
		expect(canTransitionGuestRequest('denied', 'admitted')).toBe(false)
		expect(canTransitionGuestRequest('admitted', 'expired')).toBe(true)
	})

	test('calendar busy block marks availability as busy ("In a meeting")', () => {
		const block = { startsAt: '2026-12-01T10:00:00Z', endsAt: '2026-12-01T11:00:00Z' }
		const blocks = [block]
		expect(findActiveCalendarBusyBlock(blocks, '2026-12-01T10:30:00Z')).toEqual(block)
		const resolved = resolveEffectiveAvailability({
			profile: {
				userId: 'u-1',
				manualState: 'auto',
				manualStateExpiresAt: null,
				statusEmoji: null,
				statusText: '',
				statusExpiresAt: null,
				dndUntil: null,
				workingHours: {},
				timezone: 'UTC',
				suppressNotificationsOffHours: false,
				allowUrgentOverride: true
			},
			calendarBusyBlocks: blocks,
			livePresence: 'online',
			nowUtcIso: '2026-12-01T10:30:00Z'
		})
		expect(resolved.state).toBe('busy')
		expect(resolved.statusText).toBe('In a meeting')
		expect(resolved.isRoutable).toBe(false)
	})
})

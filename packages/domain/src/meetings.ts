/**
 * Pure Meetings, Huddles, Quota & Waiting Room domain rules (ADR-0039).
 * No I/O, clock, randomness, or database dependencies.
 */

export type MeetingKind = 'huddle' | 'instant' | 'scheduled'
export type MeetingTier = 'voice' | 'video'
export type MeetingStatus = 'scheduled' | 'active' | 'ended' | 'canceled'
export type GuestRequestStatus = 'waiting' | 'admitted' | 'denied' | 'expired'
export type AddonTier = 'none' | 'voice' | 'video'
export type AddonStatus = 'inactive' | 'active' | 'past_due' | 'canceled'

export interface PlanIncludedCallingMinutes {
	readonly audioMinutes: number
	readonly videoMinutes: number
}

/** Monthly participant-minutes included free with each Cloud base plan. */
export const PLAN_INCLUDED_CALLING_MINUTES: Readonly<
	Record<'free' | 'pro' | 'business' | 'enterprise', PlanIncludedCallingMinutes>
> = {
	free: { audioMinutes: 0, videoMinutes: 0 },
	pro: { audioMinutes: 3_000, videoMinutes: 0 },
	business: { audioMinutes: 10_000, videoMinutes: 2_500 },
	enterprise: { audioMinutes: 10_000, videoMinutes: 2_500 }
}

/**
 * Resolves monthly calling participant-minutes included free with a Cloud base plan.
 * Returns zero when the paid plan is inactive or soft-frozen outside its grace period.
 */
export function resolvePlanIncludedMeetingMinutes(
	plan: 'free' | 'pro' | 'business' | 'enterprise',
	status: string,
	gracePeriodActive = false
): PlanIncludedCallingMinutes {
	const paidActive =
		(plan === 'pro' || plan === 'business' || plan === 'enterprise') &&
		(status === 'active' || status === 'trialing' || (status === 'past_due' && gracePeriodActive))
	if (!paidActive) return PLAN_INCLUDED_CALLING_MINUTES.free
	return PLAN_INCLUDED_CALLING_MINUTES[plan]
}

export interface MeetingQuotaInput {
	readonly mode: 'selfhost' | 'cloud'
	readonly byokConfigured: boolean
	readonly limitsExempt?: boolean | undefined
	readonly workspacePlan: 'free' | 'pro' | 'business' | 'enterprise'
	readonly workspacePlanStatus: string
	readonly workspacePlanGracePeriodActive?: boolean | undefined
	readonly addonTier: AddonTier
	readonly addonStatus: AddonStatus
	readonly monthlyIncludedMinutes: number
	readonly periodMinutesUsed: number
	readonly periodAudioMinutesUsed?: number | undefined
	readonly periodVideoMinutesUsed?: number | undefined
	readonly topupMinutesBalance: number
	readonly requestedTier: MeetingTier
}

export interface MeetingQuotaEvaluation {
	readonly allowed: boolean
	readonly reason:
		| 'ok'
		| 'byok_unconfigured'
		| 'plan_upgrade_required'
		| 'addon_required'
		| 'video_addon_required'
		| 'quota_exhausted'
	readonly effectiveTierLimit: AddonTier | 'byok'
	readonly totalPoolMinutes: number
	readonly remainingMinutes: number
	readonly usageRatio: number
	readonly warn80Pct: boolean
	readonly capped100Pct: boolean
	readonly planIncludedAudioMinutes: number
	readonly planIncludedVideoMinutes: number
	readonly audioIncludedMinutes: number
	readonly audioMinutesUsed: number
	readonly audioRemainingMinutes: number
	readonly videoIncludedMinutes: number
	readonly videoMinutesUsed: number
	readonly videoRemainingMinutes: number
}

/** Evaluates whether a workspace can start or join a huddle/meeting at `requestedTier`. */
export function evaluateMeetingQuota(input: MeetingQuotaInput): MeetingQuotaEvaluation {
	if (input.mode === 'selfhost') {
		return {
			allowed: input.byokConfigured,
			reason: input.byokConfigured ? 'ok' : 'byok_unconfigured',
			effectiveTierLimit: 'byok',
			totalPoolMinutes: 0,
			remainingMinutes: 0,
			usageRatio: 0,
			warn80Pct: false,
			capped100Pct: false,
			planIncludedAudioMinutes: 0,
			planIncludedVideoMinutes: 0,
			audioIncludedMinutes: 0,
			audioMinutesUsed: 0,
			audioRemainingMinutes: 0,
			videoIncludedMinutes: 0,
			videoMinutesUsed: 0,
			videoRemainingMinutes: 0
		}
	}

	if (input.limitsExempt) {
		return {
			allowed: true,
			reason: 'ok',
			effectiveTierLimit: 'video',
			totalPoolMinutes: 0,
			remainingMinutes: 0,
			usageRatio: 0,
			warn80Pct: false,
			capped100Pct: false,
			planIncludedAudioMinutes: 0,
			planIncludedVideoMinutes: 0,
			audioIncludedMinutes: 0,
			audioMinutesUsed: 0,
			audioRemainingMinutes: 0,
			videoIncludedMinutes: 0,
			videoMinutesUsed: 0,
			videoRemainingMinutes: 0
		}
	}

	const planIncluded = resolvePlanIncludedMeetingMinutes(
		input.workspacePlan,
		input.workspacePlanStatus,
		Boolean(input.workspacePlanGracePeriodActive)
	)
	const addonActive = input.addonStatus === 'active' && input.addonTier !== 'none'
	const addonMinutes = addonActive ? Math.max(0, input.monthlyIncludedMinutes) : 0
	const addonAudioMinutes = addonActive && input.addonTier === 'voice' ? addonMinutes : 0
	const addonVideoMinutes = addonActive && input.addonTier === 'video' ? addonMinutes : 0

	const audioIncludedMinutes = planIncluded.audioMinutes + addonAudioMinutes
	const videoIncludedMinutes = planIncluded.videoMinutes + addonVideoMinutes
	const hasVoiceAccess = audioIncludedMinutes > 0 || (addonActive && input.addonTier === 'video')
	const hasVideoAccess = videoIncludedMinutes > 0

	if (!hasVoiceAccess && !hasVideoAccess) {
		return {
			allowed: false,
			reason: 'addon_required',
			effectiveTierLimit: 'none',
			totalPoolMinutes: 0,
			remainingMinutes: 0,
			usageRatio: 0,
			warn80Pct: false,
			capped100Pct: false,
			planIncludedAudioMinutes: 0,
			planIncludedVideoMinutes: 0,
			audioIncludedMinutes: 0,
			audioMinutesUsed: 0,
			audioRemainingMinutes: 0,
			videoIncludedMinutes: 0,
			videoMinutesUsed: 0,
			videoRemainingMinutes: 0
		}
	}

	// Support split audio/video usage counters while staying backwards-compatible with single-counter callers.
	let audioMinutesUsed: number
	let videoMinutesUsed: number
	if (input.periodAudioMinutesUsed !== undefined || input.periodVideoMinutesUsed !== undefined) {
		audioMinutesUsed = Math.max(0, input.periodAudioMinutesUsed ?? 0)
		videoMinutesUsed = Math.max(0, input.periodVideoMinutesUsed ?? 0)
	} else {
		const legacyUsed = Math.max(0, input.periodMinutesUsed)
		if (addonActive && input.addonTier === 'video' && planIncluded.audioMinutes === 0) {
			audioMinutesUsed = 0
			videoMinutesUsed = legacyUsed
		} else if (input.requestedTier === 'video') {
			audioMinutesUsed = 0
			videoMinutesUsed = legacyUsed
		} else {
			audioMinutesUsed = legacyUsed
			videoMinutesUsed = 0
		}
	}

	const topup = Math.max(0, input.topupMinutesBalance)
	const dedicatedAudioRemaining = Math.max(0, audioIncludedMinutes - audioMinutesUsed)
	const audioOverflowAfterDedicated = Math.max(0, audioMinutesUsed - audioIncludedMinutes)
	const rawVideoMonthlyRemaining = Math.max(0, videoIncludedMinutes - videoMinutesUsed)

	// A paid Meetings & Video add-on unlocks both video and voice, so voice overflow can draw from its unused minutes.
	let videoMonthlyRemaining = rawVideoMonthlyRemaining
	let audioMonthlyRemaining = dedicatedAudioRemaining
	let audioSpillIntoVideoAddon = 0
	if (addonActive && input.addonTier === 'video') {
		const spillableAddonVideo = Math.min(addonVideoMinutes, rawVideoMonthlyRemaining)
		audioSpillIntoVideoAddon = Math.min(spillableAddonVideo, audioOverflowAfterDedicated)
		videoMonthlyRemaining = Math.max(0, rawVideoMonthlyRemaining - audioSpillIntoVideoAddon)
		audioMonthlyRemaining =
			dedicatedAudioRemaining + Math.max(0, spillableAddonVideo - audioSpillIntoVideoAddon)
	}

	const audioRemainingMinutes = hasVoiceAccess ? audioMonthlyRemaining + topup : 0
	const videoRemainingMinutes = hasVideoAccess ? videoMonthlyRemaining + topup : 0
	const effectiveTierLimit: AddonTier = hasVideoAccess ? 'video' : 'voice'

	if (input.requestedTier === 'video' && !hasVideoAccess) {
		return {
			allowed: false,
			reason: 'video_addon_required',
			effectiveTierLimit,
			totalPoolMinutes: audioIncludedMinutes + topup,
			remainingMinutes: audioRemainingMinutes,
			usageRatio: 0,
			warn80Pct: false,
			capped100Pct: false,
			planIncludedAudioMinutes: planIncluded.audioMinutes,
			planIncludedVideoMinutes: planIncluded.videoMinutes,
			audioIncludedMinutes,
			audioMinutesUsed,
			audioRemainingMinutes,
			videoIncludedMinutes,
			videoMinutesUsed,
			videoRemainingMinutes
		}
	}

	const tierRemaining = input.requestedTier === 'video' ? videoRemainingMinutes : audioRemainingMinutes
	const tierMonthlyIncluded =
		input.requestedTier === 'video'
			? videoIncludedMinutes
			: audioIncludedMinutes > 0
				? audioIncludedMinutes + (addonActive && input.addonTier === 'video' ? addonVideoMinutes : 0)
				: addonVideoMinutes
	const tierUsed =
		input.requestedTier === 'video'
			? videoMinutesUsed + audioSpillIntoVideoAddon
			: audioIncludedMinutes > 0
				? audioMinutesUsed + (addonActive && input.addonTier === 'video' ? videoMinutesUsed : 0)
				: audioMinutesUsed + videoMinutesUsed
	const totalPoolMinutes = tierMonthlyIncluded + topup
	const usageRatio = totalPoolMinutes > 0 ? Math.min(1, tierUsed / totalPoolMinutes) : 1
	const warn80Pct = totalPoolMinutes > 0 && usageRatio >= 0.8
	const capped100Pct = tierRemaining <= 0

	return {
		allowed: !capped100Pct,
		reason: capped100Pct ? 'quota_exhausted' : 'ok',
		effectiveTierLimit,
		totalPoolMinutes,
		remainingMinutes: tierRemaining,
		usageRatio,
		warn80Pct,
		capped100Pct,
		planIncludedAudioMinutes: planIncluded.audioMinutes,
		planIncludedVideoMinutes: planIncluded.videoMinutes,
		audioIncludedMinutes,
		audioMinutesUsed,
		audioRemainingMinutes,
		videoIncludedMinutes,
		videoMinutesUsed,
		videoRemainingMinutes
	}
}

/**
 * Computes a safe GetStream `max_duration_seconds` limit from remaining participant-minutes
 * and expected concurrent participants, clamped to [300s, 14400s].
 */
export function computeSafeMaxDurationSeconds(remainingMinutes: number, activeParticipants = 2): number {
	const participants = Math.max(1, Math.floor(activeParticipants))
	const safeMinutes = Math.max(5, Math.floor(Math.max(0, remainingMinutes) / participants))
	return Math.min(14_400, Math.max(300, safeMinutes * 60))
}

export interface MediaTierCapabilities {
	readonly callType: 'huriro_voice' | 'huriro_video'
	readonly allowAudio: boolean
	readonly allowCamera: boolean
	readonly allowScreenShare: boolean
	readonly allowExternalGuests: boolean
	readonly maxCameraHeight: number
	readonly maxScreenShareHeight: number
}

/** Server-derived media capabilities for a meeting tier. */
export function resolveMediaTierEntitlement(tier: MeetingTier): MediaTierCapabilities {
	if (tier === 'voice') {
		return {
			callType: 'huriro_voice',
			allowAudio: true,
			allowCamera: false,
			allowScreenShare: false,
			allowExternalGuests: false,
			maxCameraHeight: 0,
			maxScreenShareHeight: 0
		}
	}
	return {
		callType: 'huriro_video',
		allowAudio: true,
		allowCamera: true,
		allowScreenShare: true,
		allowExternalGuests: true,
		maxCameraHeight: 720,
		maxScreenShareHeight: 1080
	}
}

/** Validates external guest waiting-room state transitions. */
export function canTransitionGuestRequest(from: GuestRequestStatus, to: GuestRequestStatus): boolean {
	if (from === 'waiting') {
		return to === 'admitted' || to === 'denied' || to === 'expired'
	}
	if (from === 'admitted') {
		return to === 'expired'
	}
	return false
}

export interface CalendarBusyBlockLike {
	readonly startsAt: string
	readonly endsAt: string
}

/** Finds an active external calendar busy interval overlapping `nowUtcIso`. */
export function findActiveCalendarBusyBlock(
	blocks: readonly CalendarBusyBlockLike[] | undefined,
	nowUtcIso: string
): CalendarBusyBlockLike | null {
	if (!blocks || blocks.length === 0) return null
	const nowMs = Date.parse(nowUtcIso)
	if (!Number.isFinite(nowMs)) return null
	let latestMatch: CalendarBusyBlockLike | null = null
	let latestEnd = -1
	for (const block of blocks) {
		const start = Date.parse(block.startsAt)
		const end = Date.parse(block.endsAt)
		if (Number.isFinite(start) && Number.isFinite(end) && start <= nowMs && end > nowMs) {
			if (end > latestEnd) {
				latestEnd = end
				latestMatch = block
			}
		}
	}
	return latestMatch
}

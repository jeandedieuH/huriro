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

export interface MeetingQuotaInput {
	readonly mode: 'selfhost' | 'cloud'
	readonly byokConfigured: boolean
	readonly limitsExempt?: boolean | undefined
	readonly workspacePlan: 'free' | 'pro' | 'business' | 'enterprise'
	readonly workspacePlanStatus: string
	readonly addonTier: AddonTier
	readonly addonStatus: AddonStatus
	readonly monthlyIncludedMinutes: number
	readonly periodMinutesUsed: number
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
			capped100Pct: false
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
			capped100Pct: false
		}
	}

	const totalPoolMinutes = Math.max(0, input.monthlyIncludedMinutes) + Math.max(0, input.topupMinutesBalance)
	const used = Math.max(0, input.periodMinutesUsed)
	const remainingMinutes = Math.max(0, totalPoolMinutes - used)

	// Both Free and Pro/Enterprise workspaces can buy Meetings add-ons standalone on Cloud.
	if (input.addonStatus !== 'active' || input.addonTier === 'none') {
		return {
			allowed: false,
			reason: 'addon_required',
			effectiveTierLimit: 'none',
			totalPoolMinutes: 0,
			remainingMinutes: 0,
			usageRatio: 0,
			warn80Pct: false,
			capped100Pct: false
		}
	}

	if (input.requestedTier === 'video' && input.addonTier !== 'video') {
		return {
			allowed: false,
			reason: 'video_addon_required',
			effectiveTierLimit: input.addonTier,
			totalPoolMinutes,
			remainingMinutes,
			usageRatio: 0,
			warn80Pct: false,
			capped100Pct: false
		}
	}

	const usageRatio = totalPoolMinutes > 0 ? used / totalPoolMinutes : 1
	const warn80Pct = totalPoolMinutes > 0 && usageRatio >= 0.8
	const capped100Pct = remainingMinutes <= 0

	return {
		allowed: !capped100Pct,
		reason: capped100Pct ? 'quota_exhausted' : 'ok',
		effectiveTierLimit: input.addonTier,
		totalPoolMinutes,
		remainingMinutes,
		usageRatio,
		warn80Pct,
		capped100Pct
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

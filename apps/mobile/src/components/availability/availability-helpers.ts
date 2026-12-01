import type { UserAvailabilityDto } from '@huriro/contracts'
import {
	buildAvailabilityWarning,
	type LivePresenceState,
	type ResolvedAvailability,
	resolveEffectiveAvailability
} from '@huriro/domain'

export interface AssigneeAvailabilityWarning {
	readonly effective: ResolvedAvailability
	readonly message: string
	readonly delegateUserId: string | null
	readonly delegateLabel: string | null
}

/**
 * Pure helper evaluating whether assigning work to a teammate warrants a non-blocking
 * OOO / DND / off-hours banner and suggesting their configured OOO delegate.
 */
export function resolveAssigneeWarning(
	profile: UserAvailabilityDto | null | undefined,
	livePresence: LivePresenceState = 'offline',
	nowUtcIso: string = new Date().toISOString(),
	resolveDisplayName?: (userId: string) => string
): AssigneeAvailabilityWarning | null {
	if (!profile) return null
	const effective = resolveEffectiveAvailability({
		profile,
		windows: profile.windows,
		livePresence,
		nowUtcIso
	})
	const displayName = profile.displayName ?? profile.handle ?? 'Teammate'
	const warning = buildAvailabilityWarning(effective, displayName)
	if (!warning) return null
	if (effective.state !== 'ooo' && effective.state !== 'off_hours' && effective.state !== 'dnd') {
		return null
	}

	const delegateUserId = warning.delegateUserId ?? profile.delegateUserId ?? null
	const delegateLabel = delegateUserId
		? (resolveDisplayName?.(delegateUserId) ?? delegateUserId.slice(0, 8))
		: null

	let message = `${displayName} is currently ${effective.state.replace('_', ' ')}`
	if (effective.state === 'ooo') {
		const until = effective.nextAvailableAt ? ` until ${effective.nextAvailableAt.slice(0, 10)}` : ''
		message = `${displayName} is OOO${until}`
	} else if (effective.state === 'dnd') {
		message = `${displayName} has Do Not Disturb active`
	} else if (effective.state === 'off_hours') {
		message = `${displayName} is outside working hours`
	}

	if (delegateLabel) {
		message = `${message} · Delegate: ${delegateLabel}`
	}

	return { effective, message, delegateUserId, delegateLabel }
}

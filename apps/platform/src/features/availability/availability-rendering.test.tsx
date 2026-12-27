import type { UserAvailabilityDto } from '@huriro/contracts'
import { HuriroSyncEngine, SyncProvider } from '@huriro/sync-client'
import { act, render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { useUserAvailability } from './hooks/use-availability'
import { useAvailabilityStore } from './store/availability-store'

const WS_ID = '0190a0b1-9a9a-7000-8000-000000000001'
const USER_A = '0190a0b1-9a9a-7000-8000-00000000000a'
const USER_B = '0190a0b1-9a9a-7000-8000-00000000000b'

function availabilityRow(userId: string): UserAvailabilityDto {
	return {
		id: userId,
		userId,
		displayName: userId,
		handle: null,
		avatarUrl: null,
		manualState: 'auto',
		manualStateExpiresAt: null,
		effectiveState: 'available',
		statusEmoji: null,
		statusText: '',
		statusExpiresAt: null,
		dndUntil: null,
		workingHours: {
			enabled: false,
			timezone: 'UTC',
			days: { mon: [], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [] }
		},
		timezone: 'UTC',
		suppressNotificationsOffHours: false,
		allowUrgentOverride: true,
		withinWorkingHours: true,
		isRoutable: true,
		isAcceptingNotifications: true,
		nextAvailableAt: null,
		localTimeLabel: '12:00',
		delegateUserId: null,
		lastSeenAt: null,
		version: 1,
		windows: [],
		updatedAt: '2026-11-27T10:00:00.000Z'
	}
}

interface AvailabilityProbeProps {
	readonly userId: string
	readonly onRender: () => void
}

function AvailabilityProbe({ userId, onRender }: AvailabilityProbeProps): ReactNode {
	useUserAvailability(userId)
	onRender()
	return null
}

describe('useUserAvailability render isolation', () => {
	it('does not re-render a user B consumer when only user A presence changes', () => {
		const engine = new HuriroSyncEngine({ workspaceId: WS_ID, currentUserId: USER_A })
		engine.collections.userAvailabilityManaged.upsertMany(
			[availabilityRow(USER_A), availabilityRow(USER_B)],
			{
				force: true
			}
		)
		useAvailabilityStore.setState({ livePresenceByUser: {}, nowTick: Date.now() })

		let rendersA = 0
		let rendersB = 0
		render(
			<SyncProvider engine={engine}>
				<AvailabilityProbe
					userId={USER_A}
					onRender={() => {
						rendersA += 1
					}}
				/>
				<AvailabilityProbe
					userId={USER_B}
					onRender={() => {
						rendersB += 1
					}}
				/>
			</SyncProvider>
		)
		const initialA = rendersA
		const initialB = rendersB

		act(() => {
			useAvailabilityStore.getState().setPresence([
				{ userId: USER_A, status: 'online', lastSeenAt: 1 },
				{ userId: USER_B, status: 'away', lastSeenAt: 1 }
			])
		})
		expect(rendersA).toBeGreaterThan(initialA)
		// B selects only its own status primitive. It starts offline and stays offline
		// here because away is the explicit baseline only for A's change test below.
		expect(rendersB).toBeGreaterThan(initialB)

		const beforeAOnlyA = rendersA
		const beforeAOnlyB = rendersB
		act(() => {
			useAvailabilityStore.getState().setPresence([
				{ userId: USER_A, status: 'away', lastSeenAt: 2 },
				{ userId: USER_B, status: 'away', lastSeenAt: 2 }
			])
		})
		expect(rendersA).toBeGreaterThan(beforeAOnlyA)
		expect(rendersB).toBe(beforeAOnlyB)

		engine.dispose()
		useAvailabilityStore.setState({ livePresenceByUser: {}, nowTick: Date.now() })
	})
})

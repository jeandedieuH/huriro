import type {
	AvailabilityWindowDto,
	CreateAvailabilityWindowBody,
	UpdateAvailabilityWindowBody
} from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { generateUuidV7, useSyncEngine } from '@huriro/sync-client'
import { Stack } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { Container } from '../../src/components/app/container'
import {
	AvailabilityActionButton,
	AvailabilityErrorText
} from '../../src/components/availability/availability-ui'
import { ProfilePhotoCard } from '../../src/components/availability/profile-photo-card'
import { QuickAvailabilityCard } from '../../src/components/availability/quick-availability-card'
import { StatusSettingsCard } from '../../src/components/availability/status-settings-card'
import { useMobileAvailabilityActions } from '../../src/components/availability/use-availability-actions'
import {
	type AvailabilityDelegateMember,
	WindowsSettingsCard
} from '../../src/components/availability/windows-settings-card'
import { WorkingHoursSettingsCard } from '../../src/components/availability/working-hours-settings-card'
import { useMobileRuntime } from '../../src/lib/runtime-context'
import { useHuriroColors } from '../../src/lib/theme'
import { useMobileAvailabilityStore } from '../../src/stores/availability-store'

function previewMembers(
	byUser: Record<string, { userId: string; displayName?: string | null; handle?: string | null }>,
	currentUserId: string
): AvailabilityDelegateMember[] {
	return Object.values(byUser).map((row) => ({
		userId: row.userId,
		displayName: row.displayName ?? row.handle ?? row.userId.slice(0, 8),
		role: row.userId === currentUserId ? 'owner' : 'member',
		status: 'active'
	}))
}

export default function AvailabilitySettingsScreen() {
	const colors = useHuriroColors()
	const engine = useSyncEngine()
	const { runtime } = useMobileRuntime()
	const myAvailability = useMobileAvailabilityStore((s) => s.myAvailability)
	const byUser = useMobileAvailabilityStore((s) => s.byUser)
	const setMyAvailability = useMobileAvailabilityStore((s) => s.setMyAvailability)
	const { updateMyAvailability } = useMobileAvailabilityActions()

	const [windows, setWindows] = useState<AvailabilityWindowDto[]>(myAvailability?.windows ?? [])
	const [members, setMembers] = useState<AvailabilityDelegateMember[]>([])
	const [loading, setLoading] = useState(true)
	const [loadError, setLoadError] = useState<string | null>(null)

	const loadAll = useCallback(async () => {
		if (!runtime) return
		setLoadError(null)
		if (runtime.isPreview) {
			const store = useMobileAvailabilityStore.getState()
			const mine = store.myAvailability
			setWindows(mine?.windows ?? [])
			setMembers(previewMembers(store.byUser, engine.currentUserId))
			setLoading(false)
			return
		}
		if (!useMobileAvailabilityStore.getState().myAvailability) setLoading(true)
		try {
			const [mine, windowRows, memberRows] = await Promise.all([
				runtime.api.getMyAvailability(),
				runtime.api.listAvailabilityWindows(),
				runtime.api.listMembers().catch(() => [])
			])
			await engine.syncUserAvailabilityRow(mine)
			setMyAvailability(mine)
			setWindows(windowRows)
			setMembers(
				memberRows.length > 0
					? memberRows
					: previewMembers(useMobileAvailabilityStore.getState().byUser, engine.currentUserId)
			)
		} catch (err) {
			setLoadError(err instanceof Error ? err.message : t('availability.settings.load-error'))
		} finally {
			setLoading(false)
		}
	}, [engine, runtime, setMyAvailability])

	useEffect(() => {
		void loadAll()
	}, [loadAll])

	const refreshAfterWindowChange = useCallback(async () => {
		if (!runtime) return
		if (runtime.isPreview) {
			setWindows(useMobileAvailabilityStore.getState().myAvailability?.windows ?? [])
			return
		}
		const [windowRows, profile] = await Promise.all([
			runtime.api.listAvailabilityWindows(),
			runtime.api.getMyAvailability()
		])
		setWindows(windowRows)
		await engine.syncUserAvailabilityRow(profile)
		setMyAvailability(profile)
	}, [engine, runtime, setMyAvailability])

	const syncPreviewWindows = useCallback(
		async (nextWindows: AvailabilityWindowDto[]) => {
			setWindows(nextWindows)
			const current = useMobileAvailabilityStore.getState().myAvailability
			if (!current) return
			const updated = {
				...current,
				windows: nextWindows,
				version: current.version + 1,
				updatedAt: new Date().toISOString()
			}
			await engine.syncUserAvailabilityRow(updated)
			setMyAvailability(updated)
		},
		[engine, setMyAvailability]
	)

	const handleSaveProfile = useCallback(
		async (patch: Parameters<typeof updateMyAvailability>[0]) => {
			await updateMyAvailability(patch)
		},
		[updateMyAvailability]
	)

	const handleCreateWindow = useCallback(
		async (body: CreateAvailabilityWindowBody): Promise<AvailabilityWindowDto> => {
			if (runtime && !runtime.isPreview) {
				const created = await runtime.api.createAvailabilityWindow(body)
				await refreshAfterWindowChange()
				return created
			}
			const now = new Date().toISOString()
			const created: AvailabilityWindowDto = {
				id: generateUuidV7(),
				userId: engine.currentUserId,
				kind: body.kind ?? 'ooo',
				title: body.title ?? '',
				message: body.message ?? '',
				startsAt: body.startsAt,
				endsAt: body.endsAt,
				delegateUserId: body.delegateUserId ?? null,
				autoDeclineRouting: body.autoDeclineRouting ?? true,
				suppressNotifications: body.suppressNotifications ?? true,
				version: 1,
				createdAt: now,
				updatedAt: now
			}
			await syncPreviewWindows([...windows, created])
			return created
		},
		[engine.currentUserId, refreshAfterWindowChange, runtime, syncPreviewWindows, windows]
	)

	const handleUpdateWindow = useCallback(
		async (id: string, body: UpdateAvailabilityWindowBody): Promise<AvailabilityWindowDto> => {
			if (runtime && !runtime.isPreview) {
				const updated = await runtime.api.updateAvailabilityWindow(id, body)
				await refreshAfterWindowChange()
				return updated
			}
			const existing = windows.find((window) => window.id === id)
			if (!existing) throw new Error(t('availability.windows.invalid-range'))
			const updated: AvailabilityWindowDto = {
				...existing,
				...body,
				kind: body.kind ?? existing.kind,
				title: body.title ?? existing.title,
				message: body.message ?? existing.message,
				startsAt: body.startsAt ?? existing.startsAt,
				endsAt: body.endsAt ?? existing.endsAt,
				delegateUserId: body.delegateUserId !== undefined ? body.delegateUserId : existing.delegateUserId,
				autoDeclineRouting: body.autoDeclineRouting ?? existing.autoDeclineRouting,
				suppressNotifications: body.suppressNotifications ?? existing.suppressNotifications,
				version: existing.version + 1,
				updatedAt: new Date().toISOString()
			}
			await syncPreviewWindows(windows.map((window) => (window.id === id ? updated : window)))
			return updated
		},
		[refreshAfterWindowChange, runtime, syncPreviewWindows, windows]
	)

	const handleDeleteWindow = useCallback(
		async (id: string) => {
			if (runtime && !runtime.isPreview) {
				await runtime.api.deleteAvailabilityWindow(id)
				await refreshAfterWindowChange()
				return
			}
			await syncPreviewWindows(windows.filter((window) => window.id !== id))
		},
		[refreshAfterWindowChange, runtime, syncPreviewWindows, windows]
	)

	if (!myAvailability && loading) {
		return (
			<Container edges={['bottom']} padding="md" gap={16}>
				<Stack.Screen options={{ title: t('availability.title') }} />
				<Text className="text-xs text-center py-10" style={{ color: colors.muted }}>
					Loading availability…
				</Text>
			</Container>
		)
	}

	if (!myAvailability) {
		return (
			<Container edges={['bottom']} padding="md" gap={16}>
				<Stack.Screen options={{ title: t('availability.title') }} />
				<View
					className="rounded-2xl p-4 gap-3 border"
					style={{ backgroundColor: colors.surface, borderColor: colors.border }}
				>
					<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
						{t('availability.settings.load-error')}
					</Text>
					<AvailabilityErrorText message={loadError} />
					<AvailabilityActionButton
						label={t('error.retry')}
						variant="secondary"
						onPress={() => void loadAll()}
					/>
				</View>
			</Container>
		)
	}

	return (
		<Container edges={['bottom']} padding="md" gap={16}>
			<Stack.Screen options={{ title: t('availability.title') }} />
			<AvailabilityErrorText message={loadError} />
			<ProfilePhotoCard />
			<QuickAvailabilityCard showSettingsLink={false} />
			<StatusSettingsCard profile={myAvailability} onSave={handleSaveProfile} />
			<WorkingHoursSettingsCard profile={myAvailability} onSave={handleSaveProfile} />
			<WindowsSettingsCard
				profile={myAvailability}
				windows={windows}
				members={members.length > 0 ? members : previewMembers(byUser, engine.currentUserId)}
				onCreateWindow={handleCreateWindow}
				onUpdateWindow={handleUpdateWindow}
				onDeleteWindow={handleDeleteWindow}
			/>
		</Container>
	)
}

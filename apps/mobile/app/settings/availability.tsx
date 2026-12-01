import type { AvailabilityWindowDto, UserAvailabilityDto } from '@huriro/contracts'
import { generateUuidV7, useSyncEngine } from '@huriro/sync-client'
import { Stack } from 'expo-router'
import { CalendarOff, Clock, Plus, Trash2 } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { Container } from '../../src/components/app/container'
import { QuickAvailabilityCard } from '../../src/components/availability/quick-availability-card'
import { EmptyStateView, Pill } from '../../src/components/ui'
import { hapticLight, hapticSelection, hapticSuccess } from '../../src/lib/haptics'
import { useMobileRuntime } from '../../src/lib/runtime-context'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../src/lib/theme'
import { useMobileAvailabilityStore } from '../../src/stores/availability-store'

export default function AvailabilitySettingsScreen() {
	const colors = useHuriroColors()
	const engine = useSyncEngine()
	const { runtime } = useMobileRuntime()
	const myAvailability = useMobileAvailabilityStore((s) => s.myAvailability)
	const byUser = useMobileAvailabilityStore((s) => s.byUser)
	const setMyAvailability = useMobileAvailabilityStore((s) => s.setMyAvailability)

	const [windows, setWindows] = useState<AvailabilityWindowDto[]>(myAvailability?.windows ?? [])
	const [title, setTitle] = useState('')
	const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10))
	const [endDate, setEndDate] = useState(new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10))
	const [delegateId, setDelegateId] = useState<string | null>(null)
	const [saving, setSaving] = useState(false)

	useEffect(() => {
		if (!runtime || runtime.isPreview) return
		let cancelled = false
		void runtime.api
			.listAvailabilityWindows()
			.then((rows) => {
				if (!cancelled) setWindows(rows)
			})
			.catch(() => {})
		return () => {
			cancelled = true
		}
	}, [runtime])

	const teammates = Object.values(byUser).filter((u) => u.userId !== engine.currentUserId)
	const workingHoursEnabled = myAvailability?.workingHours.enabled ?? false

	async function handleToggleWorkingHours() {
		void hapticSelection()
		const nextEnabled = !workingHoursEnabled
		const defaultInterval = [{ start: '09:00', end: '17:00' }]
		const nextSchedule = {
			enabled: nextEnabled,
			timezone: myAvailability?.timezone ?? 'UTC',
			days: {
				mon: defaultInterval,
				tue: defaultInterval,
				wed: defaultInterval,
				thu: defaultInterval,
				fri: defaultInterval,
				sat: [],
				sun: []
			}
		}
		const updated = await engine.updateMyAvailability({ workingHours: nextSchedule })
		setMyAvailability(updated)
		if (runtime && !runtime.isPreview) {
			await runtime.api
				.updateMyAvailability({ workingHours: nextSchedule })
				.then(setMyAvailability)
				.catch(() => {})
		}
	}

	async function handleAddOooWindow() {
		const trimmedTitle = title.trim() || 'Out of Office'
		if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate) || saving) return
		setSaving(true)
		try {
			const startsAt = `${startDate}T00:00:00Z`
			const endsAt = `${endDate}T23:59:59Z`
			let created: AvailabilityWindowDto
			if (runtime && !runtime.isPreview) {
				created = await runtime.api.createAvailabilityWindow({
					kind: 'ooo',
					title: trimmedTitle,
					startsAt,
					endsAt,
					delegateUserId: delegateId,
					autoDeclineRouting: true,
					suppressNotifications: true
				})
			} else {
				const now = new Date().toISOString()
				created = {
					id: generateUuidV7(),
					userId: engine.currentUserId,
					kind: 'ooo',
					title: trimmedTitle,
					message: '',
					startsAt,
					endsAt,
					delegateUserId: delegateId,
					autoDeclineRouting: true,
					suppressNotifications: true,
					version: 1,
					createdAt: now,
					updatedAt: now
				}
			}
			const nextWindows = [created, ...windows]
			setWindows(nextWindows)
			if (myAvailability) {
				const updatedProfile: UserAvailabilityDto = { ...myAvailability, windows: nextWindows }
				setMyAvailability(updatedProfile)
				await engine.syncUserAvailabilityRow(updatedProfile)
			}
			setTitle('')
			void hapticSuccess()
		} finally {
			setSaving(false)
		}
	}

	async function handleDeleteWindow(id: string) {
		void hapticLight()
		if (runtime && !runtime.isPreview) {
			await runtime.api.deleteAvailabilityWindow(id).catch(() => {})
		}
		const nextWindows = windows.filter((w) => w.id !== id)
		setWindows(nextWindows)
		if (myAvailability) {
			const updatedProfile: UserAvailabilityDto = { ...myAvailability, windows: nextWindows }
			setMyAvailability(updatedProfile)
			await engine.syncUserAvailabilityRow(updatedProfile)
		}
	}

	return (
		<Container edges={['bottom']} padding="md" gap={16}>
			<Stack.Screen options={{ title: 'Availability & OOO' }} />

			<QuickAvailabilityCard />

			{/* Working Hours */}
			<View
				className="rounded-2xl p-4 gap-3 border"
				style={{ backgroundColor: colors.surface, borderColor: colors.border }}
			>
				<View className="flex-row items-center justify-between gap-3">
					<View className="flex-row items-center gap-2.5 flex-1">
						<Clock size={18} color={colors.accent} />
						<View className="flex-1">
							<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
								Working Hours ({myAvailability?.timezone ?? 'UTC'})
							</Text>
							<Text className="text-xs" style={TABULAR_NUMS_STYLE}>
								<Text style={{ color: colors.muted }}>Mon–Fri · 09:00–17:00</Text>
							</Text>
						</View>
					</View>
					<Pill
						label={workingHoursEnabled ? 'Enabled' : 'Off'}
						active={workingHoursEnabled}
						onPress={() => void handleToggleWorkingHours()}
					/>
				</View>
			</View>

			{/* Schedule OOO Window */}
			<View
				className="rounded-2xl p-4 gap-3 border"
				style={{ backgroundColor: colors.surface, borderColor: colors.border }}
			>
				<View className="flex-row items-center gap-2">
					<CalendarOff size={17} color={colors.info} />
					<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
						Schedule Out of Office
					</Text>
				</View>

				<TextInput
					value={title}
					onChangeText={setTitle}
					placeholder="Reason (e.g. Annual Leave, Conference)"
					placeholderTextColor={colors.inkTertiary}
					className="text-sm px-3.5 py-2.5 rounded-xl"
					style={{
						color: colors.foreground,
						backgroundColor: colors.surfaceSecondary,
						borderWidth: 1,
						borderColor: colors.border
					}}
				/>

				<View className="flex-row gap-2">
					<View className="flex-1 gap-1">
						<Text className="text-[11px] font-medium" style={{ color: colors.muted }}>
							Start (YYYY-MM-DD)
						</Text>
						<TextInput
							value={startDate}
							onChangeText={setStartDate}
							placeholder="2026-12-01"
							placeholderTextColor={colors.inkTertiary}
							className="text-xs px-3 py-2.5 rounded-xl font-mono"
							style={[
								TABULAR_NUMS_STYLE,
								{
									color: colors.foreground,
									backgroundColor: colors.surfaceSecondary,
									borderWidth: 1,
									borderColor: colors.border
								}
							]}
						/>
					</View>
					<View className="flex-1 gap-1">
						<Text className="text-[11px] font-medium" style={{ color: colors.muted }}>
							End (YYYY-MM-DD)
						</Text>
						<TextInput
							value={endDate}
							onChangeText={setEndDate}
							placeholder="2026-12-04"
							placeholderTextColor={colors.inkTertiary}
							className="text-xs px-3 py-2.5 rounded-xl font-mono"
							style={[
								TABULAR_NUMS_STYLE,
								{
									color: colors.foreground,
									backgroundColor: colors.surfaceSecondary,
									borderWidth: 1,
									borderColor: colors.border
								}
							]}
						/>
					</View>
				</View>

				{teammates.length > 0 ? (
					<View className="gap-1.5">
						<Text className="text-[11px] font-medium" style={{ color: colors.muted }}>
							OOO Delegate (optional)
						</Text>
						<View className="flex-row flex-wrap gap-2">
							<Pill label="None" active={delegateId === null} onPress={() => setDelegateId(null)} />
							{teammates.map((member) => (
								<Pill
									key={member.userId}
									label={member.displayName ?? member.handle ?? member.userId.slice(0, 8)}
									active={delegateId === member.userId}
									onPress={() => setDelegateId(member.userId)}
								/>
							))}
						</View>
					</View>
				) : null}

				<Pressable
					accessibilityRole="button"
					disabled={saving}
					onPress={() => void handleAddOooWindow()}
					className="flex-row items-center justify-center gap-2 rounded-2xl py-3 min-h-11"
					style={{ backgroundColor: colors.accent }}
				>
					<Plus size={16} color={colors.accentForeground} />
					<Text className="text-xs font-semibold" style={{ color: colors.accentForeground }}>
						Save OOO Window
					</Text>
				</Pressable>
			</View>

			{/* Active & Upcoming OOO Windows */}
			<View className="gap-2">
				<Text className="text-xs font-semibold px-1" style={{ color: colors.muted }}>
					Scheduled Windows ({windows.length})
				</Text>
				{windows.length === 0 ? (
					<EmptyStateView
						icon={<CalendarOff size={20} color={colors.muted} />}
						title="No scheduled OOO windows"
						description="Add an OOO window above so teammates see a delegate warning before assigning work."
					/>
				) : (
					windows.map((win) => (
						<View
							key={win.id}
							className="flex-row items-center justify-between gap-3 rounded-2xl p-3.5 border"
							style={{ backgroundColor: colors.surface, borderColor: colors.border }}
						>
							<View className="flex-1 gap-0.5">
								<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
									{win.title || 'Out of Office'}
								</Text>
								<Text className="text-xs font-mono" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
									{win.startsAt.slice(0, 10)} → {win.endsAt.slice(0, 10)}
								</Text>
							</View>
							<Pressable
								accessibilityRole="button"
								accessibilityLabel={`Delete ${win.title}`}
								hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
								onPress={() => void handleDeleteWindow(win.id)}
								className="h-10 w-10 rounded-full items-center justify-center"
								style={{ backgroundColor: colors.surfaceSecondary }}
							>
								<Trash2 size={15} color={colors.danger} />
							</Pressable>
						</View>
					))
				)}
			</View>
		</Container>
	)
}

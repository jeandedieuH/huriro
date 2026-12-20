import type { TaskDto, TaskWorklogDto } from '@huriro/contracts'
import { Clock, Play, Plus, Square } from 'lucide-react-native'
import { useCallback, useEffect, useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { hapticSuccess } from '../../lib/haptics'
import { useMobileRuntime } from '../../lib/runtime-context'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../lib/theme'
import { Pill } from '../ui'

export function TaskWorklogsSection({ task }: { readonly task: TaskDto }) {
	const { runtime } = useMobileRuntime()
	const colors = useHuriroColors()

	const [worklogs, setWorklogs] = useState<TaskWorklogDto[]>([])
	const [minutesInput, setMinutesInput] = useState('')
	const [loggingOpen, setLoggingOpen] = useState(false)
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string | null>(null)

	const loadWorklogs = useCallback(async () => {
		if (!runtime || runtime.isPreview) return
		const rows = await runtime.api.listTaskWorklogs(task.id).catch(() => [])
		setWorklogs(rows)
	}, [runtime, task.id])

	useEffect(() => {
		void loadWorklogs()
	}, [loadWorklogs])

	if (!runtime || runtime.isPreview) {
		return null
	}

	const activeTimer = worklogs.find((w) => w.endedAt === null)
	const totalMinutes = Math.round(worklogs.reduce((sum, w) => sum + (w.durationSeconds ?? 0), 0) / 60)

	async function handleToggleTimer() {
		if (!runtime || busy) return
		setBusy(true)
		setError(null)
		try {
			if (activeTimer) {
				await runtime.api.stopTaskTimer(task.id)
			} else {
				await runtime.api.startTaskTimer(task.id)
			}
			void hapticSuccess()
			await loadWorklogs()
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Unable to update timer.')
		} finally {
			setBusy(false)
		}
	}

	async function handleLogManual() {
		const mins = Number(minutesInput)
		if (!runtime || !Number.isFinite(mins) || mins <= 0 || busy) return
		setBusy(true)
		setError(null)
		try {
			const endMs = Date.now()
			const startMs = endMs - Math.round(mins) * 60_000
			await runtime.api.createTaskWorklog(task.id, {
				startedAt: new Date(startMs).toISOString(),
				endedAt: new Date(endMs).toISOString()
			})
			setMinutesInput('')
			setLoggingOpen(false)
			void hapticSuccess()
			await loadWorklogs()
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Unable to log time.')
		} finally {
			setBusy(false)
		}
	}

	return (
		<View className="px-4 gap-2">
			<View className="flex-row items-center justify-between gap-2">
				<View className="flex-row items-center gap-1.5">
					<Clock size={14} color={colors.muted} />
					<Text className="text-xs font-bold uppercase tracking-wider" style={{ color: colors.muted }}>
						Time ({totalMinutes}m)
					</Text>
				</View>
				<View className="flex-row gap-1.5">
					<Pill
						label={activeTimer ? 'Stop' : 'Start timer'}
						tone={activeTimer ? 'danger' : 'primary'}
						icon={
							activeTimer ? (
								<Square size={10} color={colors.danger} />
							) : (
								<Play size={10} color={colors.accent} />
							)
						}
						onPress={() => void handleToggleTimer()}
					/>
					<Pill
						label="Log"
						icon={<Plus size={10} color={colors.muted} />}
						onPress={() => setLoggingOpen((v) => !v)}
					/>
				</View>
			</View>

			{error ? (
				<Text className="text-xs" style={{ color: colors.danger }}>
					{error}
				</Text>
			) : null}

			{loggingOpen ? (
				<View className="flex-row items-center gap-2">
					<TextInput
						value={minutesInput}
						onChangeText={setMinutesInput}
						keyboardType="numeric"
						placeholder="Minutes (e.g. 45)"
						placeholderTextColor={colors.inkTertiary}
						className="flex-1 text-xs px-3 py-2 rounded-xl border"
						style={{
							color: colors.foreground,
							backgroundColor: colors.surfaceSecondary,
							borderColor: colors.border
						}}
					/>
					<Pressable
						accessibilityRole="button"
						disabled={busy}
						onPress={() => void handleLogManual()}
						className="rounded-xl px-4 py-2.5"
						style={{ backgroundColor: colors.accent }}
					>
						<Text className="text-xs font-semibold" style={{ color: colors.accentForeground }}>
							Save
						</Text>
					</Pressable>
				</View>
			) : null}

			{worklogs.slice(0, 3).map((w) => (
				<View
					key={w.id}
					className="flex-row items-center justify-between rounded-xl px-3 py-2 border"
					style={{ backgroundColor: colors.surface, borderColor: colors.border }}
				>
					<Text className="text-xs font-mono" style={[TABULAR_NUMS_STYLE, { color: colors.foreground }]}>
						{w.endedAt === null ? 'Running…' : `${Math.round((w.durationSeconds ?? 0) / 60)} min`}
					</Text>
					<Text className="text-[11px] font-mono" style={{ color: colors.muted }}>
						{w.startedAt.slice(0, 10)}
					</Text>
				</View>
			))}
		</View>
	)
}

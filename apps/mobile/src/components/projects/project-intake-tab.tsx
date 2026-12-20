import type { IntakeRequestDto, IntakeRequestState, ProjectDto, TaskDto } from '@huriro/contracts'
import { triageQueueTasks } from '@huriro/sync-client'
import { useRouter } from 'expo-router'
import { Inbox, Plus } from 'lucide-react-native'
import { useCallback, useEffect, useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { hapticSelection, hapticSuccess } from '../../lib/haptics'
import { useMobileRuntime } from '../../lib/runtime-context'
import { useHuriroColors } from '../../lib/theme'
import { ModalSheet, Pill, StatusBadge } from '../ui'

interface ProjectIntakeTabProps {
	readonly project: ProjectDto
	readonly tasks: readonly TaskDto[]
}

export function ProjectIntakeTab({ project, tasks }: ProjectIntakeTabProps) {
	const router = useRouter()
	const { runtime } = useMobileRuntime()
	const colors = useHuriroColors()

	const [stateFilter, setStateFilter] = useState<IntakeRequestState>('pending')
	const [requests, setRequests] = useState<IntakeRequestDto[] | null>(null)
	const [error, setError] = useState<string | null>(null)
	const [submitOpen, setSubmitOpen] = useState(false)
	const [title, setTitle] = useState('')
	const [description, setDescription] = useState('')
	const [busy, setBusy] = useState(false)

	const loadIntake = useCallback(async () => {
		if (!runtime || runtime.isPreview) return
		setError(null)
		try {
			const data = await runtime.api.listIntakeRequests(project.id, stateFilter)
			setRequests(data)
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Unable to load intake requests.')
		}
	}, [project.id, runtime, stateFilter])

	useEffect(() => {
		void loadIntake()
	}, [loadIntake])

	async function handleSubmit() {
		if (!title.trim() || busy) return
		if (!runtime || runtime.isPreview) {
			setError('Submitting intake requests requires a live workspace connection.')
			return
		}
		setBusy(true)
		setError(null)
		try {
			await runtime.api.submitIntakeRequest(project.id, {
				title: title.trim(),
				descriptionText: description.trim()
			})
			setTitle('')
			setDescription('')
			setSubmitOpen(false)
			void hapticSuccess()
			void loadIntake()
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Unable to submit request.')
		} finally {
			setBusy(false)
		}
	}

	const localQueue = triageQueueTasks(tasks, new Set([project.id]), project.id)
	const localItems =
		stateFilter === 'pending'
			? localQueue.pending
			: stateFilter === 'snoozed'
				? localQueue.snoozed
				: tasks.filter(
						(t) =>
							t.projectId === project.id &&
							(t.triageStatus === 'accepted' || t.triageStatus === 'declined' || t.triageStatus === 'merged')
					)

	const items: readonly { id: string; identifier: string; title: string; state: string }[] = requests
		? requests.map((r) => ({
				id: r.task.id,
				identifier: r.task.identifier,
				title: r.task.title,
				state: r.outcome.state
			}))
		: localItems.map((t) => ({
				id: t.id,
				identifier: t.identifier,
				title: t.title,
				state: t.triageStatus
			}))

	return (
		<View className="gap-3.5 pb-10">
			<View className="flex-row items-center justify-between gap-2">
				<View className="flex-row items-center gap-1.5">
					{(['pending', 'snoozed', 'resolved'] as const).map((s) => (
						<Pill
							key={s}
							label={s.charAt(0).toUpperCase() + s.slice(1)}
							active={stateFilter === s}
							onPress={() => {
								void hapticSelection()
								setStateFilter(s)
							}}
						/>
					))}
				</View>
				<Pill
					label="Submit"
					tone="primary"
					icon={<Plus size={12} color={colors.accent} />}
					onPress={() => setSubmitOpen(true)}
				/>
			</View>

			{error ? (
				<Text className="text-xs px-1" style={{ color: colors.danger }}>
					{error}
				</Text>
			) : null}

			{items.length === 0 ? (
				<View className="items-center py-8 gap-2">
					<Inbox size={20} color={colors.muted} />
					<Text className="text-xs" style={{ color: colors.muted }}>
						No {stateFilter} intake requests.
					</Text>
				</View>
			) : (
				items.map((item) => (
					<Pressable
						key={item.id}
						accessibilityRole="button"
						onPress={() => router.push(`/task/${item.id}` as never)}
						className="rounded-2xl p-3.5 gap-1.5 border"
						style={{ backgroundColor: colors.surface, borderColor: colors.border }}
					>
						<View className="flex-row items-center justify-between gap-2">
							<Text className="text-xs font-mono font-semibold" style={{ color: colors.muted }}>
								{item.identifier}
							</Text>
							<StatusBadge
								label={item.state}
								tone={
									item.state === 'pending' ? 'warning' : item.state === 'accepted' ? 'success' : 'default'
								}
							/>
						</View>
						<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
							{item.title}
						</Text>
					</Pressable>
				))
			)}

			<ModalSheet visible={submitOpen} title="Submit Intake Request" onClose={() => setSubmitOpen(false)}>
				<View className="gap-3">
					<TextInput
						value={title}
						onChangeText={setTitle}
						placeholder="Request summary"
						placeholderTextColor={colors.inkTertiary}
						className="text-sm px-3.5 py-2.5 rounded-xl border"
						style={{
							color: colors.foreground,
							backgroundColor: colors.surfaceSecondary,
							borderColor: colors.border
						}}
					/>
					<TextInput
						value={description}
						onChangeText={setDescription}
						placeholder="Context or repro steps (optional)"
						placeholderTextColor={colors.inkTertiary}
						multiline
						textAlignVertical="top"
						className="text-sm px-3.5 py-2.5 rounded-xl border min-h-20"
						style={{
							color: colors.foreground,
							backgroundColor: colors.surfaceSecondary,
							borderColor: colors.border
						}}
					/>
					{error ? (
						<Text className="text-xs" style={{ color: colors.danger }}>
							{error}
						</Text>
					) : null}
					<Pressable
						accessibilityRole="button"
						disabled={!title.trim() || busy}
						onPress={() => void handleSubmit()}
						className="rounded-2xl py-3.5 items-center justify-center min-h-12"
						style={{ backgroundColor: title.trim() ? colors.accent : colors.border }}
					>
						<Text className="text-sm font-semibold" style={{ color: colors.accentForeground }}>
							{busy ? 'Submitting…' : 'Submit request'}
						</Text>
					</Pressable>
				</View>
			</ModalSheet>
		</View>
	)
}

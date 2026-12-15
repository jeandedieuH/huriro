import type { TriageActionBody } from '@huriro/contracts'
import { useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import { useLocalSearchParams, useRouter } from 'expo-router'
import {
	ArrowLeft,
	Check,
	CheckCircle2,
	ChevronRight,
	Clock,
	GitBranch,
	Plus,
	Sparkles,
	Tag,
	Trash2,
	XCircle
} from 'lucide-react-native'
import { useEffect, useMemo, useState } from 'react'
import { Alert, Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Container } from '../../src/components/app/container'
import {
	AssigneePickerSheet,
	CyclePickerSheet,
	LabelPickerSheet,
	PriorityPickerSheet,
	StatusPickerSheet
} from '../../src/components/tasks/property-pickers'
import { getPriorityMeta } from '../../src/components/tasks/task-helpers'
import { EmptyStateView, Pill, StatusBadge } from '../../src/components/ui'
import { hapticLight, hapticSelection, hapticSuccess, hapticWarning } from '../../src/lib/haptics'
import { useMobileRuntime } from '../../src/lib/runtime-context'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../src/lib/theme'
import { useMobileAvailabilityStore } from '../../src/stores/availability-store'
import { useMobileUiStore } from '../../src/stores/mobile-ui-store'

type ActivePicker = 'none' | 'status' | 'priority' | 'assignee' | 'cycle' | 'labels'

export default function TaskDetailScreen() {
	const router = useRouter()
	const insets = useSafeAreaInsets()
	const { id, workspace: workspaceHint } = useLocalSearchParams<{ id: string; workspace?: string }>()
	const colors = useHuriroColors()
	const engine = useSyncEngine()
	const { runtime } = useMobileRuntime()
	const openSheet = useMobileUiStore((s) => s.openSheet)
	const setActiveContextLabel = useMobileUiStore((s) => s.setActiveContextLabel)
	const byUser = useMobileAvailabilityStore((s) => s.byUser)

	const tasks = useCollectionItems(engine.collections.tasks).filter((i) => i.deletedAt === null)
	const statuses = useCollectionItems(engine.collections.projectStatuses)
	const cycles = useCollectionItems(engine.collections.cycles)
	const labels = useCollectionItems(engine.collections.labels)

	const task = useMemo(() => tasks.find((i) => i.id === id || i.identifier === id) ?? null, [id, tasks])

	// Deep-link workspace guard (§3.6): a link carrying another workspace's hint
	// refuses before ANY lookup — never a cross-tenant read or confusing miss.
	const workspaceMismatch =
		typeof workspaceHint === 'string' && workspaceHint.length > 0 && workspaceHint !== engine.workspaceId

	// Cold records: a locally unknown ref resolves once through the api client
	// and is upserted only when still permitted (null means 404/403/offline).
	const [coldState, setColdState] = useState<'idle' | 'loading' | 'unavailable'>('idle')
	useEffect(() => {
		if (task || workspaceMismatch || coldState !== 'idle') return
		if (!runtime || runtime.isPreview || !id) return
		let cancelled = false
		setColdState('loading')
		void runtime.api
			.resolveTaskRef(id)
			.then((resolved) => {
				if (cancelled) return
				if (resolved && resolved.deletedAt === null) {
					engine.collections.tasksManaged.upsertMany([resolved])
					setColdState('idle')
				} else {
					setColdState('unavailable')
				}
			})
			.catch(() => {
				if (!cancelled) setColdState('unavailable')
			})
		return () => {
			cancelled = true
		}
	}, [task, workspaceMismatch, coldState, runtime, id, engine])
	const projectStatuses = useMemo(
		() => (task ? statuses.filter((s) => s.projectId === task.projectId) : []),
		[task, statuses]
	)
	const projectCycles = useMemo(
		() => (task ? cycles.filter((c) => c.projectId === task.projectId) : []),
		[cycles, task]
	)
	const projectLabels = labels
	const subTasks = useMemo(() => (task ? tasks.filter((i) => i.parentId === task.id) : []), [task, tasks])

	const [picker, setPicker] = useState<ActivePicker>('none')
	const [triageBusy, setTriageBusy] = useState(false)
	const [triageError, setTriageError] = useState<string | null>(null)
	const [editingText, setEditingText] = useState(false)
	const [draftTitle, setDraftTitle] = useState('')
	const [draftDescription, setDraftDescription] = useState('')
	const [newSubTitle, setNewSubTitle] = useState('')

	useEffect(() => {
		if (task) {
			setDraftTitle(task.title)
			setDraftDescription(task.descriptionText)
			setActiveContextLabel(task.identifier)
		}
		return () => setActiveContextLabel(null)
	}, [task, setActiveContextLabel])

	if (!task) {
		const state = workspaceMismatch
			? {
					title: 'Wrong workspace',
					description: 'This link belongs to another workspace. Switch workspaces to open it.'
				}
			: coldState === 'loading'
				? { title: 'Loading task…', description: 'Resolving this task from the server.' }
				: {
						title: 'Task unavailable',
						description: 'This task does not exist, was deleted, or you do not have access to it.'
					}
		return (
			<Container edges={['top', 'bottom']}>
				<EmptyStateView
					title={state.title}
					description={state.description}
					actionLabel="Go back"
					onAction={() => router.back()}
				/>
			</Container>
		)
	}

	const currentStatus = projectStatuses.find((s) => s.id === task.statusId)
	const priorityMeta = getPriorityMeta(task.priority)
	const assignee = task.assigneeId ? byUser[task.assigneeId] : null
	const assigneeName =
		assignee?.displayName ?? assignee?.handle ?? (task.assigneeId ? 'Assigned' : 'Unassigned')
	const currentCycle = task.cycleId ? projectCycles.find((c) => c.id === task.cycleId) : null
	const isTriage = task.triageStatus === 'pending'

	async function handleSaveText() {
		if (!task) return
		const nextTitle = draftTitle.trim()
		if (!nextTitle) return
		await engine.updateTask(task.id, {
			title: nextTitle,
			descriptionText: draftDescription
		})
		setEditingText(false)
		void hapticSuccess()
	}

	async function handleAddSubTask() {
		if (!task) return
		const title = newSubTitle.trim()
		if (!title) return
		await engine.createTask({
			projectId: task.projectId,
			parentId: task.id,
			title,
			priority: 3
		})
		setNewSubTitle('')
		void hapticLight()
	}

	// triage writes are CONFIRMED-first — the server response is the
	// state change, failures are visible, and nothing reports success offline.
	// Preview mode may simulate locally; real runtime never pre-mutates.

	async function runTriageAction(
		body: TriageActionBody,
		previewApply: () => void,
		successHaptic: () => void
	) {
		if (!task || triageBusy) return
		if (!runtime) return
		setTriageBusy(true)
		setTriageError(null)
		try {
			if (runtime && !runtime.isPreview) {
				const updated = await runtime.api.triageTask(task.id, body)
				engine.collections.tasksManaged.upsertMany([updated])
			} else {
				previewApply()
			}
			successHaptic()
		} catch {
			// Visible failure — the task row is untouched, no false success.
			setTriageError('Triage update failed. Check your connection and try again.')
		} finally {
			setTriageBusy(false)
		}
	}

	async function handleAcceptTriage() {
		if (!task) return
		const nextStatus =
			projectStatuses.find((st) => st.category === 'unstarted') ??
			projectStatuses.find((st) => st.id !== task.statusId)
		const targetStatusId = nextStatus?.id ?? task.statusId
		await runTriageAction(
			{ action: 'accept', statusId: targetStatusId, version: task.version },
			() => {
				engine.collections.tasksManaged.upsertMany([
					{ ...task, triageStatus: 'accepted', statusId: targetStatusId }
				])
			},
			() => void hapticSuccess()
		)
	}

	async function handleSnoozeTriage() {
		if (!task) return
		const tomorrow = new Date(Date.now() + 86_400_000).toISOString()
		await runTriageAction(
			{ action: 'snooze', until: tomorrow, version: task.version },
			() => {
				engine.collections.tasksManaged.upsertMany([
					{ ...task, triageStatus: 'snoozed', triageSnoozedUntil: tomorrow }
				])
			},
			() => void hapticSelection()
		)
	}

	async function handleDeclineTriage() {
		if (!task) return
		await runTriageAction(
			{ action: 'decline', reason: 'Declined on mobile', version: task.version },
			() => {
				engine.collections.tasksManaged.upsertMany([
					{ ...task, triageStatus: 'declined', triageDeclinedReason: 'Declined on mobile' }
				])
			},
			() => void hapticWarning()
		)
	}

	return (
		<Container
			edges={['bottom']}
			padding="none"
			header={
				<View
					className="flex-row items-center justify-between px-4 pb-2.5 border-b"
					style={{
						paddingTop: Math.max(insets.top, 10) + 4,
						backgroundColor: colors.surface,
						borderBottomColor: colors.border
					}}
				>
					<View className="flex-row items-center gap-2.5">
						<Pressable
							accessibilityRole="button"
							accessibilityLabel="Back"
							hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
							onPress={() => router.back()}
							className="h-10 w-10 rounded-full items-center justify-center"
							style={{ backgroundColor: colors.surfaceSecondary }}
						>
							<ArrowLeft size={17} color={colors.foreground} />
						</Pressable>
						<Text
							className="text-sm font-mono font-bold"
							style={[TABULAR_NUMS_STYLE, { color: colors.foreground }]}
						>
							{task.identifier}
						</Text>
					</View>

					<View className="flex-row items-center gap-2">
						<Pill
							label="Ask AI"
							tone="ai"
							icon={<Sparkles size={12} color={colors.ai} />}
							onPress={() => {
								setActiveContextLabel(task.identifier)
								openSheet('ai')
							}}
						/>
						<Pressable
							accessibilityRole="button"
							accessibilityLabel="Delete task"
							hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
							onPress={() => {
								void hapticWarning()
								Alert.alert(
									'Delete task',
									`${task.identifier} moves to the trash — restorable, no scheduled expiration.`,
									[
										{ text: 'Cancel', style: 'cancel' },
										{
											text: 'Delete',
											style: 'destructive',
											onPress: () => void engine.deleteTask(task.id).then(() => router.back())
										}
									]
								)
							}}
							className="h-10 w-10 rounded-full items-center justify-center"
							style={{ backgroundColor: colors.surfaceSecondary }}
						>
							<Trash2 size={16} color={colors.danger} />
						</Pressable>
					</View>
				</View>
			}
			footer={
				isTriage ? (
					<View
						className="gap-2 px-4 py-3 border-t"
						style={{ backgroundColor: colors.surface, borderTopColor: colors.border }}
					>
						{triageError ? (
							<Text className="text-xs" style={{ color: colors.danger }}>
								{triageError}
							</Text>
						) : null}
						<View className="flex-row items-center gap-2">
							<Pressable
								accessibilityRole="button"
								disabled={triageBusy}
								onPress={() => void handleAcceptTriage()}
								className="flex-1 flex-row items-center justify-center gap-1.5 rounded-2xl py-3 min-h-11"
								style={{ backgroundColor: colors.accent }}
							>
								<CheckCircle2 size={15} color={colors.accentForeground} />
								<Text className="text-xs font-semibold" style={{ color: colors.accentForeground }}>
									Accept
								</Text>
							</Pressable>
							<Pressable
								accessibilityRole="button"
								disabled={triageBusy}
								onPress={() => void handleSnoozeTriage()}
								className="flex-1 flex-row items-center justify-center gap-1.5 rounded-2xl py-3 min-h-11 border"
								style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
							>
								<Clock size={15} color={colors.warning} />
								<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
									Snooze
								</Text>
							</Pressable>
							<Pressable
								accessibilityRole="button"
								disabled={triageBusy}
								onPress={() => void handleDeclineTriage()}
								className="flex-1 flex-row items-center justify-center gap-1.5 rounded-2xl py-3 min-h-11 border"
								style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
							>
								<XCircle size={15} color={colors.danger} />
								<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
									Decline
								</Text>
							</Pressable>
						</View>
					</View>
				) : undefined
			}
		>
			<View className="gap-4 pb-8">
				{/* Scrollable Property Pills */}
				<ScrollView
					horizontal
					showsHorizontalScrollIndicator={false}
					contentContainerClassName="px-4 pt-3 gap-2"
				>
					<Pill
						label={currentStatus?.name ?? 'Status'}
						tone={currentStatus?.category === 'started' ? 'primary' : 'default'}
						onPress={() => setPicker('status')}
					/>
					<Pill label={priorityMeta.label} tone={priorityMeta.tone} onPress={() => setPicker('priority')} />
					<Pill label={assigneeName} onPress={() => setPicker('assignee')} />
					<Pill label={currentCycle?.name ?? 'No cycle'} onPress={() => setPicker('cycle')} />
					<Pill
						label={task.labelIds.length > 0 ? `${task.labelIds.length} labels` : 'Labels'}
						icon={<Tag size={11} color={colors.muted} />}
						onPress={() => setPicker('labels')}
					/>
					{task.estimate !== null ? <Pill label={`${task.estimate} pts`} tabularNums /> : null}
				</ScrollView>

				{/* Reader-first Title & Description (tap to edit) */}
				<View className="px-4 gap-3">
					{editingText ? (
						<View
							className="rounded-2xl p-4 gap-3 border"
							style={{ backgroundColor: colors.surface, borderColor: colors.accent }}
						>
							<TextInput
								value={draftTitle}
								onChangeText={setDraftTitle}
								placeholder="Task title"
								placeholderTextColor={colors.inkTertiary}
								className="text-lg font-bold"
								style={{ color: colors.foreground }}
							/>
							<TextInput
								value={draftDescription}
								onChangeText={setDraftDescription}
								placeholder="Add description..."
								placeholderTextColor={colors.inkTertiary}
								multiline
								textAlignVertical="top"
								className="text-sm leading-6 min-h-24"
								style={{ color: colors.foreground }}
							/>
							<View className="flex-row justify-end gap-2">
								<Pressable
									accessibilityRole="button"
									onPress={() => {
										setDraftTitle(task.title)
										setDraftDescription(task.descriptionText)
										setEditingText(false)
									}}
									className="rounded-xl px-4 py-2.5 min-h-10 border"
									style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
								>
									<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
										Cancel
									</Text>
								</Pressable>
								<Pressable
									accessibilityRole="button"
									onPress={() => void handleSaveText()}
									className="rounded-xl px-4 py-2.5 min-h-10 flex-row items-center gap-1"
									style={{ backgroundColor: colors.accent }}
								>
									<Check size={14} color={colors.accentForeground} />
									<Text className="text-xs font-semibold" style={{ color: colors.accentForeground }}>
										Save
									</Text>
								</Pressable>
							</View>
						</View>
					) : (
						<Pressable
							accessibilityRole="button"
							accessibilityLabel="Edit task title and description"
							onPress={() => {
								void hapticSelection()
								setEditingText(true)
							}}
							className="rounded-2xl p-4 gap-2 border"
							style={{ backgroundColor: colors.surface, borderColor: colors.border }}
						>
							<Text className="text-lg font-bold leading-6" style={{ color: colors.foreground }}>
								{task.title}
							</Text>
							<Text
								className="text-sm leading-6"
								style={{ color: task.descriptionText ? colors.muted : colors.inkTertiary }}
							>
								{task.descriptionText || 'Tap to add description...'}
							</Text>
						</Pressable>
					)}
				</View>

				{/* Sub-tasks */}
				<View className="px-4 gap-2">
					<View className="flex-row items-center justify-between">
						<View className="flex-row items-center gap-2">
							<GitBranch size={15} color={colors.muted} />
							<Text className="text-xs font-bold uppercase tracking-wider" style={{ color: colors.muted }}>
								Sub-tasks ({subTasks.length})
							</Text>
						</View>
					</View>

					{subTasks.map((sub) => {
						const subStatus = projectStatuses.find((s) => s.id === sub.statusId)
						return (
							<Pressable
								key={sub.id}
								accessibilityRole="button"
								onPress={() => router.push(`/task/${sub.id}` as never)}
								className="flex-row items-center justify-between rounded-2xl px-3.5 py-3 min-h-12 border"
								style={{ backgroundColor: colors.surface, borderColor: colors.border }}
							>
								<View className="flex-1 gap-0.5">
									<Text className="text-xs font-mono" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
										{sub.identifier}
									</Text>
									<Text
										numberOfLines={1}
										className="text-sm font-medium"
										style={{ color: colors.foreground }}
									>
										{sub.title}
									</Text>
								</View>
								<View className="flex-row items-center gap-2">
									{subStatus ? (
										<StatusBadge label={subStatus.name} icon={<Check size={10} color={colors.muted} />} />
									) : null}
									<ChevronRight size={15} color={colors.muted} />
								</View>
							</Pressable>
						)
					})}

					<View className="flex-row items-center gap-2 pt-1">
						<TextInput
							value={newSubTitle}
							onChangeText={setNewSubTitle}
							placeholder="Add sub-task..."
							placeholderTextColor={colors.inkTertiary}
							returnKeyType="done"
							onSubmitEditing={() => void handleAddSubTask()}
							className="flex-1 text-xs px-3.5 py-2.5 rounded-xl border"
							style={{
								color: colors.foreground,
								backgroundColor: colors.surfaceSecondary,
								borderColor: colors.border
							}}
						/>
						<Pressable
							accessibilityRole="button"
							accessibilityLabel="Add sub-task"
							disabled={!newSubTitle.trim()}
							onPress={() => void handleAddSubTask()}
							className="h-10 w-10 rounded-xl items-center justify-center"
							style={{ backgroundColor: newSubTitle.trim() ? colors.accent : colors.border }}
						>
							<Plus size={16} color={colors.accentForeground} />
						</Pressable>
					</View>
				</View>
			</View>

			<StatusPickerSheet
				visible={picker === 'status'}
				statuses={projectStatuses}
				selectedStatusId={task.statusId}
				onSelect={(statusId) => void engine.moveTask(task.id, { statusId })}
				onClose={() => setPicker('none')}
			/>
			<PriorityPickerSheet
				visible={picker === 'priority'}
				selectedPriority={task.priority}
				onSelect={(priority) => void engine.updateTask(task.id, { priority })}
				onClose={() => setPicker('none')}
			/>
			<AssigneePickerSheet
				visible={picker === 'assignee'}
				selectedAssigneeId={task.assigneeId}
				onSelect={(assigneeId) => void engine.updateTask(task.id, { assigneeId })}
				onClose={() => setPicker('none')}
			/>
			<CyclePickerSheet
				visible={picker === 'cycle'}
				cycles={projectCycles}
				selectedCycleId={task.cycleId}
				onSelect={(cycleId) => void engine.updateTask(task.id, { cycleId })}
				onClose={() => setPicker('none')}
			/>
			<LabelPickerSheet
				visible={picker === 'labels'}
				labels={projectLabels}
				selectedLabelIds={task.labelIds}
				onToggle={(labelId) => {
					const exists = task.labelIds.includes(labelId)
					const next = exists ? task.labelIds.filter((l) => l !== labelId) : [...task.labelIds, labelId]
					void engine.updateTask(task.id, { labelIds: next })
				}}
				onClose={() => setPicker('none')}
			/>
		</Container>
	)
}

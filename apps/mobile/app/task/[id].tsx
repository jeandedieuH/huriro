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
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native'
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

export default function IssueDetailScreen() {
	const router = useRouter()
	const insets = useSafeAreaInsets()
	const { id } = useLocalSearchParams<{ id: string }>()
	const colors = useHuriroColors()
	const engine = useSyncEngine()
	const { runtime } = useMobileRuntime()
	const openSheet = useMobileUiStore((s) => s.openSheet)
	const setActiveContextLabel = useMobileUiStore((s) => s.setActiveContextLabel)
	const byUser = useMobileAvailabilityStore((s) => s.byUser)

	const issues = useCollectionItems(engine.collections.issues).filter((i) => i.deletedAt === null)
	const statuses = useCollectionItems(engine.collections.projectStatuses)
	const cycles = useCollectionItems(engine.collections.cycles)
	const labels = useCollectionItems(engine.collections.labels)

	const issue = useMemo(() => issues.find((i) => i.id === id || i.identifier === id) ?? null, [id, issues])
	const projectStatuses = useMemo(
		() => (issue ? statuses.filter((s) => s.projectId === issue.projectId) : []),
		[issue, statuses]
	)
	const projectCycles = useMemo(
		() => (issue ? cycles.filter((c) => c.projectId === issue.projectId) : []),
		[cycles, issue]
	)
	const projectLabels = labels
	const subIssues = useMemo(
		() => (issue ? issues.filter((i) => i.parentId === issue.id) : []),
		[issue, issues]
	)

	const [picker, setPicker] = useState<ActivePicker>('none')
	const [editingText, setEditingText] = useState(false)
	const [draftTitle, setDraftTitle] = useState('')
	const [draftDescription, setDraftDescription] = useState('')
	const [newSubTitle, setNewSubTitle] = useState('')

	useEffect(() => {
		if (issue) {
			setDraftTitle(issue.title)
			setDraftDescription(issue.descriptionText)
			setActiveContextLabel(issue.identifier)
		}
		return () => setActiveContextLabel(null)
	}, [issue, setActiveContextLabel])

	if (!issue) {
		return (
			<Container edges={['top', 'bottom']}>
				<EmptyStateView
					title="Issue not found"
					description="This issue may have been deleted or not yet synced."
					actionLabel="Go back"
					onAction={() => router.back()}
				/>
			</Container>
		)
	}

	const currentStatus = projectStatuses.find((s) => s.id === issue.statusId)
	const priorityMeta = getPriorityMeta(issue.priority)
	const assignee = issue.assigneeId ? byUser[issue.assigneeId] : null
	const assigneeName =
		assignee?.displayName ?? assignee?.handle ?? (issue.assigneeId ? 'Assigned' : 'Unassigned')
	const currentCycle = issue.cycleId ? projectCycles.find((c) => c.id === issue.cycleId) : null
	const isTriage = issue.triageStatus === 'pending'

	async function handleSaveText() {
		if (!issue) return
		const nextTitle = draftTitle.trim()
		if (!nextTitle) return
		await engine.updateIssue(issue.id, {
			title: nextTitle,
			descriptionText: draftDescription
		})
		setEditingText(false)
		void hapticSuccess()
	}

	async function handleAddSubIssue() {
		if (!issue) return
		const title = newSubTitle.trim()
		if (!title) return
		await engine.createIssue({
			projectId: issue.projectId,
			parentId: issue.id,
			title,
			priority: 3
		})
		setNewSubTitle('')
		void hapticLight()
	}

	async function handleAcceptTriage() {
		if (!issue) return
		const nextStatus =
			projectStatuses.find((s) => s.category === 'unstarted') ??
			projectStatuses.find((s) => s.id !== issue.statusId)
		const targetStatusId = nextStatus?.id ?? issue.statusId
		engine.collections.issuesManaged.upsertMany([
			{ ...issue, triageStatus: 'accepted', statusId: targetStatusId }
		])
		if (runtime && !runtime.isPreview) {
			await runtime.api
				.triageIssue(issue.id, {
					action: 'accept',
					statusId: targetStatusId,
					version: issue.version
				})
				.catch(() => {})
		}
		void hapticSuccess()
	}

	async function handleSnoozeTriage() {
		if (!issue) return
		const tomorrow = new Date(Date.now() + 86_400_000).toISOString()
		engine.collections.issuesManaged.upsertMany([
			{ ...issue, triageStatus: 'snoozed', triageSnoozedUntil: tomorrow }
		])
		if (runtime && !runtime.isPreview) {
			await runtime.api
				.triageIssue(issue.id, {
					action: 'snooze',
					until: tomorrow,
					version: issue.version
				})
				.catch(() => {})
		}
		void hapticSelection()
	}

	async function handleDeclineTriage() {
		if (!issue) return
		engine.collections.issuesManaged.upsertMany([
			{ ...issue, triageStatus: 'declined', triageDeclinedReason: 'Declined on mobile' }
		])
		if (runtime && !runtime.isPreview) {
			await runtime.api
				.triageIssue(issue.id, {
					action: 'decline',
					reason: 'Declined on mobile',
					version: issue.version
				})
				.catch(() => {})
		}
		void hapticWarning()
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
							{issue.identifier}
						</Text>
					</View>

					<View className="flex-row items-center gap-2">
						<Pill
							label="Ask AI"
							tone="ai"
							icon={<Sparkles size={12} color={colors.ai} />}
							onPress={() => {
								setActiveContextLabel(issue.identifier)
								openSheet('ai')
							}}
						/>
						<Pressable
							accessibilityRole="button"
							accessibilityLabel="Delete issue"
							hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
							onPress={() => {
								void hapticWarning()
								void engine.deleteIssue(issue.id).then(() => router.back())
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
						className="flex-row items-center gap-2 px-4 py-3 border-t"
						style={{ backgroundColor: colors.surface, borderTopColor: colors.border }}
					>
						<Pressable
							accessibilityRole="button"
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
						label={issue.labelIds.length > 0 ? `${issue.labelIds.length} labels` : 'Labels'}
						icon={<Tag size={11} color={colors.muted} />}
						onPress={() => setPicker('labels')}
					/>
					{issue.estimate !== null ? <Pill label={`${issue.estimate} pts`} tabularNums /> : null}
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
								placeholder="Issue title"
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
										setDraftTitle(issue.title)
										setDraftDescription(issue.descriptionText)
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
							accessibilityLabel="Edit issue title and description"
							onPress={() => {
								void hapticSelection()
								setEditingText(true)
							}}
							className="rounded-2xl p-4 gap-2 border"
							style={{ backgroundColor: colors.surface, borderColor: colors.border }}
						>
							<Text className="text-lg font-bold leading-6" style={{ color: colors.foreground }}>
								{issue.title}
							</Text>
							<Text
								className="text-sm leading-6"
								style={{ color: issue.descriptionText ? colors.muted : colors.inkTertiary }}
							>
								{issue.descriptionText || 'Tap to add description...'}
							</Text>
						</Pressable>
					)}
				</View>

				{/* Sub-issues */}
				<View className="px-4 gap-2">
					<View className="flex-row items-center justify-between">
						<View className="flex-row items-center gap-2">
							<GitBranch size={15} color={colors.muted} />
							<Text className="text-xs font-bold uppercase tracking-wider" style={{ color: colors.muted }}>
								Sub-issues ({subIssues.length})
							</Text>
						</View>
					</View>

					{subIssues.map((sub) => {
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
							placeholder="Add sub-issue..."
							placeholderTextColor={colors.inkTertiary}
							returnKeyType="done"
							onSubmitEditing={() => void handleAddSubIssue()}
							className="flex-1 text-xs px-3.5 py-2.5 rounded-xl border"
							style={{
								color: colors.foreground,
								backgroundColor: colors.surfaceSecondary,
								borderColor: colors.border
							}}
						/>
						<Pressable
							accessibilityRole="button"
							accessibilityLabel="Add sub-issue"
							disabled={!newSubTitle.trim()}
							onPress={() => void handleAddSubIssue()}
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
				selectedStatusId={issue.statusId}
				onSelect={(statusId) => void engine.moveIssue(issue.id, { statusId })}
				onClose={() => setPicker('none')}
			/>
			<PriorityPickerSheet
				visible={picker === 'priority'}
				selectedPriority={issue.priority}
				onSelect={(priority) => void engine.updateIssue(issue.id, { priority })}
				onClose={() => setPicker('none')}
			/>
			<AssigneePickerSheet
				visible={picker === 'assignee'}
				selectedAssigneeId={issue.assigneeId}
				onSelect={(assigneeId) => void engine.updateIssue(issue.id, { assigneeId })}
				onClose={() => setPicker('none')}
			/>
			<CyclePickerSheet
				visible={picker === 'cycle'}
				cycles={projectCycles}
				selectedCycleId={issue.cycleId}
				onSelect={(cycleId) => void engine.updateIssue(issue.id, { cycleId })}
				onClose={() => setPicker('none')}
			/>
			<LabelPickerSheet
				visible={picker === 'labels'}
				labels={projectLabels}
				selectedLabelIds={issue.labelIds}
				onToggle={(labelId) => {
					const exists = issue.labelIds.includes(labelId)
					const next = exists ? issue.labelIds.filter((l) => l !== labelId) : [...issue.labelIds, labelId]
					void engine.updateIssue(issue.id, { labelIds: next })
				}}
				onClose={() => setPicker('none')}
			/>
		</Container>
	)
}

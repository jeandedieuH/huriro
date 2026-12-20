import type {
	CycleDto,
	LabelDto,
	ProjectDto,
	ProjectLabelLinkDto,
	ProjectModuleDto,
	ProjectStatusDto,
	ProjectTaskTypeDto,
	TaskDto
} from '@huriro/contracts'
import { resolveProjectLabels, useSyncEngine } from '@huriro/sync-client'
import { Plus, Tag } from 'lucide-react-native'
import { useMemo, useState } from 'react'
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { hapticSuccess } from '../../lib/haptics'
import { useMobileRuntime } from '../../lib/runtime-context'
import { useHuriroColors } from '../../lib/theme'
import { useMobileAvailabilityStore } from '../../stores/availability-store'
import { ModalSheet, Pill } from '../ui'
import { resolveSwatchColor } from './color-swatch'
import {
	DatePickerSheet,
	EstimatePickerSheet,
	ModulePickerSheet,
	SecondaryAssigneesPickerSheet,
	TaskTypePickerSheet
} from './extended-pickers'
import {
	AssigneePickerSheet,
	CyclePickerSheet,
	LabelPickerSheet,
	PriorityPickerSheet,
	StatusPickerSheet
} from './property-pickers'
import { getPriorityMeta } from './task-helpers'

interface CreateTaskSheetProps {
	readonly visible: boolean
	readonly initialProjectId?: string | null
	readonly initialCycleId?: string | null
	readonly initialTriage?: boolean
	readonly projects: readonly ProjectDto[]
	readonly statuses: readonly ProjectStatusDto[]
	readonly cycles: readonly CycleDto[]
	readonly labels: readonly LabelDto[]
	readonly projectLabelLinks: readonly ProjectLabelLinkDto[]
	readonly modules: readonly ProjectModuleDto[]
	readonly taskTypes: readonly ProjectTaskTypeDto[]
	readonly onClose: () => void
	readonly onCreated?: (task: TaskDto) => void
}

type ActivePicker =
	| 'none'
	| 'status'
	| 'priority'
	| 'assignee'
	| 'secondary'
	| 'cycle'
	| 'labels'
	| 'modules'
	| 'type'
	| 'due'
	| 'estimate'

export function CreateTaskSheet({
	visible,
	initialProjectId,
	initialCycleId,
	initialTriage = false,
	projects,
	statuses,
	cycles,
	labels,
	projectLabelLinks,
	modules,
	taskTypes,
	onClose,
	onCreated
}: CreateTaskSheetProps) {
	const engine = useSyncEngine()
	const { runtime } = useMobileRuntime()
	const colors = useHuriroColors()
	const byUser = useMobileAvailabilityStore((s) => s.byUser)

	const activeProjects = useMemo(() => projects.filter((p) => p.archivedAt === null), [projects])
	const [projectId, setProjectId] = useState<string | null>(
		initialProjectId ?? (activeProjects.length === 1 ? (activeProjects[0]?.id ?? null) : null)
	)
	const [title, setTitle] = useState('')
	const [description, setDescription] = useState('')
	const [statusId, setStatusId] = useState<string | null>(null)
	const [priority, setPriority] = useState(2)
	const [assigneeId, setAssigneeId] = useState<string | null>(null)
	const [secondaryIds, setSecondaryIds] = useState<string[]>([])
	const [cycleId, setCycleId] = useState<string | null>(initialCycleId ?? null)
	const [dueDate, setDueDate] = useState<string | null>(null)
	const [estimate, setEstimate] = useState<number | null>(null)
	const [labelIds, setLabelIds] = useState<string[]>([])
	const [moduleIds, setModuleIds] = useState<string[]>([])
	const [typeId, setTypeId] = useState<string | null>(null)
	const [picker, setPicker] = useState<ActivePicker>('none')
	const [saving, setSaving] = useState(false)
	const [error, setError] = useState<string | null>(null)

	const selectedProject = activeProjects.find((p) => p.id === projectId) ?? null
	const projectStatuses = statuses.filter((s) => s.projectId === projectId)
	const projectCycles = cycles.filter((c) => c.projectId === projectId)
	const projectModules = modules.filter((m) => m.projectId === projectId && m.archivedAt === null)
	const projectTaskTypes = taskTypes.filter((tt) => tt.projectId === projectId && tt.archivedAt === null)
	const availableLabels = resolveProjectLabels(selectedProject, labels, projectLabelLinks)

	const activeStatus =
		projectStatuses.find((s) => s.id === statusId) ?? projectStatuses.find((s) => s.isDefault) ?? null
	const activeType =
		projectTaskTypes.find((tt) => tt.id === typeId) ?? projectTaskTypes.find((tt) => tt.isDefault) ?? null

	function resetAndClose() {
		setTitle('')
		setDescription('')
		setStatusId(null)
		setPriority(2)
		setAssigneeId(null)
		setSecondaryIds([])
		setCycleId(initialCycleId ?? null)
		setDueDate(null)
		setEstimate(null)
		setLabelIds([])
		setModuleIds([])
		setTypeId(null)
		setError(null)
		setPicker('none')
		onClose()
	}

	async function handleCreate() {
		if (!title.trim() || !projectId || saving) return
		setSaving(true)
		setError(null)
		try {
			const created = await engine.createTask({
				projectId,
				title: title.trim(),
				...(description.trim() ? { descriptionText: description.trim() } : {}),
				...(statusId ? { statusId } : {}),
				priority,
				...(assigneeId ? { assigneeId, assigneeType: 'user' as const } : {}),
				...(secondaryIds.length > 0 ? { secondaryAssigneeIds: secondaryIds } : {}),
				...(cycleId ? { cycleId } : {}),
				...(dueDate ? { dueDate } : {}),
				...(estimate !== null ? { estimate } : {}),
				...(labelIds.length > 0 ? { labelIds } : {}),
				...(typeId ? { typeId } : {}),
				...(initialTriage ? { triage: true } : {})
			})
			if (moduleIds.length > 0 && runtime && !runtime.isPreview) {
				await runtime.api.setTaskModules(created.id, { moduleIds, version: created.version }).catch(() => {})
			}
			void hapticSuccess()
			onCreated?.(created)
			resetAndClose()
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Unable to create task.')
		} finally {
			setSaving(false)
		}
	}

	const assigneeName = assigneeId ? (byUser[assigneeId]?.displayName ?? 'Assigned') : 'Assignee'

	return (
		<ModalSheet visible={visible} title="New Task" onClose={resetAndClose}>
			<View className="gap-3.5">
				{activeProjects.length > 1 ? (
					<View className="gap-1.5">
						<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
							Project
						</Text>
						<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-1.5">
							{activeProjects.map((p) => (
								<Pill
									key={p.id}
									label={`${p.icon ? `${p.icon} ` : ''}${p.name}`}
									active={projectId === p.id}
									onPress={() => {
										setProjectId(p.id)
										setStatusId(null)
										setCycleId(null)
										setModuleIds([])
										setTypeId(null)
									}}
								/>
							))}
						</ScrollView>
					</View>
				) : null}

				<TextInput
					value={title}
					onChangeText={setTitle}
					placeholder="Task title"
					placeholderTextColor={colors.inkTertiary}
					className="text-base font-semibold px-3.5 py-3 rounded-xl border"
					style={{
						color: colors.foreground,
						backgroundColor: colors.surfaceSecondary,
						borderColor: colors.border
					}}
				/>

				<TextInput
					value={description}
					onChangeText={setDescription}
					placeholder="Description (optional)"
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

				{projectId ? (
					<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-1.5">
						<Pill
							label={activeStatus?.name ?? 'Status'}
							icon={
								activeStatus ? (
									<View
										className="h-2 w-2 rounded-full"
										style={{ backgroundColor: resolveSwatchColor(activeStatus.color, colors) }}
									/>
								) : undefined
							}
							onPress={() => setPicker('status')}
						/>
						{projectTaskTypes.length > 0 ? (
							<Pill label={activeType?.name ?? 'Type'} onPress={() => setPicker('type')} />
						) : null}
						<Pill
							label={getPriorityMeta(priority).label}
							tone={getPriorityMeta(priority).tone}
							onPress={() => setPicker('priority')}
						/>
						<Pill label={assigneeName} onPress={() => setPicker('assignee')} />
						{secondaryIds.length > 0 ? (
							<Pill label={`+${secondaryIds.length} collab`} onPress={() => setPicker('secondary')} />
						) : (
							<Pill label="+ Collab" onPress={() => setPicker('secondary')} />
						)}
						<Pill label={dueDate ?? 'Due date'} onPress={() => setPicker('due')} />
						{selectedProject && selectedProject.estimatePreset !== 'none' ? (
							<Pill
								label={estimate !== null ? `${estimate} pts` : 'Estimate'}
								tabularNums
								onPress={() => setPicker('estimate')}
							/>
						) : null}
						<Pill
							label={projectCycles.find((c) => c.id === cycleId)?.name ?? 'Cycle'}
							onPress={() => setPicker('cycle')}
						/>
						{projectModules.length > 0 ? (
							<Pill
								label={moduleIds.length > 0 ? `${moduleIds.length} modules` : 'Modules'}
								onPress={() => setPicker('modules')}
							/>
						) : null}
						<Pill
							label={labelIds.length > 0 ? `${labelIds.length} labels` : 'Labels'}
							icon={<Tag size={11} color={colors.muted} />}
							onPress={() => setPicker('labels')}
						/>
					</ScrollView>
				) : null}

				{error ? (
					<Text className="text-xs" style={{ color: colors.danger }}>
						{error}
					</Text>
				) : null}

				<Pressable
					accessibilityRole="button"
					disabled={!title.trim() || !projectId || saving}
					onPress={() => void handleCreate()}
					className="flex-row items-center justify-center gap-1.5 rounded-2xl py-3.5 min-h-12"
					style={{ backgroundColor: title.trim() && projectId ? colors.accent : colors.border }}
				>
					<Plus size={16} color={colors.accentForeground} />
					<Text className="text-sm font-semibold" style={{ color: colors.accentForeground }}>
						{saving ? 'Creating…' : 'Create task'}
					</Text>
				</Pressable>
			</View>

			<StatusPickerSheet
				visible={picker === 'status'}
				statuses={projectStatuses}
				selectedStatusId={activeStatus?.id ?? null}
				onSelect={setStatusId}
				onClose={() => setPicker('none')}
			/>
			<PriorityPickerSheet
				visible={picker === 'priority'}
				selectedPriority={priority}
				onSelect={setPriority}
				onClose={() => setPicker('none')}
			/>
			<AssigneePickerSheet
				visible={picker === 'assignee'}
				selectedAssigneeId={assigneeId}
				onSelect={setAssigneeId}
				onClose={() => setPicker('none')}
			/>
			<SecondaryAssigneesPickerSheet
				visible={picker === 'secondary'}
				primaryAssigneeId={assigneeId}
				selectedIds={secondaryIds}
				onToggle={(uid) =>
					setSecondaryIds((prev) => (prev.includes(uid) ? prev.filter((x) => x !== uid) : [...prev, uid]))
				}
				onClose={() => setPicker('none')}
			/>
			<CyclePickerSheet
				visible={picker === 'cycle'}
				cycles={projectCycles}
				selectedCycleId={cycleId}
				onSelect={setCycleId}
				onClose={() => setPicker('none')}
			/>
			<LabelPickerSheet
				visible={picker === 'labels'}
				labels={availableLabels}
				selectedLabelIds={labelIds}
				onToggle={(lid) =>
					setLabelIds((prev) => (prev.includes(lid) ? prev.filter((x) => x !== lid) : [...prev, lid]))
				}
				onClose={() => setPicker('none')}
			/>
			<ModulePickerSheet
				visible={picker === 'modules'}
				modules={projectModules}
				selectedModuleIds={moduleIds}
				onToggle={(mid) =>
					setModuleIds((prev) => (prev.includes(mid) ? prev.filter((x) => x !== mid) : [...prev, mid]))
				}
				onClose={() => setPicker('none')}
			/>
			<TaskTypePickerSheet
				visible={picker === 'type'}
				taskTypes={projectTaskTypes}
				selectedTypeId={activeType?.id ?? null}
				onSelect={setTypeId}
				onClose={() => setPicker('none')}
			/>
			<DatePickerSheet
				visible={picker === 'due'}
				selectedDate={dueDate}
				onSelect={setDueDate}
				onClose={() => setPicker('none')}
			/>
			<EstimatePickerSheet
				visible={picker === 'estimate'}
				preset={selectedProject?.estimatePreset ?? 'points'}
				selectedEstimate={estimate}
				onSelect={setEstimate}
				onClose={() => setPicker('none')}
			/>
		</ModalSheet>
	)
}

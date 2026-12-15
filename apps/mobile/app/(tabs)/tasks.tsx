import type { ProjectStatusDto, TaskDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import {
	boardColumns,
	categoryOfColumnId,
	evaluateTaskView,
	isSyntheticColumnId,
	resolveCategoryTarget,
	useCollectionItems,
	usePendingMutations,
	useSyncEngine
} from '@huriro/sync-client'
import { useRouter } from 'expo-router'
import { Calendar, CheckSquare, ChevronDown, Kanban, List, Plus, Search } from 'lucide-react-native'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Pressable, Text, TextInput, View } from 'react-native'
import { Container } from '../../src/components/app/container'
import { BulkActionBar } from '../../src/components/tasks/bulk-action-bar'
import { PriorityPickerSheet, StatusPickerSheet } from '../../src/components/tasks/property-pickers'
import { ScopeSwitcherSheet } from '../../src/components/tasks/scope-switcher-sheet'
import { SnapBoardView } from '../../src/components/tasks/snap-board-view'
import {
	filterTasksByScope,
	groupMyWorkTasks,
	resolveScopeLabel,
	type TaskScope
} from '../../src/components/tasks/task-helpers'
import { TaskRow } from '../../src/components/tasks/task-row'
import { WeekCalendarView } from '../../src/components/tasks/week-calendar-view'
import { EmptyStateView, FlashList, ModalSheet, Pill } from '../../src/components/ui'
import { hapticLight, hapticSelection, hapticSuccess } from '../../src/lib/haptics'
import { useHuriroColors } from '../../src/lib/theme'

type TaskViewMode = 'list' | 'board' | 'calendar'

type ListRowItem =
	| { readonly kind: 'header'; readonly id: string; readonly title: string; readonly count: number }
	| { readonly kind: 'task'; readonly id: string; readonly task: TaskDto }

export default function TasksTabScreen() {
	const router = useRouter()
	const engine = useSyncEngine()
	const colors = useHuriroColors()

	const allTasks = useCollectionItems(engine.collections.tasks).filter((i) => i.deletedAt === null)
	const projects = useCollectionItems(engine.collections.projects)
	const statuses = useCollectionItems(engine.collections.projectStatuses)
	const cycles = useCollectionItems(engine.collections.cycles)
	const initiatives = useCollectionItems(engine.collections.initiatives)
	const savedViews = useCollectionItems(engine.collections.savedViews)
	const pendingMutations = usePendingMutations()

	const [scope, setScope] = useState<TaskScope>({ kind: 'my-work' })
	const [viewMode, setViewMode] = useState<TaskViewMode>('list')
	const [scopeSheetOpen, setScopeSheetOpen] = useState(false)
	const [showSearch, setShowSearch] = useState(false)
	const [search, setSearch] = useState('')
	const [draftTitle, setDraftTitle] = useState('')
	const [creating, setCreating] = useState(false)
	const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
	const [bulkPicker, setBulkPicker] = useState<'none' | 'status' | 'priority'>('none')
	const [projectPickOpen, setProjectPickOpen] = useState(false)
	const [addStatusPick, setAddStatusPick] = useState<{
		projectId: string
		choices: readonly ProjectStatusDto[]
	} | null>(null)
	const pendingAddStatusRef = useRef<string | undefined>(undefined)

	// Hidden rows must never be mutated invisibly: changing the scope, layout
	// or search drops the multi-selection.
	useEffect(() => {
		// scope/viewMode/search are intentional invalidation triggers — the
		// effect body only clears selection, the deps cause the re-run.
		void scope
		void viewMode
		void search
		setSelectedIds(new Set())
	}, [scope, viewMode, search])

	const pendingIds = useMemo(
		() => new Set(pendingMutations.map((m) => m.envelope.entityId)),
		[pendingMutations]
	)
	const statusById = useMemo(() => new Map(statuses.map((s) => [s.id, s])), [statuses])

	const subTaskStats = useMemo(() => {
		const map = new Map<string, { done: number; total: number }>()
		for (const task of allTasks) {
			if (!task.parentId) continue
			const cur = map.get(task.parentId) ?? { done: 0, total: 0 }
			cur.total++
			if (statusById.get(task.statusId)?.category === 'completed') cur.done++
			map.set(task.parentId, cur)
		}
		return map
	}, [allTasks, statusById])

	const scopedTasks = useMemo(() => {
		const base = filterTasksByScope(
			allTasks,
			statuses,
			scope,
			engine.currentUserId,
			initiatives,
			savedViews,
			projects
		)
		const q = search.trim().toLowerCase()
		if (!q) return base
		return base.filter((i) => i.title.toLowerCase().includes(q) || i.identifier.toLowerCase().includes(q))
	}, [allTasks, engine.currentUserId, initiatives, projects, savedViews, scope, search, statuses])

	const listRows = useMemo<ListRowItem[]>(() => {
		if (scope.kind === 'my-work' && !search.trim()) {
			const groups = groupMyWorkTasks(scopedTasks, statuses, engine.currentUserId)
			const flat: ListRowItem[] = []
			for (const g of groups) {
				flat.push({ kind: 'header', id: `hdr-${g.key}`, title: g.title, count: g.items.length })
				for (const item of g.items) {
					flat.push({ kind: 'task', id: item.id, task: item })
				}
			}
			return flat
		}
		return scopedTasks.map((task) => ({ kind: 'task', id: task.id, task }))
	}, [engine.currentUserId, scope.kind, scopedTasks, search, statuses])

	const viewProblem = useMemo(() => {
		if (scope.kind !== 'view') return null
		const view = savedViews.find((v) => v.id === scope.id)
		if (!view) return 'missing' as const
		const res = evaluateTaskView({
			tasks: allTasks,
			statuses,
			view,
			currentUserId: engine.currentUserId,
			now: new Date()
		})
		return res.invalid ? ('invalid' as const) : null
	}, [allTasks, engine.currentUserId, savedViews, scope, statuses])

	const scopeLabel = resolveScopeLabel(scope, { projects, cycles, initiatives, views: savedViews })
	const activeProjects = useMemo(() => projects.filter((p) => p.archivedAt === null), [projects])

	// project scope uses the exact workflow; every other scope pools the
	// statuses of all ACTIVE projects — never the first project's ids.
	const scopedStatuses = useMemo(() => {
		if (scope.kind === 'project') return statuses.filter((s) => s.projectId === scope.id)
		const participating = new Set(activeProjects.map((p) => p.id))
		return statuses.filter((s) => participating.has(s.projectId))
	}, [activeProjects, scope, statuses])

	const columns = useMemo(
		() => boardColumns(scopedStatuses, scope.kind === 'project' ? scope.id : null),
		[scopedStatuses, scope]
	)

	// the quick-add destination is the scoped project, the cycle's OWNING
	// project, or the single active project. Anything ambiguous asks — there is
	// no first-project fallback.
	function resolveAddProjectId(): string | null {
		if (scope.kind === 'project') return scope.id
		if (scope.kind === 'cycle') return cycles.find((c) => c.id === scope.id)?.projectId ?? null
		if (activeProjects.length === 1) return activeProjects[0]?.id ?? null
		return null
	}

	async function handleAddTask(statusId?: string, forcedProjectId?: string) {
		const title = draftTitle.trim()
		if (!title || creating) return
		const projectId = forcedProjectId ?? resolveAddProjectId()
		if (!projectId) {
			// Ambiguous destination: ask for the project instead of guessing.
			if (activeProjects.length > 1) {
				pendingAddStatusRef.current = statusId
				setProjectPickOpen(true)
			}
			return
		}
		// Synthetic category column keys resolve inside the TARGET project —
		// never written into the mutation themselves.
		let concreteStatusId: string | undefined = statusId
		if (statusId && isSyntheticColumnId(statusId)) {
			const category = categoryOfColumnId(statusId)
			const resolution = category ? resolveCategoryTarget(statuses, projectId, category) : null
			if (resolution?.kind === 'single') concreteStatusId = resolution.status.id
			else if (resolution?.kind === 'ambiguous') {
				// Never guess among multiple states: ask the user explicitly.
				setAddStatusPick({ projectId, choices: resolution.choices })
				return
			} else {
				// No matching state in the target project — reject rather than
				// silently writing to the project default.
				return
			}
		}
		setCreating(true)
		try {
			await engine.createTask({
				projectId,
				title,
				priority: 2,
				...(concreteStatusId ? { statusId: concreteStatusId } : {}),
				...(scope.kind === 'cycle' ? { cycleId: scope.id } : {}),
				...(scope.kind === 'triage' ? { triage: true } : {})
			})
			setDraftTitle('')
			void hapticSuccess()
		} finally {
			setCreating(false)
		}
	}

	function toggleSelect(task: TaskDto) {
		setSelectedIds((prev) => {
			const next = new Set(prev)
			if (next.has(task.id)) next.delete(task.id)
			else next.add(task.id)
			return next
		})
	}

	function handleQuickCycleStatus(task: TaskDto) {
		const projStatuses = statuses
			.filter((s) => s.projectId === task.projectId)
			.sort((a, b) => (a.position < b.position ? -1 : a.position > b.position ? 1 : 0))
		if (projStatuses.length < 2) return
		const idx = projStatuses.findIndex((s) => s.id === task.statusId)
		const nextStatus = projStatuses[(idx + 1) % projStatuses.length]
		if (nextStatus) {
			void engine.moveTask(task.id, { statusId: nextStatus.id })
		}
	}

	function visibleSelectedIds(): string[] {
		const visible = new Set(scopedTasks.map((i) => i.id))
		return [...selectedIds].filter((id) => visible.has(id))
	}

	// status writes are single-project — mixed selections are rejected
	// with an explanation instead of writing foreign states.
	function selectionSingleProjectId(): string | null {
		const projectsInSelection = new Set(
			visibleSelectedIds()
				.map((id) => scopedTasks.find((i) => i.id === id)?.projectId)
				.filter((v): v is string => v !== undefined)
		)
		return projectsInSelection.size === 1 ? ([...projectsInSelection][0] ?? null) : null
	}

	async function applyBulkStatus(statusId: string) {
		const ids = visibleSelectedIds()
		setSelectedIds(new Set())
		for (const id of ids) {
			await engine.updateTask(id, { statusId })
		}
	}

	async function applyBulkPriority(priority: number) {
		const ids = visibleSelectedIds()
		setSelectedIds(new Set())
		for (const id of ids) {
			await engine.updateTask(id, { priority })
		}
	}

	async function applyBulkDelete() {
		const ids = visibleSelectedIds()
		setSelectedIds(new Set())
		for (const id of ids) {
			await engine.deleteTask(id)
		}
	}

	return (
		<Container
			scroll={false}
			padding="none"
			header={
				<View className="px-4 pt-2.5 pb-2 gap-2.5 border-b" style={{ borderBottomColor: colors.border }}>
					<View className="flex-row items-center justify-between gap-2">
						<Pill
							label={scopeLabel}
							active
							trailingIcon={<ChevronDown size={13} color={colors.accentForeground} />}
							onPress={() => setScopeSheetOpen(true)}
						/>

						<View className="flex-row items-center gap-1.5">
							<Pill
								label="List"
								active={viewMode === 'list'}
								icon={<List size={12} color={viewMode === 'list' ? colors.accentForeground : colors.muted} />}
								onPress={() => setViewMode('list')}
							/>
							<Pill
								label="Board"
								active={viewMode === 'board'}
								icon={
									<Kanban size={12} color={viewMode === 'board' ? colors.accentForeground : colors.muted} />
								}
								onPress={() => setViewMode('board')}
							/>
							<Pill
								label="Cal"
								active={viewMode === 'calendar'}
								icon={
									<Calendar
										size={12}
										color={viewMode === 'calendar' ? colors.accentForeground : colors.muted}
									/>
								}
								onPress={() => setViewMode('calendar')}
							/>
							<Pressable
								accessibilityRole="button"
								accessibilityLabel="Filter tasks"
								hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
								onPress={() => {
									void hapticSelection()
									setShowSearch((prev) => !prev)
								}}
								className="h-9 w-9 rounded-full items-center justify-center border"
								style={{
									backgroundColor: showSearch ? `${colors.accent}18` : colors.surfaceSecondary,
									borderColor: showSearch ? colors.accent : colors.border
								}}
							>
								<Search size={14} color={showSearch ? colors.accent : colors.foreground} />
							</Pressable>
						</View>
					</View>

					{showSearch ? (
						<TextInput
							value={search}
							onChangeText={setSearch}
							placeholder={t('mobile.tasks.filter-placeholder')}
							placeholderTextColor={colors.inkTertiary}
							className="text-sm px-3.5 py-2.5 rounded-2xl border"
							style={{
								color: colors.foreground,
								backgroundColor: colors.surfaceSecondary,
								borderColor: colors.border
							}}
						/>
					) : null}

					<View className="flex-row items-center gap-2">
						<TextInput
							value={draftTitle}
							onChangeText={setDraftTitle}
							placeholder={t('mobile.tasks.quick-title-placeholder')}
							placeholderTextColor={colors.inkTertiary}
							returnKeyType="done"
							onSubmitEditing={() => void handleAddTask()}
							className="flex-1 text-sm px-3.5 py-2.5 rounded-2xl border"
							style={{
								color: colors.foreground,
								backgroundColor: colors.surfaceSecondary,
								borderColor: colors.border
							}}
						/>
						<Pressable
							accessibilityRole="button"
							accessibilityLabel={t('mobile.tasks.add')}
							disabled={!draftTitle.trim() || creating}
							onPress={() => {
								void hapticLight()
								void handleAddTask()
							}}
							className="h-11 px-3.5 rounded-2xl flex-row items-center gap-1"
							style={{ backgroundColor: draftTitle.trim() ? colors.accent : colors.border }}
						>
							<Plus size={15} color={colors.accentForeground} />
							<Text className="text-xs font-semibold" style={{ color: colors.accentForeground }}>
								{t('mobile.tasks.add')}
							</Text>
						</Pressable>
					</View>
				</View>
			}
		>
			{viewMode === 'list' ? (
				<View className="flex-1">
					<FlashList
						data={listRows}
						keyExtractor={(item) => item.id}
						contentContainerClassName="p-4 pt-3 pb-28"
						renderItem={({ item }) => {
							if (item.kind === 'header') {
								return (
									<View className="flex-row items-center justify-between pt-2 pb-1.5 px-1">
										<Text
											className="text-xs font-bold uppercase tracking-wider"
											style={{ color: colors.muted }}
										>
											{item.title}
										</Text>
										<Text className="text-xs" style={{ color: colors.muted }}>
											{item.count}
										</Text>
									</View>
								)
							}
							const task = item.task
							const inSelectionMode = selectedIds.size > 0
							return (
								<TaskRow
									task={task}
									status={statusById.get(task.statusId)}
									subTaskSummary={subTaskStats.get(task.id)}
									pendingSync={pendingIds.has(task.id)}
									selected={selectedIds.has(task.id)}
									selectionMode={inSelectionMode}
									onPress={(pressed) => {
										if (inSelectionMode) toggleSelect(pressed)
										else router.push(`/task/${pressed.id}` as never)
									}}
									onLongPress={toggleSelect}
									onQuickCycleStatus={handleQuickCycleStatus}
								/>
							)
						}}
						ListEmptyComponent={
							<EmptyStateView
								icon={<CheckSquare size={22} color={colors.muted} />}
								title={
									viewProblem ? t(`mobile.tasks.view-${viewProblem}-title`) : t('mobile.tasks.empty-title')
								}
								description={
									viewProblem
										? t(`mobile.tasks.view-${viewProblem}-description`)
										: t('mobile.tasks.empty-description')
								}
							/>
						}
					/>

					<BulkActionBar
						selectedCount={selectedIds.size}
						onStatusPress={() => {
							if (selectionSingleProjectId() === null) {
								Alert.alert(
									t('mobile.tasks.bulk-single-project.title'),
									t('mobile.tasks.bulk-single-project.hint')
								)
								return
							}
							setBulkPicker('status')
						}}
						onPriorityPress={() => setBulkPicker('priority')}
						onDeletePress={() => void applyBulkDelete()}
						onClear={() => setSelectedIds(new Set())}
					/>
				</View>
			) : viewMode === 'board' ? (
				<SnapBoardView
					tasks={scopedTasks}
					statuses={scopedStatuses}
					columns={columns}
					onOpenTask={(task) => router.push(`/task/${task.id}` as never)}
					onQuickAddInStatus={(statusId) => {
						if (draftTitle.trim()) void handleAddTask(statusId)
					}}
				/>
			) : (
				<WeekCalendarView
					tasks={scopedTasks}
					statuses={statuses}
					pendingIds={pendingIds}
					onOpenTask={(task) => router.push(`/task/${task.id}` as never)}
				/>
			)}

			<ScopeSwitcherSheet
				visible={scopeSheetOpen}
				scope={scope}
				projects={projects}
				cycles={cycles}
				initiatives={initiatives}
				views={savedViews}
				tasks={allTasks}
				statuses={statuses}
				onSelect={(next) => {
					setScope(next)
					// Saved-view layouts restore when they name a mode native supports.
					if (next.kind === 'view') {
						const layout = savedViews.find((v) => v.id === next.id)?.layout
						if (layout === 'board' || layout === 'list') setViewMode(layout)
					}
				}}
				onClose={() => setScopeSheetOpen(false)}
			/>

			<StatusPickerSheet
				visible={bulkPicker === 'status'}
				statuses={scopedStatuses.filter((st) => st.projectId === selectionSingleProjectId())}
				selectedStatusId={null}
				onSelect={(statusId) => void applyBulkStatus(statusId)}
				onClose={() => setBulkPicker('none')}
			/>

			<PriorityPickerSheet
				visible={bulkPicker === 'priority'}
				selectedPriority={null}
				onSelect={(priority) => void applyBulkPriority(priority)}
				onClose={() => setBulkPicker('none')}
			/>

			<StatusPickerSheet
				visible={addStatusPick !== null}
				statuses={addStatusPick?.choices ?? []}
				selectedStatusId={null}
				onSelect={(statusId) => {
					const pending = addStatusPick
					setAddStatusPick(null)
					if (pending) void handleAddTask(statusId, pending.projectId)
				}}
				onClose={() => setAddStatusPick(null)}
			/>

			{/* Ambiguous quick-add destination: explicit project choice . */}
			<ModalSheet
				visible={projectPickOpen}
				title={t('mobile.tasks.pick-project.title')}
				onClose={() => setProjectPickOpen(false)}
			>
				<View className="gap-2">
					{activeProjects.map((project) => (
						<Pressable
							key={project.id}
							accessibilityRole="button"
							onPress={() => {
								setProjectPickOpen(false)
								void handleAddTask(pendingAddStatusRef.current, project.id)
							}}
							className="rounded-2xl px-4 py-3.5 min-h-12 border justify-center"
							style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
						>
							<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
								{project.name}
							</Text>
						</Pressable>
					))}
				</View>
			</ModalSheet>
		</Container>
	)
}

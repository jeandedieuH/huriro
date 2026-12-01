import type { IssueDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { useCollectionItems, usePendingMutations, useSyncEngine } from '@huriro/sync-client'
import { useRouter } from 'expo-router'
import { Calendar, CheckSquare, ChevronDown, Kanban, List, Plus, Search } from 'lucide-react-native'
import { useMemo, useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { Container } from '../../src/components/app/container'
import { BulkActionBar } from '../../src/components/tasks/bulk-action-bar'
import { IssueRow } from '../../src/components/tasks/issue-row'
import { PriorityPickerSheet, StatusPickerSheet } from '../../src/components/tasks/property-pickers'
import { ScopeSwitcherSheet } from '../../src/components/tasks/scope-switcher-sheet'
import { SnapBoardView } from '../../src/components/tasks/snap-board-view'
import {
	filterIssuesByScope,
	groupMyWorkIssues,
	resolveScopeLabel,
	type TaskScope
} from '../../src/components/tasks/task-helpers'
import { WeekCalendarView } from '../../src/components/tasks/week-calendar-view'
import { EmptyStateView, FlashList, Pill } from '../../src/components/ui'
import { hapticLight, hapticSelection, hapticSuccess } from '../../src/lib/haptics'
import { useHuriroColors } from '../../src/lib/theme'

type TaskViewMode = 'list' | 'board' | 'calendar'

type ListRowItem =
	| { readonly kind: 'header'; readonly id: string; readonly title: string; readonly count: number }
	| { readonly kind: 'issue'; readonly id: string; readonly issue: IssueDto }

export default function TasksTabScreen() {
	const router = useRouter()
	const engine = useSyncEngine()
	const colors = useHuriroColors()

	const allIssues = useCollectionItems(engine.collections.issues).filter((i) => i.deletedAt === null)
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

	const pendingIds = useMemo(
		() => new Set(pendingMutations.map((m) => m.envelope.entityId)),
		[pendingMutations]
	)
	const statusById = useMemo(() => new Map(statuses.map((s) => [s.id, s])), [statuses])

	const subIssueStats = useMemo(() => {
		const map = new Map<string, { done: number; total: number }>()
		for (const issue of allIssues) {
			if (!issue.parentId) continue
			const cur = map.get(issue.parentId) ?? { done: 0, total: 0 }
			cur.total++
			if (statusById.get(issue.statusId)?.category === 'completed') cur.done++
			map.set(issue.parentId, cur)
		}
		return map
	}, [allIssues, statusById])

	const scopedIssues = useMemo(() => {
		const base = filterIssuesByScope(allIssues, statuses, scope, engine.currentUserId, initiatives)
		const q = search.trim().toLowerCase()
		if (!q) return base
		return base.filter((i) => i.title.toLowerCase().includes(q) || i.identifier.toLowerCase().includes(q))
	}, [allIssues, engine.currentUserId, initiatives, scope, search, statuses])

	const listRows = useMemo<ListRowItem[]>(() => {
		if (scope.kind === 'my-work' && !search.trim()) {
			const groups = groupMyWorkIssues(scopedIssues, statuses, engine.currentUserId)
			const flat: ListRowItem[] = []
			for (const g of groups) {
				flat.push({ kind: 'header', id: `hdr-${g.key}`, title: g.title, count: g.items.length })
				for (const item of g.items) {
					flat.push({ kind: 'issue', id: item.id, issue: item })
				}
			}
			return flat
		}
		return scopedIssues.map((issue) => ({ kind: 'issue', id: issue.id, issue }))
	}, [engine.currentUserId, scope.kind, scopedIssues, search, statuses])

	const scopeLabel = resolveScopeLabel(scope, { projects, cycles, initiatives, views: savedViews })
	const activeStatuses = useMemo(() => {
		if (scope.kind === 'project') return statuses.filter((s) => s.projectId === scope.id)
		const firstProj = projects[0]?.id
		return firstProj ? statuses.filter((s) => s.projectId === firstProj) : statuses
	}, [projects, scope, statuses])

	async function handleAddIssue(statusId?: string) {
		const title = draftTitle.trim()
		const projectId = scope.kind === 'project' ? scope.id : projects[0]?.id
		if (!title || !projectId || creating) return
		setCreating(true)
		try {
			await engine.createIssue({
				projectId,
				title,
				priority: 2,
				...(statusId ? { statusId } : {}),
				...(scope.kind === 'cycle' ? { cycleId: scope.id } : {}),
				...(scope.kind === 'triage' ? { triage: true } : {})
			})
			setDraftTitle('')
			void hapticSuccess()
		} finally {
			setCreating(false)
		}
	}

	function toggleSelect(issue: IssueDto) {
		setSelectedIds((prev) => {
			const next = new Set(prev)
			if (next.has(issue.id)) next.delete(issue.id)
			else next.add(issue.id)
			return next
		})
	}

	function handleQuickCycleStatus(issue: IssueDto) {
		const projStatuses = statuses
			.filter((s) => s.projectId === issue.projectId)
			.sort((a, b) => (a.position < b.position ? -1 : a.position > b.position ? 1 : 0))
		if (projStatuses.length < 2) return
		const idx = projStatuses.findIndex((s) => s.id === issue.statusId)
		const nextStatus = projStatuses[(idx + 1) % projStatuses.length]
		if (nextStatus) {
			void engine.moveIssue(issue.id, { statusId: nextStatus.id })
		}
	}

	async function applyBulkStatus(statusId: string) {
		const ids = [...selectedIds]
		setSelectedIds(new Set())
		for (const id of ids) {
			await engine.updateIssue(id, { statusId })
		}
	}

	async function applyBulkPriority(priority: number) {
		const ids = [...selectedIds]
		setSelectedIds(new Set())
		for (const id of ids) {
			await engine.updateIssue(id, { priority })
		}
	}

	async function applyBulkDelete() {
		const ids = [...selectedIds]
		setSelectedIds(new Set())
		for (const id of ids) {
			await engine.deleteIssue(id)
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
							onSubmitEditing={() => void handleAddIssue()}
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
								void handleAddIssue()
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
							const issue = item.issue
							const inSelectionMode = selectedIds.size > 0
							return (
								<IssueRow
									issue={issue}
									status={statusById.get(issue.statusId)}
									subIssueSummary={subIssueStats.get(issue.id)}
									pendingSync={pendingIds.has(issue.id)}
									selected={selectedIds.has(issue.id)}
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
								title={t('mobile.tasks.empty-title')}
								description={t('mobile.tasks.empty-description')}
							/>
						}
					/>

					<BulkActionBar
						selectedCount={selectedIds.size}
						onStatusPress={() => setBulkPicker('status')}
						onPriorityPress={() => setBulkPicker('priority')}
						onDeletePress={() => void applyBulkDelete()}
						onClear={() => setSelectedIds(new Set())}
					/>
				</View>
			) : viewMode === 'board' ? (
				<SnapBoardView
					issues={scopedIssues}
					statuses={activeStatuses}
					onOpenIssue={(issue) => router.push(`/task/${issue.id}` as never)}
					onQuickAddInStatus={(statusId) => {
						if (draftTitle.trim()) void handleAddIssue(statusId)
					}}
				/>
			) : (
				<WeekCalendarView
					issues={scopedIssues}
					statuses={statuses}
					pendingIds={pendingIds}
					onOpenIssue={(issue) => router.push(`/task/${issue.id}` as never)}
				/>
			)}

			<ScopeSwitcherSheet
				visible={scopeSheetOpen}
				scope={scope}
				projects={projects}
				cycles={cycles}
				initiatives={initiatives}
				views={savedViews}
				issues={allIssues}
				statuses={statuses}
				onSelect={setScope}
				onClose={() => setScopeSheetOpen(false)}
			/>

			<StatusPickerSheet
				visible={bulkPicker === 'status'}
				statuses={activeStatuses}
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
		</Container>
	)
}

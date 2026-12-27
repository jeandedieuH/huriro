import type { ProjectStatusDto, TaskDto, TaskTablePatch, UpdateTaskBody } from '@huriro/contracts'
import {
	planTaskTablePaste,
	TASK_TABLE_ALL_COLUMNS,
	type TablePastePlan,
	type TaskTableColumn
} from '@huriro/domain'
import { type MessageId, t } from '@huriro/i18n'
import { useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { DatePicker } from '@/components/ui/date-picker'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { WorkspaceMemberSummary } from '@/lib/sync-bootstrap'
import { cn } from '@/lib/utils'
import { useWorkspace } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'

export interface TaskTableViewProps {
	readonly tasks: readonly TaskDto[]
	readonly statuses: readonly ProjectStatusDto[]
	readonly labels: readonly { readonly id: string; readonly name: string }[]
	readonly members: readonly WorkspaceMemberSummary[]
	readonly pendingEntityIds: ReadonlySet<string>
}

const COLUMN_META: Record<TaskTableColumn, { readonly label: MessageId; readonly width: number }> = {
	identifier: { label: 'tasks.table.col.identifier', width: 110 },
	title: { label: 'tasks.table.col.title', width: 300 },
	project: { label: 'tasks.table.col.project', width: 120 },
	status: { label: 'tasks.table.col.status', width: 140 },
	priority: { label: 'tasks.table.col.priority', width: 120 },
	assignee: { label: 'tasks.table.col.assignee', width: 160 },
	startDate: { label: 'tasks.table.col.startDate', width: 130 },
	dueDate: { label: 'tasks.table.col.dueDate', width: 130 },
	estimate: { label: 'tasks.table.col.estimate', width: 100 },
	labels: { label: 'tasks.table.col.labels', width: 160 },
	cycle: { label: 'tasks.table.col.cycle', width: 140 },
	modules: { label: 'tasks.table.col.modules', width: 160 }
}

const EDITABLE: readonly TaskTableColumn[] = [
	'title',
	'status',
	'priority',
	'assignee',
	'startDate',
	'dueDate',
	'estimate'
]
const PRIORITIES = [0, 1, 2, 3, 4] as const

export function TaskTableView({ tasks, statuses, labels, members, pendingEntityIds }: TaskTableViewProps) {
	const { api } = useWorkspace()
	const engine = useSyncEngine()
	const pushToast = useUiStore((s) => s.pushToast)
	const display = useUiStore((s) => s.tasksDisplay)
	const setTasksDisplay = useUiStore((s) => s.setTasksDisplay)
	const selectedTaskIds = useUiStore((s) => s.selectedTaskIds)
	const toggleMultiSelectTask = useUiStore((s) => s.toggleMultiSelectTask)
	const selectAllTasks = useUiStore((s) => s.selectAllTasks)
	const selectTask = useUiStore((s) => s.selectTask)
	const projects = useCollectionItems(engine.collections.projects)
	const cycles = useCollectionItems(engine.collections.cycles)
	const modules = useCollectionItems(engine.collections.projectModules)
	const [focusCell, setFocusCell] = useState<{ row: number; col: number } | null>(null)
	const [editing, setEditing] = useState<{ rowId: string; column: TaskTableColumn } | null>(null)
	const [plan, setPlan] = useState<TablePastePlan | null>(null)
	const [applying, setApplying] = useState(false)
	const [conflict, setConflict] = useState<string | null>(null)
	const gridRef = useRef<HTMLDivElement>(null)

	const statusById = useMemo(() => new Map(statuses.map((s) => [s.id, s])), [statuses])
	const memberById = useMemo(() => new Map(members.map((m) => [m.userId, m])), [members])
	const projectById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects])
	const labelById = useMemo(() => new Map(labels.map((l) => [l.id, l])), [labels])
	const cycleById = useMemo(() => new Map(cycles.map((c) => [c.id, c])), [cycles])
	const moduleById = useMemo(() => new Map(modules.map((m) => [m.id, m])), [modules])

	const hiddenColumns = display.hiddenColumns ?? []
	const columnWidths = display.columnWidths ?? {}
	const columnOrder = display.columnOrder ?? []
	const orderedColumns = useMemo(() => {
		const base = [...TASK_TABLE_ALL_COLUMNS]
		const order = columnOrder.filter((c): c is TaskTableColumn =>
			(TASK_TABLE_ALL_COLUMNS as readonly string[]).includes(c)
		)
		const merged = [...order, ...base.filter((c) => !order.includes(c))]
		return merged.filter((c) => !hiddenColumns.includes(c))
	}, [columnOrder, hiddenColumns])

	const sortedRows = useMemo(() => {
		const dir = display.sortDirection === 'desc' ? -1 : 1
		const list = [...tasks]
		list.sort((a, b) => {
			switch (display.sortBy) {
				case 'priority':
					return (a.priority - b.priority) * dir || a.position.localeCompare(b.position)
				case 'due_date':
					return (
						((a.dueDate ? Date.parse(a.dueDate) : Number.MAX_SAFE_INTEGER) -
							(b.dueDate ? Date.parse(b.dueDate) : Number.MAX_SAFE_INTEGER)) *
							dir || a.position.localeCompare(b.position)
					)
				case 'updated_at':
					return (Date.parse(a.updatedAt) - Date.parse(b.updatedAt)) * dir
				case 'created_at':
					return (Date.parse(a.createdAt) - Date.parse(b.createdAt)) * dir
				case 'estimate':
					return (Number(a.estimate ?? -1) - Number(b.estimate ?? -1)) * dir
				default:
					return a.position.localeCompare(b.position)
			}
		})
		return list
	}, [display.sortBy, display.sortDirection, tasks])

	const groupedRows = useMemo(() => {
		if (display.groupBy === 'none') return [{ key: 'all', rows: sortedRows }]
		const groups = new Map<string, TaskDto[]>()
		for (const task of sortedRows) {
			const key =
				display.groupBy === 'status_category'
					? (statusById.get(task.statusId)?.category ?? 'unstarted')
					: display.groupBy === 'priority'
						? `${task.priority}`
						: display.groupBy === 'assignee_id'
							? (task.assigneeId ?? 'unassigned')
							: display.groupBy === 'project_id'
								? task.projectId
								: display.groupBy === 'cycle_id'
									? (task.cycleId ?? 'no-cycle')
									: (task.dueDate?.slice(0, 10) ?? 'no-due-date')
			const list = groups.get(key) ?? []
			list.push(task)
			groups.set(key, list)
		}
		return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, rows]) => ({ key, rows }))
	}, [display.groupBy, sortedRows, statusById])

	const flatRows = useMemo(() => groupedRows.flatMap((g) => g.rows), [groupedRows])
	// O(1) lookup for the spreadsheet-style row index — a per-row findIndex over
	// flatRows made rendering quadratic in row count.
	const rowIndexById = useMemo(() => new Map(flatRows.map((r, i) => [r.id, i] as const)), [flatRows])

	useEffect(() => {
		if (!focusCell) return
		const el = gridRef.current?.querySelector(
			`[data-cell="${focusCell.row}-${focusCell.col}"]`
		) as HTMLElement | null
		el?.focus()
	}, [focusCell])

	function updateCell(task: TaskDto, column: TaskTableColumn, raw: string) {
		const patch = cellPatch(task, column, raw, statuses, members)
		if (!patch) return
		if (Object.keys(patch).length === 0) return
		void engine
			.updateTask(task.id, patch as Omit<UpdateTaskBody, 'version'>)
			.catch((err) =>
				pushToast({ tone: 'danger', title: err instanceof Error ? err.message : t('error.title') })
			)
		setEditing(null)
	}

	function handlePaste(text: string) {
		if (!text || flatRows.length === 0) return
		const start = focusCell ?? { row: 0, col: 0 }
		// Start on first editable cell unless the focused cell is editable.
		const startCol = EDITABLE.includes(orderedColumns[start.col] as TaskTableColumn)
			? start.col
			: Math.max(
					0,
					orderedColumns.findIndex((c) => EDITABLE.includes(c as TaskTableColumn))
				)
		const editableVisible = orderedColumns as TaskTableColumn[]
		const result = planTaskTablePaste({
			text,
			startRow: start.row,
			startColumn: startCol,
			visibleColumns: editableVisible,
			rows: flatRows.map((task) => ({
				id: task.id,
				version: task.version,
				title: task.title,
				statusId: task.statusId,
				priority: task.priority,
				assigneeType: task.assigneeType,
				assigneeId: task.assigneeId,
				startDate: task.startDate,
				dueDate: task.dueDate,
				estimate: task.estimate
			})),
			rowProjectIds: new Map(flatRows.map((task) => [task.id, task.projectId])),
			statuses: statuses.map((s) => ({ id: s.id, name: s.name, projectId: s.projectId })),
			members: members.map((m) => ({ userId: m.userId, displayName: m.displayName, email: m.email }))
		})
		setPlan(result)
	}

	async function applyPaste() {
		if (!plan || plan.hasErrors || plan.updates.length === 0) return
		if (plan.updates.length > 200) {
			pushToast({ tone: 'danger', title: t('tasks.table.paste-too-many') })
			return
		}
		setApplying(true)
		setConflict(null)
		try {
			await api.batchUpdateTasks({
				updates: plan.updates.map((u) => ({
					taskId: u.taskId,
					version: u.version,
					patch: u.patch as TaskTablePatch
				}))
			})
			await engine.syncNow().catch(() => {})
			setPlan(null)
			pushToast({ tone: 'success', title: t('tasks.table.paste-applied', { count: plan.updates.length }) })
		} catch (err) {
			const message = err instanceof Error ? err.message : t('error.title')
			setConflict(message)
		} finally {
			setApplying(false)
		}
	}

	function moveFocus(row: number, col: number) {
		const maxRow = Math.max(0, flatRows.length - 1)
		const maxCol = Math.max(0, orderedColumns.length - 1)
		setFocusCell({
			row: Math.min(maxRow, Math.max(0, row)),
			col: Math.min(maxCol, Math.max(0, col))
		})
	}

	function onCellKeyDown(
		task: TaskDto,
		rowIndex: number,
		colIndex: number,
		event: React.KeyboardEvent<HTMLElement>
	) {
		const col = orderedColumns[colIndex]
		if (!col) return
		if (event.key === 'ArrowUp') {
			event.preventDefault()
			moveFocus(rowIndex - 1, colIndex)
		} else if (event.key === 'ArrowDown') {
			event.preventDefault()
			moveFocus(rowIndex + 1, colIndex)
		} else if (event.key === 'ArrowLeft') {
			event.preventDefault()
			moveFocus(rowIndex, colIndex - 1)
		} else if (event.key === 'ArrowRight') {
			event.preventDefault()
			moveFocus(rowIndex, colIndex + 1)
		} else if ((event.key === 'Enter' || event.key === 'F2') && EDITABLE.includes(col)) {
			event.preventDefault()
			setEditing({ rowId: task.id, column: col })
		} else if (event.key === 'Escape') {
			setEditing(null)
		} else if (event.key === ' ') {
			event.preventDefault()
			toggleMultiSelectTask(task.id)
		}
	}

	function sortByColumn(col: TaskTableColumn) {
		const map: Partial<
			Record<TaskTableColumn, 'priority' | 'due_date' | 'updated_at' | 'created_at' | 'estimate'>
		> = {
			priority: 'priority',
			dueDate: 'due_date',
			estimate: 'estimate'
		}
		const sortKey = map[col]
		if (!sortKey) return
		setTasksDisplay({
			sortBy: sortKey,
			sortDirection: display.sortBy === sortKey && display.sortDirection === 'asc' ? 'desc' : 'asc'
		})
	}

	function resizeColumn(col: TaskTableColumn, delta: number) {
		const current = columnWidths[col] ?? COLUMN_META[col].width
		const next = Math.max(64, Math.min(800, current + delta))
		setTasksDisplay({ columnWidths: { ...columnWidths, [col]: next } })
	}

	function toggleColumn(col: TaskTableColumn) {
		const hidden = hiddenColumns.includes(col)
		setTasksDisplay({
			hiddenColumns: hidden ? hiddenColumns.filter((c) => c !== col) : [...hiddenColumns, col]
		})
	}

	const visibleIds = flatRows.map((task) => task.id)
	const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedTaskIds.includes(id))
	const resizingRef = useRef<{ col: TaskTableColumn; startX: number; startWidth: number } | null>(null)

	useEffect(() => {
		const onMove = (event: PointerEvent) => {
			const active = resizingRef.current
			if (!active) return
			const next = Math.max(64, Math.min(800, active.startWidth + (event.clientX - active.startX)))
			setTasksDisplay({ columnWidths: { ...columnWidths, [active.col]: next } })
		}
		const onUp = () => {
			resizingRef.current = null
		}
		window.addEventListener('pointermove', onMove)
		window.addEventListener('pointerup', onUp)
		return () => {
			window.removeEventListener('pointermove', onMove)
			window.removeEventListener('pointerup', onUp)
		}
	}, [columnWidths, setTasksDisplay])

	const colSpan = orderedColumns.length + 2

	return (
		<div className="space-y-2 p-4" ref={gridRef}>
			<div className="flex flex-wrap items-center justify-between gap-2">
				<p className="text-xs text-muted-foreground">{t('tasks.table.keyboard-help')}</p>
				<div className="flex items-center gap-2">
					<Popover>
						<PopoverTrigger asChild>
							<Button type="button" size="sm" tone="outline">
								{t('tasks.table.columns')}
							</Button>
						</PopoverTrigger>
						<PopoverContent className="max-h-72 w-56 space-y-1 overflow-y-auto p-2">
							{TASK_TABLE_ALL_COLUMNS.map((col) => (
								<label key={col} className="flex items-center gap-2 rounded px-1 py-0.5 text-xs">
									<Checkbox
										checked={!hiddenColumns.includes(col)}
										onCheckedChange={() => toggleColumn(col)}
									/>
									{t(COLUMN_META[col].label)}
									<span className="ml-auto flex gap-1">
										<button
											type="button"
											className="rounded px-1 text-muted-foreground hover:bg-accent"
											aria-label={t('tasks.table.move-column-left', { column: t(COLUMN_META[col].label) })}
											onClick={() => {
												const order =
													orderedColumns.length > 0 ? [...orderedColumns] : [...TASK_TABLE_ALL_COLUMNS]
												const idx = order.indexOf(col)
												if (idx <= 0) return
												;[order[idx - 1], order[idx]] = [order[idx]!, order[idx - 1]!]
												setTasksDisplay({
													columnOrder: order,
													hiddenColumns
												})
											}}
										>
											←
										</button>
										<button
											type="button"
											className="rounded px-1 text-muted-foreground hover:bg-accent"
											aria-label={t('tasks.table.move-column-right', { column: t(COLUMN_META[col].label) })}
											onClick={() => {
												const order =
													orderedColumns.length > 0 ? [...orderedColumns] : [...TASK_TABLE_ALL_COLUMNS]
												const idx = order.indexOf(col)
												if (idx < 0 || idx >= order.length - 1) return
												;[order[idx + 1], order[idx]] = [order[idx]!, order[idx + 1]!]
												setTasksDisplay({
													columnOrder: order,
													hiddenColumns
												})
											}}
										>
											→
										</button>
									</span>
								</label>
							))}
						</PopoverContent>
					</Popover>
				</div>
			</div>

			<div
				className="overflow-auto rounded-lg border border-border"
				onPaste={(event) => {
					const text = event.clipboardData.getData('text/plain')
					if (text) {
						event.preventDefault()
						handlePaste(text)
					}
				}}
			>
				<table className="border-collapse text-left text-xs" aria-label={t('tasks.table.title')}>
					<thead className="sticky top-0 z-10 bg-muted/80 text-muted-foreground">
						<tr>
							<th className="w-9 border-b border-r border-border px-2 py-1.5">
								<Checkbox
									checked={allSelected}
									onCheckedChange={() => (allSelected ? selectAllTasks([]) : selectAllTasks(visibleIds))}
									aria-label={t('tasks.table.select-all')}
								/>
							</th>
							{orderedColumns.map((col) => {
								const width = columnWidths[col] ?? COLUMN_META[col].width
								return (
									<th
										key={col}
										style={{ width, minWidth: width }}
										className="relative select-none border-b border-r border-border px-2 py-1.5 font-medium"
									>
										<button
											type="button"
											className="inline-flex items-center gap-1 hover:text-foreground"
											onClick={() => sortByColumn(col)}
										>
											{t(COLUMN_META[col].label)}
											{display.sortBy === columnSortKey(col)
												? display.sortDirection === 'asc'
													? '↑'
													: '↓'
												: null}
										</button>
										<button
											type="button"
											aria-label={t('tasks.table.resize-column', { column: t(COLUMN_META[col].label) })}
											className="absolute top-0 right-0 h-full w-1.5 cursor-col-resize hover:bg-primary/40 focus-visible:bg-primary/40"
											onPointerDown={(event) => {
												event.preventDefault()
												resizingRef.current = { col, startX: event.clientX, startWidth: width }
											}}
											onKeyDown={(event) => {
												if (event.key === 'ArrowLeft') {
													event.preventDefault()
													resizeColumn(col, -16)
												} else if (event.key === 'ArrowRight') {
													event.preventDefault()
													resizeColumn(col, 16)
												}
											}}
										/>
									</th>
								)
							})}
						</tr>
					</thead>
					<tbody>
						{flatRows.length === 0 ? (
							<tr>
								<td colSpan={colSpan} className="px-3 py-6 text-center text-muted-foreground">
									{t('tasks.table.empty')}
								</td>
							</tr>
						) : (
							groupedRows.flatMap((group) => {
								const rows: React.ReactNode[] = []
								if (display.groupBy !== 'none') {
									rows.push(
										<tr key={`group-${group.key}`} className="bg-accent/40">
											<td colSpan={colSpan} className="px-2 py-1 font-semibold">
												{group.key} ({group.rows.length})
											</td>
										</tr>
									)
								}
								for (const task of group.rows) {
									const rowIndex = rowIndexById.get(task.id) ?? -1
									const checked = selectedTaskIds.includes(task.id)
									rows.push(
										<tr
											key={task.id}
											data-task-id={task.id}
											className={cn(
												'border-b border-border align-top',
												checked && 'bg-accent/50',
												pendingEntityIds.has(task.id) && 'bg-warning/10'
											)}
										>
											<td className="border-r border-border px-2 py-1">
												<Checkbox
													checked={checked}
													onCheckedChange={() => toggleMultiSelectTask(task.id)}
													aria-label={t('tasks.task.select', {
														identifier: task.identifier,
														title: task.title
													})}
												/>
											</td>
											{orderedColumns.map((col, colIndex) => {
												const isFocused = focusCell?.row === rowIndex && focusCell?.col === colIndex
												const isEditing = editing?.rowId === task.id && editing.column === col
												return (
													<td
														key={col}
														tabIndex={isFocused || (!focusCell && rowIndex === 0 && colIndex === 0) ? 0 : -1}
														data-cell={`${rowIndex}-${colIndex}`}
														onFocus={() => setFocusCell({ row: rowIndex, col: colIndex })}
														onDoubleClick={() => {
															if (EDITABLE.includes(col)) setEditing({ rowId: task.id, column: col })
														}}
														onKeyDown={(event) => onCellKeyDown(task, rowIndex, colIndex, event)}
														className={cn(
															'border-r border-border px-2 py-1 outline-none',
															isFocused && 'ring-1 ring-inset ring-ring'
														)}
													>
														{isEditing ? (
															<InlineEditor
																task={task}
																column={col}
																statuses={statuses}
																members={members}
																onCommit={(raw) => updateCell(task, col, raw)}
																onCancel={() => setEditing(null)}
															/>
														) : (
															<div className="min-h-5 truncate">
																{renderCell(task, col, {
																	statusById,
																	memberById,
																	projectById,
																	labelById,
																	cycleById,
																	moduleById
																})}
																{col === 'title' ? (
																	<button
																		type="button"
																		className="ml-2 text-[10px] text-muted-foreground underline"
																		onClick={() => selectTask(task.id, true)}
																	>
																		{t('tasks.table.open')}
																	</button>
																) : null}
															</div>
														)}
													</td>
												)
											})}
										</tr>
									)
								}
								return rows
							})
						)}
					</tbody>
				</table>
			</div>

			<Dialog open={plan !== null} onOpenChange={(open) => !open && setPlan(null)}>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>{t('tasks.table.paste-title')}</DialogTitle>
						<DialogDescription>
							{plan
								? t('tasks.table.paste-summary', {
										rows: plan.updates.length,
										errors: plan.errors.length
									})
								: ''}
						</DialogDescription>
					</DialogHeader>
					{plan && plan.errors.length > 0 ? (
						<ul role="alert" className="max-h-48 space-y-1 overflow-y-auto text-xs text-destructive">
							{plan.errors.map((error) => (
								<li key={`${error.rowIndex}-${error.column}-${error.code}-${error.message}`}>
									{t('tasks.table.paste-error-row', { row: error.rowIndex + 1 })} · {error.column}:{' '}
									{error.message}
								</li>
							))}
						</ul>
					) : null}
					{plan && plan.errors.length === 0 ? (
						<p className="text-xs text-muted-foreground">
							{t('tasks.table.paste-preview', { count: plan.updates.length })}
						</p>
					) : null}
					{conflict ? (
						<div
							role="alert"
							className="flex items-center justify-between gap-2 rounded bg-destructive/10 p-2 text-xs text-destructive"
						>
							<span>{t('tasks.table.conflict', { message: conflict })}</span>
							<Button
								type="button"
								size="sm"
								tone="outline"
								onClick={() => {
									setConflict(null)
									setPlan(null)
									void engine.syncNow()
								}}
							>
								{t('tasks.table.reload')}
							</Button>
						</div>
					) : null}
					<div className="flex justify-end gap-2">
						<Button type="button" tone="outline" onClick={() => setPlan(null)}>
							{t('common.cancel')}
						</Button>
						<Button
							type="button"
							disabled={!plan || plan.hasErrors || plan.updates.length === 0}
							loading={applying}
							onClick={() => void applyPaste()}
						>
							{t('tasks.table.paste-apply')}
						</Button>
					</div>
				</DialogContent>
			</Dialog>
		</div>
	)
}

function columnSortKey(col: TaskTableColumn): string | null {
	if (col === 'priority') return 'priority'
	if (col === 'dueDate') return 'due_date'
	if (col === 'estimate') return 'estimate'
	return null
}

function renderCell(
	task: TaskDto,
	col: TaskTableColumn,
	maps: {
		readonly statusById: ReadonlyMap<string, ProjectStatusDto>
		readonly memberById: ReadonlyMap<string, WorkspaceMemberSummary>
		readonly projectById: ReadonlyMap<string, { readonly name: string; readonly key: string }>
		readonly labelById: ReadonlyMap<string, { readonly name: string }>
		readonly cycleById: ReadonlyMap<string, { readonly name: string }>
		readonly moduleById: ReadonlyMap<string, { readonly name: string }>
	}
): string {
	switch (col) {
		case 'identifier':
			return task.identifier
		case 'title':
			return task.title
		case 'project': {
			const project = maps.projectById.get(task.projectId)
			return project ? `${project.key} · ${project.name}` : task.projectKey
		}
		case 'status':
			return maps.statusById.get(task.statusId)?.name ?? '—'
		case 'priority':
			return t(`tasks.priority.${task.priority}` as never)
		case 'assignee':
			return task.assigneeId
				? (maps.memberById.get(task.assigneeId)?.displayName ?? task.assigneeId.slice(0, 8))
				: t('tasks.detail.unassigned')
		case 'startDate':
			return task.startDate ?? '—'
		case 'dueDate':
			return task.dueDate ?? '—'
		case 'estimate':
			return task.estimate === null ? '—' : String(task.estimate)
		case 'labels':
			return task.labelIds.length > 0
				? task.labelIds.map((id) => maps.labelById.get(id)?.name ?? id.slice(0, 6)).join(', ')
				: '—'
		case 'cycle':
			return task.cycleId ? (maps.cycleById.get(task.cycleId)?.name ?? task.cycleId.slice(0, 8)) : '—'
		case 'modules':
			return (task.moduleIds ?? []).length > 0
				? (task.moduleIds ?? []).map((id) => maps.moduleById.get(id)?.name ?? id.slice(0, 6)).join(', ')
				: '—'
	}
}

function cellPatch(
	task: TaskDto,
	column: TaskTableColumn,
	raw: string,
	statuses: readonly ProjectStatusDto[],
	members: readonly WorkspaceMemberSummary[]
): Record<string, unknown> | null {
	const trimmed = raw.trim()
	switch (column) {
		case 'title':
			return trimmed && trimmed !== task.title ? { title: trimmed } : {}
		case 'status': {
			const status = statuses.find(
				(s) =>
					s.projectId === task.projectId &&
					(s.id === trimmed || s.name.toLowerCase() === trimmed.toLowerCase())
			)
			if (!status) {
				// Native select passes the status id; unknown ids are ignored safely.
				return null
			}
			return status.id !== task.statusId ? { statusId: status.id } : {}
		}
		case 'priority': {
			const parsed = Number(trimmed)
			if (!Number.isInteger(parsed) || parsed < 0 || parsed > 4) return null
			return parsed !== task.priority ? { priority: parsed } : {}
		}
		case 'assignee': {
			if (trimmed === '' || trimmed === 'unassigned') {
				return task.assigneeId === null ? {} : { assigneeId: null, assigneeType: null }
			}
			const member = members.find((m) => m.userId === trimmed)
			if (!member) return null
			return member.userId !== task.assigneeId ? { assigneeId: member.userId, assigneeType: 'user' } : {}
		}
		case 'startDate':
			return (trimmed || null) !== task.startDate ? { startDate: trimmed || null } : {}
		case 'dueDate':
			return (trimmed || null) !== task.dueDate ? { dueDate: trimmed || null } : {}
		case 'estimate': {
			if (trimmed === '') return task.estimate === null ? {} : { estimate: null }
			const parsed = Number(trimmed)
			if (!Number.isFinite(parsed) || parsed < 0 || parsed > 9999) return null
			return parsed !== task.estimate ? { estimate: parsed } : {}
		}
		default:
			return null
	}
}

function InlineEditor({
	task,
	column,
	statuses,
	members,
	onCommit,
	onCancel
}: {
	readonly task: TaskDto
	readonly column: TaskTableColumn
	readonly statuses: readonly ProjectStatusDto[]
	readonly members: readonly WorkspaceMemberSummary[]
	readonly onCommit: (raw: string) => void
	readonly onCancel: () => void
}) {
	const initial = (() => {
		switch (column) {
			case 'title':
				return task.title
			case 'status':
				return task.statusId
			case 'priority':
				return String(task.priority)
			case 'assignee':
				return task.assigneeId ?? ''
			case 'startDate':
				return task.startDate ?? ''
			case 'dueDate':
				return task.dueDate ?? ''
			case 'estimate':
				return task.estimate === null ? '' : String(task.estimate)
			default:
				return ''
		}
	})()
	const [value, setValue] = useState(initial)
	const editorRef = useRef<HTMLInputElement>(null)
	useEffect(() => {
		editorRef.current?.focus()
	}, [])
	const options =
		column === 'status'
			? statuses.filter((s) => s.projectId === task.projectId).map((s) => ({ value: s.id, label: s.name }))
			: column === 'priority'
				? PRIORITIES.map((p) => ({ value: String(p), label: t(`tasks.priority.${p}` as never) }))
				: column === 'assignee'
					? [
							{ value: 'unassigned', label: t('tasks.detail.unassigned') },
							...members.map((m) => ({ value: m.userId, label: m.displayName || m.email }))
						]
					: null
	if (options) {
		const selectValue = column === 'assignee' && value === '' ? 'unassigned' : value
		return (
			<Select
				value={selectValue}
				onValueChange={(next) => {
					const normalized = column === 'assignee' && next === 'unassigned' ? '' : next
					setValue(normalized)
					onCommit(normalized)
				}}
			>
				<SelectTrigger
					autoFocus
					aria-label={t(COLUMN_META[column].label)}
					className="h-7 w-full px-2 text-xs"
					onKeyDown={(event) => {
						if (event.key === 'Escape') onCancel()
					}}
				>
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
					{options.map((option) => (
						<SelectItem key={option.value} value={option.value}>
							{option.label}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
		)
	}
	if (column === 'startDate' || column === 'dueDate') {
		return (
			<DatePicker
				autoFocus
				ariaLabel={t(COLUMN_META[column].label)}
				value={value}
				onChange={(next) => {
					setValue(next)
					onCommit(next)
				}}
				className="h-7 px-2 text-xs"
			/>
		)
	}
	return (
		<input
			ref={editorRef}
			aria-label={t(COLUMN_META[column].label)}
			type={column === 'estimate' ? 'number' : 'text'}
			className="w-full rounded border border-input bg-background px-1 py-0.5 text-xs"
			value={value}
			onChange={(event) => setValue(event.target.value)}
			onBlur={() => onCommit(value)}
			onKeyDown={(event) => {
				if (event.key === 'Enter') {
					event.preventDefault()
					onCommit(value)
				} else if (event.key === 'Escape') {
					onCancel()
				}
			}}
		/>
	)
}

import type { TaskDto, UpdateTaskBody } from '@huriro/contracts'
import {
	isTaskOverdue,
	resizeDateSpan,
	shiftDateSpan,
	type TimelineRange,
	timelineBarGeometrySafe
} from '@huriro/domain'
import { t } from '@huriro/i18n'
import { AlertTriangle, Check, ChevronLeft, ChevronRight } from 'lucide-react'
import {
	type KeyboardEvent,
	type PointerEvent as ReactPointerEvent,
	type RefObject,
	useEffect,
	useRef
} from 'react'
import { cn } from '@/lib/utils'
import type { TaskMetaLookups } from '../task-meta'
import {
	barToneClasses,
	formatShortAxisDate,
	initialsOfName,
	type TimelineDragPreview,
	type TimelineRenderRow
} from './timeline-types'

export interface TimelineBarProps {
	readonly row: TimelineRenderRow
	readonly range: TimelineRange
	readonly todayIso: string
	readonly trackRef: RefObject<HTMLElement | null>
	readonly lookups?: TaskMetaLookups | undefined
	readonly isPendingSync: boolean
	readonly dragPreview: TimelineDragPreview | null
	readonly onDragPreviewChange: (preview: TimelineDragPreview | null) => void
	readonly onHoverTask: (taskId: string | null) => void
	readonly onOpenTask: (taskId: string) => void
	readonly onCommitPatch: (
		task: TaskDto,
		patch: Omit<UpdateTaskBody, 'version'>,
		nextStart: string,
		nextDue: string
	) => void
}

export function TimelineBar({
	row,
	range,
	todayIso,
	trackRef,
	lookups,
	isPendingSync,
	dragPreview,
	onDragPreviewChange,
	onHoverTask,
	onOpenTask,
	onCommitPatch
}: TimelineBarProps) {
	const { task, span, status } = row
	const isDraggingThis = dragPreview?.taskId === task.id
	const effectiveStart = isDraggingThis ? dragPreview.startDate : span.startDate
	const effectiveDue = isDraggingThis ? dragPreview.dueDate : span.dueDate
	const geometry = timelineBarGeometrySafe(effectiveStart, effectiveDue, range) ?? row.geometry
	const isOverdue =
		status?.category !== 'completed' && status?.category !== 'cancelled' && isTaskOverdue(task, todayIso)
	const assignee = task.assigneeId ? lookups?.membersById.get(task.assigneeId) : undefined
	const assigneeLabel = assignee ? assignee.displayName || assignee.email : null
	const activeCleanupRef = useRef<(() => void) | null>(null)

	useEffect(() => {
		return () => {
			activeCleanupRef.current?.()
		}
	}, [])

	function computeSpanPatch(
		mode: 'move' | 'start' | 'end',
		deltaDays: number
	): {
		patch: Omit<UpdateTaskBody, 'version'>
		nextStart: string
		nextDue: string
		isStartOnly: boolean
		isDueOnly: boolean
	} | null {
		if (deltaDays === 0) return null
		if (mode === 'move') {
			const shifted = shiftDateSpan(
				{
					startDate: span.isDueOnly ? null : span.startDate,
					dueDate: span.isStartOnly ? null : span.dueDate
				},
				deltaDays
			)
			const nextStart = shifted.startDate ?? shifted.dueDate ?? span.startDate
			const nextDue = shifted.dueDate ?? shifted.startDate ?? span.dueDate
			return {
				patch: { startDate: shifted.startDate, dueDate: shifted.dueDate },
				nextStart,
				nextDue,
				isStartOnly: span.isStartOnly,
				isDueOnly: span.isDueOnly
			}
		}
		// Resizing either edge converts a single-dated task into a real start→due span.
		const base =
			span.startDate <= span.dueDate
				? { startDate: span.startDate, dueDate: span.dueDate }
				: { startDate: span.dueDate, dueDate: span.startDate }
		const resized = resizeDateSpan(base, mode, deltaDays)
		return {
			patch: { startDate: resized.startDate, dueDate: resized.dueDate },
			nextStart: resized.startDate,
			nextDue: resized.dueDate,
			isStartOnly: false,
			isDueOnly: false
		}
	}

	function beginDrag(mode: 'move' | 'start' | 'end', event: ReactPointerEvent<HTMLElement>) {
		if (event.button !== 0 && event.pointerType === 'mouse') return
		event.preventDefault()
		event.stopPropagation()
		activeCleanupRef.current?.()

		const target = event.currentTarget
		const pointerId = event.pointerId
		// Always measure the FULL timeline track lane, never the bar element itself.
		const trackWidth = Math.max(1, trackRef.current?.getBoundingClientRect().width ?? 600)
		const startX = event.clientX
		let moved = false
		let lastDeltaDays = 0

		target.setPointerCapture?.(pointerId)

		const cleanup = () => {
			target.removeEventListener('pointermove', onMove)
			target.removeEventListener('pointerup', onUp)
			target.removeEventListener('pointercancel', onCancel)
			if (target.hasPointerCapture?.(pointerId)) {
				target.releasePointerCapture?.(pointerId)
			}
			activeCleanupRef.current = null
		}

		const onMove = (moveEvent: PointerEvent) => {
			const dx = moveEvent.clientX - startX
			if (Math.abs(dx) > 3) moved = true
			const deltaDays = Math.round((dx / trackWidth) * range.days)
			if (deltaDays === lastDeltaDays) return
			lastDeltaDays = deltaDays
			const computed = computeSpanPatch(mode, deltaDays)
			if (!computed) {
				onDragPreviewChange(null)
				return
			}
			onDragPreviewChange({
				taskId: task.id,
				mode,
				deltaDays,
				startDate: computed.nextStart,
				dueDate: computed.nextDue,
				isStartOnly: computed.isStartOnly,
				isDueOnly: computed.isDueOnly
			})
		}

		const onCancel = () => {
			cleanup()
			onDragPreviewChange(null)
		}

		const onUp = () => {
			cleanup()
			onDragPreviewChange(null)
			if (!moved) {
				if (mode === 'move') onOpenTask(task.id)
				return
			}
			const computed = computeSpanPatch(mode, lastDeltaDays)
			if (!computed) return
			onCommitPatch(task, computed.patch, computed.nextStart, computed.nextDue)
		}

		target.addEventListener('pointermove', onMove)
		target.addEventListener('pointerup', onUp)
		target.addEventListener('pointercancel', onCancel)
		activeCleanupRef.current = cleanup
	}

	function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
		if (event.key === 'Enter' || event.key === ' ') {
			event.preventDefault()
			onOpenTask(task.id)
			return
		}
		// Bracket resize shortcuts: [ adjusts start edge, ] adjusts end edge; Shift reverses direction.
		let bracketEdge: 'start' | 'end' | null = null
		if (event.code === 'BracketLeft' || event.key === '[' || event.key === '{') bracketEdge = 'start'
		else if (event.code === 'BracketRight' || event.key === ']' || event.key === '}') bracketEdge = 'end'
		if (bracketEdge) {
			event.preventDefault()
			const days = event.shiftKey ? 1 : -1
			const resizeDays = bracketEdge === 'end' ? -days : days
			const computed = computeSpanPatch(bracketEdge, resizeDays)
			if (computed) onCommitPatch(task, computed.patch, computed.nextStart, computed.nextDue)
			return
		}
		if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
		event.preventDefault()
		const days = event.key === 'ArrowLeft' ? -1 : 1
		if (event.shiftKey) {
			const computed = computeSpanPatch('end', days)
			if (computed) onCommitPatch(task, computed.patch, computed.nextStart, computed.nextDue)
			return
		}
		if (event.altKey) {
			const computed = computeSpanPatch('start', days)
			if (computed) onCommitPatch(task, computed.patch, computed.nextStart, computed.nextDue)
			return
		}
		const computed = computeSpanPatch('move', days)
		if (computed) onCommitPatch(task, computed.patch, computed.nextStart, computed.nextDue)
	}

	const isCompactBar = geometry.widthPercent < 9
	const barRadiusClass = cn(
		geometry.startsClipped ? 'rounded-l-none border-l-0' : 'rounded-l-md',
		geometry.endsClipped ? 'rounded-r-none border-r-0' : 'rounded-r-md'
	)

	return (
		<div
			className={cn(
				'group/bar absolute top-1.5 h-8 select-none',
				isDraggingThis ? 'z-30' : 'z-10 hover:z-20'
			)}
			style={{
				left: `${geometry.leftPercent}%`,
				width: `max(${geometry.widthPercent}%, 2.75rem)`
			}}
		>
			{/* Live drag date preview pill */}
			{isDraggingThis && dragPreview ? (
				<div
					role="status"
					className="pointer-events-none absolute -top-7 left-1/2 z-40 -translate-x-1/2 whitespace-nowrap rounded-md border border-border bg-popover px-2 py-0.5 text-[10px] font-medium text-popover-foreground shadow-(--shadow-2) tnum"
				>
					{dragPreview.isStartOnly
						? t('tasks.timeline.starts-prefix', { date: formatShortAxisDate(dragPreview.startDate) })
						: dragPreview.isDueOnly
							? t('tasks.timeline.due-prefix', { date: formatShortAxisDate(dragPreview.dueDate) })
							: `${formatShortAxisDate(dragPreview.startDate)} → ${formatShortAxisDate(dragPreview.dueDate)}`}
					{dragPreview.deltaDays !== 0
						? ` · ${dragPreview.deltaDays > 0 ? '+' : ''}${dragPreview.deltaDays}d`
						: ''}
				</div>
			) : null}

			<div
				className={cn(
					'relative flex h-full w-full items-center border shadow-(--shadow-1) transition-[transform,box-shadow,background-color,border-color,opacity] duration-(--motion-duration-fast)',
					barRadiusClass,
					barToneClasses({
						category: status?.category,
						isInvalidRange: geometry.isInvalidRange,
						isOverdue,
						isSingleDayOnly: span.isStartOnly || span.isDueOnly
					}),
					isDraggingThis && 'scale-[1.01] shadow-(--shadow-3) opacity-95'
				)}
			>
				{geometry.startsClipped ? (
					<ChevronLeft className="pointer-events-none ml-0.5 size-3 shrink-0 opacity-70" aria-hidden />
				) : null}

				<button
					type="button"
					onPointerDown={(event) => beginDrag('move', event)}
					onKeyDown={handleKeyDown}
					onMouseEnter={() => onHoverTask(task.id)}
					onMouseLeave={() => onHoverTask(null)}
					onFocus={() => onHoverTask(task.id)}
					onBlur={() => onHoverTask(null)}
					title={`${span.startDate} — ${span.dueDate}`}
					className={cn(
						'flex h-full min-w-0 flex-1 cursor-grab items-center gap-1.5 px-2 text-left text-xs font-medium active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring',
						isDraggingThis && 'cursor-grabbing'
					)}
				>
					{geometry.isInvalidRange ? (
						<AlertTriangle className="size-3 shrink-0 text-destructive" aria-hidden />
					) : status?.category === 'completed' ? (
						<Check className="size-3 shrink-0 text-(--success)" aria-hidden />
					) : null}

					<span className="shrink-0 font-mono text-[10px] opacity-85">{task.identifier}</span>

					{!isCompactBar ? <span className="min-w-0 flex-1 truncate">{task.title}</span> : null}

					{!isCompactBar && geometry.durationDays > 1 ? (
						<span className="hidden shrink-0 rounded bg-background/20 px-1 font-mono text-[10px] tnum opacity-80 sm:inline">
							{t('tasks.timeline.duration-days', { count: geometry.durationDays })}
						</span>
					) : null}

					{!isCompactBar && assigneeLabel ? (
						<span
							aria-hidden
							title={assigneeLabel}
							className="flex size-4 shrink-0 items-center justify-center rounded-full bg-background/25 text-[9px] font-semibold"
						>
							{initialsOfName(assigneeLabel)}
						</span>
					) : null}

					{isPendingSync ? (
						<>
							<span
								title={t('tasks.pending-sync')}
								className="size-1.5 shrink-0 rounded-full bg-(--warning)"
								aria-hidden="true"
							/>
							<span className="sr-only">{t('tasks.pending-sync')}</span>
						</>
					) : null}
				</button>

				{geometry.endsClipped ? (
					<ChevronRight className="pointer-events-none mr-0.5 size-3 shrink-0 opacity-70" aria-hidden />
				) : null}

				{/* Start resize handle */}
				<span
					aria-hidden="true"
					title={t('tasks.timeline.resize-start', { identifier: task.identifier })}
					onPointerDown={(event) => beginDrag('start', event)}
					className="absolute inset-y-0 left-0 flex w-2.5 cursor-ew-resize items-center justify-center rounded-l-md transition-opacity duration-(--motion-duration-fast) [@media(hover:hover)_and_(pointer:fine)]:opacity-0 [@media(hover:hover)_and_(pointer:fine)]:group-hover/bar:opacity-100 [@media(hover:hover)_and_(pointer:fine)]:group-focus-within/bar:opacity-100"
				>
					<span className="h-3.5 w-1 rounded-full bg-current opacity-55" />
				</span>

				{/* End resize handle */}
				<span
					aria-hidden="true"
					title={t('tasks.timeline.resize-end', { identifier: task.identifier })}
					onPointerDown={(event) => beginDrag('end', event)}
					className="absolute inset-y-0 right-0 flex w-2.5 cursor-ew-resize items-center justify-center rounded-r-md transition-opacity duration-(--motion-duration-fast) [@media(hover:hover)_and_(pointer:fine)]:opacity-0 [@media(hover:hover)_and_(pointer:fine)]:group-hover/bar:opacity-100 [@media(hover:hover)_and_(pointer:fine)]:group-focus-within/bar:opacity-100"
				>
					<span className="h-3.5 w-1 rounded-full bg-current opacity-55" />
				</span>
			</div>

			{/* Inline repair pill for inverted dates */}
			{geometry.isInvalidRange ? (
				<button
					type="button"
					onClick={(event) => {
						event.stopPropagation()
						onCommitPatch(
							task,
							{ startDate: span.dueDate, dueDate: span.startDate },
							span.dueDate,
							span.startDate
						)
					}}
					aria-label={t('tasks.timeline.fix-range-label', { identifier: task.identifier })}
					className="absolute top-1/2 left-full ml-1.5 inline-flex -translate-y-1/2 items-center gap-1 whitespace-nowrap rounded-full border border-destructive/40 bg-destructive/10 px-2 py-0.5 text-[10px] font-semibold text-destructive transition-colors duration-(--motion-duration-fast) hover:bg-destructive/20"
				>
					<span>{t('tasks.timeline.invalid-range')}</span>
					<span className="underline">{t('tasks.timeline.fix-range')}</span>
				</button>
			) : isCompactBar ? (
				<span className="pointer-events-none absolute top-1/2 left-full ml-1.5 max-w-44 -translate-y-1/2 truncate text-[11px] font-medium text-foreground/85">
					{task.title}
				</span>
			) : null}
		</div>
	)
}

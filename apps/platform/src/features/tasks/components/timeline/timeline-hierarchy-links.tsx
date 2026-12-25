import { type TimelineRange, timelineBarGeometrySafe } from '@huriro/domain'
import { useMemo } from 'react'
import { cn } from '@/lib/utils'
import {
	TIMELINE_BAR_HALF_HEIGHT,
	TIMELINE_ROW_HEIGHT,
	type TimelineDragPreview,
	type TimelineRenderRow
} from './timeline-types'

export interface HierarchyConnectorPathParams {
	readonly parentLeft: number
	readonly parentRight: number
	readonly parentCenterY: number
	readonly childLeft: number
	readonly childCenterY: number
}

export interface TimelineHierarchyLinksProps {
	readonly rows: readonly TimelineRenderRow[]
	readonly range: TimelineRange
	readonly totalHeight: number
	readonly hoveredTaskId: string | null
	readonly dragPreview: TimelineDragPreview | null
}

/**
 * Compute a smooth rounded orthogonal SVG path from a parent task bar to its subtask bar.
 * X coordinates are in the 0..1000 SVG viewBox space; Y coordinates are in pixels.
 */
export function buildHierarchyConnectorPath({
	parentLeft,
	parentRight,
	parentCenterY,
	childLeft,
	childCenterY
}: HierarchyConnectorPathParams): string {
	const offset = 14
	const edgeInset = 6
	const maxRadius = 8

	// Primary L-connector: drop from the parent bar edge into the subtask's left edge.
	if (childLeft > parentLeft + offset + edgeInset) {
		const dropX = Math.min(childLeft - offset, Math.max(parentLeft + edgeInset, parentRight - edgeInset))
		const isBelow = childCenterY >= parentCenterY
		const startY = isBelow
			? parentCenterY + TIMELINE_BAR_HALF_HEIGHT
			: parentCenterY - TIMELINE_BAR_HALF_HEIGHT
		const dy = childCenterY - startY
		const signY = dy >= 0 ? 1 : -1
		const r = Math.min(maxRadius, Math.abs(dy) / 2, Math.max(0, (childLeft - dropX) / 2))
		return `M ${dropX} ${startY} V ${childCenterY - signY * r} Q ${dropX} ${childCenterY} ${dropX + r} ${childCenterY} H ${childLeft}`
	}

	// Fallback C-bracket when the subtask starts flush with or before the parent bar.
	const elbowX = Math.min(parentLeft, childLeft) - offset
	const startY = parentCenterY
	const dy = childCenterY - startY
	const signY = dy >= 0 ? 1 : -1
	const rY = Math.min(maxRadius, Math.abs(dy) / 2)
	const rX1 = Math.min(maxRadius, Math.max(0, (parentLeft - elbowX) / 2))
	const rX2 = Math.min(maxRadius, Math.max(0, (childLeft - elbowX) / 2))
	return `M ${parentLeft} ${startY} H ${elbowX + rX1} Q ${elbowX} ${startY} ${elbowX} ${startY + signY * rY} V ${childCenterY - signY * rY} Q ${elbowX} ${childCenterY} ${elbowX + rX2} ${childCenterY} H ${childLeft}`
}

/** Orthogonal SVG overlay connecting visible parent bars to their subtasks. */
export function TimelineHierarchyLinks({
	rows,
	range,
	totalHeight,
	hoveredTaskId,
	dragPreview
}: TimelineHierarchyLinksProps) {
	const rowByTaskId = useMemo(() => new Map(rows.map((row) => [row.task.id, row] as const)), [rows])

	const connectors = useMemo(() => {
		function resolveGeometry(row: TimelineRenderRow) {
			if (dragPreview?.taskId !== row.task.id) return row.geometry
			return timelineBarGeometrySafe(dragPreview.startDate, dragPreview.dueDate, range) ?? row.geometry
		}

		return rows.flatMap((row) => {
			const parentId = row.task.parentId
			if (!parentId || parentId === row.task.id) return []
			const parent = rowByTaskId.get(parentId)
			if (!parent) return []

			const parentGeometry = resolveGeometry(parent)
			const childGeometry = resolveGeometry(row)
			const d = buildHierarchyConnectorPath({
				parentLeft: parentGeometry.leftPercent * 10,
				parentRight: (parentGeometry.leftPercent + parentGeometry.widthPercent) * 10,
				parentCenterY: parent.centerY,
				childLeft: childGeometry.leftPercent * 10,
				childCenterY: row.centerY
			})
			const isHighlighted =
				hoveredTaskId !== null && (hoveredTaskId === parent.task.id || hoveredTaskId === row.task.id)

			return [
				{
					id: `${parent.task.id}->${row.task.id}`,
					parentId: parent.task.id,
					childId: row.task.id,
					d,
					isHighlighted
				}
			]
		})
	}, [dragPreview, hoveredTaskId, range, rowByTaskId, rows])

	if (connectors.length === 0) return null

	return (
		<svg
			aria-hidden="true"
			className="pointer-events-none absolute inset-0 z-10 h-full w-full overflow-visible"
			viewBox={`0 0 1000 ${Math.max(totalHeight, TIMELINE_ROW_HEIGHT)}`}
			preserveAspectRatio="none"
		>
			{connectors.map((connector) => (
				<path
					key={connector.id}
					data-connector-kind="hierarchy"
					data-parent-id={connector.parentId}
					data-child-id={connector.childId}
					d={connector.d}
					fill="none"
					stroke="currentColor"
					strokeWidth={connector.isHighlighted ? 2 : 1.5}
					strokeLinecap="round"
					strokeLinejoin="round"
					vectorEffect="non-scaling-stroke"
					className={cn(
						'transition-opacity duration-(--motion-duration-fast)',
						hoveredTaskId !== null
							? connector.isHighlighted
								? 'text-primary'
								: 'text-muted-foreground/25'
							: 'text-muted-foreground/55'
					)}
				/>
			))}
		</svg>
	)
}

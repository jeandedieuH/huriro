import type { TaskRelationDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { useMemo } from 'react'
import { cn } from '@/lib/utils'
import type { TimelineRenderRow } from './timeline-types'

export interface TimelineDependenciesProps {
	readonly relations: readonly TaskRelationDto[]
	readonly rows: readonly TimelineRenderRow[]
	readonly totalHeight: number
	readonly hoveredTaskId: string | null
}

/** Orthogonal SVG dependency overlay; flags inverted blocker→blocked scheduling in destructive tone. */
export function TimelineDependencies({
	relations,
	rows,
	totalHeight,
	hoveredTaskId
}: TimelineDependenciesProps) {
	const rowByTaskId = useMemo(() => new Map(rows.map((row) => [row.task.id, row] as const)), [rows])

	const connectors = useMemo(() => {
		return relations.flatMap((relation) => {
			if (relation.kind !== 'blocks') return []
			const source = rowByTaskId.get(relation.sourceTaskId)
			const target = rowByTaskId.get(relation.targetTaskId)
			if (!source || !target) return []
			const sourceRightPercent = source.geometry.leftPercent + source.geometry.widthPercent
			const targetLeftPercent = target.geometry.leftPercent
			const isConflict = target.geometry.visualStartDate < source.geometry.visualEndDate
			const isHighlighted =
				hoveredTaskId !== null &&
				(relation.sourceTaskId === hoveredTaskId || relation.targetTaskId === hoveredTaskId)
			return [
				{
					id: relation.id,
					x1: sourceRightPercent * 10,
					y1: source.centerY,
					x2: targetLeftPercent * 10,
					y2: target.centerY,
					isConflict,
					isHighlighted
				}
			]
		})
	}, [hoveredTaskId, relations, rowByTaskId])

	if (connectors.length === 0) return null

	return (
		<svg
			aria-hidden="true"
			className="pointer-events-none absolute inset-0 z-10 h-full w-full overflow-visible"
			viewBox={`0 0 1000 ${Math.max(totalHeight, 44)}`}
			preserveAspectRatio="none"
		>
			<defs>
				<marker
					id="timeline-dependency-arrow"
					markerWidth="7"
					markerHeight="7"
					refX="6"
					refY="3.5"
					orient="auto"
				>
					<path d="M0,0 L7,3.5 L0,7 Z" fill="currentColor" />
				</marker>
				<marker
					id="timeline-dependency-arrow-conflict"
					markerWidth="7"
					markerHeight="7"
					refX="6"
					refY="3.5"
					orient="auto"
				>
					<path d="M0,0 L7,3.5 L0,7 Z" fill="var(--destructive)" />
				</marker>
			</defs>
			{connectors.map((connector) => {
				const midX = connector.x2 >= connector.x1 + 24 ? (connector.x1 + connector.x2) / 2 : connector.x1 + 20
				const d =
					connector.x2 >= connector.x1 + 24
						? `M ${connector.x1} ${connector.y1} H ${midX} V ${connector.y2} H ${connector.x2}`
						: `M ${connector.x1} ${connector.y1} H ${midX} V ${(connector.y1 + connector.y2) / 2} H ${connector.x2 - 18} V ${connector.y2} H ${connector.x2}`
				return (
					<path
						key={connector.id}
						d={d}
						fill="none"
						stroke={connector.isConflict ? 'var(--destructive)' : 'currentColor'}
						strokeWidth={connector.isHighlighted ? 2 : 1.5}
						strokeDasharray={connector.isConflict ? '4 3' : undefined}
						vectorEffect="non-scaling-stroke"
						markerEnd={
							connector.isConflict
								? 'url(#timeline-dependency-arrow-conflict)'
								: 'url(#timeline-dependency-arrow)'
						}
						className={cn(
							'transition-opacity duration-(--motion-duration-fast)',
							connector.isConflict
								? 'text-destructive/80'
								: hoveredTaskId !== null
									? connector.isHighlighted
										? 'text-primary'
										: 'text-muted-foreground/20'
									: 'text-muted-foreground/55'
						)}
					>
						{connector.isConflict ? <title>{t('tasks.timeline.dependency-conflict')}</title> : null}
					</path>
				)
			})}
		</svg>
	)
}

import type { DatabaseTemplateDef } from '@huriro/domain'
import { Link2 } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface DatabaseTemplateThumbnailProps {
	readonly template: DatabaseTemplateDef
	readonly size?: 'sm' | 'lg'
	readonly className?: string
}

const VIEW_LABELS: Record<string, string> = {
	table: 'Table',
	board: 'Board',
	gallery: 'Gallery',
	calendar: 'Calendar',
	timeline: 'Timeline',
	list: 'List'
}

/**
 * Stylized preview card for a Database template showing view tabs, miniature
 * rows, formula `fx` highlight, and relational pair badge when multi-table.
 */
export function DatabaseTemplateThumbnail({
	template,
	size = 'sm',
	className
}: DatabaseTemplateThumbnailProps) {
	const isLg = size === 'lg'
	const primaryTable = template.tables.find((t) => t.key === template.primaryTableKey) ?? template.tables[0]
	const isPaired = template.tables.length > 1
	const hasFormula = template.tables.some((t) => t.properties.some((p) => p.propType === 'formula'))
	const uniqueViews = [...new Set(primaryTable?.views.map((v) => v.viewType) ?? ['table'])].slice(0, 4)
	const previewRows = primaryTable?.sampleRows.slice(0, isLg ? 4 : 3) ?? []

	return (
		<div
			className={cn(
				'relative flex w-full flex-col overflow-hidden rounded-lg border border-border/70 bg-card shadow-xs',
				isLg ? 'h-48' : 'h-32',
				className
			)}
		>
			{/* Header bar with view pills */}
			<div className="flex items-center justify-between gap-1.5 border-b border-border/60 bg-muted/40 px-2.5 py-1.5">
				<div className="flex items-center gap-1 overflow-hidden">
					<span className="text-xs" aria-hidden>
						{template.icon}
					</span>
					{uniqueViews.map((vt, idx) => (
						<span
							key={vt}
							className={cn(
								'rounded px-1.5 py-0.5 text-[9px] font-medium',
								idx === 0 ? 'bg-background text-foreground shadow-2xs' : 'text-muted-foreground'
							)}
						>
							{VIEW_LABELS[vt] ?? vt}
						</span>
					))}
				</div>
				<div className="flex shrink-0 items-center gap-1">
					{hasFormula ? (
						<span className="rounded bg-primary/15 px-1 py-0.5 font-mono text-[9px] font-semibold text-primary">
							fx
						</span>
					) : null}
					{isPaired ? (
						<span className="inline-flex items-center gap-0.5 rounded bg-info/15 px-1 py-0.5 text-[9px] font-semibold text-info">
							<Link2 className="size-2.5" aria-hidden />2
						</span>
					) : null}
				</div>
			</div>

			{/* Miniature rows */}
			<div className="flex flex-1 flex-col justify-center divide-y divide-border/40 px-2.5 py-1">
				{previewRows.map((row, idx) => (
					<div key={row.key} className="flex items-center justify-between gap-2 py-1.5">
						<span className="truncate text-[10px] font-medium text-foreground/85">{row.title}</span>
						<span
							className={cn(
								'shrink-0 rounded-full px-1.5 py-0.5 text-[8px] font-semibold',
								idx % 3 === 0
									? 'bg-success/15 text-success'
									: idx % 3 === 1
										? 'bg-info/15 text-info'
										: 'bg-warning/15 text-warning'
							)}
						>
							{idx % 3 === 0 ? 'Active' : idx % 3 === 1 ? 'Review' : 'Planned'}
						</span>
					</div>
				))}
				{previewRows.length === 0 ? (
					<div className="text-center text-[10px] text-muted-foreground">Schema ready</div>
				) : null}
			</div>
		</div>
	)
}

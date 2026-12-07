import { t } from '@huriro/i18n'
import { type BoardElement, getElementPlainText, sortElementsInReadingOrder } from '@huriro/whiteboard'
import { Frame, Lock, Minus, PenTool, Square, StickyNote, Type, X } from 'lucide-react'
import { useMemo } from 'react'
import type * as Y from 'yjs'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export interface BoardOutlinePanelProps {
	readonly ydoc: Y.Doc
	readonly elements: readonly BoardElement[]
	readonly selectedIds: readonly string[]
	readonly onSelectAndFocus: (element: BoardElement) => void
	readonly onClose: () => void
}

function describeElement(ydoc: Y.Doc, el: BoardElement): string {
	if (el.type === 'frame') return el.title || 'Frame'
	const text = getElementPlainText(ydoc, el.id).trim()
	if (text) return text.slice(0, 48)
	if (el.type === 'shape') return `Shape (${el.shape})`
	if (el.type === 'sticky') return 'Sticky note'
	if (el.type === 'connector') return `Connector (${el.route})`
	if (el.type === 'stroke') return el.tool === 'highlighter' ? 'Highlighter' : 'Stroke'
	if (el.type === 'image') return 'Image'
	return el.type
}

function ElementIcon({ el }: { readonly el: BoardElement }) {
	switch (el.type) {
		case 'frame':
			return <Frame className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
		case 'sticky':
			return <StickyNote className="size-3.5 shrink-0 text-amber-500" aria-hidden />
		case 'text':
			return <Type className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
		case 'stroke':
			return <PenTool className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
		case 'connector':
			return <Minus className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
		default:
			return <Square className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
	}
}

export function BoardOutlinePanel({
	ydoc,
	elements,
	selectedIds,
	onSelectAndFocus,
	onClose
}: BoardOutlinePanelProps) {
	const ordered = useMemo(() => sortElementsInReadingOrder(elements), [elements])
	const frameIds = useMemo(
		() => new Set(ordered.filter((e) => e.type === 'frame').map((e) => e.id)),
		[ordered]
	)
	const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds])

	return (
		<aside
			aria-label={t('whiteboard.outline.title')}
			className="absolute top-16 bottom-20 left-3 z-20 flex w-64 flex-col rounded-xl border border-border/80 bg-card/95 shadow-lg backdrop-blur-md"
		>
			<div className="flex items-center justify-between border-b border-border/70 px-3 py-2">
				<h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
					{t('whiteboard.outline.title')}
				</h2>
				<Button
					type="button"
					size="icon"
					tone="ghost"
					aria-label="Close outline"
					onClick={onClose}
					className="size-6"
				>
					<X className="size-3.5" aria-hidden />
				</Button>
			</div>

			<div className="min-h-0 flex-1 overflow-y-auto p-1.5">
				{ordered.length === 0 ? (
					<p className="px-2 py-4 text-center text-xs text-muted-foreground">
						{t('whiteboard.outline.empty')}
					</p>
				) : (
					<div role="tree" aria-label={t('whiteboard.outline.title')} className="space-y-0.5">
						{ordered.map((el) => {
							const isChild = Boolean(el.parentId && frameIds.has(el.parentId))
							const isSelected = selectedSet.has(el.id)
							const label = describeElement(ydoc, el)
							return (
								<button
									key={el.id}
									type="button"
									role="treeitem"
									aria-selected={isSelected}
									aria-level={isChild ? 2 : 1}
									onClick={() => onSelectAndFocus(el)}
									className={cn(
										'flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors',
										isChild && 'pl-6',
										isSelected
											? 'bg-primary/15 font-medium text-foreground'
											: 'text-muted-foreground hover:bg-muted/70 hover:text-foreground'
									)}
								>
									<ElementIcon el={el} />
									<span className="min-w-0 flex-1 truncate">{label}</span>
									{el.locked ? <Lock className="size-3 shrink-0 text-muted-foreground" aria-hidden /> : null}
								</button>
							)
						})}
					</div>
				)}
			</div>
		</aside>
	)
}

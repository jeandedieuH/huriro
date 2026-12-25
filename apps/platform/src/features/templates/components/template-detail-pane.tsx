import { Check, Database, FileText, Layers, Link2, ListChecks, PenTool, Sparkles } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import type { CatalogTemplateItem } from '../catalog-index'
import { BoardTemplateThumbnail } from './board-thumbnail'
import { DatabaseTemplateThumbnail } from './database-thumbnail'
import { DocTemplateThumbnail } from './doc-thumbnail'
import { KitTemplateThumbnail } from './kit-thumbnail'

export interface TemplateDetailPaneProps {
	readonly item: CatalogTemplateItem | null
	readonly title: string
	readonly includeSampleContent: boolean
	readonly boardInsertMode: boolean
	readonly disabled: boolean
	readonly busy: boolean
	readonly onTitleChange: (next: string) => void
	readonly onIncludeSampleChange: (checked: boolean) => void
	readonly onUse: () => void
}

function surfaceLabel(item: CatalogTemplateItem): string {
	switch (item.kind) {
		case 'kit':
			return 'Starter Kit · 3 Connected Surfaces'
		case 'doc':
			return 'Document Template'
		case 'board':
			return 'Whiteboard Template'
		case 'database':
			return item.database && item.database.tables.length > 1
				? 'Paired Relational Database'
				: 'Database Template'
		case 'workspace-doc':
			return 'Workspace Doc Template'
		case 'workspace-board':
			return 'Workspace Whiteboard Template'
		case 'workspace-db':
			return 'Workspace Database Template'
	}
}

export function TemplateDetailPane({
	item,
	title,
	includeSampleContent,
	boardInsertMode,
	disabled,
	busy,
	onTitleChange,
	onIncludeSampleChange,
	onUse
}: TemplateDetailPaneProps) {
	if (!item) {
		return (
			<aside className="flex h-full flex-col items-center justify-center border-border/70 border-l bg-muted/15 p-6 text-center">
				<Sparkles className="mb-2 size-7 text-muted-foreground" aria-hidden />
				<p className="font-medium text-sm text-foreground">Select a template to preview</p>
				<p className="mt-1 max-w-xs text-muted-foreground text-xs">
					Inspect layouts, formulas, diagrams, and capabilities before creating.
				</p>
			</aside>
		)
	}

	const primaryActionLabel = boardInsertMode ? 'Insert onto board' : 'Use template'

	return (
		<aside
			aria-label="Template preview"
			className="flex h-full flex-col overflow-hidden border-border/70 border-l bg-muted/15"
		>
			<div className="flex-1 space-y-4 overflow-y-auto p-4">
				{/* Enlarged visual preview */}
				<div>
					{item.doc ? <DocTemplateThumbnail template={item.doc} size="lg" /> : null}
					{item.board ? <BoardTemplateThumbnail template={item.board} size="lg" /> : null}
					{item.database ? <DatabaseTemplateThumbnail template={item.database} size="lg" /> : null}
					{item.kit ? <KitTemplateThumbnail kit={item.kit} size="lg" /> : null}
					{item.isWorkspace ? (
						<div className="flex h-40 flex-col items-center justify-center gap-2 rounded-lg border border-border/70 bg-card p-4 text-center">
							<span className="text-3xl" aria-hidden>
								{item.emoji}
							</span>
							<span className="font-medium text-xs text-muted-foreground">{surfaceLabel(item)}</span>
						</div>
					) : null}
				</div>

				{/* Header & description */}
				<div className="space-y-1.5">
					<div className="flex items-center gap-2">
						<Badge tone="secondary" className="text-[10px]">
							{surfaceLabel(item)}
						</Badge>
					</div>
					<h3 className="font-semibold text-base text-foreground leading-snug">{item.title}</h3>
					<p className="text-muted-foreground text-xs leading-relaxed">{item.description}</p>
				</div>

				{/* Capabilities showcased */}
				{item.capabilities.length > 0 ? (
					<div className="space-y-1.5">
						<h4 className="font-medium text-[11px] uppercase tracking-wider text-muted-foreground">
							Capabilities showcased
						</h4>
						<div className="flex flex-wrap gap-1.5">
							{item.capabilities.map((cap) => (
								<Badge key={cap} tone="outline" className="bg-background/70 text-[10px] font-medium">
									<Check className="mr-1 size-2.5 text-primary" aria-hidden />
									{cap}
								</Badge>
							))}
						</div>
					</div>
				) : null}

				{/* Surface-specific structural outline */}
				{item.doc && item.doc.outline.length > 0 ? (
					<div className="space-y-1.5">
						<h4 className="flex items-center gap-1.5 font-medium text-[11px] uppercase tracking-wider text-muted-foreground">
							<FileText className="size-3" aria-hidden />
							Sections included
						</h4>
						<ul className="space-y-1 rounded-lg border border-border/60 bg-card/80 p-2.5 text-xs text-foreground/90">
							{item.doc.outline.map((heading) => (
								<li key={heading} className="flex items-center gap-2">
									<span className="size-1.5 rounded-full bg-primary/60" aria-hidden />
									<span>{heading}</span>
								</li>
							))}
						</ul>
					</div>
				) : null}

				{item.board ? (
					<div className="space-y-1.5">
						<h4 className="flex items-center gap-1.5 font-medium text-[11px] uppercase tracking-wider text-muted-foreground">
							<PenTool className="size-3" aria-hidden />
							Canvas setup
						</h4>
						<div className="rounded-lg border border-border/60 bg-card/80 p-2.5 text-xs text-muted-foreground">
							<div>
								Elements: <span className="font-medium text-foreground">{item.board.elements.length}</span>
							</div>
							<div className="mt-1">
								Recommended grid:{' '}
								<span className="font-medium capitalize text-foreground">
									{item.board.recommendedBackground}
								</span>
							</div>
						</div>
					</div>
				) : null}

				{item.database ? (
					<div className="space-y-2">
						<h4 className="flex items-center gap-1.5 font-medium text-[11px] uppercase tracking-wider text-muted-foreground">
							<Database className="size-3" aria-hidden />
							Schema & views ({item.database.tables.length}{' '}
							{item.database.tables.length === 1 ? 'table' : 'linked tables'})
						</h4>
						{item.database.tables.map((tbl) => (
							<div key={tbl.key} className="space-y-1.5 rounded-lg border border-border/60 bg-card/80 p-2.5">
								<div className="flex items-center justify-between gap-2">
									<span className="flex items-center gap-1.5 font-medium text-xs text-foreground">
										<span aria-hidden>{tbl.icon}</span>
										{tbl.title}
									</span>
									<span className="text-[10px] text-muted-foreground">
										{tbl.views.map((v) => v.name).join(' · ')}
									</span>
								</div>
								<div className="flex flex-wrap gap-1">
									{tbl.properties.map((p) => (
										<span
											key={p.key}
											className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-[10px] text-foreground/85"
										>
											{p.propType === 'relation' ? (
												<Link2 className="size-2.5 text-info" aria-hidden />
											) : p.propType === 'formula' ? (
												<span className="font-mono font-semibold text-primary">fx</span>
											) : null}
											<span>{p.name}</span>
										</span>
									))}
								</div>
							</div>
						))}
					</div>
				) : null}

				{item.kit ? (
					<div className="space-y-1.5">
						<h4 className="flex items-center gap-1.5 font-medium text-[11px] uppercase tracking-wider text-muted-foreground">
							<Layers className="size-3" aria-hidden />
							Creates & wires together
						</h4>
						<ul className="space-y-1.5 rounded-lg border border-border/60 bg-card/80 p-2.5 text-xs">
							<li className="flex items-center gap-2">
								<FileText className="size-3.5 shrink-0 text-primary" aria-hidden />
								<span className="font-medium text-foreground">{item.kit.docTitle}</span>
							</li>
							<li className="flex items-center gap-2">
								<PenTool className="size-3.5 shrink-0 text-info" aria-hidden />
								<span className="font-medium text-foreground">{item.kit.boardTitle}</span>
							</li>
							<li className="flex items-center gap-2">
								<Database className="size-3.5 shrink-0 text-success" aria-hidden />
								<span className="font-medium text-foreground">{item.kit.databaseTitle}</span>
							</li>
						</ul>
					</div>
				) : null}

				{/* Creation options */}
				{!boardInsertMode ? (
					<div className="space-y-1.5 pt-1">
						<label htmlFor="template-create-title" className="font-medium text-xs text-foreground">
							Title
						</label>
						<Input
							id="template-create-title"
							value={title}
							onChange={(ev) => onTitleChange(ev.target.value)}
							placeholder={item.title}
							className="h-8 text-xs"
						/>
					</div>
				) : null}

				{!item.isWorkspace ? (
					<label
						htmlFor="template-sample-toggle"
						className="flex cursor-pointer items-start gap-2 rounded-lg border border-border/60 bg-card/70 p-2.5 text-xs"
					>
						<Checkbox
							id="template-sample-toggle"
							checked={includeSampleContent}
							onCheckedChange={(checked) => onIncludeSampleChange(checked === true)}
							className="mt-0.5"
						/>
						<span className="space-y-0.5">
							<span className="flex items-center gap-1 font-medium text-foreground">
								<ListChecks className="size-3 text-primary" aria-hidden />
								Include sample content & tips
							</span>
							<span className="block text-[11px] text-muted-foreground">
								Populate example rows, stickies, and a collapsible template guide you can delete anytime.
							</span>
						</span>
					</label>
				) : null}
			</div>

			{/* Footer CTA */}
			<div className="border-border/70 border-t bg-card/90 p-3.5">
				<Button type="button" onClick={onUse} disabled={disabled || busy} loading={busy} className="w-full">
					{primaryActionLabel}
				</Button>
			</div>
		</aside>
	)
}

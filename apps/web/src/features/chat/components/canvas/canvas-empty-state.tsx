import { CHANNEL_CANVAS_TEMPLATES } from '@huriro/editor'
import { t } from '@huriro/i18n'
import { Loader2, Sparkles } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface CanvasEmptyStateProps {
	readonly channelLabel: string
	readonly canCreate: boolean
	readonly isArchived: boolean
	readonly busyTemplateId: string | null
	readonly onSelectTemplate: (templateId: string) => void
}

/** Template selector shown when a channel does not yet have an active canvas. */
export function CanvasEmptyState({
	channelLabel,
	canCreate,
	isArchived,
	busyTemplateId,
	onSelectTemplate
}: CanvasEmptyStateProps) {
	const disabled = !canCreate || isArchived || busyTemplateId !== null

	return (
		<div className="flex flex-1 flex-col items-center justify-center overflow-y-auto px-6 py-8">
			<div className="w-full max-w-xl space-y-6">
				<div className="space-y-2 text-center">
					<div className="mx-auto flex size-11 items-center justify-center rounded-2xl border border-border bg-primary/10 text-primary">
						<Sparkles className="size-5" aria-hidden />
					</div>
					<h2 className="text-base font-semibold tracking-tight text-foreground">
						{t('chat.canvas.empty-title', { channel: channelLabel })}
					</h2>
					<p className="text-sm text-muted-foreground">
						{canCreate && !isArchived ? t('chat.canvas.empty-hint') : t('chat.canvas.empty-readonly')}
					</p>
				</div>

				<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
					{CHANNEL_CANVAS_TEMPLATES.map((template) => {
						const isCreating = busyTemplateId === template.id
						return (
							<button
								key={template.id}
								type="button"
								disabled={disabled}
								onClick={() => onSelectTemplate(template.id)}
								className={cn(
									'group flex flex-col items-start gap-1.5 rounded-xl border border-border bg-card p-3.5 text-left transition-all',
									'hover:border-primary/50 hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
									'disabled:cursor-not-allowed disabled:opacity-55'
								)}
							>
								<div className="flex w-full items-center justify-between gap-2">
									<span className="flex items-center gap-2 text-sm font-semibold text-foreground">
										<span aria-hidden className="text-base leading-none">
											{template.icon ?? '📄'}
										</span>
										<span>{template.title}</span>
									</span>
									{isCreating ? <Loader2 className="size-3.5 animate-spin text-primary" aria-hidden /> : null}
								</div>
								<p className="text-xs leading-relaxed text-muted-foreground">{template.description}</p>
							</button>
						)
					})}
				</div>
			</div>
		</div>
	)
}

import { t } from '@huriro/i18n'
import { Eye, PencilLine } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { ScopedAiMarkdown } from './scoped-ai-markdown'

type ProposalViewMode = 'preview' | 'edit'

export interface ScopedAiProposalEditorProps {
	readonly value: string
	readonly onChange?: ((value: string) => void) | undefined
	/** Visible heading and region name; omit when the surrounding frame already labels the proposal. */
	readonly label?: string | undefined
	readonly editLabel?: string | undefined
	readonly rows?: number | undefined
	readonly className?: string | undefined
	readonly previewClassName?: string | undefined
	readonly textareaClassName?: string | undefined
}

/**
 * Renders a scoped-AI text proposal as formatted Markdown for review. When an
 * onChange handler is supplied, the reviewer can switch to raw Markdown editing
 * and back without losing their changes before applying the proposal.
 */
export function ScopedAiProposalEditor({
	value,
	onChange,
	label,
	editLabel,
	rows = 7,
	className,
	previewClassName,
	textareaClassName
}: ScopedAiProposalEditorProps) {
	const editable = typeof onChange === 'function'
	const [mode, setMode] = useState<ProposalViewMode>('preview')

	useEffect(() => {
		if (!editable) setMode('preview')
	}, [editable])

	const body = (
		<>
			{label || editable ? (
				<div className={cn('flex flex-wrap items-center gap-2', label ? 'justify-between' : 'justify-end')}>
					{label ? <p className="text-xs font-medium text-muted-foreground">{label}</p> : null}
					{editable ? (
						// biome-ignore lint/a11y/useSemanticElements: a compact segmented control is a named group, not a form fieldset.
						<div
							role="group"
							aria-label={t('ai.scoped.result.view-mode')}
							className="inline-flex items-center gap-0.5 rounded-md border border-border bg-card p-0.5"
						>
							<Button
								type="button"
								size="sm"
								tone={mode === 'preview' ? 'secondary' : 'ghost'}
								aria-pressed={mode === 'preview'}
								onClick={() => setMode('preview')}
								className="h-7 min-h-0 gap-1 px-2 text-xs"
							>
								<Eye aria-hidden="true" />
								{t('ai.scoped.result.preview-mode')}
							</Button>
							<Button
								type="button"
								size="sm"
								tone={mode === 'edit' ? 'secondary' : 'ghost'}
								aria-pressed={mode === 'edit'}
								onClick={() => setMode('edit')}
								className="h-7 min-h-0 gap-1 px-2 text-xs"
							>
								<PencilLine aria-hidden="true" />
								{t('ai.scoped.result.edit-mode')}
							</Button>
						</div>
					) : null}
				</div>
			) : null}
			{editable && mode === 'edit' ? (
				<Textarea
					aria-label={editLabel ?? t('ai.scoped.edit')}
					value={value}
					onChange={(event) => onChange?.(event.target.value)}
					rows={rows}
					className={cn(
						'max-h-72 min-h-32 resize-y overflow-auto px-3 py-2.5 text-sm leading-relaxed',
						textareaClassName
					)}
				/>
			) : (
				<div
					// biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users must be able to scroll a long proposal preview.
					tabIndex={0}
					className={cn(
						'max-h-72 overflow-auto rounded-lg border border-border bg-background p-3',
						'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
						previewClassName
					)}
				>
					<ScopedAiMarkdown text={value} />
				</div>
			)}
		</>
	)

	if (label) {
		return (
			<section aria-label={label} className={cn('space-y-1.5', className)}>
				{body}
			</section>
		)
	}
	return <div className={cn('space-y-1.5', className)}>{body}</div>
}

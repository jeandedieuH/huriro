import type {
	AiAssistantCitationDto,
	AiScopedAvailabilityResponse,
	AiScopedCoverageDto
} from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { ChevronDown, ChevronUp, LoaderCircle, RotateCcw, Sparkles, Square, Trash2 } from 'lucide-react'
import { type KeyboardEvent, type ReactNode, useId, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { useUiStore } from '@/stores/ui-store'
import type { ScopedAiSessionStatus } from '../scoped-ai-session'
import { CitationList } from './citation-list'
import { FollowupComposer } from './followup-composer'
import { ScopeChips, type ScopedAiChip } from './scope-chips'

type ScopedAiUnavailableReason = NonNullable<AiScopedAvailabilityResponse['reason']>

export interface ScopedAiFrameProps {
	readonly scopeLabel: string
	readonly status: ScopedAiSessionStatus
	readonly coverage?: AiScopedCoverageDto | null
	readonly citations?: readonly AiAssistantCitationDto[]
	readonly sourceChips?: readonly ScopedAiChip[]
	readonly streamingText?: string
	/** Plain-text review representation supplied by the module-specific renderer. */
	readonly resultText?: string | null
	/** Makes the plain-text fallback editable; modules normally forward this to `setEditedText`. */
	readonly onResultTextChange?: ((text: string) => void) | undefined
	readonly errorCode?: string | null
	readonly errorMessage?: string | null
	readonly unavailableReason?: ScopedAiUnavailableReason | null
	readonly editableContent?: ReactNode
	readonly primaryAction?: ReactNode
	readonly secondaryActions?: ReactNode
	readonly followUpDisabled?: boolean
	readonly onFollowUp?: ((text: string) => boolean | Promise<boolean>) | undefined
	readonly onStop?: (() => void) | undefined
	readonly onRetry?: (() => void) | undefined
	readonly onDiscard?: (() => void) | undefined
	readonly collapsed?: boolean
	readonly defaultCollapsed?: boolean
	readonly onCollapsedChange?: (collapsed: boolean) => void
	readonly className?: string
}

function statusLabel(status: ScopedAiSessionStatus): string {
	switch (status) {
		case 'loading':
			return t('ai.scoped.status.loading')
		case 'streaming':
			return t('ai.scoped.status.streaming')
		case 'ready':
			return t('ai.scoped.status.ready')
		case 'error':
			return t('ai.scoped.status.error')
		case 'cancelled':
			return t('ai.scoped.status.cancelled')
		case 'applying':
			return t('ai.scoped.status.applying')
		case 'idle':
			return ''
	}
}

function unavailableDescription(reason: ScopedAiUnavailableReason): string {
	switch (reason) {
		case 'ai_disabled':
			return t('ai.scoped.unavailable.reason.ai-disabled')
		case 'ai_provider_unconfigured':
			return t('ai.scoped.unavailable.reason.provider-unconfigured')
		case 'ai_credits_exhausted':
			return t('ai.scoped.unavailable.reason.credits-exhausted')
		case 'ai_unavailable':
			return t('ai.scoped.unavailable.reason.generic')
	}
}

interface FrameNotice {
	readonly title: string
	readonly description: string
	readonly detail?: string | null | undefined
	readonly isError: boolean
}

function frameNotice(props: ScopedAiFrameProps): FrameNotice | null {
	if (props.unavailableReason) {
		return {
			title: t('ai.scoped.unavailable.title'),
			description: unavailableDescription(props.unavailableReason),
			isError: false
		}
	}
	if (props.errorCode === 'offline') {
		return {
			title: t('ai.scoped.offline.title'),
			description: t('ai.scoped.offline.description'),
			detail: props.errorMessage,
			isError: true
		}
	}
	if (props.errorCode === 'ai_credits_exhausted') {
		return {
			title: t('ai.scoped.credits.title'),
			description: t('ai.scoped.credits.description'),
			detail: props.errorMessage,
			isError: true
		}
	}
	if (props.status === 'cancelled' || props.errorCode === 'cancelled') {
		return {
			title: t('ai.scoped.cancelled.title'),
			description: t('ai.scoped.cancelled.description'),
			isError: false
		}
	}
	if (props.status === 'error') {
		return {
			title: t('ai.scoped.error.title'),
			description: props.errorMessage ?? t('ai.scoped.error.generic'),
			isError: true
		}
	}
	return null
}

/**
 * Shared scoped-assistance surface. It renders proposals and controls only —
 * module integrations own applying results and must return focus themselves if
 * Discard removes the frame from the tree.
 */
export function ScopedAiFrame(props: ScopedAiFrameProps) {
	const {
		scopeLabel,
		status,
		coverage,
		citations = [],
		sourceChips = [],
		streamingText = '',
		resultText,
		editableContent,
		primaryAction,
		secondaryActions,
		onResultTextChange,
		onFollowUp,
		onStop,
		onRetry,
		onDiscard,
		onCollapsedChange,
		className
	} = props
	const titleId = useId()
	const contentId = useId()
	const setAiAssistantOpen = useUiStore((state) => state.setAiAssistantOpen)
	const [uncontrolledCollapsed, setUncontrolledCollapsed] = useState(Boolean(props.defaultCollapsed))
	const collapsed = props.collapsed ?? uncontrolledCollapsed
	const active = status === 'loading' || status === 'streaming'
	const notice = frameNotice(props)
	const currentStatusLabel = statusLabel(status)
	const displayText = resultText ?? streamingText
	const hasEditableSlot = editableContent !== undefined && editableContent !== null
	const canEditFallback = Boolean(
		onResultTextChange && resultText != null && !active && status !== 'applying'
	)
	const followUpBlocked = Boolean(
		props.followUpDisabled || active || status === 'applying' || props.unavailableReason
	)

	function setCollapsed(next: boolean) {
		if (props.collapsed === undefined) setUncontrolledCollapsed(next)
		onCollapsedChange?.(next)
	}

	function handleEscape(event: KeyboardEvent<HTMLElement>) {
		if (event.key !== 'Escape' || collapsed) return
		const target = event.target as HTMLElement
		// Text inputs own Escape first (clear/cancel composition); frame collapse is
		// reserved for non-editing controls so review text is never lost accidentally.
		if (target.closest('input, textarea, [contenteditable="true"]')) return
		// Keep Escape scoped to this frame; a surrounding dialog must not close and
		// visually orphan the still-active memory-only session underneath it.
		event.stopPropagation()
		setCollapsed(true)
	}

	return (
		<section
			aria-labelledby={titleId}
			onKeyDown={handleEscape}
			className={cn(
				'overflow-hidden rounded-xl border border-border bg-card text-card-foreground shadow-(--shadow-1)',
				'motion-reduce:transition-none',
				className
			)}
		>
			<header className="flex flex-col gap-3 border-b border-border p-3 sm:flex-row sm:items-start sm:justify-between">
				<div className="min-w-0 space-y-1">
					<div className="flex flex-wrap items-center gap-2">
						<Sparkles className="size-4 shrink-0 text-primary" aria-hidden="true" />
						<p id={titleId} className="truncate text-sm font-semibold">
							{scopeLabel}
						</p>
						{currentStatusLabel ? (
							<Badge tone={status === 'error' ? 'danger' : 'secondary'}>{currentStatusLabel}</Badge>
						) : null}
						{active || status === 'applying' ? (
							<LoaderCircle
								className="size-4 animate-spin text-muted-foreground motion-reduce:animate-none"
								aria-hidden="true"
							/>
						) : null}
					</div>
					<p className="max-w-2xl text-xs text-muted-foreground">{t('ai.scoped.privacy')}</p>
					{/* Streaming text deliberately stays outside this live region; only coarse status changes are announced. */}
					<span role="status" className="sr-only">
						{currentStatusLabel}
					</span>
				</div>
				<div className="flex flex-wrap items-center gap-1.5">
					{/* The global assistant remains a separate surface. Opening it from a scoped
						panel intentionally starts there empty — private follow-ups are never copied. */}
					<Button
						type="button"
						tone="ghost"
						size="sm"
						aria-label={t('ai.assistant.title')}
						title={t('ai.assistant.title')}
						onClick={() => setAiAssistantOpen(true)}
						className="min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
					>
						<Sparkles aria-hidden="true" />
						<span className="hidden lg:inline">{t('ai.assistant.title')}</span>
					</Button>
					{active && onStop ? (
						<Button
							type="button"
							tone="outline"
							size="sm"
							onClick={onStop}
							className="min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
						>
							<Square aria-hidden="true" />
							{t('ai.scoped.stop')}
						</Button>
					) : null}
					{(status === 'error' || status === 'cancelled') && onRetry ? (
						<Button
							type="button"
							tone="outline"
							size="sm"
							onClick={onRetry}
							className="min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
						>
							<RotateCcw aria-hidden="true" />
							{t('ai.scoped.retry')}
						</Button>
					) : null}
					{onDiscard ? (
						<Button
							type="button"
							tone="ghost"
							size="sm"
							onClick={onDiscard}
							className="min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
						>
							<Trash2 aria-hidden="true" />
							{t('ai.scoped.discard')}
						</Button>
					) : null}
					<Button
						type="button"
						tone="ghost"
						size="sm"
						aria-expanded={!collapsed}
						aria-controls={contentId}
						aria-label={collapsed ? t('ai.scoped.expand') : t('ai.scoped.collapse')}
						onClick={() => setCollapsed(!collapsed)}
						className="min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
					>
						{collapsed ? <ChevronDown aria-hidden="true" /> : <ChevronUp aria-hidden="true" />}
						<span className="hidden sm:inline">
							{collapsed ? t('ai.scoped.expand') : t('ai.scoped.collapse')}
						</span>
					</Button>
				</div>
			</header>

			{collapsed ? null : (
				<div id={contentId} className="space-y-4 p-3">
					{notice ? (
						<div
							role={notice.isError ? 'alert' : 'status'}
							className="rounded-lg border border-border bg-muted/40 p-3 text-sm"
						>
							<p className="font-medium">{notice.title}</p>
							<p className="mt-1 text-muted-foreground">{notice.description}</p>
							{notice.detail && notice.detail !== notice.description ? (
								<p className="mt-1 text-xs text-muted-foreground">{notice.detail}</p>
							) : null}
						</div>
					) : null}

					{coverage ? (
						<div className="space-y-1 text-xs text-muted-foreground">
							<div className="flex flex-wrap items-center gap-2">
								<span className="font-medium text-foreground">{t('ai.scoped.coverage')}</span>
								<span>
									{t('ai.scoped.coverage.summary', {
										included: coverage.includedCount,
										sources: coverage.sourceCount
									})}
								</span>
								{coverage.truncated ? (
									<Badge tone="warning">{t('ai.scoped.coverage.truncated')}</Badge>
								) : null}
							</div>
							{coverage.detail ? <p>{coverage.detail}</p> : null}
						</div>
					) : null}

					<ScopeChips chips={sourceChips} label={t('ai.scoped.sources.explicit')} />
					<CitationList citations={citations} />

					<section className="space-y-1.5" aria-label={t('ai.scoped.result.editable-label')}>
						<p className="text-xs font-medium text-muted-foreground">
							{t('ai.scoped.result.editable-label')}
						</p>
						{hasEditableSlot ? (
							editableContent
						) : canEditFallback ? (
							<Textarea
								aria-label={t('ai.scoped.edit')}
								value={resultText ?? ''}
								onChange={(event) => onResultTextChange?.(event.target.value)}
								rows={7}
								className="max-h-72 min-h-32 resize-y overflow-auto px-3 py-2.5 text-sm leading-relaxed"
							/>
						) : displayText ? (
							<div className="max-h-72 overflow-auto whitespace-pre-wrap rounded-lg border border-border bg-background p-3 text-sm leading-relaxed">
								{displayText}
							</div>
						) : (
							<div className="rounded-lg border border-dashed border-border bg-background p-3 text-sm text-muted-foreground">
								{active ? t('ai.scoped.result.streaming') : t('ai.scoped.result.empty')}
							</div>
						)}
					</section>

					{onFollowUp ? <FollowupComposer onSubmit={onFollowUp} disabled={followUpBlocked} /> : null}

					{primaryAction || secondaryActions ? (
						<div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-3">
							{secondaryActions}
							{primaryAction}
						</div>
					) : null}
				</div>
			)}
		</section>
	)
}

import type {
	AiAssistantCitationDto,
	AiAssistantMessageDto,
	AiAssistantToolTraceDto,
	DecideApprovalResult
} from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { ExternalLink, Sparkles } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { navigateToChat, navigateToDestination, navigateToDoc } from '@/lib/navigation'
import { useUiStore } from '@/stores/ui-store'
import { ScopedAiMarkdown } from '../scoped'
import { AssistantActionCards } from './assistant-action-cards'

export interface AssistantMessageListProps {
	readonly messages: readonly AiAssistantMessageDto[]
	readonly streamingText: string
	readonly streamingCitations: readonly AiAssistantCitationDto[]
	readonly streamingTools: readonly AiAssistantToolTraceDto[]
	readonly sending: boolean
	readonly onUndo: (undoId: string) => Promise<{ readonly ok: boolean; readonly message?: string }>
	readonly onDecideApproval: (
		approvalId: string,
		decision: 'approve' | 'deny'
	) => Promise<DecideApprovalResult>
}

export function AssistantMessageList({
	messages,
	streamingText,
	streamingCitations,
	streamingTools,
	sending,
	onUndo,
	onDecideApproval
}: AssistantMessageListProps) {
	const selectTask = useUiStore((s) => s.selectTask)

	function openCitation(citation: AiAssistantCitationDto) {
		if (citation.entityType === 'task') {
			navigateToDestination('tasks')
			selectTask(citation.entityId, true)
			return
		}
		if (citation.entityType === 'doc_page') {
			if (citation.deepLink.startsWith('/chat')) {
				const url = new URL(citation.deepLink, 'http://localhost')
				const chan = url.searchParams.get('channel') ?? undefined
				const msgId = url.searchParams.get('message') ?? undefined
				const rawView = url.searchParams.get('view')
				const view =
					rawView === 'canvas' || rawView === 'board' || rawView === 'split' || rawView === 'messages'
						? rawView
						: undefined
				navigateToChat(chan, msgId, view)
				return
			}
			if (citation.deepLink.startsWith('/docs/')) {
				const [slugPart, hashPart] = citation.deepLink.slice('/docs/'.length).split('#')
				if (slugPart) {
					navigateToDoc(slugPart, hashPart)
					return
				}
			}
			navigateToDestination('docs')
			return
		}
		if (citation.entityType === 'chat_message') {
			navigateToDestination('chat')
			return
		}
		navigateToDestination('inbox')
	}

	if (messages.length === 0 && !sending) {
		return (
			<div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-sm text-muted-foreground">
				<Sparkles className="size-6 text-primary/80" aria-hidden />
				<p className="max-w-xs">{t('ai.assistant.empty')}</p>
			</div>
		)
	}

	return (
		<div className="flex-1 space-y-4 overflow-y-auto p-4">
			{messages.map((msg) => (
				<div key={msg.id} className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}>
					<div
						className={
							msg.role === 'user'
								? 'max-w-[85%] rounded-2xl bg-primary px-3.5 py-2 text-sm text-primary-foreground'
								: 'w-full rounded-xl border border-border bg-surface-2/40 p-3 text-sm text-foreground'
						}
					>
						{msg.role === 'assistant' ? (
							<ScopedAiMarkdown text={msg.content} className="text-sm" />
						) : (
							<p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
						)}
						{msg.role === 'assistant' && msg.citations.length > 0 ? (
							<div className="mt-2.5 border-t border-border/60 pt-2">
								<p className="mb-1 text-[11px] font-medium text-muted-foreground">
									{t('ai.assistant.citations')}
								</p>
								<div className="flex flex-wrap gap-1.5">
									{msg.citations.map((c) => (
										<button
											key={`${c.entityType}-${c.entityId}`}
											type="button"
											onClick={() => openCitation(c)}
											className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-0.5 text-[11px] font-medium text-foreground transition-colors hover:border-primary/50 hover:text-primary"
										>
											<Badge tone="outline" className="text-[10px]">
												{c.entityType}
											</Badge>
											<span className="max-w-[160px] truncate">{c.label}</span>
											<ExternalLink className="size-2.5 opacity-60" aria-hidden />
										</button>
									))}
								</div>
							</div>
						) : null}
						{msg.role === 'assistant' ? (
							<AssistantActionCards
								toolCalls={msg.toolCalls}
								onUndo={onUndo}
								onDecideApproval={onDecideApproval}
							/>
						) : null}
					</div>
				</div>
			))}

			{sending ? (
				<div className="w-full rounded-xl border border-border bg-surface-2/40 p-3 text-sm text-foreground">
					{streamingText ? (
						<ScopedAiMarkdown text={streamingText} className="text-sm" />
					) : (
						<p className="whitespace-pre-wrap leading-relaxed text-muted-foreground">
							{t('ai.assistant.sending')}
						</p>
					)}
					{streamingCitations.length > 0 ? (
						<div className="mt-2 flex flex-wrap gap-1">
							{streamingCitations.map((c) => (
								<Badge key={`${c.entityType}-${c.entityId}`} tone="outline">
									{c.label}
								</Badge>
							))}
						</div>
					) : null}
					<AssistantActionCards
						toolCalls={streamingTools}
						onUndo={onUndo}
						onDecideApproval={onDecideApproval}
					/>
				</div>
			) : null}
		</div>
	)
}

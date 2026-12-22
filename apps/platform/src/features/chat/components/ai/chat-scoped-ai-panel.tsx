import type {
	AiScopedChatDigestResultDto,
	AiScopedChatScope,
	AiScopedMessageLinkedItemDto,
	AiScopedRequest
} from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
	buildScopedAiSessionKey,
	type ScopedAiBuildRequestInput,
	ScopedAiFrame,
	useScopedAiSession
} from '@/features/ai-assistant/scoped'
import { useWorkspace } from '@/lib/workspace'
import { insertTextIntoChatComposer } from './chat-composer-insertion'
import { type ChatScopedAiOpenRequest, useChatScopedAiStore } from './chat-scoped-ai-store'

export interface ChatScopedAiProjectOption {
	readonly id: string
	readonly name: string
}

export interface ChatScopedAiSurfaceProps {
	readonly surfaceId: string
	readonly unavailableReason:
		| 'ai_disabled'
		| 'ai_provider_unconfigured'
		| 'ai_credits_exhausted'
		| 'ai_unavailable'
		| null
	readonly projects: readonly ChatScopedAiProjectOption[]
	readonly preferredProjectId?: string | null | undefined
	readonly onOpenMessage: (messageId: string) => void
	/** Returns per-item success so partial failures remain retryable without duplicating created tasks. */
	readonly onCreateTasks: (projectId: string, items: readonly string[]) => Promise<readonly boolean[]>
}

/** Store-driven surface: the header captures scope, while this frame near the composer owns generation/review. */
export function ChatScopedAiSurface({
	surfaceId,
	unavailableReason,
	projects,
	preferredProjectId,
	onOpenMessage,
	onCreateTasks
}: ChatScopedAiSurfaceProps) {
	const openRequest = useChatScopedAiStore((state) => state.openBySurface[surfaceId])
	if (!openRequest) return null
	return (
		<ChatScopedAiRunPanel
			key={`${openRequest.nonce}:${openRequest.action}`}
			request={openRequest}
			surfaceId={surfaceId}
			unavailableReason={unavailableReason}
			projects={projects}
			preferredProjectId={preferredProjectId}
			onOpenMessage={onOpenMessage}
			onCreateTasks={onCreateTasks}
		/>
	)
}

interface ChatScopedAiRunPanelProps extends Omit<ChatScopedAiSurfaceProps, 'surfaceId'> {
	readonly surfaceId: string
	readonly request: ChatScopedAiOpenRequest
}

function buildChatScopedRequest(
	action: ChatScopedAiOpenRequest['action'],
	scope: AiScopedChatScope,
	input: ScopedAiBuildRequestInput
): AiScopedRequest {
	const fields = {
		...(input.input !== undefined ? { input: input.input } : {}),
		...(input.instruction !== undefined ? { instruction: input.instruction } : {}),
		...(input.followUps.length > 0 ? { followUps: [...input.followUps] } : {})
	}
	return action === 'chat.catch_up' ? { action, scope, ...fields } : { action, scope, ...fields }
}

function scopeIdentity(scope: AiScopedChatScope): { type: string; id: string } {
	if (scope.type === 'chat_channel') return { type: 'chat_channel', id: scope.channelId }
	return { type: 'chat_thread', id: scope.parentMessageId }
}

function ChatScopedAiRunPanel({
	request,
	surfaceId,
	unavailableReason,
	projects,
	preferredProjectId,
	onOpenMessage,
	onCreateTasks
}: ChatScopedAiRunPanelProps) {
	const { api, workspaceId, currentUserId } = useWorkspace()
	const closeAction = useChatScopedAiStore((state) => state.closeAction)
	const startedRef = useRef(false)
	const identity = scopeIdentity(request.scope)
	const sessionKey = useMemo(
		() =>
			buildScopedAiSessionKey({
				workspaceId,
				userId: currentUserId,
				module: 'chat',
				action: request.action,
				item: identity,
				selection: request.scope
			}),
		[currentUserId, identity, request.action, request.scope, workspaceId]
	)
	const buildRequest = useCallback(
		(input: ScopedAiBuildRequestInput) => buildChatScopedRequest(request.action, request.scope, input),
		[request.action, request.scope]
	)
	const { session, start, sendFollowUp, retry, stop, dismiss, setEditedText } = useScopedAiSession({
		api,
		sessionKey,
		buildRequest,
		summarizeResult: (result) => {
			if (result.type === 'chat_digest') return result.summary
			if (result.type === 'draft' || result.type === 'text') return result.text
			return `Result: ${result.type}`
		}
	})

	useEffect(() => {
		if (startedRef.current || unavailableReason || session.status !== 'idle') return
		startedRef.current = true
		void start()
	}, [session.status, start, unavailableReason])

	const handleDiscard = useCallback(() => {
		dismiss()
		closeAction(surfaceId)
	}, [closeAction, dismiss, surfaceId])

	const digest = session.result?.type === 'chat_digest' ? session.result : null
	const draftText = session.result?.type === 'draft' ? session.result.text : null
	const reviewText = session.editedText ?? draftText
	const scopeLabel =
		request.scope.type === 'chat_thread'
			? t('ai.scoped.chat.thread-scope')
			: t('ai.scoped.chat.channel-scope')

	const editableContent = digest ? (
		<ChatDigestReview
			digest={digest}
			onOpenMessage={onOpenMessage}
			projects={projects}
			preferredProjectId={preferredProjectId}
			onCreateTasks={onCreateTasks}
		/>
	) : undefined

	return (
		<div className="border-t border-border/50 bg-background px-4 py-3" data-testid="chat-scoped-ai-panel">
			<ScopedAiFrame
				scopeLabel={scopeLabel}
				status={session.status}
				coverage={session.coverage}
				citations={session.citations}
				streamingText={session.streamingText}
				resultText={reviewText}
				onResultTextChange={draftText !== null ? setEditedText : undefined}
				errorCode={session.errorCode}
				errorMessage={session.errorMessage}
				unavailableReason={unavailableReason}
				editableContent={editableContent}
				primaryAction={
					draftText !== null ? (
						<Button
							type="button"
							size="sm"
							disabled={session.status !== 'ready' || !reviewText?.trim()}
							onClick={() => {
								const text = reviewText?.trim()
								if (!text) return
								// Insertion edits only the mounted composer; it never posts the message.
								if (insertTextIntoChatComposer(request.composerKey, text)) handleDiscard()
							}}
						>
							{t('ai.scoped.chat.insert-reply')}
						</Button>
					) : undefined
				}
				secondaryActions={
					draftText !== null ? (
						<span className="text-xs text-muted-foreground">{t('ai.scoped.chat.never-post')}</span>
					) : undefined
				}
				followUpDisabled={Boolean(unavailableReason)}
				onFollowUp={(instruction) => sendFollowUp(instruction)}
				onStop={stop}
				onRetry={() => {
					void retry()
				}}
				onDiscard={handleDiscard}
			/>
		</div>
	)
}

interface ChatDigestReviewProps {
	readonly digest: AiScopedChatDigestResultDto
	readonly projects: readonly ChatScopedAiProjectOption[]
	readonly preferredProjectId?: string | null | undefined
	readonly onOpenMessage: (messageId: string) => void
	readonly onCreateTasks: (projectId: string, items: readonly string[]) => Promise<readonly boolean[]>
}

function ChatDigestReview({
	digest,
	projects,
	preferredProjectId,
	onOpenMessage,
	onCreateTasks
}: ChatDigestReviewProps) {
	return (
		<div className="space-y-3">
			<section className="space-y-1">
				<p className="text-xs font-medium text-muted-foreground">{t('ai.scoped.chat.digest.summary')}</p>
				<p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">{digest.summary}</p>
			</section>
			<DigestLinkedSection
				title={t('ai.scoped.chat.digest.decisions')}
				items={digest.decisions}
				onOpenMessage={onOpenMessage}
			/>
			<DigestLinkedSection
				title={t('ai.scoped.chat.digest.questions')}
				items={digest.openQuestions}
				onOpenMessage={onOpenMessage}
			/>
			<DigestActionItems
				items={digest.actionItems}
				projects={projects}
				preferredProjectId={preferredProjectId}
				onOpenMessage={onOpenMessage}
				onCreateTasks={onCreateTasks}
			/>
		</div>
	)
}

function linkedItemHash(text: string): string {
	let hash = 5381
	for (let index = 0; index < text.length; index++) {
		hash = (hash * 33) ^ text.charCodeAt(index)
	}
	return (hash >>> 0).toString(36)
}

function withLinkedItemKeys(items: readonly AiScopedMessageLinkedItemDto[]) {
	const occurrences = new Map<string, number>()
	return items.map((item) => {
		const base = `${item.messageId ?? 'unlinked'}:${linkedItemHash(item.text)}`
		const occurrence = occurrences.get(base) ?? 0
		occurrences.set(base, occurrence + 1)
		return { item, key: `${base}:${occurrence}` }
	})
}

function DigestLinkedSection({
	title,
	items,
	onOpenMessage
}: {
	readonly title: string
	readonly items: readonly AiScopedMessageLinkedItemDto[]
	readonly onOpenMessage: (messageId: string) => void
}) {
	const keyedItems = useMemo(() => withLinkedItemKeys(items), [items])
	if (items.length === 0) return null
	return (
		<section className="space-y-1.5">
			<p className="text-xs font-medium text-muted-foreground">{title}</p>
			<ul className="space-y-1.5">
				{keyedItems.map(({ item, key }) => (
					<li key={key} className="flex items-start gap-2 text-sm">
						<span className="min-w-0 flex-1 text-foreground">{item.text}</span>
						{item.messageId ? (
							<Button
								type="button"
								size="sm"
								tone="ghost"
								onClick={() => onOpenMessage(item.messageId ?? '')}
							>
								{t('ai.scoped.chat.message-link')}
							</Button>
						) : null}
					</li>
				))}
			</ul>
		</section>
	)
}

export function DigestActionItems({
	items,
	projects,
	preferredProjectId,
	onOpenMessage,
	onCreateTasks
}: {
	readonly items: readonly AiScopedMessageLinkedItemDto[]
	readonly projects: readonly ChatScopedAiProjectOption[]
	readonly preferredProjectId?: string | null | undefined
	readonly onOpenMessage: (messageId: string) => void
	readonly onCreateTasks: (projectId: string, items: readonly string[]) => Promise<readonly boolean[]>
}) {
	const keyedItems = useMemo(() => withLinkedItemKeys(items), [items])
	const [selected, setSelected] = useState<Readonly<Record<number, boolean>>>({})
	const [created, setCreated] = useState<Readonly<Record<number, boolean>>>({})
	const [creating, setCreating] = useState(false)
	const [projectId, setProjectId] = useState('')
	const selectedTexts = items
		.filter((_, index) => selected[index] && !created[index])
		.map((item) => item.text)

	useEffect(() => {
		setSelected(Object.fromEntries(items.map((_, index) => [index, true])))
		setCreated({})
	}, [items])

	useEffect(() => {
		setProjectId((current) => {
			if (current && projects.some((project) => project.id === current)) return current
			if (preferredProjectId && projects.some((project) => project.id === preferredProjectId)) {
				return preferredProjectId
			}
			return projects.length === 1 ? (projects[0]?.id ?? '') : ''
		})
	}, [preferredProjectId, projects])

	if (items.length === 0) return null
	return (
		<section className="space-y-2">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<p className="text-xs font-medium text-muted-foreground">{t('ai.scoped.chat.digest.action-items')}</p>
				<Select value={projectId} onValueChange={setProjectId} disabled={creating || projects.length === 0}>
					<SelectTrigger aria-label={t('ai.scoped.chat.project-choice')} className="h-9 w-56">
						<SelectValue placeholder={t('ai.scoped.chat.project-choice')} />
					</SelectTrigger>
					<SelectContent>
						{projects.map((project) => (
							<SelectItem key={project.id} value={project.id}>
								{project.name}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			</div>
			<ul className="space-y-1.5">
				{keyedItems.map(({ item, key }, index) => {
					const checkboxId = `chat-ai-action-item-${index}`
					return (
						<li
							key={key}
							className="flex items-start gap-2 rounded-md border border-border bg-background p-2"
						>
							<Checkbox
								id={checkboxId}
								checked={selected[index] === true}
								disabled={creating || created[index] === true}
								onCheckedChange={(next) => setSelected((current) => ({ ...current, [index]: next === true }))}
							/>
							<label htmlFor={checkboxId} className="min-w-0 flex-1 cursor-pointer text-sm text-foreground">
								{item.text}
								{created[index] === true ? (
									<Badge tone="success" className="ml-2 align-middle text-[10px]">
										{t('ai.scoped.chat.tasks-created')}
									</Badge>
								) : null}
							</label>
							{item.messageId ? (
								<Button
									type="button"
									size="sm"
									tone="ghost"
									onClick={() => onOpenMessage(item.messageId ?? '')}
								>
									{t('ai.scoped.chat.message-link')}
								</Button>
							) : null}
						</li>
					)
				})}
			</ul>
			<div className="flex justify-end">
				<Button
					type="button"
					size="sm"
					disabled={creating || !projectId || selectedTexts.length === 0}
					onClick={() => {
						if (!projectId) return
						const createdIndexes = items
							.map((_, index) => index)
							.filter((index) => selected[index] && !created[index])
						setCreating(true)
						void onCreateTasks(projectId, selectedTexts)
							.then((outcomes) => {
								// Mark only the rows the caller actually created. Failed rows remain
								// selected and retryable without duplicating partial successes.
								setCreated((current) => {
									const next = { ...current }
									createdIndexes.forEach((itemIndex, outcomeIndex) => {
										if (outcomes[outcomeIndex] === true) next[itemIndex] = true
									})
									return next
								})
							})
							.finally(() => setCreating(false))
					}}
				>
					{t('ai.scoped.chat.create-tasks')}
				</Button>
			</div>
		</section>
	)
}

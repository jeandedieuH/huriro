import type {
	CompleteDraftReviewBody,
	ContactDto,
	MailAddress,
	MailConversationDto,
	MailDraftDto,
	MailIdentityDto,
	MailMacroDto,
	MailTemplateDto,
	RequestDraftReviewBody
} from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { Lock, Paperclip, Send, Users, X } from 'lucide-react'
import { lazy, type RefObject, Suspense } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import type { TaskApiBridge, WorkspaceMemberSummary } from '@/lib/api-bridge'
import { DraftReviewBanner } from '../draft-review-banner'
import { SendLaterPopover } from '../follow-up-schedule-popovers'
import { RecipientInput } from '../recipient-input'
import { SnippetMacroBar } from '../snippet-macro-bar'

const LazyMailDraftCollabEditor = lazy(() =>
	import('../mail-draft-collab-editor').then((m) => ({ default: m.MailDraftCollabEditor }))
)

export interface AttachedFileChip {
	readonly id: string
	readonly filename: string
}

export interface ReplyComposerProps {
	readonly conversation: MailConversationDto
	readonly activeDraft: MailDraftDto | null
	readonly identities: readonly MailIdentityDto[]
	readonly effectiveIdentityId: string
	readonly members: readonly WorkspaceMemberSummary[]
	readonly contacts: readonly ContactDto[]
	readonly templates: readonly MailTemplateDto[]
	readonly macros: readonly MailMacroDto[]
	readonly currentUserId: string
	readonly userDisplayName: string
	readonly isPreview: boolean
	readonly api: TaskApiBridge
	readonly composerWrapRef: RefObject<HTMLDivElement | null>
	readonly fileInputRef: RefObject<HTMLInputElement | null>
	readonly composerTab: 'reply' | 'note'
	readonly replyMode: 'reply' | 'reply_all'
	readonly composerText: string
	readonly showCcBcc: boolean
	readonly toRecipients: MailAddress[]
	readonly toDraft: string
	readonly ccRecipients: MailAddress[]
	readonly ccDraft: string
	readonly bccRecipients: MailAddress[]
	readonly bccDraft: string
	readonly hasToRecipients: boolean
	readonly attachments: readonly AttachedFileChip[]
	readonly uploading: boolean
	readonly collabActive: boolean
	readonly reviewBlocked: boolean
	readonly busy: boolean
	readonly snippetsSignal: number
	readonly macrosSignal: number
	readonly inlineSnippetMatches: readonly MailTemplateDto[]
	readonly onSetComposerTab: (tab: 'reply' | 'note') => void
	readonly onReplyModeSwitch: (mode: 'reply' | 'reply_all') => void
	readonly onSetComposerText: (text: string) => void
	readonly onSetIdentityId: (id: string) => void
	readonly onToggleCcBcc: () => void
	readonly onSetToRecipients: (next: MailAddress[]) => void
	readonly onSetToDraft: (next: string) => void
	readonly onSetCcRecipients: (next: MailAddress[]) => void
	readonly onSetCcDraft: (next: string) => void
	readonly onSetBccRecipients: (next: MailAddress[]) => void
	readonly onSetBccDraft: (next: string) => void
	readonly onToggleCollabDraft: () => void
	readonly onInsertTemplateInline: (tpl: MailTemplateDto) => Promise<void>
	readonly onRenderTemplate?:
		| ((templateId: string, variables?: Record<string, string>) => Promise<string>)
		| undefined
	readonly onApplyMacro?: ((macroId: string) => Promise<void>) | undefined
	readonly onUploadFiles: (files: FileList | null) => Promise<void>
	readonly onRemoveAttachment: (id: string) => void
	readonly onSaveDraft: () => Promise<void>
	readonly onScheduleSend?: ((isoDateTime: string) => Promise<void>) | undefined
	readonly onSubmit: () => Promise<void>
	readonly onRequestDraftReview?:
		| ((draftId: string, body: RequestDraftReviewBody) => Promise<void>)
		| undefined
	readonly onCompleteDraftReview?:
		| ((draftId: string, body: CompleteDraftReviewBody) => Promise<void>)
		| undefined
}

/**
 * Cohesive card composer supporting Reply, Reply all, and internal Note modes,
 * Cc/Bcc recipients, inline ;shortcut snippets, macros, collaborative drafts,
 * draft review gating, attachments, Send Later, and Cmd/Ctrl+Enter submit.
 */
export function ReplyComposer({
	conversation,
	activeDraft,
	identities,
	effectiveIdentityId,
	members,
	contacts,
	templates,
	macros,
	currentUserId,
	userDisplayName,
	isPreview,
	api,
	composerWrapRef,
	fileInputRef,
	composerTab,
	replyMode,
	composerText,
	showCcBcc,
	toRecipients,
	toDraft,
	ccRecipients,
	ccDraft,
	bccRecipients,
	bccDraft,
	hasToRecipients,
	attachments,
	uploading,
	collabActive,
	reviewBlocked,
	busy,
	snippetsSignal,
	macrosSignal,
	inlineSnippetMatches,
	onSetComposerTab,
	onReplyModeSwitch,
	onSetComposerText,
	onSetIdentityId,
	onToggleCcBcc,
	onSetToRecipients,
	onSetToDraft,
	onSetCcRecipients,
	onSetCcDraft,
	onSetBccRecipients,
	onSetBccDraft,
	onToggleCollabDraft,
	onInsertTemplateInline,
	onRenderTemplate,
	onApplyMacro,
	onUploadFiles,
	onRemoveAttachment,
	onSaveDraft,
	onScheduleSend,
	onSubmit,
	onRequestDraftReview,
	onCompleteDraftReview
}: ReplyComposerProps) {
	const isNote = composerTab === 'note'
	const canSubmit =
		!busy &&
		!uploading &&
		composerText.trim().length > 0 &&
		(isNote || (Boolean(effectiveIdentityId) && hasToRecipients && !reviewBlocked))

	const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
		const firstInline = inlineSnippetMatches[0]
		if (
			!isNote &&
			(e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey)) &&
			firstInline
		) {
			e.preventDefault()
			void onInsertTemplateInline(firstInline)
			return
		}
		if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && canSubmit) {
			e.preventDefault()
			void onSubmit()
		}
	}

	return (
		<footer className="border-t border-border bg-background px-4 py-3">
			{!isNote && onRequestDraftReview && onCompleteDraftReview ? (
				<DraftReviewBanner
					draft={activeDraft}
					members={members}
					currentUserId={currentUserId}
					onRequestReview={onRequestDraftReview}
					onCompleteReview={onCompleteDraftReview}
				/>
			) : null}

			<div
				className={`overflow-hidden rounded-xl border shadow-(--shadow-1) transition-colors ${
					isNote ? 'border-(--warning)/40 bg-(--warning)/5' : 'border-border bg-card'
				}`}
			>
				{/* Mode & controls bar */}
				<div className="flex flex-wrap items-center gap-2 border-b border-border/60 bg-muted/20 px-3 py-2">
					<div className="inline-flex items-center gap-1 rounded-lg bg-muted/70 p-0.5">
						<Button
							size="sm"
							tone={!isNote && replyMode === 'reply' ? 'default' : 'ghost'}
							onClick={() => onReplyModeSwitch('reply')}
							className="h-7 px-2.5 text-xs"
						>
							{t('mail.composer.reply')}
						</Button>
						<Button
							size="sm"
							tone={!isNote && replyMode === 'reply_all' ? 'default' : 'ghost'}
							onClick={() => onReplyModeSwitch('reply_all')}
							className="h-7 px-2.5 text-xs"
						>
							{t('mail.reply.mode-reply-all')}
						</Button>
						<Button
							size="sm"
							tone={isNote ? 'default' : 'ghost'}
							onClick={() => onSetComposerTab('note')}
							className="h-7 px-2.5 text-xs"
						>
							{t('mail.composer.note')}
						</Button>
					</div>

					{!isNote ? (
						<>
							<Button
								size="sm"
								tone={showCcBcc ? 'default' : 'outline'}
								type="button"
								onClick={onToggleCcBcc}
								className="h-7 px-2.5 text-xs"
							>
								{t('mail.compose.show-cc-bcc')}
							</Button>
							<Button
								size="sm"
								tone={collabActive ? 'default' : 'outline'}
								type="button"
								aria-pressed={collabActive}
								onClick={onToggleCollabDraft}
								className="h-7 px-2.5 text-xs"
							>
								<Users className="size-3.5" aria-hidden />
								<span>{collabActive ? t('mail.collab.disable') : t('mail.collab.enable')}</span>
							</Button>
							{identities.length > 1 ? (
								<Select value={effectiveIdentityId} onValueChange={onSetIdentityId}>
									<SelectTrigger className="ml-auto h-7 w-52 text-xs" aria-label={t('mail.composer.from')}>
										<SelectValue placeholder={t('mail.composer.from')} />
									</SelectTrigger>
									<SelectContent>
										{identities.map((i) => (
											<SelectItem key={i.id} value={i.id}>
												{i.displayName ? `${i.displayName} <${i.address}>` : i.address}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							) : null}
						</>
					) : (
						<span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
							<Lock className="size-3.5 text-warning" aria-hidden />
							<span>{t('mail.composer.note-warning')}</span>
						</span>
					)}
				</div>

				{/* Editable recipient row */}
				{!isNote ? (
					<div className="flex items-start gap-2 border-b border-border/50 px-3 py-1.5">
						<label htmlFor="reply-to" className="pt-2 text-xs font-medium text-muted-foreground">
							{t('mail.compose.to')}
						</label>
						<RecipientInput
							id="reply-to"
							className="min-w-0 flex-1"
							recipients={toRecipients}
							draftText={toDraft}
							onDraftTextChange={onSetToDraft}
							onChange={onSetToRecipients}
							contacts={contacts}
							placeholder={t('mail.compose.to-placeholder')}
						/>
					</div>
				) : null}

				{!isNote && showCcBcc ? (
					<div className="grid gap-2 border-b border-border/50 px-3 py-2 sm:grid-cols-2">
						<div className="space-y-1">
							<label htmlFor="reply-cc" className="text-xs font-medium text-foreground">
								{t('mail.compose.cc')}
							</label>
							<RecipientInput
								id="reply-cc"
								recipients={ccRecipients}
								draftText={ccDraft}
								onDraftTextChange={onSetCcDraft}
								onChange={onSetCcRecipients}
								contacts={contacts}
								placeholder={t('mail.compose.to-placeholder')}
							/>
						</div>
						<div className="space-y-1">
							<label htmlFor="reply-bcc" className="text-xs font-medium text-foreground">
								{t('mail.compose.bcc')}
							</label>
							<RecipientInput
								id="reply-bcc"
								recipients={bccRecipients}
								draftText={bccDraft}
								onDraftTextChange={onSetBccDraft}
								onChange={onSetBccRecipients}
								contacts={contacts}
								placeholder={t('mail.compose.to-placeholder')}
							/>
						</div>
					</div>
				) : null}

				{!isNote && inlineSnippetMatches.length > 0 ? (
					<div
						role="listbox"
						aria-label={t('mail.templates.title')}
						className="mx-3 mt-2 max-h-36 overflow-y-auto rounded-md border border-border bg-popover p-1 shadow-sm"
					>
						{inlineSnippetMatches.map((tpl) => (
							<button
								key={tpl.id}
								type="button"
								role="option"
								aria-selected={false}
								onClick={() => void onInsertTemplateInline(tpl)}
								className="flex w-full items-center justify-between rounded-sm px-2 py-1 text-left text-xs text-popover-foreground hover:bg-accent"
							>
								<span className="font-medium">{tpl.name}</span>
								<code className="text-muted-foreground">{tpl.shortcut}</code>
							</button>
						))}
					</div>
				) : null}

				<div ref={composerWrapRef} className="px-3 py-2.5">
					{!isNote && collabActive ? (
						<Suspense fallback={<Skeleton className="h-24 w-full" />}>
							<LazyMailDraftCollabEditor
								draftId={activeDraft?.id ?? `draft-${conversation.id}`}
								workspaceId={conversation.workspaceId}
								value={composerText}
								onChange={onSetComposerText}
								onKeyDown={(e) => {
									const firstInline = inlineSnippetMatches[0]
									if ((e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) && firstInline) {
										e.preventDefault()
										void onInsertTemplateInline(firstInline)
									}
								}}
								placeholder={t('mail.composer.reply-placeholder')}
								ariaLabel={t('mail.composer.reply-placeholder')}
								userDisplayName={userDisplayName}
								currentUserId={currentUserId}
								isPreview={isPreview}
								api={api}
							/>
						</Suspense>
					) : (
						<Textarea
							value={composerText}
							onChange={(e) => onSetComposerText(e.target.value)}
							onKeyDown={handleEditorKeyDown}
							placeholder={
								isNote ? t('mail.composer.note-placeholder') : t('mail.composer.reply-placeholder')
							}
							className="min-h-24 w-full resize-y border-0 bg-transparent p-0 text-sm shadow-none focus-visible:ring-0"
						/>
					)}
				</div>

				{!isNote && attachments.length > 0 ? (
					<div className="flex flex-wrap items-center gap-1.5 border-t border-border/50 px-3 py-2">
						{attachments.map((att) => (
							<Badge key={att.id} tone="secondary" className="gap-1 text-xs">
								<span>{att.filename}</span>
								<button
									type="button"
									aria-label={t('mail.compose.remove-attachment', { name: att.filename })}
									onClick={() => onRemoveAttachment(att.id)}
								>
									<X className="size-3" aria-hidden />
								</button>
							</Badge>
						))}
					</div>
				) : null}

				{/* Bottom toolbar */}
				<div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 bg-muted/15 px-3 py-2">
					<div className="flex flex-wrap items-center gap-1.5">
						{!isNote ? (
							<>
								<input
									ref={fileInputRef}
									type="file"
									multiple
									aria-label={t('mail.compose.attach-file')}
									className="sr-only"
									onChange={(e) => void onUploadFiles(e.target.files)}
								/>
								<Button
									size="sm"
									tone="outline"
									type="button"
									disabled={uploading}
									onClick={() => fileInputRef.current?.click()}
								>
									<Paperclip className="size-3.5" aria-hidden />
									<span>{uploading ? t('mail.compose.uploading') : t('mail.compose.attach-file')}</span>
								</Button>
								{onRenderTemplate || onApplyMacro ? (
									<SnippetMacroBar
										templates={templates}
										macros={macros}
										customerName={conversation.customerEmail}
										snippetsOpenSignal={snippetsSignal}
										macrosOpenSignal={macrosSignal}
										onInsertSnippet={async (tplId, vars) => {
											if (!onRenderTemplate) return
											const rendered = await onRenderTemplate(tplId, vars)
											onSetComposerText(composerText ? `${composerText}\n${rendered}` : rendered)
										}}
										onApplyMacro={async (macroId) => {
											if (onApplyMacro) await onApplyMacro(macroId)
										}}
									/>
								) : null}
							</>
						) : null}
					</div>

					<div className="flex flex-wrap items-center gap-1.5">
						<span className="hidden text-[11px] text-muted-foreground sm:inline">
							{t('mail.composer.shortcut-hint')}
						</span>
						{!isNote ? (
							<Button
								size="sm"
								tone="outline"
								type="button"
								disabled={busy || !composerText.trim() || !effectiveIdentityId || !hasToRecipients}
								onClick={() => void onSaveDraft()}
							>
								{t('chat.message.save')}
							</Button>
						) : null}
						{!isNote && onScheduleSend ? (
							<SendLaterPopover
								disabled={
									busy || !composerText.trim() || !effectiveIdentityId || !hasToRecipients || reviewBlocked
								}
								onSchedule={onScheduleSend}
							/>
						) : null}
						<Button size="sm" disabled={!canSubmit} onClick={() => void onSubmit()}>
							<Send className="size-3.5" aria-hidden />
							{isNote ? t('mail.composer.save-note') : t('mail.composer.send')}
						</Button>
					</div>
				</div>
			</div>
		</footer>
	)
}

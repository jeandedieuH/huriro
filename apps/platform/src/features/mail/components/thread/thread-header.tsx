import type {
	MailConversationDto,
	MailConversationStatus,
	MailTagBody,
	MailTagDto,
	MailTimelineDto,
	UpdateConversationBody
} from '@huriro/contracts'
import { type MessageId, t } from '@huriro/i18n'
import { ExternalLink, Forward, Link2, Moon, PanelRight, Sparkles, X } from 'lucide-react'
import { type RefObject, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { AvailabilityWarningBanner } from '@/features/availability/components/availability-warning-banner'
import { MailConversationScopedAiMenu } from '../ai/conversation-scoped-ai'
import type { MailConversationScopedAiAction } from '../ai/scoped-mail-utils'
import { ConversationTagsBar } from '../conversation-tags-bar'
import { FollowUpPopover } from '../follow-up-schedule-popovers'

const STATUS_LABELS: Record<MailConversationStatus, MessageId> = {
	open: 'mail.conv.status.open',
	pending: 'mail.conv.status.pending',
	snoozed: 'mail.conv.status.snoozed',
	closed: 'mail.conv.status.closed',
	spam: 'mail.conv.status.spam'
}

export interface ThreadHeaderProps {
	readonly conversation: MailConversationDto
	readonly linkedTasks: MailTimelineDto['linkedTasks']
	readonly linkedDocs: MailTimelineDto['linkedDocs']
	readonly currentUserId: string
	readonly busy: boolean
	readonly scopedAiDisabled: boolean
	readonly assignWrapRef: RefObject<HTMLSpanElement | null>
	readonly tags: readonly MailTagDto[]
	readonly availableTags: readonly MailTagDto[]
	readonly tagsSignal: number
	readonly projects: readonly { id: string; name: string }[]
	readonly availableTasks: readonly {
		readonly id: string
		readonly identifier: string
		readonly title: string
	}[]
	readonly availableDocs: readonly { readonly id: string; readonly slug: string; readonly title: string }[]
	readonly contactSidebarOpen: boolean
	readonly onPatch: (body: UpdateConversationBody) => Promise<void>
	readonly onScopedAiAction: (action: MailConversationScopedAiAction) => void
	readonly onRouteRoundRobin?: (() => Promise<void>) | undefined
	readonly onOpenForward?: (() => void) | undefined
	readonly onToggleContactSidebar?: (() => void) | undefined
	readonly onToggleTag?: ((tagId: string) => Promise<void>) | undefined
	readonly onCreateTag?: ((body: MailTagBody) => Promise<MailTagDto>) | undefined
	readonly onConvertToTask: (projectId: string) => Promise<void>
	readonly onLinkTask?: ((taskId: string) => Promise<void>) | undefined
	readonly onLinkDoc?: ((pageId: string) => Promise<void>) | undefined
	readonly onUnlinkTask?: ((taskId: string) => Promise<void>) | undefined
	readonly onUnlinkDoc?: ((pageId: string) => Promise<void>) | undefined
	readonly onOpenTask?: ((taskId: string) => void) | undefined
	readonly onOpenDoc?: ((pageId: string, slug: string | null) => void) | undefined
}

/**
 * Clean 2-row conversation header:
 *   Row 1: Subject, status/SLA/follow-up badges, and primary triage actions.
 *   Row 2: Compact metadata strip with tags, linked tasks/docs, and one Link work popover.
 */
export function ThreadHeader({
	conversation,
	linkedTasks,
	linkedDocs,
	currentUserId,
	busy,
	scopedAiDisabled,
	assignWrapRef,
	tags,
	availableTags,
	tagsSignal,
	projects,
	availableTasks,
	availableDocs,
	contactSidebarOpen,
	onPatch,
	onScopedAiAction,
	onRouteRoundRobin,
	onOpenForward,
	onToggleContactSidebar,
	onToggleTag,
	onCreateTag,
	onConvertToTask,
	onLinkTask,
	onLinkDoc,
	onUnlinkTask,
	onUnlinkDoc,
	onOpenTask,
	onOpenDoc
}: ThreadHeaderProps) {
	const [linkPopoverOpen, setLinkPopoverOpen] = useState(false)
	const [projectId, setProjectId] = useState('')
	const [taskPick, setTaskPick] = useState('')
	const [docPick, setDocPick] = useState('')

	const hasLinkTools =
		projects.length > 0 ||
		(Boolean(onLinkTask) && availableTasks.length > 0) ||
		(Boolean(onLinkDoc) && availableDocs.length > 0)
	const showMetaStrip =
		(Boolean(onToggleTag) && Boolean(onCreateTag)) ||
		linkedTasks.length > 0 ||
		linkedDocs.length > 0 ||
		hasLinkTools

	return (
		<div className="border-b border-border bg-card/60">
			<header className="flex flex-wrap items-center gap-2 px-4 py-3">
				<div className="flex min-w-0 flex-1 items-center gap-2">
					<h2 className="min-w-0 truncate text-base font-semibold tracking-tight text-foreground">
						{conversation.subject}
					</h2>
					<Badge tone={conversation.status === 'open' ? 'success' : 'secondary'} className="shrink-0">
						{t(STATUS_LABELS[conversation.status])}
					</Badge>
					{conversation.slaBreachedAt ? (
						<Badge tone="danger" className="shrink-0">
							{t('mail.sla.breached')}
						</Badge>
					) : null}
					{conversation.followUpAt ? (
						<Badge tone="info" className="shrink-0">
							{t('mail.followup.active-badge', {
								date: new Date(conversation.followUpAt).toLocaleDateString()
							})}
						</Badge>
					) : null}
				</div>

				<div className="flex flex-wrap items-center gap-1.5">
					<FollowUpPopover
						followUpAt={conversation.followUpAt}
						followUpCondition={conversation.followUpCondition}
						disabled={busy}
						onSetFollowUp={(at, condition) => onPatch({ followUpAt: at, followUpCondition: condition })}
					/>
					<MailConversationScopedAiMenu disabled={scopedAiDisabled} onAction={onScopedAiAction} />
					<AvailabilityWarningBanner
						userId={conversation.assigneeId}
						onAssignDelegate={(delegateUserId) => void onPatch({ assigneeId: delegateUserId })}
					/>
					{conversation.assigneeId === currentUserId ? (
						<span ref={assignWrapRef} className="inline-flex">
							<Button
								size="sm"
								tone="outline"
								disabled={busy}
								onClick={() => void onPatch({ assigneeId: null })}
							>
								{t('mail.action.unassign')}
							</Button>
						</span>
					) : (
						<span ref={assignWrapRef} className="inline-flex">
							<Button
								size="sm"
								tone="outline"
								disabled={busy}
								onClick={() => void onPatch({ assigneeId: currentUserId })}
							>
								{t('mail.action.assign-to-me')}
							</Button>
						</span>
					)}
					{onRouteRoundRobin ? (
						<Button size="sm" tone="outline" disabled={busy} onClick={() => void onRouteRoundRobin()}>
							<Sparkles className="size-3.5" aria-hidden />
							{t('mail.route.action')}
						</Button>
					) : null}
					<Button
						size="sm"
						tone="outline"
						disabled={busy}
						onClick={() => void onPatch({ snoozedUntil: new Date(Date.now() + 86_400_000).toISOString() })}
					>
						<Moon className="size-3.5" aria-hidden />
						{t('mail.action.snooze-day')}
					</Button>
					{conversation.status === 'closed' ? (
						<Button size="sm" tone="outline" disabled={busy} onClick={() => void onPatch({ status: 'open' })}>
							{t('mail.action.reopen')}
						</Button>
					) : (
						<Button
							size="sm"
							tone="outline"
							disabled={busy}
							onClick={() => void onPatch({ status: 'closed' })}
						>
							{t('mail.action.close')}
						</Button>
					)}
					{onOpenForward ? (
						<Button size="sm" tone="outline" disabled={busy} onClick={onOpenForward}>
							<Forward className="size-3.5" aria-hidden />
							{t('mail.forward.action')}
						</Button>
					) : null}
					{onToggleContactSidebar ? (
						<Button
							size="sm"
							tone={contactSidebarOpen ? 'default' : 'outline'}
							aria-pressed={contactSidebarOpen}
							onClick={onToggleContactSidebar}
						>
							<PanelRight className="size-3.5" aria-hidden />
							{t('mail.contact.toggle')}
						</Button>
					) : null}
				</div>
			</header>

			{showMetaStrip ? (
				<div className="flex flex-wrap items-center gap-2 border-t border-border/60 bg-muted/25 px-4 py-1.5">
					{onToggleTag && onCreateTag ? (
						<ConversationTagsBar
							tags={tags}
							availableTags={availableTags}
							inboxId={conversation.inboxId}
							openSignal={tagsSignal}
							onToggleTag={onToggleTag}
							onCreateTag={onCreateTag}
						/>
					) : null}

					{onToggleTag && onCreateTag && (linkedTasks.length > 0 || linkedDocs.length > 0 || hasLinkTools) ? (
						<span aria-hidden className="h-4 w-px bg-border" />
					) : null}

					{linkedTasks.map((l) => {
						const label = l.identifier ?? l.taskId.slice(0, 8)
						return (
							<span
								key={l.taskId}
								className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2 py-0.5 text-xs font-medium text-foreground"
							>
								<button
									type="button"
									onClick={() => onOpenTask?.(l.taskId)}
									className="inline-flex items-center gap-1 hover:text-primary"
								>
									<ExternalLink className="size-3" aria-hidden />
									<span>
										{label}
										{l.title ? ` — ${l.title}` : ''}
									</span>
								</button>
								{onUnlinkTask ? (
									<button
										type="button"
										aria-label={t('mail.links.unlink', { name: label })}
										onClick={() => void onUnlinkTask(l.taskId)}
										className="ml-0.5 rounded-full p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
									>
										<X className="size-2.5" aria-hidden />
									</button>
								) : null}
							</span>
						)
					})}

					{linkedDocs.map((l) => {
						const label = l.title ?? l.slug ?? l.pageId.slice(0, 8)
						return (
							<span
								key={l.pageId}
								className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2 py-0.5 text-xs font-medium text-foreground"
							>
								<button
									type="button"
									onClick={() => onOpenDoc?.(l.pageId, l.slug)}
									className="inline-flex items-center gap-1 hover:text-primary"
								>
									<ExternalLink className="size-3" aria-hidden />
									<span>{label}</span>
								</button>
								{onUnlinkDoc ? (
									<button
										type="button"
										aria-label={t('mail.links.unlink', { name: label })}
										onClick={() => void onUnlinkDoc(l.pageId)}
										className="ml-0.5 rounded-full p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
									>
										<X className="size-2.5" aria-hidden />
									</button>
								) : null}
							</span>
						)
					})}

					{hasLinkTools ? (
						<Popover open={linkPopoverOpen} onOpenChange={setLinkPopoverOpen}>
							<PopoverTrigger asChild>
								<Button size="sm" tone="ghost" type="button" className="h-7 gap-1 px-2 text-xs">
									<Link2 className="size-3.5" aria-hidden />
									<span>{t('mail.links.manage')}</span>
								</Button>
							</PopoverTrigger>
							<PopoverContent className="w-72 space-y-3 p-3" align="start">
								{projects.length > 0 ? (
									<div className="space-y-1.5">
										<p className="text-xs font-semibold text-foreground">{t('mail.links.convert-section')}</p>
										<div className="flex items-center gap-1.5">
											<Select value={projectId} onValueChange={setProjectId}>
												<SelectTrigger className="h-8 flex-1 text-xs" aria-label={t('mail.action.link-task')}>
													<SelectValue placeholder={t('mail.action.link-task')} />
												</SelectTrigger>
												<SelectContent>
													{projects.map((p) => (
														<SelectItem key={p.id} value={p.id}>
															{p.name}
														</SelectItem>
													))}
												</SelectContent>
											</Select>
											<Button
												size="sm"
												tone="outline"
												disabled={busy || !projectId}
												onClick={() => {
													if (!projectId) return
													void onConvertToTask(projectId).then(() => setLinkPopoverOpen(false))
												}}
											>
												{t('mail.action.convert-to-task')}
											</Button>
										</div>
									</div>
								) : null}

								{(onLinkTask && availableTasks.length > 0) || (onLinkDoc && availableDocs.length > 0) ? (
									<div className="space-y-1.5 border-t border-border pt-2.5">
										<p className="text-xs font-semibold text-foreground">{t('mail.links.link-section')}</p>
										{onLinkTask && availableTasks.length > 0 ? (
											<Select
												value={taskPick}
												onValueChange={(value) => {
													setTaskPick('')
													if (value) {
														void onLinkTask(value).then(() => setLinkPopoverOpen(false))
													}
												}}
											>
												<SelectTrigger aria-label={t('mail.links.link-task')} className="h-8 w-full text-xs">
													<SelectValue placeholder={t('mail.links.pick-task')} />
												</SelectTrigger>
												<SelectContent>
													{availableTasks.map((iss) => (
														<SelectItem key={iss.id} value={iss.id}>
															{iss.identifier}: {iss.title}
														</SelectItem>
													))}
												</SelectContent>
											</Select>
										) : null}
										{onLinkDoc && availableDocs.length > 0 ? (
											<Select
												value={docPick}
												onValueChange={(value) => {
													setDocPick('')
													if (value) {
														void onLinkDoc(value).then(() => setLinkPopoverOpen(false))
													}
												}}
											>
												<SelectTrigger aria-label={t('mail.links.link-doc')} className="h-8 w-full text-xs">
													<SelectValue placeholder={t('mail.links.pick-doc')} />
												</SelectTrigger>
												<SelectContent>
													{availableDocs.map((doc) => (
														<SelectItem key={doc.id} value={doc.id}>
															{doc.title}
														</SelectItem>
													))}
												</SelectContent>
											</Select>
										) : null}
									</div>
								) : null}
							</PopoverContent>
						</Popover>
					) : null}
				</div>
			) : null}
		</div>
	)
}

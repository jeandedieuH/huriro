import type { ChatChannelDto, ChatMessageDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { useSyncEngine } from '@huriro/sync-client'
import {
	Bell,
	BellOff,
	ChevronDown,
	Columns2,
	FileText,
	FolderInput,
	Hash,
	Headphones,
	Lock,
	MessageSquare,
	Pin,
	Presentation,
	Users,
	Video
} from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { ErrorState } from '@/components/ui/error-state'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Skeleton } from '@/components/ui/skeleton'
import {
	sharedScopedAiUnavailableReason,
	useSharedScopedAiAvailability
} from '@/features/ai-assistant/scoped'
import { useMeetingsStore } from '@/features/meetings/store/meetings-store'
import type { WorkspaceMemberSummary } from '@/lib/sync-bootstrap'
import { cn } from '@/lib/utils'
import { useWorkspace } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'
import { useChatRealtime } from '../hooks/use-chat-realtime'
import { type ChatCanvasViewMode, useChatStore } from '../store/chat-store'
import { ChatScopedAiMenu } from './ai/chat-scoped-ai-menu'
import { ChatScopedAiSurface } from './ai/chat-scoped-ai-panel'
import {
	captureChatChannelScope,
	captureChatThreadScope,
	hasChatChannelScope
} from './ai/chat-scoped-ai-utils'
import { ChannelBookmarksBar } from './channel-bookmarks-bar'
import { ChannelMembersDialog } from './channel-members-dialog'
import type { AutocompleteMemberEntry } from './composer-autocomplete'
import { CreateChannelDialog } from './create-channel-dialog'
import { CreateDmDialog } from './create-dm-dialog'
import { DraftsScheduledView } from './drafts-scheduled-view'
import { ForwardMessageDialog } from './forward-message-dialog'
import { MessageComposer } from './message-composer'
import { MessageList } from './message-list'
import { PinsPanel } from './pins-panel'
import { PollDialog } from './poll-dialog'
import { SavedItemsView } from './saved-items-view'
import { ThreadPanel } from './thread-panel'
import { TypingIndicator } from './typing-indicator'
import { UserGroupsView } from './user-groups-view'

// Lazy-load ChannelCanvasPanel so TipTap/Yjs/Hocuspocus remain outside the initial entry bundle (§21.4).
const ChannelCanvasPanel = lazy(() =>
	import('./canvas/channel-canvas-panel').then((m) => ({ default: m.ChannelCanvasPanel }))
)
const ChannelBoardPanel = lazy(() =>
	import('./canvas/channel-board-panel').then((m) => ({ default: m.ChannelBoardPanel }))
)

function formatChannelLabel(channel: ChatChannelDto, currentUserId: string): string {
	if (channel.kind === 'dm') {
		const others = (channel.members ?? []).filter((m) => m.principalId !== currentUserId)
		return (
			others.map((m) => m.displayName ?? m.email ?? m.principalId.slice(0, 8)).join(', ') || 'Direct message'
		)
	}
	return channel.name ?? 'channel'
}

export function ChatWorkspace({
	requestedChannelId,
	highlightedMessageId,
	requestedCanvasMode
}: {
	readonly requestedChannelId?: string | undefined
	readonly highlightedMessageId?: string | undefined
	readonly requestedCanvasMode?: ChatCanvasViewMode | undefined
}) {
	const { api, currentUserId, isPreview } = useWorkspace()
	const setActiveCall = useMeetingsStore((s) => s.setActiveCall)
	const meetingsQuota = useMeetingsStore((s) => s.quota)
	const loadMeetingsQuota = useMeetingsStore((s) => s.loadQuota)
	const engine = useSyncEngine()
	const pushToast = useUiStore((s) => s.pushToast)
	const activeProjectId = useUiStore((s) => s.activeProjectId)

	const channels = useChatStore((s) => s.channels)
	const activeChannelId = useChatStore((s) => s.activeChannelId)
	const pinsPanelOpen = useChatStore((s) => s.pinsPanelOpen)
	const setPinsPanelOpen = useChatStore((s) => s.setPinsPanelOpen)
	const pinsByChannel = useChatStore((s) => s.pinsByChannel)
	const pinMessage = useChatStore((s) => s.pinMessage)
	const unpinMessage = useChatStore((s) => s.unpinMessage)
	const activeThreadParentId = useChatStore((s) => s.activeThreadParentId)
	const activeView = useChatStore((s) => s.activeView)
	const messagesByChannel = useChatStore((s) => s.messagesByChannel)
	const threadsByParent = useChatStore((s) => s.threadsByParent)
	const subscribedThreads = useChatStore((s) => s.subscribedThreads)
	const loading = useChatStore((s) => s.loading)
	const loadingMessages = useChatStore((s) => s.loadingMessages)
	const error = useChatStore((s) => s.error)

	const drafts = useChatStore((s) => s.drafts)
	const scheduledMessages = useChatStore((s) => s.scheduledMessages)
	const savedItems = useChatStore((s) => s.savedItems)
	const sidebarSections = useChatStore((s) => s.sidebarSections)
	const bookmarksByChannel = useChatStore((s) => s.bookmarksByChannel)
	const userGroups = useChatStore((s) => s.userGroups)
	const workspaceEmojis = useChatStore((s) => s.workspaceEmojis)
	const pollsByChannel = useChatStore((s) => s.pollsByChannel)
	const activeHuddleByChannel = useChatStore((s) => s.activeHuddleByChannel)
	const quotingMessage = useChatStore((s) => s.quotingMessage)
	const forwardingMessage = useChatStore((s) => s.forwardingMessage)
	const pollDialogOpen = useChatStore((s) => s.pollDialogOpen)
	const canvasMode = useChatStore((s) => s.canvasMode)
	const canvasByChannel = useChatStore((s) => s.canvasByChannel)

	// ADR-0037: live chat metadata — channel list/pins/bookmarks refresh on hints.
	useChatRealtime(api)

	const [jumpedMessageId, setJumpedMessageId] = useState<string | null>(null)
	const scopedAiAvailability = useSharedScopedAiAvailability(api)
	const scopedAiUnavailable = sharedScopedAiUnavailableReason(scopedAiAvailability)
	const [workspaceMembers, setWorkspaceMembers] = useState<WorkspaceMemberSummary[]>([])
	const [huddleActionPending, setHuddleActionPending] = useState(false)
	const [huddleMenuOpen, setHuddleMenuOpen] = useState(false)
	const huddleActionPendingRef = useRef(false)
	const jumpTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
	const appliedRequestedViewRef = useRef<ChatCanvasViewMode | undefined>(undefined)

	useEffect(() => {
		return () => {
			if (jumpTimerRef.current) clearTimeout(jumpTimerRef.current)
		}
	}, [])

	const handleJumpToMessage = useCallback((messageId: string) => {
		setJumpedMessageId(messageId)
		if (jumpTimerRef.current) clearTimeout(jumpTimerRef.current)
		jumpTimerRef.current = setTimeout(() => {
			setJumpedMessageId(null)
		}, 2500)
	}, [])

	const loadChannels = useChatStore((s) => s.loadChannels)
	const loadChatV2Metadata = useChatStore((s) => s.loadChatV2Metadata)
	const selectChannel = useChatStore((s) => s.selectChannel)
	const loadSubscribedThreads = useChatStore((s) => s.loadSubscribedThreads)
	const sendMessage = useChatStore((s) => s.sendMessage)
	const editMessage = useChatStore((s) => s.editMessage)
	const deleteMessage = useChatStore((s) => s.deleteMessage)
	const toggleReaction = useChatStore((s) => s.toggleReaction)
	const openThread = useChatStore((s) => s.openThread)
	const closeThread = useChatStore((s) => s.closeThread)
	const toggleMute = useChatStore((s) => s.toggleMute)
	const refreshChannelDetail = useChatStore((s) => s.refreshChannelDetail)
	const setMembersDialogOpen = useChatStore((s) => s.setMembersDialogOpen)
	const saveDraft = useChatStore((s) => s.saveDraft)
	const discardDraft = useChatStore((s) => s.discardDraft)
	const scheduleMessage = useChatStore((s) => s.scheduleMessage)
	const cancelScheduledMessage = useChatStore((s) => s.cancelScheduledMessage)
	const saveItem = useChatStore((s) => s.saveItem)
	const updateSavedItem = useChatStore((s) => s.updateSavedItem)
	const removeSavedItem = useChatStore((s) => s.removeSavedItem)
	const addChannelToSection = useChatStore((s) => s.addChannelToSection)
	const removeChannelFromSection = useChatStore((s) => s.removeChannelFromSection)
	const loadBookmarks = useChatStore((s) => s.loadBookmarks)
	const addBookmark = useChatStore((s) => s.addBookmark)
	const removeBookmark = useChatStore((s) => s.removeBookmark)
	const createUserGroup = useChatStore((s) => s.createUserGroup)
	const setUserGroupMembers = useChatStore((s) => s.setUserGroupMembers)
	const createWorkspaceEmoji = useChatStore((s) => s.createWorkspaceEmoji)
	const deleteWorkspaceEmoji = useChatStore((s) => s.deleteWorkspaceEmoji)
	const loadPolls = useChatStore((s) => s.loadPolls)
	const createPoll = useChatStore((s) => s.createPoll)
	const votePoll = useChatStore((s) => s.votePoll)
	const closePoll = useChatStore((s) => s.closePoll)
	const forwardMessage = useChatStore((s) => s.forwardMessage)
	const loadActiveHuddle = useChatStore((s) => s.loadActiveHuddle)
	const startHuddle = useChatStore((s) => s.startHuddle)
	const endHuddle = useChatStore((s) => s.endHuddle)
	const markUnreadFromMessage = useChatStore((s) => s.markUnreadFromMessage)
	const setQuotingMessage = useChatStore((s) => s.setQuotingMessage)
	const setForwardingMessage = useChatStore((s) => s.setForwardingMessage)
	const setPollDialogOpen = useChatStore((s) => s.setPollDialogOpen)
	const setCanvasMode = useChatStore((s) => s.setCanvasMode)
	const appendMessageToCanvas = useChatStore((s) => s.appendMessageToCanvas)

	useEffect(() => {
		if (requestedCanvasMode && requestedCanvasMode !== appliedRequestedViewRef.current) {
			appliedRequestedViewRef.current = requestedCanvasMode
			setCanvasMode(api, requestedCanvasMode)
		}
	}, [api, requestedCanvasMode, setCanvasMode])

	useEffect(() => {
		// Calling quota is workspace-scoped, so load it once per API bridge rather than per channel.
		void loadMeetingsQuota(api)
	}, [api, loadMeetingsQuota])

	useEffect(() => {
		if (channels.length === 0) {
			void loadChannels(api)
		}
		void loadChatV2Metadata(api)
		void api
			.listMembers()
			.then(setWorkspaceMembers)
			.catch(() => {})
	}, [api, channels.length, loadChannels, loadChatV2Metadata])

	useEffect(() => {
		if (requestedChannelId && requestedChannelId !== activeChannelId) {
			void selectChannel(api, requestedChannelId)
		}
	}, [activeChannelId, api, requestedChannelId, selectChannel])

	useEffect(() => {
		if (activeView === 'threads') {
			void loadSubscribedThreads(api)
		}
	}, [activeView, api, loadSubscribedThreads])

	useEffect(() => {
		if (!activeChannelId) return
		void Promise.all([
			loadBookmarks(api, activeChannelId),
			loadPolls(api, activeChannelId),
			loadActiveHuddle(api, activeChannelId)
		]).catch(() => {})
	}, [activeChannelId, api, loadActiveHuddle, loadBookmarks, loadPolls])

	// Global channel switching (Alt+ArrowUp/Down) and Escape to close panels.
	useEffect(() => {
		function onKeyDown(ev: KeyboardEvent) {
			if (ev.altKey && (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') && channels.length > 1) {
				ev.preventDefault()
				const idx = channels.findIndex((c) => c.id === activeChannelId)
				const delta = ev.key === 'ArrowUp' ? -1 : 1
				const nextIdx = idx < 0 ? 0 : (idx + delta + channels.length) % channels.length
				const nextChannel = channels[nextIdx]
				if (nextChannel) void selectChannel(api, nextChannel.id)
				return
			}
			if (ev.key === 'Escape') {
				const target = ev.target instanceof HTMLElement ? ev.target : null
				if (
					target &&
					(target.closest('.ProseMirror') ||
						target.isContentEditable ||
						target.tagName === 'INPUT' ||
						target.tagName === 'TEXTAREA' ||
						target.tagName === 'SELECT')
				) {
					return
				}
				if (activeThreadParentId) {
					closeThread()
				} else if (pinsPanelOpen) {
					setPinsPanelOpen(false)
				} else if (canvasMode !== 'messages') {
					setCanvasMode(api, 'messages')
				}
			}
		}
		window.addEventListener('keydown', onKeyDown)
		return () => window.removeEventListener('keydown', onKeyDown)
	}, [
		activeChannelId,
		activeThreadParentId,
		api,
		canvasMode,
		channels,
		closeThread,
		pinsPanelOpen,
		selectChannel,
		setCanvasMode,
		setPinsPanelOpen
	])

	const activeChannel = useMemo(
		() => channels.find((c) => c.id === activeChannelId) ?? null,
		[activeChannelId, channels]
	)

	const memberNamesById = useMemo(() => {
		const map = new Map<string, string>()
		for (const m of workspaceMembers) {
			if (m.displayName) map.set(m.userId, m.displayName)
		}
		for (const c of channels) {
			for (const m of c.members ?? []) {
				if (m.displayName) map.set(m.principalId, m.displayName)
			}
		}
		return map
	}, [channels, workspaceMembers])

	const membersById = useMemo(() => new Map(workspaceMembers.map((m) => [m.userId, m])), [workspaceMembers])

	const autocompleteMembers = useMemo<AutocompleteMemberEntry[]>(() => {
		const byId = new Map<string, AutocompleteMemberEntry>()
		for (const m of workspaceMembers) {
			byId.set(m.userId, {
				principalId: m.userId,
				displayName: m.displayName,
				email: m.email
			})
		}
		for (const m of activeChannel?.members ?? []) {
			if (!byId.has(m.principalId)) {
				byId.set(m.principalId, {
					principalId: m.principalId,
					displayName: m.displayName,
					email: m.email
				})
			}
		}
		return [...byId.values()]
	}, [activeChannel?.members, workspaceMembers])

	const activeThread = activeThreadParentId ? threadsByParent[activeThreadParentId] : undefined

	// Task creation target: the scoped active project, or the only available
	// one. With several candidates there is no silent fallback — the user picks.
	const taskProjects = useMemo(
		() => engine.collections.projects.toArray.filter((proj) => proj.archivedAt === null),
		[engine]
	)
	const [pendingTaskDraft, setPendingTaskDraft] = useState<{
		title: string
		description: string
		queue?: readonly { title: string; description: string }[]
	} | null>(null)

	const createTaskInProject = useCallback(
		async (projectId: string, titleText: string, descriptionText: string) => {
			const created = await engine.createTask({
				projectId,
				title: titleText.trim().slice(0, 140) || 'Follow-up task',
				descriptionText,
				sourceKind: 'chat'
			})
			pushToast({
				title: t('chat.message.task-created', { key: created.identifier }),
				tone: 'success'
			})
			return created
		},
		[engine, pushToast]
	)

	const createTaskDraftsInProject = useCallback(
		async (projectId: string, drafts: readonly { title: string; description: string }[]) => {
			for (const draft of drafts) {
				await createTaskInProject(projectId, draft.title, draft.description)
			}
		},
		[createTaskInProject]
	)

	const createScopedAiTasks = useCallback(
		async (projectId: string, items: readonly string[]) => {
			const drafts = items
				.map((text) => ({ title: text, description: text }))
				.filter((draft) => draft.title.trim())
			const outcomes: boolean[] = []
			for (const draft of drafts) {
				try {
					await createTaskInProject(projectId, draft.title, draft.description)
					outcomes.push(true)
				} catch {
					outcomes.push(false)
				}
			}
			// Scoped extraction must fail silently with respect to chat: neither a
			// confirmation nor an error is ever posted back into the channel.
			if (outcomes.some((outcome) => !outcome)) {
				pushToast({ title: t('ai.scoped.chat.tasks-error'), tone: 'danger' })
			}
			return outcomes
		},
		[createTaskInProject, pushToast]
	)

	const createTaskFromText = useCallback(
		async (titleText: string, descriptionText: string, explicitProjectId?: string) => {
			const activeId = useUiStore.getState().activeProjectId
			const projectId =
				explicitProjectId ??
				(activeId && taskProjects.some((proj) => proj.id === activeId) ? activeId : null) ??
				(taskProjects.length === 1 ? (taskProjects[0]?.id ?? null) : null)
			if (!projectId) {
				if (taskProjects.length > 1) {
					setPendingTaskDraft({ title: titleText, description: descriptionText })
					return null
				}
				pushToast({ title: t('chat.message.create-task'), tone: 'warning' })
				return null
			}
			return createTaskInProject(projectId, titleText, descriptionText)
		},
		[createTaskInProject, pushToast, taskProjects]
	)

	const handleCreateTaskFromMessage = useCallback(
		async (msg: ChatMessageDto) => {
			const created = await createTaskFromText(msg.bodyText, msg.bodyText)
			if (!created || !activeChannel) return
			await sendMessage(api, activeChannel.id, {
				bodyText: `${t('chat.message.task-created', { key: created.identifier })}: ${created.title}`,
				threadParentId: msg.id
			})
		},
		[activeChannel, api, createTaskFromText, sendMessage]
	)

	const handleCopyPermalink = useCallback(
		async (msg: ChatMessageDto) => {
			const url = `${window.location.origin}/chat?channel=${encodeURIComponent(msg.channelId)}&message=${encodeURIComponent(msg.id)}`
			try {
				await navigator.clipboard?.writeText(url)
			} catch {
				// Ignore clipboard permission restrictions in headless/test environments.
			}
			pushToast({ title: t('chat.message.copy-link'), tone: 'success' })
		},
		[pushToast]
	)

	const handleSaveMessage = useCallback(
		async (msg: ChatMessageDto) => {
			await saveItem(api, { messageId: msg.id })
			pushToast({ title: t('chat.saved.title'), tone: 'success' })
		},
		[api, pushToast, saveItem]
	)

	// Stable message-list handlers: MessageItem is memoized, so every callback
	// passed down must keep its identity across re-renders (typing indicators,
	// presence ticks, incoming messages) or the memoization is defeated.
	const handleReplyInThread = useCallback(
		(parentId: string) => void openThread(api, parentId),
		[api, openThread]
	)
	const handleEditMessage = useCallback(
		async (messageId: string, bodyText: string, version: number) => {
			await editMessage(api, messageId, { bodyText, version })
		},
		[api, editMessage]
	)
	const handleDeleteMessage = useCallback(
		(messageId: string) => deleteMessage(api, messageId),
		[api, deleteMessage]
	)
	const handleToggleReaction = useCallback(
		(messageId: string, emoji: string, reacted: boolean) => toggleReaction(api, messageId, emoji, reacted),
		[api, toggleReaction]
	)
	const handlePinMessage = useCallback(
		(messageId: string) =>
			activeChannelId ? pinMessage(api, activeChannelId, messageId) : Promise.resolve(),
		[api, activeChannelId, pinMessage]
	)
	const handleUnpinMessage = useCallback(
		(messageId: string) =>
			activeChannelId ? unpinMessage(api, activeChannelId, messageId) : Promise.resolve(),
		[api, activeChannelId, unpinMessage]
	)
	const handleMarkUnreadFromHere = useCallback(
		(seq: number) => {
			if (activeChannelId) markUnreadFromMessage(activeChannelId, seq)
		},
		[activeChannelId, markUnreadFromMessage]
	)
	const handleVotePoll = useCallback(
		(pollId: string, optionIds: readonly string[]) =>
			activeChannelId ? votePoll(api, activeChannelId, pollId, optionIds) : Promise.resolve(),
		[api, activeChannelId, votePoll]
	)
	const handleClosePoll = useCallback(
		(pollId: string) => (activeChannelId ? closePoll(api, activeChannelId, pollId) : Promise.resolve()),
		[api, activeChannelId, closePoll]
	)
	const handleClickChannel = useCallback(
		(channelName: string) => {
			const target = channels.find((c) => c.name === channelName)
			if (target) void selectChannel(api, target.id)
		},
		[channels, api, selectChannel]
	)
	// The huddle handlers close over a wide swath of huddle/meeting state and are
	// re-created every render; routing through a ref keeps the message-list props
	// stable without rewriting them as dependency-acrobatic useCallbacks.
	const huddleActionRef = useRef<(tier: 'voice' | 'video', requestedId?: string) => Promise<void>>(
		async () => {}
	)
	const endHuddleRef = useRef<(huddleId: string) => Promise<void>>(async () => {})
	const handleJoinHuddle = useCallback((huddleId: string) => huddleActionRef.current('voice', huddleId), [])
	const handleEndHuddleStable = useCallback((huddleId: string) => endHuddleRef.current(huddleId), [])

	// Memoized and hoist-above-the-early-return: this map is passed to every
	// memoized MessageItem, so rebuilding it per render would re-render the
	// whole list on every keystroke-sized store update.
	const activeChannelPolls = activeChannelId ? pollsByChannel[activeChannelId] : undefined
	const pollsById = useMemo(
		() => new Map((activeChannelPolls ?? []).map((p) => [p.id, p] as const)),
		[activeChannelPolls]
	)

	const handleAddToCanvas = useCallback(
		async (msg: ChatMessageDto) => {
			if (!activeChannel) return
			const author = msg.authorDisplayName ?? memberNamesById.get(msg.authorId) ?? msg.authorId.slice(0, 8)
			const timestamp = new Date(msg.createdAt).toLocaleString()
			const lines = (msg.bodyText || '').split(/\r?\n/)
			const quoteMarkdown = [
				`> **${author}** — ${timestamp}`,
				...lines.map((line) => (line.length > 0 ? `> ${line}` : '>'))
			].join('\n')
			try {
				await appendMessageToCanvas(api, activeChannel.id, quoteMarkdown)
				pushToast({ title: t('chat.canvas.added-toast'), tone: 'success' })
			} catch (err) {
				pushToast({
					title: t('chat.canvas.error-load'),
					description: err instanceof Error ? err.message : undefined,
					tone: 'danger'
				})
			}
		},
		[activeChannel, api, appendMessageToCanvas, memberNamesById, pushToast]
	)

	if (loading && channels.length === 0) {
		return (
			<div className="space-y-3 p-6">
				<Skeleton className="h-8 w-64" />
				<Skeleton className="h-64 w-full" />
			</div>
		)
	}

	if (error && channels.length === 0) {
		return (
			<ErrorState
				className="m-6"
				title={t('nav.chat')}
				message={error}
				action={
					<Button size="sm" tone="outline" type="button" onClick={() => void loadChannels(api)}>
						{t('error.retry')}
					</Button>
				}
			/>
		)
	}

	if (activeView === 'threads') {
		return (
			<div className="flex h-full">
				<div className="flex-1 space-y-3 overflow-y-auto p-6">
					<h1 className="text-lg font-semibold">{t('chat.sidebar.threads')}</h1>
					{subscribedThreads.length === 0 ? (
						<EmptyState title={t('chat.thread.empty')} />
					) : (
						subscribedThreads.map((th) => (
							<button
								key={th.parentMessage.id}
								type="button"
								onClick={() => {
									void selectChannel(api, th.channelId).then(() => openThread(api, th.parentMessage.id))
								}}
								className={cn(
									'block w-full rounded-lg border bg-card p-3 text-left hover:bg-accent/30',
									th.unreadReplyCount > 0 ? 'border-primary/40' : 'border-border'
								)}
							>
								<div className="flex items-center justify-between text-xs text-muted-foreground">
									<span>#{th.channelName ?? 'dm'}</span>
									<span className="flex items-center gap-2">
										{th.unreadReplyCount > 0 ? (
											<Badge tone="info" className="px-1.5 py-0 text-[10px]">
												{t('chat.thread.new-replies', { count: th.unreadReplyCount })}
											</Badge>
										) : null}
										<span>{t('chat.message.replies-count', { count: th.parentMessage.replyCount })}</span>
									</span>
								</div>
								<p
									className={cn(
										'mt-1 text-sm text-foreground',
										th.unreadReplyCount > 0 ? 'font-semibold' : 'font-medium'
									)}
								>
									{th.parentMessage.bodyText}
								</p>
							</button>
						))
					)}
				</div>
				<Dialog
					open={pendingTaskDraft !== null}
					onOpenChange={(open) => {
						if (!open) setPendingTaskDraft(null)
					}}
				>
					<DialogContent className="max-w-sm">
						<DialogTitle>{t('chat.message.pick-project.title')}</DialogTitle>
						<div className="flex flex-col gap-1">
							{taskProjects.map((proj) => (
								<Button
									key={proj.id}
									type="button"
									tone="ghost"
									className="justify-start"
									onClick={() => {
										const draft = pendingTaskDraft
										setPendingTaskDraft(null)
										if (draft)
											void createTaskDraftsInProject(proj.id, [
												{ title: draft.title, description: draft.description },
												...(draft.queue ?? [])
											]).catch(() =>
												pushToast({ title: t('chat.message.task-create-error'), tone: 'danger' })
											)
									}}
								>
									{proj.name}
								</Button>
							))}
						</div>
					</DialogContent>
				</Dialog>

				<CreateChannelDialog api={api} />
				<CreateDmDialog api={api} currentUserId={currentUserId} />
			</div>
		)
	}

	if (activeView === 'unreads') {
		const unreadChannels = channels.filter((c) => c.unreadCount > 0 || c.hasUnread)
		return (
			<div className="flex-1 space-y-3 overflow-y-auto p-6">
				<h1 className="text-lg font-semibold">{t('chat.sidebar.unreads')}</h1>
				{unreadChannels.length === 0 ? (
					<EmptyState title={t('chat.empty.select-channel')} />
				) : (
					unreadChannels.map((ch) => (
						<button
							key={ch.id}
							type="button"
							onClick={() => void selectChannel(api, ch.id)}
							className="flex w-full items-center justify-between rounded-lg border border-border bg-card p-3 text-left hover:bg-accent/30"
						>
							<span className="text-sm font-medium">{formatChannelLabel(ch, currentUserId)}</span>
							<Badge tone="default">{ch.unreadCount}</Badge>
						</button>
					))
				)}
				<CreateChannelDialog api={api} />
				<CreateDmDialog api={api} currentUserId={currentUserId} />
			</div>
		)
	}

	if (activeView === 'later') {
		return (
			<>
				<SavedItemsView
					items={savedItems}
					channels={channels}
					onSaveItem={async (body) => {
						await saveItem(api, body)
					}}
					onUpdateItem={(id, body) => updateSavedItem(api, id, body)}
					onRemoveItem={(id) => removeSavedItem(api, id)}
					onJumpToMessage={async (channelId, messageId) => {
						await selectChannel(api, channelId)
						handleJumpToMessage(messageId)
					}}
				/>
				<CreateChannelDialog api={api} />
				<CreateDmDialog api={api} currentUserId={currentUserId} />
			</>
		)
	}

	if (activeView === 'drafts') {
		return (
			<>
				<DraftsScheduledView
					drafts={drafts}
					scheduledMessages={scheduledMessages}
					channels={channels}
					currentUserId={currentUserId}
					onResumeDraft={async (channelId, threadParentId) => {
						await selectChannel(api, channelId)
						if (threadParentId) {
							await openThread(api, threadParentId)
						}
					}}
					onDiscardDraft={(draftId) => discardDraft(api, draftId)}
					onCancelScheduled={(id, version) => cancelScheduledMessage(api, id, version)}
				/>
				<CreateChannelDialog api={api} />
				<CreateDmDialog api={api} currentUserId={currentUserId} />
			</>
		)
	}

	if (activeView === 'groups') {
		return (
			<>
				<UserGroupsView
					userGroups={userGroups}
					workspaceEmojis={workspaceEmojis}
					members={workspaceMembers}
					onCreateGroup={async (body) => {
						await createUserGroup(api, body)
					}}
					onSetGroupMembers={(groupId, memberIds) => setUserGroupMembers(api, groupId, memberIds)}
					onCreateEmoji={async (shortcode, file) => {
						const uploaded = await api.uploadFile(file)
						await createWorkspaceEmoji(api, { shortcode, fileId: uploaded.id })
					}}
					onDeleteEmoji={(id) => deleteWorkspaceEmoji(api, id)}
				/>
				<CreateChannelDialog api={api} />
				<CreateDmDialog api={api} currentUserId={currentUserId} />
			</>
		)
	}

	if (!activeChannel) {
		return (
			<div className="flex h-full items-center justify-center p-6">
				<EmptyState title={t('chat.empty.select-channel')} hint={t('chat.empty.hint')} />
				<CreateChannelDialog api={api} />
				<CreateDmDialog api={api} currentUserId={currentUserId} />
			</div>
		)
	}

	const label = formatChannelLabel(activeChannel, currentUserId)
	const messages = messagesByChannel[activeChannel.id] ?? []
	const channelBookmarks = bookmarksByChannel[activeChannel.id] ?? []
	const channelPins = pinsByChannel[activeChannel.id] ?? []
	const pinnedMessageIds = new Set(channelPins.map((p) => p.messageId))
	const savedMessageIds = new Set(savedItems.flatMap((item) => (item.messageId ? [item.messageId] : [])))
	const activeHuddle = activeHuddleByChannel[activeChannel.id] ?? null
	const huddleActive = activeHuddle?.status === 'active'

	async function handleHuddleAction(tier: 'voice' | 'video' = 'voice', requestedId?: string) {
		if (!activeChannel || huddleActionPendingRef.current) return
		huddleActionPendingRef.current = true
		setHuddleActionPending(true)
		const joiningExisting = requestedId !== undefined || huddleActive
		try {
			const existingSession = huddleActive ? activeHuddle : null
			const targetId = requestedId ?? existingSession?.id
			const currentCall = useMeetingsStore.getState().activeCall
			if (currentCall) {
				if (targetId && currentCall.join.meetingId === targetId) {
					setActiveCall({ ...currentCall, minimized: false })
				} else {
					pushToast({ title: t('chat.huddle.active-other'), tone: 'warning' })
				}
				return
			}

			// A message-card huddle id is authoritative even when channel metadata is stale.
			const session = targetId
				? existingSession?.id === targetId
					? existingSession
					: null
				: await startHuddle(api, activeChannel.id, tier)
			const id = targetId ?? session?.id
			if (!id) return
			const { huddleId, roomName: _roomName, ...media } = await api.joinChatHuddle(id)
			const latestCall = useMeetingsStore.getState().activeCall
			if (latestCall) {
				if (latestCall.join.meetingId === huddleId) {
					setActiveCall({ ...latestCall, minimized: false })
				} else {
					void api.leaveMeeting(huddleId).catch(() => {})
					pushToast({ title: t('chat.huddle.active-other'), tone: 'warning' })
				}
				return
			}
			setActiveCall({
				join: {
					...media,
					meetingId: huddleId,
					expiresAt: new Date(Date.now() + media.expiresIn * 1000).toISOString()
				},
				title: activeChannel.name
					? t('chat.huddle.title', { channel: `#${activeChannel.name}` })
					: t('chat.huddle.dm-title'),
				channelId: activeChannel.id,
				isHost: session?.id === huddleId && session.hostUserId === currentUserId,
				isPreview,
				minimized: media.tier === 'voice'
			})
		} catch (err) {
			await loadActiveHuddle(api, activeChannel.id)
			const status = (err as { status?: number }).status
			pushToast({
				title: joiningExisting ? t('chat.huddle.join-failed') : t('chat.huddle.start-failed'),
				description:
					status === 503
						? t('chat.huddle.error-stream')
						: status === 402
							? t('chat.huddle.error-billing')
							: t('chat.huddle.error-generic'),
				tone: 'danger'
			})
		} finally {
			huddleActionPendingRef.current = false
			setHuddleActionPending(false)
		}
	}

	async function handleEndHuddle(huddleId: string) {
		if (!activeChannel) return
		try {
			await endHuddle(api, activeChannel.id, huddleId)
			if (useMeetingsStore.getState().activeCall?.join.meetingId === huddleId) setActiveCall(null)
		} catch {
			pushToast({ title: t('chat.huddle.end-failed'), tone: 'danger' })
		}
	}

	huddleActionRef.current = handleHuddleAction
	endHuddleRef.current = handleEndHuddle

	const channelDraftText =
		drafts.find((d) => d.channelId === activeChannel.id && !d.threadParentId)?.bodyText ?? ''
	const threadDraftText = activeThread
		? (drafts.find((d) => d.channelId === activeChannel.id && d.threadParentId === activeThread.parent.id)
				?.bodyText ?? '')
		: ''
	const currentNotifyLevel = activeChannel.notifyLevel ?? 'default'

	async function handleChannelSend(bodyText: string, attachmentFileIds: string[]) {
		if (!activeChannel) return
		const trimmed = bodyText.trim()
		if (trimmed === '/canvas') {
			setCanvasMode(api, 'split')
			return
		}
		if (trimmed === '/canvas full') {
			setCanvasMode(api, 'canvas')
			return
		}
		if (trimmed === '/canvas close') {
			setCanvasMode(api, 'messages')
			return
		}
		if (trimmed.startsWith('/canvas ')) {
			const noteText = trimmed.slice('/canvas '.length).trim()
			if (noteText) {
				try {
					await appendMessageToCanvas(api, activeChannel.id, noteText)
					if (canvasMode === 'messages') {
						setCanvasMode(api, 'split')
					}
					pushToast({ title: t('chat.canvas.added-toast'), tone: 'success' })
				} catch (err) {
					pushToast({
						title: t('chat.canvas.error-load'),
						description: err instanceof Error ? err.message : undefined,
						tone: 'danger'
					})
				}
			}
			return
		}
		if (trimmed === '/poll') {
			setPollDialogOpen(true)
			return
		}
		if (trimmed.startsWith('/remind ')) {
			const noteText = trimmed.slice('/remind '.length).trim()
			if (noteText) {
				await saveItem(api, { customText: noteText })
				pushToast({ title: t('chat.saved.title'), tone: 'success' })
			}
			return
		}
		if (trimmed.startsWith('/topic ')) {
			const topicText = trimmed.slice('/topic '.length).trim()
			if (topicText) {
				await api.updateChannel(activeChannel.id, {
					topic: topicText,
					version: activeChannel.version
				})
				await refreshChannelDetail(api, activeChannel.id)
			}
			return
		}
		if (trimmed.startsWith('/task ')) {
			const titleText = trimmed.slice('/task '.length).trim()
			if (titleText) {
				await createTaskFromText(titleText, titleText)
			}
			return
		}
		if (trimmed === '/mute') {
			await toggleMute(api, activeChannel.id, !activeChannel.muted)
			return
		}

		await sendMessage(api, activeChannel.id, {
			bodyText,
			...(attachmentFileIds.length > 0 ? { attachmentFileIds } : {}),
			...(quotingMessage ? { replyToMessageId: quotingMessage.id } : {})
		})
		if (quotingMessage) setQuotingMessage(null)
	}

	const hasActiveCanvas =
		Boolean(activeChannel.canvasPageId) || canvasByChannel[activeChannel.id]?.status === 'ready'

	return (
		<div className="flex h-full min-h-0 flex-col">
			<header className="flex items-center justify-between gap-2 border-b border-border bg-card px-4 py-2.5">
				<div className="flex min-w-0 items-center gap-2">
					{activeChannel.kind === 'private' ? (
						<Lock className="size-4 shrink-0 text-muted-foreground" aria-hidden />
					) : activeChannel.kind === 'dm' ? (
						<Users className="size-4 shrink-0 text-muted-foreground" aria-hidden />
					) : (
						<Hash className="size-4 shrink-0 text-muted-foreground" aria-hidden />
					)}
					<h1 className="truncate text-sm font-semibold text-foreground">{label}</h1>
					{activeChannel.topic ? (
						<span className="hidden truncate text-xs text-muted-foreground sm:inline">
							— {activeChannel.topic}
						</span>
					) : null}
					{activeChannel.archivedAt ? <Badge tone="secondary">{t('chat.header.archived')}</Badge> : null}
				</div>

				<div className="flex shrink-0 items-center gap-1.5">
					<ChatScopedAiMenu
						surfaceId={`chat-channel:${activeChannel.id}`}
						composerKey={activeChannel.id}
						captureScope={() => captureChatChannelScope(activeChannel, messages)}
						disabled={
							scopedAiAvailability.status === 'loading' ||
							Boolean(scopedAiUnavailable) ||
							!hasChatChannelScope(activeChannel, messages)
						}
					/>
					<fieldset
						aria-label={t('chat.header.canvas')}
						className="inline-flex items-center rounded-lg border border-border bg-muted/40 p-0.5"
					>
						{(
							[
								{ mode: 'messages', label: t('chat.canvas.view-messages'), Icon: MessageSquare },
								{ mode: 'split', label: t('chat.canvas.view-split'), Icon: Columns2 },
								{ mode: 'canvas', label: t('chat.canvas.view-canvas'), Icon: FileText },
								{ mode: 'board', label: t('chat.canvas.view-board'), Icon: Presentation }
							] as const
						).map(({ mode, label: modeLabel, Icon }) => {
							const active = canvasMode === mode
							return (
								<button
									key={mode}
									type="button"
									aria-pressed={active}
									onClick={() => setCanvasMode(api, mode)}
									className={cn(
										'inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium transition-colors',
										active
											? 'bg-background text-foreground shadow-xs'
											: 'text-muted-foreground hover:text-foreground'
									)}
								>
									<Icon className="size-3.5" aria-hidden />
									<span>{modeLabel}</span>
									{mode !== 'messages' && hasActiveCanvas ? (
										<span aria-hidden className="size-1.5 rounded-full bg-primary" />
									) : null}
								</button>
							)
						})}
					</fieldset>

					<div className="flex items-center gap-1">
						<div className="flex items-center">
							<Button
								size="sm"
								tone={huddleActive ? 'secondary' : 'outline'}
								type="button"
								loading={huddleActionPending}
								className={cn(!huddleActive && meetingsQuota?.canStartVideo ? 'rounded-r-none' : undefined)}
								onClick={() => void handleHuddleAction('voice')}
							>
								<Headphones className="size-3.5" aria-hidden />
								<span>{huddleActive ? t('chat.header.huddle-active') : t('chat.header.huddle')}</span>
							</Button>
							{!huddleActive && meetingsQuota?.canStartVideo ? (
								<Popover open={huddleMenuOpen} onOpenChange={setHuddleMenuOpen}>
									<PopoverTrigger asChild>
										<Button
											size="sm"
											tone="outline"
											type="button"
											disabled={huddleActionPending}
											aria-label={t('chat.header.huddle-options')}
											className="-ml-px rounded-l-none px-2"
										>
											<ChevronDown className="size-3.5" aria-hidden />
										</Button>
									</PopoverTrigger>
									<PopoverContent align="end" className="w-52 p-1.5">
										<Button
											type="button"
											tone="ghost"
											size="sm"
											className="w-full justify-start"
											onClick={() => {
												setHuddleMenuOpen(false)
												void handleHuddleAction('video')
											}}
										>
											<Video className="size-3.5" aria-hidden />
											<span>{t('chat.header.huddle-video')}</span>
										</Button>
									</PopoverContent>
								</Popover>
							) : null}
						</div>
						{huddleActive && activeHuddle?.hostUserId === currentUserId ? (
							<Button
								size="sm"
								tone="ghost"
								type="button"
								disabled={huddleActionPending}
								onClick={() => void handleEndHuddle(activeHuddle.id)}
							>
								{t('chat.header.huddle-end')}
							</Button>
						) : null}
					</div>

					<Button
						size="sm"
						tone="ghost"
						type="button"
						aria-label={t('chat.pins.title')}
						onClick={() => setPinsPanelOpen(!pinsPanelOpen)}
					>
						<Pin className="size-4 text-muted-foreground" aria-hidden />
						{channelPins.length > 0 ? <Badge tone="secondary">{channelPins.length}</Badge> : null}
					</Button>

					<Button size="sm" tone="outline" type="button" onClick={() => setMembersDialogOpen(true)}>
						<Users className="size-3.5" aria-hidden />
						<span>{t('chat.header.members', { count: activeChannel.memberCount })}</span>
					</Button>

					{sidebarSections.length > 0 ? (
						<Popover>
							<PopoverTrigger asChild>
								<Button size="icon" tone="ghost" type="button" aria-label={t('chat.header.add-to-section')}>
									<FolderInput className="size-4 text-muted-foreground" aria-hidden />
								</Button>
							</PopoverTrigger>
							<PopoverContent align="end" className="w-56 space-y-1.5">
								<p className="text-xs font-semibold text-foreground">{t('chat.header.add-to-section')}</p>
								{sidebarSections.map((sec) => {
									const inSection = (sec.items ?? []).some((i) => i.channelId === activeChannel.id)
									return (
										<button
											key={sec.id}
											type="button"
											onClick={() =>
												inSection
													? void removeChannelFromSection(api, sec.id, activeChannel.id)
													: void addChannelToSection(api, sec.id, activeChannel.id)
											}
											className={`flex w-full items-center justify-between rounded-md px-2 py-1 text-left text-xs hover:bg-accent ${
												inSection ? 'bg-primary/10 font-medium text-primary' : 'text-foreground'
											}`}
										>
											<span className="truncate">{sec.name}</span>
											{inSection ? <span>✓</span> : null}
										</button>
									)
								})}
							</PopoverContent>
						</Popover>
					) : null}

					<Popover>
						<PopoverTrigger asChild>
							<Button
								size="icon"
								tone="ghost"
								type="button"
								aria-label={activeChannel.muted ? t('chat.header.unmute') : t('chat.header.notifications')}
							>
								{activeChannel.muted ? (
									<BellOff className="size-4 text-muted-foreground" aria-hidden />
								) : (
									<Bell className="size-4 text-muted-foreground" aria-hidden />
								)}
							</Button>
						</PopoverTrigger>
						<PopoverContent align="end" className="w-56 space-y-1.5">
							<p className="text-xs font-semibold text-foreground">{t('chat.header.notifications')}</p>
							{(
								[
									['default', t('chat.header.notify.default')],
									['all', t('chat.header.notify.all')],
									['mentions', t('chat.header.notify.mentions')],
									['none', t('chat.header.notify.none')]
								] as const
							).map(([level, textLabel]) => (
								<button
									key={level}
									type="button"
									onClick={() =>
										void toggleMute(api, activeChannel.id, level === 'none', { notifyLevel: level })
									}
									className={`flex w-full items-center justify-between rounded-md px-2 py-1 text-left text-xs hover:bg-accent ${
										!activeChannel.muted && currentNotifyLevel === level
											? 'bg-primary/10 font-medium text-primary'
											: 'text-foreground'
									}`}
								>
									<span>{textLabel}</span>
									{!activeChannel.muted && currentNotifyLevel === level ? <span>✓</span> : null}
								</button>
							))}
							<div className="border-t border-border pt-1.5">
								<Button
									size="sm"
									tone="outline"
									type="button"
									className="w-full"
									onClick={() =>
										void toggleMute(api, activeChannel.id, !activeChannel.muted, {
											notifyLevel: activeChannel.muted ? 'default' : 'none'
										})
									}
								>
									{activeChannel.muted ? t('chat.header.unmute') : t('chat.header.mute-forever')}
								</Button>
							</div>
						</PopoverContent>
					</Popover>
				</div>
			</header>

			<div className="flex min-h-0 flex-1 overflow-hidden">
				<div
					className={cn(
						'flex min-h-0 min-w-0 flex-col',
						canvasMode === 'canvas' || canvasMode === 'board'
							? 'hidden'
							: canvasMode === 'split'
								? 'flex-1 border-e border-border'
								: 'flex-1'
					)}
				>
					<ChannelBookmarksBar
						bookmarks={channelBookmarks}
						onAddBookmark={async (body) => {
							await addBookmark(api, activeChannel.id, body)
						}}
						onRemoveBookmark={(id) => removeBookmark(api, activeChannel.id, id)}
					/>

					{loadingMessages ? (
						<div className="flex-1 space-y-3 p-4">
							<Skeleton className="h-12 w-3/4" />
							<Skeleton className="h-12 w-2/3" />
						</div>
					) : (
						<MessageList
							messages={messages}
							currentUserId={currentUserId}
							highlightedMessageId={jumpedMessageId ?? highlightedMessageId}
							pinnedMessageIds={pinnedMessageIds}
							savedMessageIds={savedMessageIds}
							memberNamesById={memberNamesById}
							workspaceEmojis={workspaceEmojis}
							pollsById={pollsById}
							activeHuddleId={activeHuddle?.id ?? null}
							onReply={handleReplyInThread}
							onEdit={handleEditMessage}
							onDelete={handleDeleteMessage}
							onToggleReaction={handleToggleReaction}
							onPin={handlePinMessage}
							onUnpin={handleUnpinMessage}
							onQuote={setQuotingMessage}
							onSave={handleSaveMessage}
							onForward={setForwardingMessage}
							onCreateTask={handleCreateTaskFromMessage}
							onAddToCanvas={handleAddToCanvas}
							onMarkUnreadFromHere={handleMarkUnreadFromHere}
							onCopyLink={handleCopyPermalink}
							onJumpToMessage={handleJumpToMessage}
							onVotePoll={handleVotePoll}
							onClosePoll={handleClosePoll}
							onJoinHuddle={handleJoinHuddle}
							onEndHuddle={activeHuddle?.hostUserId === currentUserId ? handleEndHuddleStable : undefined}
							onClickChannel={handleClickChannel}
						/>
					)}

					<ChatScopedAiSurface
						surfaceId={`chat-channel:${activeChannel.id}`}
						unavailableReason={scopedAiUnavailable}
						projects={taskProjects}
						preferredProjectId={activeProjectId}
						onOpenMessage={handleJumpToMessage}
						onCreateTasks={createScopedAiTasks}
					/>
					<div className="border-t border-border/50 bg-background px-4 pt-1.5 pb-3.5">
						<TypingIndicator
							channelId={activeChannel.id}
							currentUserId={currentUserId}
							memberNamesById={memberNamesById}
						/>
						<MessageComposer
							channelKey={activeChannel.id}
							initialDraftText={channelDraftText}
							quotingMessage={quotingMessage}
							onCancelQuote={() => setQuotingMessage(null)}
							channels={channels}
							members={autocompleteMembers}
							userGroups={userGroups}
							workspaceEmojis={workspaceEmojis}
							placeholder={t('chat.composer.placeholder', {
								target: activeChannel.kind === 'dm' ? label : `#${label}`
							})}
							disabled={Boolean(activeChannel.archivedAt)}
							onDraftChange={(txt) => saveDraft(api, activeChannel.id, { bodyText: txt })}
							onOpenPollDialog={() => setPollDialogOpen(true)}
							onSchedule={async (scheduledFor, bodyText, attachmentFileIds) => {
								await scheduleMessage(api, activeChannel.id, {
									scheduledFor,
									bodyText,
									...(attachmentFileIds.length > 0 ? { attachmentFileIds } : {})
								})
								pushToast({ title: t('chat.schedule.title'), tone: 'success' })
							}}
							onUploadFile={(file) => api.uploadFile(file)}
							onTyping={() => engine.sendTyping(activeChannel.id)}
							onSend={handleChannelSend}
						/>
					</div>
				</div>

				{canvasMode !== 'messages' ? (
					<div
						className={cn(
							'flex min-h-0 min-w-0 flex-col',
							canvasMode === 'split' ? 'w-full shrink-0 md:w-[52%] lg:w-1/2' : 'flex-1'
						)}
					>
						<Suspense fallback={<Skeleton className="m-6 h-48 w-full" />}>
							{canvasMode === 'board' ? (
								<ChannelBoardPanel channel={activeChannel} />
							) : (
								<ChannelCanvasPanel
									channel={activeChannel}
									channelLabel={label}
									layout={canvasMode === 'canvas' ? 'full' : 'split'}
									membersById={membersById}
									onSetLayout={(mode) => setCanvasMode(api, mode)}
								/>
							)}
						</Suspense>
					</div>
				) : null}

				{pinsPanelOpen ? (
					<PinsPanel
						pins={channelPins}
						displayNameFor={(userId) => memberNamesById.get(userId) ?? userId}
						onJumpToMessage={handleJumpToMessage}
						onUnpin={async (messageId) => {
							await unpinMessage(api, activeChannel.id, messageId)
						}}
						onClose={() => setPinsPanelOpen(false)}
					/>
				) : null}

				{activeThread ? (
					<ThreadPanel
						parent={activeThread.parent}
						replies={activeThread.replies}
						currentUserId={currentUserId}
						savedMessageIds={savedMessageIds}
						memberNamesById={memberNamesById}
						workspaceEmojis={workspaceEmojis}
						channels={channels}
						members={autocompleteMembers}
						userGroups={userGroups}
						initialDraftText={threadDraftText}
						scopedAiMenu={
							<ChatScopedAiMenu
								surfaceId={`chat-thread:${activeThread.parent.id}`}
								composerKey={`thread:${activeThread.parent.id}`}
								captureScope={() => captureChatThreadScope(activeThread.parent.id)}
								disabled={scopedAiAvailability.status === 'loading' || Boolean(scopedAiUnavailable)}
								compact
							/>
						}
						scopedAiSurface={
							<ChatScopedAiSurface
								surfaceId={`chat-thread:${activeThread.parent.id}`}
								unavailableReason={scopedAiUnavailable}
								projects={taskProjects}
								preferredProjectId={activeProjectId}
								onOpenMessage={handleJumpToMessage}
								onCreateTasks={createScopedAiTasks}
							/>
						}
						onDraftChange={(txt) =>
							saveDraft(api, activeChannel.id, {
								bodyText: txt,
								threadParentId: activeThread.parent.id
							})
						}
						onClose={closeThread}
						onUploadFile={(file) => api.uploadFile(file)}
						onSendReply={async (bodyText, attachmentFileIds, broadcastToChannel) => {
							await sendMessage(api, activeChannel.id, {
								bodyText,
								threadParentId: activeThread.parent.id,
								...(broadcastToChannel ? { broadcastToChannel: true } : {}),
								...(attachmentFileIds.length > 0 ? { attachmentFileIds } : {})
							})
						}}
						onEdit={async (messageId, bodyText, version) => {
							await editMessage(api, messageId, { bodyText, version })
						}}
						onDelete={(messageId) => deleteMessage(api, messageId)}
						onToggleReaction={(messageId, emoji, reacted) => toggleReaction(api, messageId, emoji, reacted)}
						onSave={handleSaveMessage}
						onForward={(msg) => setForwardingMessage(msg)}
						onCreateTask={handleCreateTaskFromMessage}
						onAddToCanvas={handleAddToCanvas}
						onCopyLink={handleCopyPermalink}
					/>
				) : null}
			</div>

			<PollDialog
				open={pollDialogOpen}
				onOpenChange={setPollDialogOpen}
				onCreatePoll={async (body) => {
					await createPoll(api, activeChannel.id, body)
				}}
			/>

			<ForwardMessageDialog
				open={Boolean(forwardingMessage)}
				message={forwardingMessage}
				channels={channels}
				currentUserId={currentUserId}
				onOpenChange={(open) => {
					if (!open) setForwardingMessage(null)
				}}
				onForward={async (targetChannelId, note) => {
					if (!forwardingMessage) return
					await forwardMessage(api, forwardingMessage.id, {
						targetChannelId,
						...(note ? { bodyText: note } : {})
					})
					setForwardingMessage(null)
					pushToast({ title: t('chat.forward.title'), tone: 'success' })
				}}
			/>

			<Dialog
				open={pendingTaskDraft !== null}
				onOpenChange={(open) => {
					if (!open) setPendingTaskDraft(null)
				}}
			>
				<DialogContent className="max-w-sm">
					<DialogTitle>{t('chat.message.pick-project.title')}</DialogTitle>
					<div className="flex flex-col gap-1">
						{taskProjects.map((proj) => (
							<Button
								key={proj.id}
								type="button"
								tone="ghost"
								className="justify-start"
								onClick={() => {
									const draft = pendingTaskDraft
									setPendingTaskDraft(null)
									if (draft) {
										void createTaskDraftsInProject(proj.id, [
											{ title: draft.title, description: draft.description },
											...(draft.queue ?? [])
										]).catch(() => pushToast({ title: t('chat.message.task-create-error'), tone: 'danger' }))
									}
								}}
							>
								{proj.name}
							</Button>
						))}
					</div>
				</DialogContent>
			</Dialog>

			<CreateChannelDialog api={api} />
			<CreateDmDialog api={api} currentUserId={currentUserId} />
			<ChannelMembersDialog api={api} channel={activeChannel} />
		</div>
	)
}

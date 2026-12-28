import type {
	AgentApprovalDto,
	MailConversationDto,
	MailConversationStatus,
	MailInboxDto,
	NotificationDto
} from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { useCollectionItems, useSyncEngine, useSyncInvalidation } from '@huriro/sync-client'
import { useRouter } from 'expo-router'
import { BellOff, CheckCheck, Layers, Mail, Sparkles } from 'lucide-react-native'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { Container } from '../../src/components/app/container'
import { AgentApprovalCard } from '../../src/components/inbox/agent-approval-card'
import { ForMeRow } from '../../src/components/inbox/for-me-row'
import { MailListView } from '../../src/components/inbox/mail-list-view'
import { computeInboxTabBadges } from '../../src/components/shell'
import { CountBadge, EmptyStateView, FlashList, ModalSheet, Pill } from '../../src/components/ui'
import { hapticSuccess } from '../../src/lib/haptics'
import { resolvePushHintTarget } from '../../src/lib/push'
import { useMobileRuntime } from '../../src/lib/runtime-context'
import { useHuriroColors } from '../../src/lib/theme'
import { MOBILE_PREVIEW_USER_ID, MOBILE_PREVIEW_WS_ID } from '../../src/lib/workspace-bootstrap'
import { useMobileUiStore } from '../../src/stores/mobile-ui-store'

type ForMeFilter = 'all' | 'unread' | 'mentions' | 'assigned' | 'approvals'

function createPreviewApproval(): AgentApprovalDto {
	const now = new Date().toISOString()
	return {
		id: '0190a0b1-0000-7000-8000-000000000901',
		workspaceId: MOBILE_PREVIEW_WS_ID,
		agentId: '0190a0b1-0000-7000-8000-000000000902',
		agentName: 'Huriro Triage Assistant',
		ownerUserId: MOBILE_PREVIEW_USER_ID,
		tool: 'tasks.update_batch',
		argsHash: 'preview_r2_hash',
		tokenScopes: ['tasks:write'],
		previewMd: 'Move ENG-1 and ENG-2 into Cycle 14 · Mobile v2 (Status: Todo → Ready)',
		tier: 'r2',
		status: 'pending',
		decidedBy: null,
		decidedAt: null,
		decisionReason: null,
		expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
		errorCode: null,
		createdAt: now
	}
}

export default function InboxTabScreen() {
	const router = useRouter()
	const engine = useSyncEngine()
	const { runtime } = useMobileRuntime()
	const colors = useHuriroColors()
	const setPendingApprovalsCount = useMobileUiStore((s) => s.setPendingApprovalsCount)

	const [tab, setTab] = useState<'for-me' | 'mail'>('for-me')
	const [filter, setFilter] = useState<ForMeFilter>('all')
	const [approvals, setApprovals] = useState<AgentApprovalDto[]>([])
	const [approvalsLoaded, setApprovalsLoaded] = useState(false)
	const [approvalError, setApprovalError] = useState<string | null>(null)
	const [decidingId, setDecidingId] = useState<string | null>(null)
	const [hasMailInboxes, setHasMailInboxes] = useState(true)
	const [mailInboxes, setMailInboxes] = useState<MailInboxDto[]>([])
	const [selectedInboxId, setSelectedInboxId] = useState<string | null>(null)
	const [mailStatusFilter, setMailStatusFilter] = useState<MailConversationStatus | 'all'>('open')
	const [conversations, setConversations] = useState<MailConversationDto[]>([])
	const [archivedIds, setArchivedIds] = useState<Set<string>>(() => new Set())
	const [snoozedMap, setSnoozedMap] = useState<Record<string, string>>({})
	const [snoozeTarget, setSnoozeTarget] = useState<NotificationDto | null>(null)

	const allNotifications = useCollectionItems(engine.collections.notifications).filter(
		(n) => n.archivedAt === null && !archivedIds.has(n.id)
	)

	const loadApprovals = useCallback(() => {
		if (!runtime) return
		if (runtime.isPreview) {
			setApprovals([createPreviewApproval()])
			setApprovalsLoaded(true)
			return
		}
		void runtime.api
			.listApprovals('pending')
			.then((list) => {
				setApprovals(list)
				setApprovalsLoaded(true)
			})
			.catch(() => {})
	}, [runtime])

	useEffect(() => {
		loadApprovals()
	}, [loadApprovals])

	useEffect(() => {
		if (!approvalsLoaded) return
		setPendingApprovalsCount(approvals.length)
	}, [approvals.length, approvalsLoaded, setPendingApprovalsCount])

	useSyncInvalidation((change) => change.entity === 'agent_approval', loadApprovals)

	useEffect(() => {
		if (!runtime) return
		if (runtime.isPreview) {
			const now = new Date().toISOString()
			setHasMailInboxes(true)
			setMailInboxes([
				{
					id: '0190a0b1-0000-7000-8000-000000000702',
					workspaceId: engine.workspaceId,
					name: 'Support',
					position: 'B',
					settings: {},
					visibility: 'shared',
					ownerUserId: null,
					createdBy: engine.currentUserId,
					openCount: 1,
					createdAt: now
				},
				{
					id: '0190a0b1-0000-7000-8000-000000000704',
					workspaceId: engine.workspaceId,
					name: 'Personal',
					position: 'D',
					settings: {},
					visibility: 'private',
					ownerUserId: engine.currentUserId,
					createdBy: engine.currentUserId,
					openCount: 0,
					createdAt: now
				}
			])
			return
		}
		let cancelled = false
		void runtime.api
			.listMailInboxes()
			.then((inboxes) => {
				if (!cancelled) {
					setMailInboxes(inboxes)
					setHasMailInboxes(inboxes.length > 0)
					if (inboxes.length === 0) setTab('for-me')
				}
			})
			.catch(() => {})
		return () => {
			cancelled = true
		}
	}, [runtime, engine.workspaceId, engine.currentUserId])

	useEffect(() => {
		if (tab !== 'mail' || !runtime) return
		if (runtime.isPreview) {
			const now = new Date().toISOString()
			setConversations([
				{
					id: '0190a0b1-0000-7000-8000-000000000701',
					workspaceId: engine.workspaceId,
					inboxId: '0190a0b1-0000-7000-8000-000000000702',
					accountId: '0190a0b1-0000-7000-8000-000000000703',
					subject: 'Enterprise SSO onboarding question',
					status: 'open',
					assigneeId: engine.currentUserId,
					assigneeName: 'Owner',
					snoozedUntil: null,
					mergedIntoId: null,
					lastMessageAt: now,
					firstReplyAt: null,
					customerEmail: 'customer@acme.example',
					contactId: null,
					followUpAt: null,
					followUpCondition: null,
					slaNextDueAt: new Date(Date.now() + 18 * 60_000).toISOString(),
					slaBreachedAt: null,
					priority: 'high',
					tagIds: [],
					snippet: 'Can we test SAML metadata upload on staging today?',
					messageCount: 2,
					createdAt: now,
					updatedAt: now,
					version: 1
				}
			])
			return
		}
		let cancelled = false
		void runtime.api
			.listMailConversations({
				...(selectedInboxId ? { inboxId: selectedInboxId } : {}),
				...(mailStatusFilter !== 'all' ? { status: mailStatusFilter } : {})
			})
			.then((res) => {
				if (!cancelled) setConversations(res.data)
			})
			.catch(() => {})
		return () => {
			cancelled = true
		}
	}, [tab, runtime, engine.workspaceId, engine.currentUserId, selectedInboxId, mailStatusFilter])

	const filteredNotifications = useMemo(() => {
		if (filter === 'approvals') return []
		return allNotifications.filter((n) => {
			if (filter === 'unread') return n.readAt === null
			if (filter === 'mentions') return n.kind.includes('mention')
			if (filter === 'assigned') return n.kind.includes('assigned')
			return true
		})
	}, [allNotifications, filter])

	const visibleApprovals = filter === 'all' || filter === 'approvals' ? approvals : []
	const inboxBadges = useMemo(
		() => computeInboxTabBadges(allNotifications, approvals.length),
		[allNotifications, approvals.length]
	)
	const unreadCount = inboxBadges.unreadCount

	async function handleOpenNotification(item: NotificationDto) {
		await engine.markNotificationRead(item.id)
		const target = resolvePushHintTarget({
			notificationId: item.id,
			workspaceId: item.workspaceId,
			kind: item.kind,
			entityType: item.entityType,
			entityId: item.entityId,
			metadata: item.metadata
		})
		if (target) router.push(target.href as never)
	}

	async function handleMarkAllRead() {
		if (unreadCount === 0) return
		if (runtime && !runtime.isPreview) {
			await runtime.api.markAllNotificationsRead().catch(() => {})
			await engine.syncNow()
		} else {
			for (const n of allNotifications) {
				if (n.readAt === null) await engine.markNotificationRead(n.id)
			}
		}
		void hapticSuccess()
	}

	async function handleDoneNotification(item: NotificationDto) {
		setArchivedIds((prev) => new Set(prev).add(item.id))
		await engine.markNotificationRead(item.id)
		if (runtime && !runtime.isPreview) {
			await runtime.api.archiveNotification(item.id).catch(() => {})
		}
	}

	async function handleDecideApproval(id: string, decision: 'approve' | 'deny', reason?: string) {
		setDecidingId(id)
		setApprovalError(null)
		try {
			let failedCode: string | null = null
			if (runtime && !runtime.isPreview) {
				const result = await runtime.api.decideApproval(id, {
					decision,
					...(reason ? { reason } : {})
				})
				if (result.status === 'failed') {
					failedCode =
						typeof result.executionResult === 'string'
							? result.executionResult
							: result.executionResult === undefined
								? 'unknown'
								: JSON.stringify(result.executionResult).slice(0, 120)
				}
			}
			setApprovals((prev) => prev.filter((a) => a.id !== id))
			if (failedCode) setApprovalError(`Approval failed: ${failedCode}`)
			else if (decision === 'approve') void hapticSuccess()
		} finally {
			setDecidingId(null)
		}
	}

	return (
		<Container
			scroll={false}
			padding="none"
			header={
				<View className="gap-2 pt-2.5 pb-1.5 border-b" style={{ borderBottomColor: colors.border }}>
					<View className="flex-row items-center justify-between px-4 gap-2">
						<View className="flex-row items-center gap-2">
							<Pill label="For Me" active={tab === 'for-me'} onPress={() => setTab('for-me')} />
							{hasMailInboxes ? (
								<Pill
									label={t('mobile.inbox.tab.mail')}
									active={tab === 'mail'}
									icon={<Mail size={12} color={tab === 'mail' ? colors.accentForeground : colors.muted} />}
									onPress={() => setTab('mail')}
								/>
							) : null}
						</View>

						{tab === 'for-me' ? (
							<View className="flex-row items-center gap-1.5">
								{unreadCount > 0 ? (
									<Pill
										label="Mark read"
										icon={<CheckCheck size={12} color={colors.accent} />}
										onPress={() => void handleMarkAllRead()}
									/>
								) : null}
								<Pill
									label="Deck"
									icon={<Layers size={12} color={colors.accent} />}
									onPress={() => router.push('/triage-deck' as never)}
								/>
							</View>
						) : null}
					</View>

					{tab === 'for-me' ? (
						<ScrollView
							horizontal
							showsHorizontalScrollIndicator={false}
							contentContainerClassName="px-4 py-1 gap-2 items-center"
						>
							<Pill
								label={`All (${allNotifications.length})`}
								tabularNums
								active={filter === 'all'}
								onPress={() => setFilter('all')}
							/>
							<Pill
								label={`Unread (${unreadCount})`}
								tabularNums
								active={filter === 'unread'}
								onPress={() => setFilter('unread')}
							/>
							<Pill
								label="Mentions"
								active={filter === 'mentions'}
								trailingIcon={
									inboxBadges.mentionCount > 0 ? (
										<CountBadge
											count={inboxBadges.mentionCount}
											tone={filter === 'mentions' ? 'neutral' : 'primary'}
										/>
									) : undefined
								}
								onPress={() => setFilter('mentions')}
							/>
							<Pill
								label="Assigned"
								active={filter === 'assigned'}
								trailingIcon={
									inboxBadges.assignedCount > 0 ? (
										<CountBadge
											count={inboxBadges.assignedCount}
											tone={filter === 'assigned' ? 'neutral' : 'primary'}
										/>
									) : undefined
								}
								onPress={() => setFilter('assigned')}
							/>
							<Pill
								label="Approvals"
								tone={approvals.length > 0 ? 'ai' : 'default'}
								active={filter === 'approvals'}
								icon={
									<Sparkles size={12} color={filter === 'approvals' ? colors.accentForeground : colors.ai} />
								}
								trailingIcon={
									approvals.length > 0 ? <CountBadge count={approvals.length} tone="ai" /> : undefined
								}
								onPress={() => setFilter('approvals')}
							/>
						</ScrollView>
					) : null}
				</View>
			}
		>
			{tab === 'for-me' ? (
				<FlashList
					data={filteredNotifications}
					keyExtractor={(item) => item.id}
					contentContainerClassName="p-4 pt-3 pb-24"
					ListHeaderComponent={
						visibleApprovals.length > 0 || approvalError ? (
							<View className="mb-1">
								{approvalError ? (
									<Text className="text-xs mb-2" style={{ color: colors.danger }}>
										{approvalError}
									</Text>
								) : null}
								{visibleApprovals.map((approval) => (
									<AgentApprovalCard
										key={approval.id}
										approval={approval}
										busy={decidingId === approval.id}
										onApprove={(id) => void handleDecideApproval(id, 'approve')}
										onReject={(id, reason) => void handleDecideApproval(id, 'deny', reason)}
									/>
								))}
							</View>
						) : null
					}
					renderItem={({ item }) => (
						<ForMeRow
							notification={item}
							snoozedLabel={snoozedMap[item.id] ?? null}
							onOpen={(n) => void handleOpenNotification(n)}
							onDone={(n) => void handleDoneNotification(n)}
							onSnooze={(n) => setSnoozeTarget(n)}
						/>
					)}
					ListEmptyComponent={
						visibleApprovals.length === 0 ? (
							<EmptyStateView
								icon={<BellOff size={22} color={colors.muted} />}
								title={t('inbox.empty')}
								description={t('mobile.inbox.activity-description')}
							/>
						) : null
					}
				/>
			) : (
				<MailListView
					inboxes={mailInboxes}
					conversations={conversations}
					selectedInboxId={selectedInboxId}
					onSelectInbox={setSelectedInboxId}
					statusFilter={mailStatusFilter}
					onSelectStatus={setMailStatusFilter}
				/>
			)}

			<ModalSheet
				visible={Boolean(snoozeTarget)}
				title="Snooze item"
				subtitle={snoozeTarget?.title}
				onClose={() => setSnoozeTarget(null)}
			>
				<View className="gap-2.5">
					{(['Later today', 'Tomorrow 9:00 AM', 'Next week'] as const).map((preset) => (
						<Pressable
							key={preset}
							accessibilityRole="button"
							onPress={() => {
								if (snoozeTarget) {
									setSnoozedMap((prev) => ({ ...prev, [snoozeTarget.id]: preset }))
								}
								setSnoozeTarget(null)
							}}
							className="rounded-2xl px-4 py-3.5 min-h-12 border"
							style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
						>
							<Text className="text-sm font-medium" style={{ color: colors.foreground }}>
								{preset}
							</Text>
						</Pressable>
					))}
				</View>
			</ModalSheet>
		</Container>
	)
}

import type { AgentApprovalDto, MailConversationDto, NotificationDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { useCollectionItems, useSyncEngine, useSyncInvalidation } from '@huriro/sync-client'
import { useRouter } from 'expo-router'
import { BellOff, Layers, Mail, Sparkles } from 'lucide-react-native'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { Container } from '../../src/components/app/container'
import { AgentApprovalCard } from '../../src/components/inbox/agent-approval-card'
import { ForMeRow } from '../../src/components/inbox/for-me-row'
import { CountBadge, EmptyStateView, FlashList, ModalSheet, Pill, StatusBadge } from '../../src/components/ui'
import { hapticSelection, hapticSuccess } from '../../src/lib/haptics'
import { resolvePushHintTarget } from '../../src/lib/push'
import { useMobileRuntime } from '../../src/lib/runtime-context'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../src/lib/theme'
import { MOBILE_PREVIEW_USER_ID, MOBILE_PREVIEW_WS_ID } from '../../src/lib/workspace-bootstrap'

type ForMeFilter = 'all' | 'unread' | 'mentions' | 'assigned' | 'approvals'

function createPreviewApproval(): AgentApprovalDto {
	const now = new Date().toISOString()
	return {
		id: '0190a0b1-0000-7000-8000-000000000901',
		workspaceId: MOBILE_PREVIEW_WS_ID,
		agentId: '0190a0b1-0000-7000-8000-000000000902',
		agentName: 'Huriro Triage Assistant',
		ownerUserId: MOBILE_PREVIEW_USER_ID,
		tool: 'issues.update_batch',
		argsHash: 'preview_r2_hash',
		tokenScopes: ['issues:write'],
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

	const [tab, setTab] = useState<'for-me' | 'mail'>('for-me')
	const [filter, setFilter] = useState<ForMeFilter>('all')
	const [approvals, setApprovals] = useState<AgentApprovalDto[]>([])
	const [decidingId, setDecidingId] = useState<string | null>(null)
	const [hasMailInboxes, setHasMailInboxes] = useState(true)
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
			return
		}
		void runtime.api
			.listApprovals('pending')
			.then(setApprovals)
			.catch(() => {})
	}, [runtime])

	useEffect(() => {
		loadApprovals()
	}, [loadApprovals])

	useSyncInvalidation((change) => change.entity === 'agent_approval', loadApprovals)

	useEffect(() => {
		if (!runtime) return
		if (runtime.isPreview) {
			setHasMailInboxes(true)
			return
		}
		let cancelled = false
		void runtime.api
			.listMailInboxes()
			.then((inboxes) => {
				if (!cancelled) {
					setHasMailInboxes(inboxes.length > 0)
					if (inboxes.length === 0) setTab('for-me')
				}
			})
			.catch(() => {})
		return () => {
			cancelled = true
		}
	}, [runtime])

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
					slaNextDueAt: null,
					slaBreachedAt: null,
					priority: 'high',
					tagIds: [],
					snippet: 'Can we test SAML metadata upload on staging today?',
					messageCount: 1,
					createdAt: now,
					updatedAt: now,
					version: 1
				}
			])
			return
		}
		let cancelled = false
		void runtime.api
			.listMailConversations()
			.then((res) => {
				if (!cancelled) setConversations(res.data)
			})
			.catch(() => {})
		return () => {
			cancelled = true
		}
	}, [tab, runtime, engine.workspaceId, engine.currentUserId])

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
	const unreadCount = allNotifications.filter((n) => n.readAt === null).length

	async function handleOpenNotification(item: NotificationDto) {
		await engine.markNotificationRead(item.id)
		const target = resolvePushHintTarget({
			entityType: item.entityType,
			entityId: item.entityId
		})
		if (target) router.push(target.href as never)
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
		try {
			if (runtime && !runtime.isPreview) {
				await runtime.api.decideApproval(id, {
					decision,
					...(reason ? { reason } : {})
				})
			}
			setApprovals((prev) => prev.filter((a) => a.id !== id))
			if (decision === 'approve') void hapticSuccess()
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
							<Pill
								label="Deck"
								icon={<Layers size={12} color={colors.accent} />}
								onPress={() => router.push('/triage-deck' as never)}
							/>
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
							<Pill label="Mentions" active={filter === 'mentions'} onPress={() => setFilter('mentions')} />
							<Pill label="Assigned" active={filter === 'assigned'} onPress={() => setFilter('assigned')} />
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
						visibleApprovals.length > 0 ? (
							<View className="mb-1">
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
				<FlashList
					data={conversations}
					keyExtractor={(item) => item.id}
					contentContainerClassName="p-4 pt-3 pb-24"
					renderItem={({ item }) => (
						<Pressable
							onPress={() => {
								void hapticSelection()
								router.push(`/mail/${item.id}` as never)
							}}
							accessibilityRole="button"
							className="mb-3 rounded-2xl p-4 gap-1.5"
							style={{
								backgroundColor: colors.surface,
								borderWidth: StyleSheet.hairlineWidth,
								borderColor: colors.border
							}}
						>
							<View className="flex-row items-center justify-between gap-2">
								<Text
									className="text-sm font-semibold flex-1"
									style={{ color: colors.foreground }}
									numberOfLines={1}
								>
									{item.subject}
								</Text>
								<StatusBadge
									label={item.status}
									tone={item.status === 'closed' ? 'default' : 'primary'}
									icon={<Mail size={10} color={item.status === 'closed' ? colors.muted : colors.accent} />}
								/>
							</View>
							{item.customerEmail ? (
								<Text className="text-xs" style={{ color: colors.muted }}>
									{item.customerEmail}
								</Text>
							) : null}
							<Text className="text-xs leading-4" style={{ color: colors.foreground }} numberOfLines={2}>
								{item.snippet}
							</Text>
							<Text className="text-[11px]" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
								{item.messageCount} {item.messageCount === 1 ? 'message' : 'messages'}
							</Text>
						</Pressable>
					)}
					ListEmptyComponent={
						<EmptyStateView
							icon={<Mail size={22} color={colors.muted} />}
							title={t('mobile.inbox.tab.mail')}
							description={t('mobile.mail.no-conversations')}
						/>
					}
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

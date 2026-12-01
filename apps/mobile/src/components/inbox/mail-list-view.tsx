import type { MailConversationDto, MailConversationStatus, MailInboxDto } from '@huriro/contracts'
import { resolveEffectiveAvailability } from '@huriro/domain'
import { t } from '@huriro/i18n'
import { useRouter } from 'expo-router'
import { Clock, Lock, Mail, PenSquare, Users } from 'lucide-react-native'
import { useMemo, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { hapticSelection } from '../../lib/haptics'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../lib/theme'
import { useMobileAvailabilityStore } from '../../stores/availability-store'
import { CountBadge, EmptyStateView, FlashList, Pill, StatusBadge, UserAvatar } from '../ui'
import { computeSlaBadge } from './mail-helpers'

const STATUS_FILTERS: ReadonlyArray<{
	readonly key: MailConversationStatus | 'all'
	readonly label: string
}> = [
	{ key: 'open', label: 'Open' },
	{ key: 'pending', label: 'Pending' },
	{ key: 'snoozed', label: 'Snoozed' },
	{ key: 'closed', label: 'Closed' },
	{ key: 'all', label: 'All' }
]

interface MailListViewProps {
	readonly inboxes: readonly MailInboxDto[]
	readonly conversations: readonly MailConversationDto[]
	readonly selectedInboxId: string | null
	readonly onSelectInbox: (inboxId: string | null) => void
	readonly statusFilter: MailConversationStatus | 'all'
	readonly onSelectStatus: (status: MailConversationStatus | 'all') => void
}

/**
 * Front/Superhuman-grade mobile Mail inbox list with split-inbox tabs, status
 * filters, SLA countdown badges, assignee availability dots, and Compose CTA.
 */
export function MailListView({
	inboxes,
	conversations,
	selectedInboxId,
	onSelectInbox,
	statusFilter,
	onSelectStatus
}: MailListViewProps) {
	const router = useRouter()
	const colors = useHuriroColors()
	const byUser = useMobileAvailabilityStore((s) => s.byUser)
	const livePresence = useMobileAvailabilityStore((s) => s.livePresence)
	const [onlyAssignedToMe, setOnlyAssignedToMe] = useState(false)

	const filtered = useMemo(() => {
		return conversations.filter((c) => {
			if (selectedInboxId && c.inboxId !== selectedInboxId) return false
			if (statusFilter !== 'all' && c.status !== statusFilter) return false
			if (onlyAssignedToMe && !c.assigneeId) return false
			return true
		})
	}, [conversations, onlyAssignedToMe, selectedInboxId, statusFilter])

	const nowMs = Date.now()

	return (
		<View className="flex-1">
			{/* Split-inbox bar + Compose action */}
			<View className="pt-2 pb-1.5 gap-2 border-b" style={{ borderBottomColor: colors.border }}>
				<View className="flex-row items-center justify-between px-4 gap-2">
					<ScrollView
						horizontal
						showsHorizontalScrollIndicator={false}
						contentContainerClassName="gap-2 items-center pe-2"
					>
						<Pill
							label="All Mail"
							active={selectedInboxId === null}
							icon={
								<Mail size={12} color={selectedInboxId === null ? colors.accentForeground : colors.muted} />
							}
							onPress={() => onSelectInbox(null)}
						/>
						{inboxes.map((inbox) => {
							const active = selectedInboxId === inbox.id
							return (
								<Pill
									key={inbox.id}
									label={inbox.name}
									active={active}
									icon={
										inbox.visibility === 'private' ? (
											<Lock size={11} color={active ? colors.accentForeground : colors.muted} />
										) : (
											<Users size={11} color={active ? colors.accentForeground : colors.muted} />
										)
									}
									trailingIcon={
										inbox.openCount > 0 ? (
											<CountBadge count={inbox.openCount} tone={active ? 'neutral' : 'primary'} />
										) : undefined
									}
									onPress={() => onSelectInbox(inbox.id)}
								/>
							)
						})}
					</ScrollView>

					<Pressable
						accessibilityRole="button"
						accessibilityLabel="Compose email"
						hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
						onPress={() => {
							void hapticSelection()
							router.push('/mail/compose' as never)
						}}
						className="h-9 px-3 rounded-full flex-row items-center gap-1.5"
						style={{ backgroundColor: colors.accent }}
					>
						<PenSquare size={13} color={colors.accentForeground} />
						<Text className="text-xs font-semibold" style={{ color: colors.accentForeground }}>
							Compose
						</Text>
					</Pressable>
				</View>

				<ScrollView
					horizontal
					showsHorizontalScrollIndicator={false}
					contentContainerClassName="px-4 py-0.5 gap-2 items-center"
				>
					{STATUS_FILTERS.map((item) => (
						<Pill
							key={item.key}
							label={item.label}
							active={statusFilter === item.key}
							onPress={() => onSelectStatus(item.key)}
						/>
					))}
					<Pill label="Assigned" active={onlyAssignedToMe} onPress={() => setOnlyAssignedToMe((v) => !v)} />
				</ScrollView>
			</View>

			<FlashList
				data={filtered}
				keyExtractor={(item) => item.id}
				contentContainerClassName="p-4 pt-3 pb-24"
				renderItem={({ item }) => {
					const sla = computeSlaBadge(item.slaNextDueAt, item.slaBreachedAt, nowMs)
					const assigneeAvail = item.assigneeId ? byUser[item.assigneeId] : undefined
					const effectiveState = assigneeAvail
						? resolveEffectiveAvailability({
								profile: assigneeAvail,
								windows: assigneeAvail.windows,
								livePresence: livePresence[assigneeAvail.userId]?.status ?? 'offline',
								nowUtcIso: new Date(nowMs).toISOString()
							}).state
						: undefined

					return (
						<Pressable
							onPress={() => {
								void hapticSelection()
								router.push(`/mail/${item.id}` as never)
							}}
							accessibilityRole="button"
							accessibilityLabel={`Mail thread ${item.subject}`}
							className="mb-3 rounded-2xl p-4 gap-2"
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
								<View className="flex-row items-center gap-1.5">
									{sla ? (
										<StatusBadge
											label={sla.label}
											tone={sla.tone === 'danger' ? 'danger' : sla.tone === 'warning' ? 'warning' : 'success'}
											icon={
												<Clock
													size={10}
													color={
														sla.tone === 'danger'
															? colors.danger
															: sla.tone === 'warning'
																? colors.warning
																: colors.success
													}
												/>
											}
										/>
									) : null}
									<StatusBadge
										label={item.status}
										tone={item.status === 'closed' ? 'default' : 'primary'}
										icon={<Mail size={10} color={item.status === 'closed' ? colors.muted : colors.accent} />}
									/>
								</View>
							</View>

							<View className="flex-row items-center justify-between gap-2">
								<Text className="text-xs flex-1" style={{ color: colors.muted }} numberOfLines={1}>
									{item.customerEmail ?? 'External contact'}
								</Text>
								<View className="flex-row items-center gap-2">
									<Text className="text-[11px]" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
										{item.messageCount} {item.messageCount === 1 ? 'msg' : 'msgs'}
									</Text>
									{item.assigneeName ? (
										<UserAvatar name={item.assigneeName} size={22} availability={effectiveState} />
									) : null}
								</View>
							</View>

							<Text className="text-xs leading-4" style={{ color: colors.foreground }} numberOfLines={2}>
								{item.snippet}
							</Text>
						</Pressable>
					)
				}}
				ListEmptyComponent={
					<EmptyStateView
						icon={<Mail size={22} color={colors.muted} />}
						title={t('mobile.inbox.tab.mail')}
						description={t('mobile.mail.no-conversations')}
						actionLabel="Compose email"
						onAction={() => router.push('/mail/compose' as never)}
					/>
				}
			/>
		</View>
	)
}

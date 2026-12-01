import type {
	AgentPrincipalDto,
	AutomationRuleDto,
	BillingSummaryResponse,
	MailAccountDto,
	MeetingQuotaDto
} from '@huriro/contracts'
import { formatMeetingQuotaBanner } from '@huriro/sync-client'
import * as Linking from 'expo-linking'
import { Bot, CreditCard, ExternalLink, Headphones, Mail, Users, Workflow } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { Container } from '../../src/components/app/container'
import { StatusBadge, UserAvatar } from '../../src/components/ui'
import { useMobileRuntime } from '../../src/lib/runtime-context'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../src/lib/theme'
import { useMobileAvailabilityStore } from '../../src/stores/availability-store'
import { useMobileUiStore } from '../../src/stores/mobile-ui-store'

export default function WorkspaceAdminSettingsScreen() {
	const colors = useHuriroColors()
	const { runtime } = useMobileRuntime()
	const session = useMobileUiStore((s) => s.session)
	const openTeammatePeek = useMobileUiStore((s) => s.openTeammatePeek)
	const byUser = useMobileAvailabilityStore((s) => s.byUser)

	const [accounts, setAccounts] = useState<MailAccountDto[]>([])
	const [agents, setAgents] = useState<AgentPrincipalDto[]>([])
	const [rules, setRules] = useState<AutomationRuleDto[]>([])
	const [billing, setBilling] = useState<BillingSummaryResponse | null>(null)
	const [meetingsQuota, setMeetingsQuota] = useState<MeetingQuotaDto | null>(null)

	useEffect(() => {
		if (!runtime || runtime.isPreview) return
		let cancelled = false
		void Promise.all([
			runtime.api.listMailAccounts().catch(() => []),
			runtime.api.listWorkspaceAgents().catch(() => []),
			runtime.api.listAutomationRules().catch(() => []),
			runtime.api.getBillingSummaryReadOnly().catch(() => null),
			runtime.api.getMeetingsQuotaReadOnly().catch(() => null)
		]).then(([accs, ags, rls, bill, mQuota]) => {
			if (cancelled) return
			setAccounts(accs)
			setAgents(ags)
			setRules(rls)
			setBilling(bill)
			setMeetingsQuota(mQuota)
		})
		return () => {
			cancelled = true
		}
	}, [runtime])

	const members = Object.values(byUser)
	const webBaseUrl = (session?.serverUrl ?? 'https://platform.huriro.app').replace(/\/$/, '')

	return (
		<Container padding="md" gap={16}>
			{/* Members Directory */}
			<View
				className="rounded-2xl p-4 gap-3 border"
				style={{ backgroundColor: colors.surface, borderColor: colors.border }}
			>
				<View className="flex-row items-center gap-2">
					<Users size={16} color={colors.accent} />
					<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
						Members ({members.length})
					</Text>
				</View>
				{members.map((m) => (
					<Pressable
						key={m.userId}
						accessibilityRole="button"
						onPress={() => openTeammatePeek(m.userId)}
						className="flex-row items-center justify-between py-1.5"
					>
						<View className="flex-row items-center gap-2.5 flex-1">
							<UserAvatar
								name={m.displayName ?? m.handle ?? 'Member'}
								size={30}
								availability={m.effectiveState}
							/>
							<View className="flex-1">
								<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
									{m.displayName ?? m.handle ?? 'Member'}
								</Text>
								<Text className="text-[11px]" style={{ color: colors.muted }}>
									@{m.handle ?? 'member'} · {m.effectiveState}
								</Text>
							</View>
						</View>
					</Pressable>
				))}
			</View>

			{/* Mailboxes */}
			<View
				className="rounded-2xl p-4 gap-2.5 border"
				style={{ backgroundColor: colors.surface, borderColor: colors.border }}
			>
				<View className="flex-row items-center gap-2">
					<Mail size={16} color={colors.foreground} />
					<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
						Connected Mailboxes ({accounts.length})
					</Text>
				</View>
				{accounts.length === 0 ? (
					<Text className="text-xs" style={{ color: colors.muted }}>
						Connect Gmail, Microsoft Graph, or IMAP mailboxes on web.
					</Text>
				) : (
					accounts.map((acc) => (
						<View key={acc.id} className="flex-row items-center justify-between gap-2 py-1">
							<Text className="text-xs flex-1" style={{ color: colors.foreground }} numberOfLines={1}>
								{acc.address} ({acc.provider})
							</Text>
							<StatusBadge
								label={acc.status}
								tone={acc.status === 'active' ? 'success' : 'warning'}
								icon={<Mail size={10} color={acc.status === 'active' ? colors.success : colors.warning} />}
							/>
						</View>
					))
				)}
			</View>

			{/* Agents & Read-Only Automations */}
			<View
				className="rounded-2xl p-4 gap-2.5 border"
				style={{ backgroundColor: colors.surface, borderColor: colors.border }}
			>
				<View className="flex-row items-center justify-between gap-2">
					<View className="flex-row items-center gap-2">
						<Bot size={16} color={colors.ai} />
						<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
							Agents ({agents.length}) & Automations ({rules.length})
						</Text>
					</View>
				</View>
				{rules.slice(0, 4).map((rule) => (
					<View key={rule.id} className="flex-row items-center justify-between gap-2 py-1">
						<View className="flex-row items-center gap-2 flex-1">
							<Workflow size={13} color={colors.muted} />
							<Text className="text-xs flex-1" style={{ color: colors.foreground }} numberOfLines={1}>
								{rule.name}
							</Text>
						</View>
						<Text className="text-[11px]" style={{ color: rule.enabled ? colors.success : colors.muted }}>
							{rule.enabled ? 'Enabled' : 'Paused'}
						</Text>
					</View>
				))}
				<Pressable
					accessibilityRole="link"
					onPress={() => void Linking.openURL(`${webBaseUrl}/settings/automations`)}
					className="flex-row items-center gap-1.5 pt-1"
				>
					<ExternalLink size={13} color={colors.accent} />
					<Text className="text-xs font-semibold" style={{ color: colors.accent }}>
						Edit visual graph on web
					</Text>
				</Pressable>
			</View>

			{/* Billing & Plan (Strictly Read-Only — Web Checkout Only per ADR-0024) */}
			<View
				className="rounded-2xl p-4 gap-3 border"
				style={{ backgroundColor: colors.surface, borderColor: colors.border }}
			>
				<View className="flex-row items-center justify-between gap-2">
					<View className="flex-row items-center gap-2">
						<CreditCard size={16} color={colors.accent} />
						<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
							Billing & Plan (Read-Only)
						</Text>
					</View>
					<StatusBadge
						label={billing ? billing.subscription.plan.toUpperCase() : 'FREE'}
						tone="primary"
						icon={<CreditCard size={10} color={colors.accent} />}
					/>
				</View>
				{billing ? (
					<Text className="text-xs" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
						Status: {billing.subscription.status} · Seats: {billing.usage.activeSeats}/
						{billing.subscription.seatLimit}
					</Text>
				) : (
					<Text className="text-xs" style={{ color: colors.muted }}>
						Billing and checkout (Polar / IremboPay) are managed exclusively on the web.
					</Text>
				)}
				<Pressable
					accessibilityRole="link"
					onPress={() => void Linking.openURL(`${webBaseUrl}/settings/billing`)}
					className="flex-row items-center justify-center gap-2 rounded-2xl py-3 border min-h-12"
					style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
				>
					<ExternalLink size={14} color={colors.accent} />
					<Text className="text-xs font-semibold" style={{ color: colors.accent }}>
						Manage billing on web
					</Text>
				</Pressable>
			</View>

			{/* Meetings & Huddles Quota (Read-Only — Add-ons & BYOK configured on web) */}
			<View
				className="rounded-2xl p-4 gap-3 border"
				style={{ backgroundColor: colors.surface, borderColor: colors.border }}
			>
				<View className="flex-row items-center justify-between gap-2">
					<View className="flex-row items-center gap-2">
						<Headphones size={16} color={colors.accent} />
						<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
							Meetings & Huddles (Read-Only)
						</Text>
					</View>
					<StatusBadge
						label={meetingsQuota ? formatMeetingQuotaBanner(meetingsQuota).tierBadge : 'OFF'}
						tone={meetingsQuota?.canStartVoice || meetingsQuota?.canStartVideo ? 'success' : 'default'}
						icon={
							<Headphones
								size={10}
								color={
									meetingsQuota?.canStartVoice || meetingsQuota?.canStartVideo ? colors.success : colors.muted
								}
							/>
						}
					/>
				</View>
				{meetingsQuota ? (
					<Text className="text-xs" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
						{formatMeetingQuotaBanner(meetingsQuota).detail}
					</Text>
				) : (
					<Text className="text-xs" style={{ color: colors.muted }}>
						Configure Stream BYOK (self-hosted) or Meetings add-ons (cloud) on the web.
					</Text>
				)}
				<Pressable
					accessibilityRole="link"
					onPress={() => void Linking.openURL(`${webBaseUrl}/settings/meetings`)}
					className="flex-row items-center justify-center gap-2 rounded-2xl py-3 border min-h-12"
					style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
				>
					<ExternalLink size={14} color={colors.accent} />
					<Text className="text-xs font-semibold" style={{ color: colors.accent }}>
						Manage meetings settings on web
					</Text>
				</Pressable>
			</View>
		</Container>
	)
}

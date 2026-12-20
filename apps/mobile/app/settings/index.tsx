import Constants from 'expo-constants'
import * as Linking from 'expo-linking'
import { useRouter } from 'expo-router'
import {
	Bell,
	Building2,
	CalendarClock,
	ChevronRight,
	Database,
	ExternalLink,
	FileText,
	Globe,
	HelpCircle,
	Info,
	Palette,
	Shield,
	Users
} from 'lucide-react-native'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { Container } from '../../src/components/app/container'
import { hapticSelection } from '../../src/lib/haptics'
import { useHuriroColors } from '../../src/lib/theme'
import { useMobileUiStore } from '../../src/stores/mobile-ui-store'

interface SettingsRowItem {
	readonly href?: string
	readonly externalUrl?: string
	readonly title: string
	readonly subtitle: string
	readonly icon: React.ReactNode
}

function SettingsGroup({
	title,
	rows
}: {
	readonly title: string
	readonly rows: readonly SettingsRowItem[]
}) {
	const router = useRouter()
	const colors = useHuriroColors()

	return (
		<View className="gap-2">
			<Text className="text-xs font-semibold px-1" style={{ color: colors.muted }}>
				{title}
			</Text>
			<View
				className="rounded-2xl overflow-hidden"
				style={{
					backgroundColor: colors.surface,
					borderWidth: StyleSheet.hairlineWidth,
					borderColor: colors.border
				}}
			>
				{rows.map((row, idx) => (
					<Pressable
						key={row.title}
						accessibilityRole={row.externalUrl ? 'link' : 'button'}
						disabled={!row.href && !row.externalUrl}
						onPress={() => {
							void hapticSelection()
							if (row.externalUrl) {
								void Linking.openURL(row.externalUrl)
							} else if (row.href) {
								router.push(row.href as never)
							}
						}}
						className="flex-row items-center gap-3 px-4 py-3.5 min-h-13"
						style={
							idx > 0
								? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }
								: undefined
						}
					>
						<View
							className="h-9 w-9 rounded-xl items-center justify-center"
							style={{ backgroundColor: colors.surfaceSecondary }}
						>
							{row.icon}
						</View>
						<View className="flex-1">
							<Text className="text-sm font-medium" style={{ color: colors.foreground }}>
								{row.title}
							</Text>
							<Text className="text-xs" style={{ color: colors.muted }} numberOfLines={1}>
								{row.subtitle}
							</Text>
						</View>
						{row.externalUrl ? (
							<ExternalLink size={15} color={colors.muted} />
						) : row.href ? (
							<ChevronRight size={16} color={colors.muted} />
						) : null}
					</Pressable>
				))}
			</View>
		</View>
	)
}

export default function SettingsHubScreen() {
	const colors = useHuriroColors()
	const session = useMobileUiStore((s) => s.session)
	const density = useMobileUiStore((s) => s.density)
	const contrast = useMobileUiStore((s) => s.contrast)
	const locale = useMobileUiStore((s) => s.locale)
	const biometricLockEnabled = useMobileUiStore((s) => s.biometricLockEnabled)

	const personalRows: readonly SettingsRowItem[] = [
		{
			href: '/settings/availability',
			title: 'Profile & Availability',
			subtitle: 'Status, DND, working hours & scheduled OOO',
			icon: <CalendarClock size={17} color={colors.accent} />
		},
		{
			href: '/settings/notifications',
			title: 'Notifications & Quiet Hours',
			subtitle: 'Push alerts, chat level & quiet schedule',
			icon: <Bell size={17} color={colors.foreground} />
		},
		{
			href: '/settings/appearance',
			title: 'Appearance & Accessibility',
			subtitle: `${contrast} contrast · ${density} density`,
			icon: <Palette size={17} color={colors.foreground} />
		},
		{
			href: '/settings/language',
			title: 'Language & Region',
			subtitle: `Active locale: ${locale.toUpperCase()}`,
			icon: <Globe size={17} color={colors.foreground} />
		},
		{
			href: '/settings/security',
			title: 'Security & Biometrics',
			subtitle: biometricLockEnabled ? 'App lock enabled' : 'App lock off · active session',
			icon: <Shield size={17} color={colors.foreground} />
		},
		{
			href: '/settings/offline',
			title: 'Offline Storage & Sync',
			subtitle: 'SQLite replica inspector & outbox tools',
			icon: <Database size={17} color={colors.foreground} />
		}
	]

	const workspaceRows: readonly SettingsRowItem[] = [
		{
			href: '/settings/workspaces',
			title: 'Workspaces & Servers',
			subtitle: session?.workspaceName ?? 'Huriro Preview',
			icon: <Building2 size={17} color={colors.foreground} />
		},
		{
			href: '/settings/workspace-admin',
			title: 'Members, Agents & Billing',
			subtitle: 'Directory, mailboxes, automations & read-only plan',
			icon: <Users size={17} color={colors.foreground} />
		}
	]

	const appVersion = Constants.expoConfig?.version ?? '1.2.2'
	const aboutRows: readonly SettingsRowItem[] = [
		{
			externalUrl: 'https://huriro.xyz/privacy',
			title: 'Privacy Policy',
			subtitle: 'huriro.xyz/privacy',
			icon: <Shield size={17} color={colors.foreground} />
		},
		{
			externalUrl: 'https://huriro.xyz/terms',
			title: 'Terms of Service',
			subtitle: 'huriro.xyz/terms',
			icon: <FileText size={17} color={colors.foreground} />
		},
		{
			externalUrl: 'https://huriro.xyz',
			title: 'Help & Docs',
			subtitle: 'huriro.xyz',
			icon: <HelpCircle size={17} color={colors.foreground} />
		},
		{
			title: 'App Version',
			subtitle: `Huriro Mobile v${appVersion}`,
			icon: <Info size={17} color={colors.muted} />
		}
	]

	return (
		<Container padding="md" gap={18}>
			<SettingsGroup title="Personal" rows={personalRows} />
			<SettingsGroup title="Workspace" rows={workspaceRows} />
			<SettingsGroup title="About & Legal" rows={aboutRows} />
		</Container>
	)
}

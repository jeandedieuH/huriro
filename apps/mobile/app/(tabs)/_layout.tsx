import { t } from '@huriro/i18n'
import { useCollectionItems, useSyncEngine, useSyncInvalidation } from '@huriro/sync-client'
import { BlurView } from 'expo-blur'
import { Redirect, Tabs, useRouter } from 'expo-router'
import { CheckSquare, FileText, Inbox, MessageSquare, Search, Settings, Sparkles } from 'lucide-react-native'
import { useCallback, useEffect, useMemo } from 'react'
import { Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import {
	type ChatTabBadgeSummary,
	computeChatTabBadges,
	computeInboxTabBadges,
	GlobalSheets,
	type InboxTabBadgeSummary,
	OfflinePill,
	QuickCaptureFab,
	type TabBadgeTone,
	TopChrome
} from '../../src/components/shell'
import { CountBadge, TileMark } from '../../src/components/ui'
import { useMobileChatState } from '../../src/lib/chat-hooks'
import { hapticSelection } from '../../src/lib/haptics'
import { useMobileRuntime } from '../../src/lib/runtime-context'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../src/lib/theme'
import { type MobileTabKey, useMobileUiStore } from '../../src/stores/mobile-ui-store'

// On Android the tab bar is in normal layout flow (not absolute like iOS), and the FAB is
// positioned against the full container, so it must clear the bar (~64 label+icon) plus a 16 gap.
// Safe-area bottom inset is added separately inside QuickCaptureFab.
const ANDROID_TAB_BAR_CLEARANCE = 80

function TabletNavigationRail({
	activeTab,
	inboxBadge,
	chatBadge
}: {
	readonly activeTab: MobileTabKey
	readonly inboxBadge: InboxTabBadgeSummary
	readonly chatBadge: ChatTabBadgeSummary
}) {
	const router = useRouter()
	const insets = useSafeAreaInsets()
	const colors = useHuriroColors()
	const openSheet = useMobileUiStore((s) => s.openSheet)
	const setLastActiveTab = useMobileUiStore((s) => s.setLastActiveTab)

	const navItems: Array<{
		readonly key: MobileTabKey
		readonly label: string
		readonly accessibilityLabel?: string
		readonly badge?: number
		readonly badgeTone?: TabBadgeTone
		readonly renderIcon: (color: string) => React.ReactNode
	}> = [
		{
			key: 'inbox',
			label: t('mobile.tabs.inbox'),
			accessibilityLabel: inboxBadge.accessibilityLabel,
			badge: inboxBadge.totalCount,
			badgeTone: inboxBadge.tone,
			renderIcon: (color) => <Inbox size={16} color={color} />
		},
		{
			key: 'tasks',
			label: t('mobile.tabs.tasks'),
			renderIcon: (color) => <CheckSquare size={16} color={color} />
		},
		{
			key: 'docs',
			label: t('mobile.tabs.docs'),
			renderIcon: (color) => <FileText size={16} color={color} />
		},
		{
			key: 'chat',
			label: t('mobile.tabs.chat'),
			accessibilityLabel: chatBadge.accessibilityLabel,
			badge: chatBadge.totalCount,
			badgeTone: chatBadge.tone,
			renderIcon: (color) => <MessageSquare size={16} color={color} />
		}
	]

	return (
		<View
			className="w-18 items-center justify-between border-e py-3"
			style={{
				paddingTop: Math.max(insets.top, 12) + 4,
				paddingBottom: Math.max(insets.bottom, 12),
				backgroundColor: colors.surface,
				borderEndColor: colors.border
			}}
		>
			<View className="items-center gap-4">
				<Pressable
					accessibilityRole="button"
					accessibilityLabel="Workspace switcher"
					onPress={() => {
						void hapticSelection()
						openSheet('workspace')
					}}
					className="h-11 w-11 rounded-2xl items-center justify-center"
					style={{ backgroundColor: colors.surfaceSecondary }}
				>
					<TileMark size={22} activePillar={activeTab} />
				</Pressable>

				<View className="items-center gap-2 pt-2">
					{navItems.map((item) => {
						const active = activeTab === item.key
						const iconColor = active ? colors.accent : colors.muted
						return (
							<Pressable
								key={item.key}
								accessibilityRole="tab"
								accessibilityLabel={item.accessibilityLabel ?? item.label}
								accessibilityState={{ selected: active }}
								onPress={() => {
									void hapticSelection()
									setLastActiveTab(item.key)
									router.replace(`/(tabs)/${item.key}` as never)
								}}
								className="w-14 py-2 rounded-2xl items-center gap-1 relative"
								style={{
									backgroundColor: active ? `${colors.accent}18` : 'transparent'
								}}
							>
								{item.renderIcon(iconColor)}
								<Text numberOfLines={1} className="text-[10px] font-medium" style={{ color: iconColor }}>
									{item.label}
								</Text>
								{item.badge && item.badge > 0 ? (
									<View className="absolute top-1 inset-e-1">
										<CountBadge count={item.badge} tone={item.badgeTone ?? 'primary'} />
									</View>
								) : null}
							</Pressable>
						)
					})}
				</View>
			</View>

			<View className="items-center gap-2.5">
				<Pressable
					accessibilityRole="button"
					accessibilityLabel="Search"
					onPress={() => openSheet('search')}
					className="h-11 w-11 rounded-full items-center justify-center"
					style={{ backgroundColor: colors.surfaceSecondary }}
				>
					<Search size={18} color={colors.foreground} />
				</Pressable>
				<Pressable
					accessibilityRole="button"
					accessibilityLabel="Ask Huriro AI"
					onPress={() => openSheet('ai')}
					className="h-11 w-11 rounded-full items-center justify-center"
					style={{
						backgroundColor: `${colors.ai}1c`,
						borderWidth: 1,
						borderColor: `${colors.ai}45`
					}}
				>
					<Sparkles size={18} color={colors.ai} />
				</Pressable>
				<Pressable
					accessibilityRole="button"
					accessibilityLabel="Settings"
					onPress={() => router.push('/settings' as never)}
					className="h-11 w-11 rounded-full items-center justify-center"
					style={{ backgroundColor: colors.surfaceSecondary }}
				>
					<Settings size={18} color={colors.foreground} />
				</Pressable>
			</View>
		</View>
	)
}

function TabLayoutInner() {
	const { runtime } = useMobileRuntime()
	const engine = useSyncEngine()
	const chatState = useMobileChatState()
	const colors = useHuriroColors()
	const { width } = useWindowDimensions()
	const isTablet = width >= 768

	const lastActiveTab = useMobileUiStore((s) => s.lastActiveTab)
	const setLastActiveTab = useMobileUiStore((s) => s.setLastActiveTab)
	const openSheet = useMobileUiStore((s) => s.openSheet)
	const pendingApprovalsCount = useMobileUiStore((s) => s.pendingApprovalsCount)
	const setPendingApprovalsCount = useMobileUiStore((s) => s.setPendingApprovalsCount)

	// Hydrate pending approvals before Inbox is opened (preview mode updates the store in Inbox).
	const refreshPendingApprovals = useCallback(() => {
		if (!runtime || runtime.isPreview) return
		void runtime.api
			.listApprovals('pending')
			.then((list) => setPendingApprovalsCount(list.length))
			.catch(() => {})
	}, [runtime, setPendingApprovalsCount])

	useEffect(() => {
		refreshPendingApprovals()
	}, [refreshPendingApprovals])

	useSyncInvalidation((change) => change.entity === 'agent_approval', refreshPendingApprovals)

	const notifications = useCollectionItems(engine.collections.notifications)
	const inboxLabel = t('mobile.tabs.inbox')
	const chatLabel = t('mobile.tabs.chat')

	const inboxBadge = useMemo(
		() => computeInboxTabBadges(notifications, pendingApprovalsCount, inboxLabel),
		[notifications, pendingApprovalsCount, inboxLabel]
	)
	const chatBadge = useMemo(
		() => computeChatTabBadges(chatState.channels, chatState.subscribedThreads, chatLabel),
		[chatState.channels, chatState.subscribedThreads, chatLabel]
	)

	return (
		<View className="flex-1 flex-row" style={{ backgroundColor: colors.background }}>
			{isTablet ? (
				<TabletNavigationRail activeTab={lastActiveTab} inboxBadge={inboxBadge} chatBadge={chatBadge} />
			) : null}

			<View className="flex-1">
				<TopChrome activePillar={lastActiveTab} showWorkspacePill={!isTablet} />
				<OfflinePill />

				<View className="flex-1">
					<Tabs
						screenOptions={{
							headerShown: false,
							sceneStyle: { backgroundColor: colors.background },
							tabBarShowLabel: true,
							tabBarActiveTintColor: colors.accent,
							tabBarInactiveTintColor: colors.muted,
							tabBarLabelStyle: {
								fontSize: 11,
								fontWeight: '600'
							},
							...(Platform.OS === 'ios' && !isTablet
								? {
										tabBarBackground: () => (
											<BlurView
												intensity={80}
												tint={colors.isDark ? 'dark' : 'light'}
												style={StyleSheet.absoluteFill}
											/>
										)
									}
								: {}),
							tabBarStyle: isTablet
								? { display: 'none' }
								: {
										position: Platform.OS === 'ios' ? 'absolute' : 'relative',
										backgroundColor: Platform.OS === 'ios' ? 'transparent' : colors.surface,
										borderTopColor: colors.border,
										borderTopWidth: StyleSheet.hairlineWidth,
										elevation: 0
									}
						}}
						screenListeners={{
							focus: (e) => {
								const routeName = e.target?.split('-')[0]
								if (
									routeName === 'inbox' ||
									routeName === 'tasks' ||
									routeName === 'chat' ||
									routeName === 'docs'
								) {
									setLastActiveTab(routeName)
								}
							}
						}}
					>
						<Tabs.Screen
							name="inbox"
							options={{
								title: inboxLabel,
								tabBarAccessibilityLabel: inboxBadge.accessibilityLabel,
								...(inboxBadge.label ? { tabBarBadge: inboxBadge.label } : {}),
								tabBarBadgeStyle: {
									backgroundColor: inboxBadge.tone === 'ai' ? colors.ai : colors.accent,
									color: inboxBadge.tone === 'ai' ? '#06141a' : colors.accentForeground,
									...TABULAR_NUMS_STYLE
								},
								tabBarIcon: ({ color, size }) => <Inbox size={size} color={color} />
							}}
						/>
						<Tabs.Screen
							name="tasks"
							options={{
								title: t('mobile.tabs.tasks'),
								tabBarIcon: ({ color, size }) => <CheckSquare size={size} color={color} />
							}}
						/>
						<Tabs.Screen
							name="docs"
							options={{
								title: t('mobile.tabs.docs'),
								tabBarIcon: ({ color, size }) => <FileText size={size} color={color} />
							}}
						/>
						<Tabs.Screen
							name="chat"
							options={{
								title: chatLabel,
								tabBarAccessibilityLabel: chatBadge.accessibilityLabel,
								...(chatBadge.label ? { tabBarBadge: chatBadge.label } : {}),
								tabBarBadgeStyle: {
									backgroundColor: colors.accent,
									color: colors.accentForeground,
									...TABULAR_NUMS_STYLE
								},
								tabBarIcon: ({ color, size }) => <MessageSquare size={size} color={color} />
							}}
						/>
					</Tabs>
				</View>

				<QuickCaptureFab
					activePillar={lastActiveTab}
					bottomOffset={isTablet ? 20 : Platform.OS === 'ios' ? 76 : ANDROID_TAB_BAR_CLEARANCE}
					onPrimaryPress={() => openSheet('quick-capture')}
				/>
				<GlobalSheets />
			</View>
		</View>
	)
}

export default function TabsLayout() {
	const { runtime, loading } = useMobileRuntime()
	if (!loading && !runtime) {
		return <Redirect href={'/(auth)/sign-in' as never} />
	}
	if (!runtime) return null

	return <TabLayoutInner />
}

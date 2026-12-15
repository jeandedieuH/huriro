import { resolveEffectiveAvailability } from '@huriro/domain'
import { t } from '@huriro/i18n'
import { useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import { useRouter } from 'expo-router'
import {
	ArrowRight,
	Building2,
	Check,
	CheckSquare,
	FileText,
	LogOut,
	Mail,
	MessageSquare,
	Mic,
	Moon,
	Plus,
	Settings,
	Sparkles,
	Sun
} from 'lucide-react-native'
import { useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { Uniwind, useUniwind } from 'uniwind'
import { hapticLight, hapticSelection, hapticSuccess } from '../../lib/haptics'
import { useMobileRuntime } from '../../lib/runtime-context'
import { useHuriroColors } from '../../lib/theme'
import { useMobileAvailabilityStore } from '../../stores/availability-store'
import { useMobileUiStore } from '../../stores/mobile-ui-store'
import { AiAssistantSheet } from '../ai/ai-assistant-sheet'
import { MobileAvailabilityChip } from '../availability/mobile-availability-dot'
import { QuickAvailabilityCard } from '../availability/quick-availability-card'
import { TeammatePeekSheet } from '../availability/teammate-peek-sheet'
import { UniversalSearchSheet } from '../search/universal-search-sheet'
import { OutboxInspectorSheet } from '../sync/outbox-inspector-sheet'
import { ModalSheet } from '../ui'

/**
 * Hosts Huriro's global sheets triggered from TopChrome, OfflinePill, and QuickCaptureFab:
 * Quick Capture · Universal Search · Cyan AI Assistant · Account & Availability · Workspace Switcher · Outbox/Conflicts · Teammate Peek.
 */
export function GlobalSheets() {
	const activeSheet = useMobileUiStore((s) => s.activeSheet)
	const closeSheet = useMobileUiStore((s) => s.closeSheet)

	return (
		<>
			{activeSheet !== 'none' ? (
				<>
					<QuickCaptureSheet visible={activeSheet === 'quick-capture'} onClose={closeSheet} />
					<UniversalSearchSheet visible={activeSheet === 'search'} onClose={closeSheet} />
					<AiAssistantSheet visible={activeSheet === 'ai'} onClose={closeSheet} />
					<AccountHubSheet visible={activeSheet === 'account'} onClose={closeSheet} />
					<WorkspaceSwitcherSheet visible={activeSheet === 'workspace'} onClose={closeSheet} />
					<OutboxInspectorSheet visible={activeSheet === 'outbox'} onClose={closeSheet} />
				</>
			) : null}
			<TeammatePeekSheet />
		</>
	)
}

function QuickCaptureSheet({
	visible,
	onClose
}: {
	readonly visible: boolean
	readonly onClose: () => void
}) {
	const router = useRouter()
	const engine = useSyncEngine()
	const colors = useHuriroColors()
	const openSheet = useMobileUiStore((s) => s.openSheet)
	const projects = useCollectionItems(engine.collections.projects)

	const [taskTitle, setTaskTitle] = useState('')
	const [saving, setSaving] = useState(false)
	// quick capture targets an ACTIVE project — explicit choice when
	// several exist, never the first project's blind fallback.
	const activeProjects = projects.filter((proj) => proj.archivedAt === null)
	const [quickProjectId, setQuickProjectId] = useState<string | null>(null)
	const quickProject =
		activeProjects.length === 1
			? activeProjects[0]
			: activeProjects.find((proj) => proj.id === quickProjectId)

	async function handleCreateQuickTask() {
		const title = taskTitle.trim()
		if (!title || !quickProject || saving) return
		setSaving(true)
		try {
			const created = await engine.createTask({
				projectId: quickProject.id,
				title,
				priority: 2
			})
			void hapticSuccess()
			setTaskTitle('')
			onClose()
			router.push(`/task/${created.id}` as never)
		} finally {
			setSaving(false)
		}
	}

	async function handleCreateQuickDoc() {
		if (saving) return
		setSaving(true)
		try {
			const slug = `note-${Date.now()}`
			await engine.createDocPage({
				title: 'Untitled mobile note',
				slug
			})
			void hapticSuccess()
			onClose()
			router.push(`/doc/${slug}` as never)
		} finally {
			setSaving(false)
		}
	}

	const actions = [
		{
			key: 'task',
			label: 'Triage / Tasks',
			icon: <CheckSquare size={18} color={colors.accent} />,
			onPress: () => {
				onClose()
				router.push('/(tabs)/tasks' as never)
			}
		},
		{
			key: 'doc',
			label: 'New Doc',
			icon: <FileText size={18} color={colors.foreground} />,
			onPress: () => void handleCreateQuickDoc()
		},
		{
			key: 'chat',
			label: 'Send Message',
			icon: <MessageSquare size={18} color={colors.foreground} />,
			onPress: () => {
				onClose()
				router.push('/(tabs)/chat' as never)
			}
		},
		{
			key: 'mail',
			label: 'Inbox & Mail',
			icon: <Mail size={18} color={colors.foreground} />,
			onPress: () => {
				onClose()
				router.push('/(tabs)/inbox' as never)
			}
		},
		{
			key: 'voice',
			label: 'Voice Note',
			icon: <Mic size={18} color={colors.foreground} />,
			onPress: () => {
				onClose()
				router.push('/(tabs)/chat?recordVoice=1' as never)
			}
		},
		{
			key: 'ai',
			label: 'Ask Huriro AI',
			icon: <Sparkles size={18} color={colors.ai} />,
			isAi: true,
			onPress: () => {
				void hapticSelection()
				openSheet('ai')
			}
		}
	]

	return (
		<ModalSheet
			visible={visible}
			title="Quick Capture"
			subtitle="Instant offline-first creation"
			onClose={onClose}
		>
			<View className="gap-4">
				{/* Fast 2-second task capture */}
				<View
					className="rounded-2xl p-3 gap-2.5 border"
					style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
				>
					<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
						Capture task to {quickProject?.name ?? 'a project'}
					</Text>
					{activeProjects.length > 1 ? (
						<View className="flex-row flex-wrap gap-1.5">
							{activeProjects.map((proj) => {
								const active = quickProjectId === proj.id
								return (
									<Pressable
										key={proj.id}
										accessibilityRole="button"
										onPress={() => setQuickProjectId(proj.id)}
										className="rounded-full px-3 py-1.5 border"
										style={{
											backgroundColor: active ? `${colors.accent}14` : colors.surface,
											borderColor: active ? colors.accent : colors.border
										}}
									>
										<Text className="text-xs font-medium" style={{ color: colors.foreground }}>
											{proj.name}
										</Text>
									</Pressable>
								)
							})}
						</View>
					) : null}
					<View className="flex-row items-center gap-2">
						<TextInput
							value={taskTitle}
							onChangeText={setTaskTitle}
							placeholder="What needs doing?"
							placeholderTextColor={colors.inkTertiary}
							returnKeyType="done"
							onSubmitEditing={() => void handleCreateQuickTask()}
							className="flex-1 text-sm py-2 px-3 rounded-xl"
							style={{
								color: colors.foreground,
								backgroundColor: colors.surface,
								borderWidth: 1,
								borderColor: colors.border
							}}
						/>
						<Pressable
							accessibilityRole="button"
							accessibilityLabel="Create task"
							disabled={!taskTitle.trim() || !quickProject || saving}
							onPress={() => void handleCreateQuickTask()}
							className="h-11 px-4 rounded-xl items-center justify-center"
							style={{
								backgroundColor: taskTitle.trim() && quickProject ? colors.accent : colors.border
							}}
						>
							<Plus size={18} color={colors.accentForeground} />
						</Pressable>
					</View>
				</View>

				<View className="flex-row flex-wrap gap-2.5">
					{actions.map((action) => (
						<Pressable
							key={action.key}
							accessibilityRole="button"
							onPress={() => {
								void hapticLight()
								action.onPress()
							}}
							className="w-[48%] rounded-2xl p-3.5 gap-2 border min-h-20 justify-between"
							style={{
								backgroundColor: action.isAi ? `${colors.ai}14` : colors.surfaceSecondary,
								borderColor: action.isAi ? `${colors.ai}45` : colors.border
							}}
						>
							{action.icon}
							<Text
								className="text-xs font-semibold"
								style={{ color: action.isAi ? colors.ai : colors.foreground }}
							>
								{action.label}
							</Text>
						</Pressable>
					))}
				</View>
			</View>
		</ModalSheet>
	)
}

function AccountHubSheet({ visible, onClose }: { readonly visible: boolean; readonly onClose: () => void }) {
	const router = useRouter()
	const { signOut } = useMobileRuntime()
	const colors = useHuriroColors()
	const { theme } = useUniwind()
	const session = useMobileUiStore((s) => s.session)
	const myAvailability = useMobileAvailabilityStore((s) => s.myAvailability)
	const livePresence = useMobileAvailabilityStore((s) => s.livePresence)

	const displayName = session?.displayName ?? 'Huriro Preview'
	const effectiveState = myAvailability
		? resolveEffectiveAvailability({
				profile: myAvailability,
				windows: myAvailability.windows,
				livePresence: livePresence[myAvailability.userId]?.status ?? 'offline',
				nowUtcIso: new Date().toISOString()
			}).state
		: 'available'

	return (
		<ModalSheet
			visible={visible}
			title={displayName}
			subtitle={session?.email || 'Offline SQLite Demo'}
			headerRight={<MobileAvailabilityChip state={effectiveState} />}
			onClose={onClose}
		>
			<View className="gap-3">
				<QuickAvailabilityCard onNavigate={onClose} />

				{/* Quick Navigation Rows */}
				<Pressable
					accessibilityRole="button"
					onPress={() => {
						onClose()
						router.push('/settings' as never)
					}}
					className="flex-row items-center justify-between rounded-2xl px-4 py-3.5 border min-h-12"
					style={{ backgroundColor: colors.surface, borderColor: colors.border }}
				>
					<View className="flex-row items-center gap-3">
						<Settings size={18} color={colors.foreground} />
						<Text className="text-sm font-medium" style={{ color: colors.foreground }}>
							Settings & Preferences
						</Text>
					</View>
					<ArrowRight size={15} color={colors.muted} />
				</Pressable>

				<Pressable
					accessibilityRole="button"
					onPress={() => {
						void hapticSelection()
						Uniwind.setTheme(theme === 'dark' ? 'light' : 'dark')
					}}
					className="flex-row items-center justify-between rounded-2xl px-4 py-3.5 border min-h-12"
					style={{ backgroundColor: colors.surface, borderColor: colors.border }}
				>
					<View className="flex-row items-center gap-3">
						{theme === 'dark' ? (
							<Sun size={18} color={colors.foreground} />
						) : (
							<Moon size={18} color={colors.foreground} />
						)}
						<Text className="text-sm font-medium" style={{ color: colors.foreground }}>
							Switch to {theme === 'dark' ? 'Light' : 'Dark'} mode
						</Text>
					</View>
				</Pressable>

				<Pressable
					accessibilityRole="button"
					onPress={() => {
						void signOut().then(() => {
							onClose()
							router.replace('/(auth)/sign-in' as never)
						})
					}}
					className="flex-row items-center gap-3 rounded-2xl px-4 py-3.5 border min-h-12"
					style={{ backgroundColor: `${colors.danger}10`, borderColor: `${colors.danger}35` }}
				>
					<LogOut size={18} color={colors.danger} />
					<Text className="text-sm font-semibold" style={{ color: colors.danger }}>
						Sign out & wipe local replica
					</Text>
				</Pressable>
			</View>
		</ModalSheet>
	)
}

function WorkspaceSwitcherSheet({
	visible,
	onClose
}: {
	readonly visible: boolean
	readonly onClose: () => void
}) {
	const router = useRouter()
	const colors = useHuriroColors()
	const session = useMobileUiStore((s) => s.session)
	const isPreview = useMobileUiStore((s) => s.isPreview)

	return (
		<ModalSheet
			visible={visible}
			title="Workspaces & Servers"
			subtitle={session?.serverUrl ?? 'Offline Demo Mode'}
			onClose={onClose}
		>
			<View className="gap-3">
				<View
					className="flex-row items-center justify-between rounded-2xl p-4 border"
					style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.accent }}
				>
					<View className="flex-row items-center gap-3 flex-1">
						<Building2 size={18} color={colors.accent} />
						<View className="flex-1">
							<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
								{isPreview ? 'Huriro Demo Workspace' : (session?.workspaceName ?? session?.workspaceId)}
							</Text>
							<Text className="text-xs" style={{ color: colors.muted }}>
								{session?.serverUrl ?? 'Local SQLite Replica'}
							</Text>
						</View>
					</View>
					<Check size={17} color={colors.accent} />
				</View>

				{session && !isPreview ? (
					<Pressable
						accessibilityRole="button"
						onPress={() => {
							onClose()
							router.push('/settings/workspaces' as never)
						}}
						className="flex-row items-center justify-between rounded-2xl px-4 py-3.5 border min-h-12"
						style={{ backgroundColor: colors.surface, borderColor: colors.border }}
					>
						<Text className="text-sm font-medium" style={{ color: colors.foreground }}>
							{t('mobile.workspaces.switch')} / Add workspace
						</Text>
						<ArrowRight size={15} color={colors.muted} />
					</Pressable>
				) : null}
			</View>
		</ModalSheet>
	)
}

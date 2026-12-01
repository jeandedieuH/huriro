import { resolveEffectiveAvailability } from '@huriro/domain'
import { t } from '@huriro/i18n'
import { useCollectionItems, useSyncConflicts, useSyncEngine, useSyncStatus } from '@huriro/sync-client'
import { useRouter } from 'expo-router'
import {
	ArrowRight,
	Building2,
	Check,
	CheckSquare,
	FileText,
	Inbox,
	LogOut,
	Mail,
	MessageSquare,
	Mic,
	Moon,
	Plus,
	RefreshCw,
	Search,
	Settings,
	Sparkles,
	Sun
} from 'lucide-react-native'
import { useMemo, useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { Uniwind, useUniwind } from 'uniwind'
import { hapticLight, hapticSelection, hapticSuccess } from '../../lib/haptics'
import { useMobileRuntime } from '../../lib/runtime-context'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../lib/theme'
import { useMobileAvailabilityStore } from '../../stores/availability-store'
import { useMobileUiStore } from '../../stores/mobile-ui-store'
import { MobileAvailabilityChip } from '../availability/mobile-availability-dot'
import { ModalSheet, Pill, StatusBadge } from '../ui'

/**
 * Hosts Huriro's global sheets triggered from TopChrome, OfflinePill, and QuickCaptureFab:
 * Quick Capture · Universal Search · Cyan AI Assistant · Account & Availability · Workspace Switcher · Outbox/Conflicts.
 */
export function GlobalSheets() {
	const activeSheet = useMobileUiStore((s) => s.activeSheet)
	const closeSheet = useMobileUiStore((s) => s.closeSheet)

	if (activeSheet === 'none') return null

	return (
		<>
			<QuickCaptureSheet visible={activeSheet === 'quick-capture'} onClose={closeSheet} />
			<UniversalSearchSheet visible={activeSheet === 'search'} onClose={closeSheet} />
			<AiAssistantSheet visible={activeSheet === 'ai'} onClose={closeSheet} />
			<AccountHubSheet visible={activeSheet === 'account'} onClose={closeSheet} />
			<WorkspaceSwitcherSheet visible={activeSheet === 'workspace'} onClose={closeSheet} />
			<OutboxInspectorSheet visible={activeSheet === 'outbox'} onClose={closeSheet} />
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

	const [issueTitle, setIssueTitle] = useState('')
	const [saving, setSaving] = useState(false)

	async function handleCreateQuickIssue() {
		const title = issueTitle.trim()
		const project = projects[0]
		if (!title || !project || saving) return
		setSaving(true)
		try {
			const created = await engine.createIssue({
				projectId: project.id,
				title,
				priority: 2
			})
			void hapticSuccess()
			setIssueTitle('')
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
			key: 'issue',
			label: 'Triage / Issues',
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
				router.push('/(tabs)/chat' as never)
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
				{/* Fast 2-second issue capture */}
				<View
					className="rounded-2xl p-3 gap-2.5 border"
					style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
				>
					<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
						Capture issue to {projects[0]?.name ?? 'default project'}
					</Text>
					<View className="flex-row items-center gap-2">
						<TextInput
							value={issueTitle}
							onChangeText={setIssueTitle}
							placeholder="What needs doing?"
							placeholderTextColor={colors.inkTertiary}
							returnKeyType="done"
							onSubmitEditing={() => void handleCreateQuickIssue()}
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
							accessibilityLabel="Create issue"
							disabled={!issueTitle.trim() || !projects[0] || saving}
							onPress={() => void handleCreateQuickIssue()}
							className="h-11 px-4 rounded-xl items-center justify-center"
							style={{
								backgroundColor: issueTitle.trim() && projects[0] ? colors.accent : colors.border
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

function UniversalSearchSheet({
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

	const issues = useCollectionItems(engine.collections.issues).filter((i) => i.deletedAt === null)
	const docs = useCollectionItems(engine.collections.docPages).filter((d) => d.archivedAt === null)
	const notifications = useCollectionItems(engine.collections.notifications).filter(
		(n) => n.archivedAt === null
	)

	const [query, setQuery] = useState('')
	const [scope, setScope] = useState<'all' | 'issues' | 'docs' | 'inbox'>('all')

	const results = useMemo(() => {
		const q = query.trim().toLowerCase()
		const items: Array<{
			readonly id: string
			readonly kind: 'issue' | 'doc' | 'inbox'
			readonly title: string
			readonly subtitle: string
			readonly href: string
		}> = []

		if (scope === 'all' || scope === 'issues') {
			for (const issue of issues) {
				if (!q || issue.title.toLowerCase().includes(q) || issue.identifier.toLowerCase().includes(q)) {
					items.push({
						id: `issue-${issue.id}`,
						kind: 'issue',
						title: issue.title,
						subtitle: `${issue.identifier} · Issue`,
						href: `/task/${issue.id}`
					})
				}
			}
		}

		if (scope === 'all' || scope === 'docs') {
			for (const doc of docs) {
				if (!q || doc.title.toLowerCase().includes(q) || doc.slug.toLowerCase().includes(q)) {
					items.push({
						id: `doc-${doc.id}`,
						kind: 'doc',
						title: doc.title,
						subtitle: `/${doc.slug} · Doc`,
						href: `/doc/${doc.slug}`
					})
				}
			}
		}

		if (scope === 'all' || scope === 'inbox') {
			for (const notif of notifications) {
				if (!q || notif.title.toLowerCase().includes(q)) {
					items.push({
						id: `notif-${notif.id}`,
						kind: 'inbox',
						title: notif.title,
						subtitle: notif.body ?? 'Inbox item',
						href: '/(tabs)/inbox'
					})
				}
			}
		}

		return items.slice(0, 16)
	}, [docs, issues, notifications, query, scope])

	return (
		<ModalSheet
			visible={visible}
			title="Search & Commands"
			subtitle="Instant local replica + quick jump"
			onClose={onClose}
		>
			<View className="gap-3">
				<View
					className="flex-row items-center gap-2 rounded-2xl px-3.5 py-2.5 border"
					style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
				>
					<Search size={16} color={colors.muted} />
					<TextInput
						autoFocus
						value={query}
						onChangeText={setQuery}
						placeholder="Search issues, docs, inbox, or type >"
						placeholderTextColor={colors.inkTertiary}
						className="flex-1 text-sm"
						style={{ color: colors.foreground }}
					/>
				</View>

				<View className="flex-row flex-wrap gap-2">
					{(['all', 'issues', 'docs', 'inbox'] as const).map((item) => (
						<Pill
							key={item}
							label={item === 'all' ? 'All' : item.charAt(0).toUpperCase() + item.slice(1)}
							active={scope === item}
							onPress={() => setScope(item)}
						/>
					))}
				</View>

				{/* Cyan AI Bridge */}
				<Pressable
					accessibilityRole="button"
					onPress={() => {
						void hapticSelection()
						openSheet('ai')
					}}
					className="flex-row items-center justify-between rounded-2xl px-3.5 py-3 border"
					style={{
						backgroundColor: `${colors.ai}14`,
						borderColor: `${colors.ai}45`
					}}
				>
					<View className="flex-row items-center gap-2.5 flex-1">
						<Sparkles size={16} color={colors.ai} />
						<Text numberOfLines={1} className="text-xs font-semibold flex-1" style={{ color: colors.ai }}>
							{query.trim() ? `Ask Huriro AI about "${query.trim()}"` : 'Ask Huriro AI anything'}
						</Text>
					</View>
					<ArrowRight size={14} color={colors.ai} />
				</Pressable>

				<View className="gap-2 pt-1">
					{results.length === 0 ? (
						<Text className="text-xs text-center py-6" style={{ color: colors.muted }}>
							No local replica matches for "{query}".
						</Text>
					) : (
						results.map((item) => (
							<Pressable
								key={item.id}
								accessibilityRole="button"
								onPress={() => {
									void hapticSelection()
									onClose()
									router.push(item.href as never)
								}}
								className="flex-row items-center gap-3 rounded-2xl px-3.5 py-3 border min-h-12"
								style={{ backgroundColor: colors.surface, borderColor: colors.border }}
							>
								{item.kind === 'issue' ? (
									<CheckSquare size={16} color={colors.accent} />
								) : item.kind === 'doc' ? (
									<FileText size={16} color={colors.foreground} />
								) : (
									<Inbox size={16} color={colors.muted} />
								)}
								<View className="flex-1">
									<Text
										numberOfLines={1}
										className="text-sm font-medium"
										style={{ color: colors.foreground }}
									>
										{item.title}
									</Text>
									<Text numberOfLines={1} className="text-xs" style={{ color: colors.muted }}>
										{item.subtitle}
									</Text>
								</View>
							</Pressable>
						))
					)}
				</View>
			</View>
		</ModalSheet>
	)
}

function AiAssistantSheet({ visible, onClose }: { readonly visible: boolean; readonly onClose: () => void }) {
	const colors = useHuriroColors()
	const engine = useSyncEngine()
	const activeContextLabel = useMobileUiStore((s) => s.activeContextLabel)
	const lastActiveTab = useMobileUiStore((s) => s.lastActiveTab)
	const issues = useCollectionItems(engine.collections.issues).filter((i) => i.deletedAt === null)
	const notifications = useCollectionItems(engine.collections.notifications).filter(
		(n) => n.archivedAt === null && n.readAt === null
	)

	const [prompt, setPrompt] = useState('')
	const [answer, setAnswer] = useState<string | null>(null)

	function runLocalPreviewPrompt(text: string) {
		void hapticLight()
		const highPriority = issues.filter((i) => i.priority <= 2).slice(0, 3)
		const summaryLines = [
			`Context: ${activeContextLabel ?? lastActiveTab.toUpperCase()}`,
			`• Unread inbox items: ${notifications.length}`,
			`• Open workspace issues: ${issues.length}`,
			highPriority.length > 0
				? `• Top priorities: ${highPriority.map((i) => `${i.identifier} (${i.title})`).join(', ')}`
				: '• No urgent blockers in local replica.'
		]
		setPrompt(text)
		setAnswer(summaryLines.join('\n'))
	}

	return (
		<ModalSheet
			visible={visible}
			title="Huriro AI"
			subtitle={activeContextLabel ? `Grounded in ${activeContextLabel}` : 'Workspace Assistant'}
			accentBorder={`${colors.ai}60`}
			headerRight={<StatusBadge label="Agent" tone="ai" icon={<Sparkles size={11} color={colors.ai} />} />}
			onClose={onClose}
		>
			<View className="gap-3.5">
				<View className="flex-row flex-wrap gap-2">
					{['Summarize unread inbox', 'List high-priority issues', 'Draft daily standup'].map((chip) => (
						<Pill
							key={chip}
							label={chip}
							tone="ai"
							icon={<Sparkles size={12} color={colors.ai} />}
							onPress={() => runLocalPreviewPrompt(chip)}
						/>
					))}
				</View>

				{answer ? (
					<View
						className="rounded-2xl p-4 gap-2 border"
						style={{ backgroundColor: `${colors.ai}10`, borderColor: `${colors.ai}35` }}
					>
						<Text className="text-xs font-semibold" style={{ color: colors.ai }}>
							Grounded Workspace Snapshot
						</Text>
						<Text className="text-sm leading-5" style={{ color: colors.foreground }}>
							{answer}
						</Text>
					</View>
				) : (
					<View
						className="rounded-2xl p-4 border"
						style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
					>
						<Text className="text-xs leading-5" style={{ color: colors.muted }}>
							Ask across your Issues, Docs, Chat, and Mail. Any write action proposed by an agent always
							pauses for your explicit 1-tap approval.
						</Text>
					</View>
				)}

				<View className="flex-row items-center gap-2 pt-1">
					<TextInput
						value={prompt}
						onChangeText={setPrompt}
						placeholder="Ask Huriro AI..."
						placeholderTextColor={colors.inkTertiary}
						returnKeyType="send"
						onSubmitEditing={() => {
							if (prompt.trim()) runLocalPreviewPrompt(prompt.trim())
						}}
						className="flex-1 text-sm py-2.5 px-3.5 rounded-2xl"
						style={{
							color: colors.foreground,
							backgroundColor: colors.surfaceSecondary,
							borderWidth: 1,
							borderColor: colors.border
						}}
					/>
					<Pressable
						accessibilityRole="button"
						accessibilityLabel="Send prompt"
						onPress={() => {
							if (prompt.trim()) runLocalPreviewPrompt(prompt.trim())
						}}
						className="h-11 px-4 rounded-2xl items-center justify-center"
						style={{ backgroundColor: colors.ai }}
					>
						<Sparkles size={16} color="#06141a" />
					</Pressable>
				</View>
			</View>
		</ModalSheet>
	)
}

function AccountHubSheet({ visible, onClose }: { readonly visible: boolean; readonly onClose: () => void }) {
	const router = useRouter()
	const { runtime, signOut } = useMobileRuntime()
	const colors = useHuriroColors()
	const { theme } = useUniwind()
	const session = useMobileUiStore((s) => s.session)
	const myAvailability = useMobileAvailabilityStore((s) => s.myAvailability)
	const setMyAvailability = useMobileAvailabilityStore((s) => s.setMyAvailability)
	const livePresence = useMobileAvailabilityStore((s) => s.livePresence)

	const displayName = session?.displayName ?? 'Huriro Preview'
	const effectiveState = myAvailability
		? resolveEffectiveAvailability({
				profile: myAvailability,
				livePresence: livePresence[myAvailability.userId]?.status ?? 'offline',
				nowUtcIso: new Date().toISOString()
			}).state
		: 'available'

	async function handleQuickState(manualState: 'available' | 'busy' | 'dnd') {
		void hapticSelection()
		if (runtime && !runtime.isPreview) {
			try {
				const updated = await runtime.api.updateMyAvailability({
					manualState,
					dndUntil: manualState === 'dnd' ? new Date(Date.now() + 3_600_000).toISOString() : null
				})
				setMyAvailability(updated)
			} catch {
				// Non-blocking quick preset
			}
		}
	}

	return (
		<ModalSheet
			visible={visible}
			title={displayName}
			subtitle={session?.email || 'Offline SQLite Demo'}
			headerRight={<MobileAvailabilityChip state={effectiveState} />}
			onClose={onClose}
		>
			<View className="gap-3">
				{/* 1-Tap Availability Card */}
				<View
					className="rounded-2xl p-3.5 gap-2.5 border"
					style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
				>
					<View className="flex-row items-center justify-between">
						<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
							Quick Availability
						</Text>
						<Pressable
							accessibilityRole="button"
							onPress={() => {
								onClose()
								router.push('/settings/availability' as never)
							}}
						>
							<Text className="text-xs font-semibold" style={{ color: colors.accent }}>
								Schedule / OOO
							</Text>
						</Pressable>
					</View>
					<View className="flex-row flex-wrap gap-2">
						<Pill
							label="Active"
							active={effectiveState === 'available'}
							onPress={() => void handleQuickState('available')}
						/>
						<Pill
							label="Busy"
							active={effectiveState === 'busy'}
							onPress={() => void handleQuickState('busy')}
						/>
						<Pill
							label="DND 1h"
							active={effectiveState === 'dnd'}
							onPress={() => void handleQuickState('dnd')}
						/>
					</View>
				</View>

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

function OutboxInspectorSheet({
	visible,
	onClose
}: {
	readonly visible: boolean
	readonly onClose: () => void
}) {
	const engine = useSyncEngine()
	const status = useSyncStatus()
	const conflicts = useSyncConflicts()
	const colors = useHuriroColors()

	return (
		<ModalSheet
			visible={visible}
			title="Sync & Offline Outbox"
			subtitle={`Storage: ${status.storageMode.toUpperCase()} · Cursor ${status.cursor}`}
			onClose={onClose}
		>
			<View className="gap-3.5">
				<View className="flex-row flex-wrap gap-2">
					<Pill label={status.online ? 'Online' : 'Offline'} tone={status.online ? 'success' : 'warning'} />
					<Pill
						label={`${status.pendingCount} pending`}
						tabularNums
						tone={status.pendingCount > 0 ? 'warning' : 'default'}
					/>
					<Pill
						label={`${conflicts.length} conflicts`}
						tabularNums
						tone={conflicts.length > 0 ? 'danger' : 'default'}
					/>
				</View>

				<View className="flex-row gap-2">
					<Pressable
						accessibilityRole="button"
						onPress={() => {
							void hapticSelection()
							if (!status.online) engine.setOnline(true)
							void engine.resume({ force: true })
						}}
						className="flex-1 flex-row items-center justify-center gap-2 rounded-2xl py-3 min-h-11"
						style={{ backgroundColor: colors.accent }}
					>
						<RefreshCw size={15} color={colors.accentForeground} />
						<Text className="text-xs font-semibold" style={{ color: colors.accentForeground }}>
							{status.online ? t('sync.force-resync') : 'Reconnect & Sync'}
						</Text>
					</Pressable>
				</View>

				{conflicts.length > 0 ? (
					<View className="gap-2.5 pt-1">
						<Text className="text-xs font-semibold" style={{ color: colors.danger }}>
							Field Conflicts Requiring Choice
						</Text>
						{conflicts.map((conflict) => (
							<View
								key={conflict.id}
								className="rounded-2xl p-3.5 gap-2.5 border"
								style={{ backgroundColor: colors.surfaceSecondary, borderColor: `${colors.danger}45` }}
							>
								<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
									{conflict.title}
								</Text>
								<Text className="text-xs" style={{ color: colors.muted }}>
									Overlapping fields: {conflict.overlappingFields.join(', ') || conflict.entity}
								</Text>
								<View className="flex-row gap-2">
									<Pressable
										accessibilityRole="button"
										onPress={() => void engine.resolveConflict(conflict.id, 'keep_local')}
										className="flex-1 rounded-xl py-2.5 items-center"
										style={{ backgroundColor: colors.accent }}
									>
										<Text className="text-xs font-semibold" style={{ color: colors.accentForeground }}>
											Keep Mine
										</Text>
									</Pressable>
									<Pressable
										accessibilityRole="button"
										onPress={() => void engine.resolveConflict(conflict.id, 'keep_server')}
										className="flex-1 rounded-xl py-2.5 items-center border"
										style={{ backgroundColor: colors.surface, borderColor: colors.border }}
									>
										<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
											Keep Server
										</Text>
									</Pressable>
								</View>
							</View>
						))}
					</View>
				) : (
					<Text className="text-xs leading-5" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
						{status.pendingCount === 0
							? 'All local mutations are synced with your Huriro server.'
							: `${status.pendingCount} local changes are queued safely in SQLite and will flush automatically when online.`}
					</Text>
				)}
			</View>
		</ModalSheet>
	)
}

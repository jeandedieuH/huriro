import type { SearchHitDto } from '@huriro/contracts'
import { parseSearchQuery } from '@huriro/domain'
import {
	buildDndPatch,
	isDndActive,
	resolveAvailabilityDurationIso,
	useCollectionItems,
	useSyncEngine
} from '@huriro/sync-client'
import { useRouter } from 'expo-router'
import {
	ArrowRight,
	CheckSquare,
	Database,
	FileText,
	Inbox,
	Layers,
	Mail,
	MessageSquare,
	Moon,
	Search,
	Sparkles,
	User
} from 'lucide-react-native'
import { useEffect, useMemo, useState } from 'react'
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { parseHuriroDeepLink } from '../../lib/deep-links'
import { hapticSelection } from '../../lib/haptics'
import { useMobileRuntime } from '../../lib/runtime-context'
import { useHuriroColors } from '../../lib/theme'
import { resolveMobileAvailability, useMobileAvailabilityStore } from '../../stores/availability-store'
import { useMobileUiStore } from '../../stores/mobile-ui-store'
import { useMobileAvailabilityActions } from '../availability/use-availability-actions'
import { ModalSheet, Pill } from '../ui'

type SearchScope = 'all' | 'tasks' | 'docs' | 'chat' | 'mail' | 'people'

export function UniversalSearchSheet({
	visible,
	onClose
}: {
	readonly visible: boolean
	readonly onClose: () => void
}) {
	const router = useRouter()
	const engine = useSyncEngine()
	const { runtime } = useMobileRuntime()
	const colors = useHuriroColors()
	const openAiWithPrompt = useMobileUiStore((s) => s.openAiWithPrompt)
	const byUser = useMobileAvailabilityStore((s) => s.byUser)
	const livePresence = useMobileAvailabilityStore((s) => s.livePresence)
	const myAvailability = useMobileAvailabilityStore((s) => s.myAvailability)
	const { updateMyAvailability } = useMobileAvailabilityActions()

	const tasks = useCollectionItems(engine.collections.tasks).filter((i) => i.deletedAt === null)
	const docs = useCollectionItems(engine.collections.docPages).filter((d) => d.archivedAt === null)
	const databases = useCollectionItems(engine.collections.docDatabases)
	const notifications = useCollectionItems(engine.collections.notifications).filter(
		(n) => n.archivedAt === null
	)

	const [query, setQuery] = useState('')
	const [scope, setScope] = useState<SearchScope>('all')
	const [remoteHits, setRemoteHits] = useState<SearchHitDto[]>([])

	const parsed = useMemo(() => parseSearchQuery(query), [query])

	useEffect(() => {
		const q = query.trim()
		if (!visible || q.length < 2 || !runtime || runtime.isPreview || parsed.mode === 'actions') {
			setRemoteHits([])
			return
		}
		let cancelled = false
		const timer = setTimeout(() => {
			void runtime.api
				.searchWorkspace(q, 12)
				.then((res) => {
					if (!cancelled) setRemoteHits(res.hits)
				})
				.catch(() => {})
		}, 180)
		return () => {
			cancelled = true
			clearTimeout(timer)
		}
	}, [parsed.mode, query, runtime, visible])

	const quickActions = useMemo(
		() => [
			{
				id: 'act-triage',
				label: 'Open Triage Deck',
				icon: <Layers size={15} color={colors.accent} />,
				run: () => {
					onClose()
					router.push('/triage-deck' as never)
				}
			},
			{
				id: 'act-db',
				label: 'Browse Databases',
				icon: <Database size={15} color={colors.foreground} />,
				run: () => {
					onClose()
					router.push('/databases' as never)
				}
			},
			{
				id: 'act-mail',
				label: 'Compose Email',
				icon: <Mail size={15} color={colors.foreground} />,
				run: () => {
					onClose()
					router.push('/mail/compose' as never)
				}
			},
			{
				id: 'act-dnd',
				label: 'Set DND for 1h',
				icon: <Moon size={15} color={colors.danger} />,
				run: () => {
					const active = isDndActive(myAvailability)
					void updateMyAvailability(
						buildDndPatch(
							myAvailability ?? { manualState: 'auto' },
							active ? null : resolveAvailabilityDurationIso('1h')
						)
					).catch(() => {})
					onClose()
				}
			}
		],
		[colors.accent, colors.danger, colors.foreground, myAvailability, onClose, router, updateMyAvailability]
	)

	const localResults = useMemo(() => {
		const free = parsed.freeText.toLowerCase()
		const items: Array<{
			readonly id: string
			readonly kind: 'task' | 'doc' | 'db' | 'inbox' | 'person' | 'chat' | 'mail'
			readonly title: string
			readonly subtitle: string
			readonly href: string
			readonly userId?: string
		}> = []

		if (scope === 'all' || scope === 'tasks') {
			for (const task of tasks) {
				if (parsed.projectKey && task.projectKey !== parsed.projectKey) continue
				if (parsed.priority !== null && task.priority !== parsed.priority) continue
				if (
					parsed.taskIdentifier &&
					(task.projectKey !== parsed.taskIdentifier.projectKey ||
						task.number !== parsed.taskIdentifier.number)
				) {
					continue
				}
				if (
					!free ||
					task.title.toLowerCase().includes(free) ||
					task.identifier.toLowerCase().includes(free)
				) {
					items.push({
						id: `task-${task.id}`,
						kind: 'task',
						title: task.title,
						subtitle: `${task.identifier} · Task`,
						href: `/task/${task.id}`
					})
				}
			}
		}

		if (scope === 'all' || scope === 'docs') {
			for (const doc of docs) {
				if (!free || doc.title.toLowerCase().includes(free) || doc.slug.toLowerCase().includes(free)) {
					items.push({
						id: `doc-${doc.id}`,
						kind: 'doc',
						title: doc.title,
						subtitle: `/${doc.slug} · Doc`,
						href: `/doc/${doc.slug}`
					})
				}
			}
			for (const db of databases) {
				if (!free || db.title.toLowerCase().includes(free)) {
					items.push({
						id: `db-${db.id}`,
						kind: 'db',
						title: db.title,
						subtitle: 'Database',
						href: `/databases/${db.id}`
					})
				}
			}
		}

		if (scope === 'all' || scope === 'people') {
			for (const person of Object.values(byUser)) {
				const name = person.displayName ?? person.handle ?? ''
				if (
					!free ||
					name.toLowerCase().includes(free) ||
					(person.handle ?? '').toLowerCase().includes(free)
				) {
					items.push({
						id: `person-${person.userId}`,
						kind: 'person',
						title: name || 'Teammate',
						subtitle: `@${person.handle ?? 'member'} · ${resolveMobileAvailability(person, livePresence[person.userId]?.status ?? 'offline')}`,
						href: '/settings/availability',
						userId: person.userId
					})
				}
			}
		}

		if (scope === 'all') {
			for (const n of notifications) {
				if (!free || n.title.toLowerCase().includes(free)) {
					items.push({
						id: `notif-${n.id}`,
						kind: 'inbox',
						title: n.title,
						subtitle: n.body || 'Inbox',
						href: '/(tabs)/inbox'
					})
				}
			}
		}

		for (const hit of remoteHits) {
			if (scope === 'tasks' && hit.entityType !== 'task') continue
			if (scope === 'docs' && hit.entityType !== 'doc_page') continue
			if (scope === 'chat' && hit.entityType !== 'message') continue
			if (scope === 'mail' && hit.entityType !== 'mail_message') continue
			const target = parseHuriroDeepLink(hit.deepLink)
			if (!target) continue
			items.push({
				id: `remote-${hit.entityType}-${hit.entityId}`,
				kind:
					hit.entityType === 'message'
						? 'chat'
						: hit.entityType === 'mail_message'
							? 'mail'
							: hit.entityType === 'doc_page'
								? 'doc'
								: 'task',
				title: hit.title,
				subtitle: hit.snippet || hit.entityType,
				href: target.href
			})
		}

		return items.slice(0, 18)
	}, [byUser, databases, docs, tasks, notifications, parsed, remoteHits, scope, livePresence])

	return (
		<ModalSheet
			visible={visible}
			title="Search & Commands"
			subtitle="Instant local replica + server hybrid search"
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
						placeholder="Search or try in:ENG, is:open, >actions..."
						placeholderTextColor={colors.inkTertiary}
						className="flex-1 text-sm"
						style={{ color: colors.foreground }}
					/>
				</View>

				<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
					{(['all', 'tasks', 'docs', 'chat', 'mail', 'people'] as const).map((item) => (
						<Pill
							key={item}
							label={item.charAt(0).toUpperCase() + item.slice(1)}
							active={scope === item}
							onPress={() => setScope(item)}
						/>
					))}
				</ScrollView>

				{/* Cyan AI Bridge */}
				<Pressable
					accessibilityRole="button"
					onPress={() => {
						void hapticSelection()
						openAiWithPrompt(query.trim() || 'Summarize my workspace priorities')
					}}
					className="flex-row items-center justify-between rounded-2xl px-3.5 py-3 border"
					style={{ backgroundColor: `${colors.ai}14`, borderColor: `${colors.ai}45` }}
				>
					<View className="flex-row items-center gap-2.5 flex-1">
						<Sparkles size={16} color={colors.ai} />
						<Text numberOfLines={1} className="text-xs font-semibold flex-1" style={{ color: colors.ai }}>
							{query.trim() ? `Ask Huriro AI about "${query.trim()}"` : 'Ask Huriro AI anything'}
						</Text>
					</View>
					<ArrowRight size={14} color={colors.ai} />
				</Pressable>

				{!query.trim() || parsed.mode === 'actions' ? (
					<View className="gap-2">
						<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
							Quick Actions
						</Text>
						{quickActions
							.filter(
								(a) => !parsed.freeText || a.label.toLowerCase().includes(parsed.freeText.toLowerCase())
							)
							.map((act) => (
								<Pressable
									key={act.id}
									accessibilityRole="button"
									onPress={act.run}
									className="flex-row items-center gap-3 rounded-2xl px-3.5 py-3 border min-h-12"
									style={{ backgroundColor: colors.surface, borderColor: colors.border }}
								>
									{act.icon}
									<Text className="text-sm font-medium" style={{ color: colors.foreground }}>
										{act.label}
									</Text>
								</Pressable>
							))}
					</View>
				) : null}

				{parsed.mode !== 'actions' ? (
					<View className="gap-2 pt-1">
						{localResults.length === 0 ? (
							<Text className="text-xs text-center py-4" style={{ color: colors.muted }}>
								No matches for "{query}".
							</Text>
						) : (
							localResults.map((item) => (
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
									{item.kind === 'task' ? (
										<CheckSquare size={16} color={colors.accent} />
									) : item.kind === 'doc' ? (
										<FileText size={16} color={colors.foreground} />
									) : item.kind === 'db' ? (
										<Database size={16} color={colors.accent} />
									) : item.kind === 'chat' ? (
										<MessageSquare size={16} color={colors.foreground} />
									) : item.kind === 'mail' ? (
										<Mail size={16} color={colors.foreground} />
									) : item.kind === 'person' ? (
										<User size={16} color={colors.foreground} />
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
				) : null}
			</View>
		</ModalSheet>
	)
}

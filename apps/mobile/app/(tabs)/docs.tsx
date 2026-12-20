import type { TeamspaceDto } from '@huriro/contracts'
import { useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import { useRouter } from 'expo-router'
import {
	ChevronDown,
	ChevronRight,
	Database,
	FileText,
	FolderKanban,
	LayoutGrid,
	Plus,
	Search,
	ShieldCheck,
	Star
} from 'lucide-react-native'
import { useEffect, useMemo, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { Container } from '../../src/components/app/container'
import { buildDocTree, verificationBadgeMeta } from '../../src/components/docs/doc-helpers'
import { EmptyStateView, FlashList, Pill, StatusBadge } from '../../src/components/ui'
import { hapticSelection, hapticSuccess } from '../../src/lib/haptics'
import { useMobileRuntime } from '../../src/lib/runtime-context'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../src/lib/theme'

export default function DocsTabScreen() {
	const router = useRouter()
	const engine = useSyncEngine()
	const { runtime } = useMobileRuntime()
	const colors = useHuriroColors()

	const pages = useCollectionItems(engine.collections.docPages).filter((d) => d.archivedAt === null)
	const syncedTeamspaces = useCollectionItems(engine.collections.teamspaces).filter(
		(t) => t.archivedAt === null
	)
	const databases = useCollectionItems(engine.collections.docDatabases)

	const [remoteTeamspaces, setRemoteTeamspaces] = useState<TeamspaceDto[]>([])
	const [selectedTeamspaceId, setSelectedTeamspaceId] = useState<string | null>(null)
	const [query, setQuery] = useState('')
	const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set())
	const [creating, setCreating] = useState(false)

	useEffect(() => {
		if (!runtime || runtime.isPreview) return
		let cancelled = false
		void runtime.api
			.listTeamspaces()
			.then((rows) => {
				if (!cancelled) setRemoteTeamspaces(rows)
			})
			.catch(() => {})
		return () => {
			cancelled = true
		}
	}, [runtime])

	const teamspaces = remoteTeamspaces.length > 0 ? remoteTeamspaces : syncedTeamspaces

	const favoriteOrRecent = useMemo(() => {
		const favs = pages.filter((p) => p.isFavorite)
		const recents = [...pages]
			.filter((p) => !p.isFavorite)
			.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
		return [...favs, ...recents].slice(0, 8)
	}, [pages])

	const filteredPages = useMemo(() => {
		const q = query.trim().toLowerCase()
		return pages.filter((p) => {
			if (selectedTeamspaceId && p.teamspaceId !== selectedTeamspaceId) return false
			if (!q) return true
			return p.title.toLowerCase().includes(q) || p.slug.toLowerCase().includes(q)
		})
	}, [pages, query, selectedTeamspaceId])

	const treeNodes = useMemo(() => {
		// When searching, show flat filtered matches without requiring parent expansion.
		if (query.trim().length > 0) {
			return filteredPages.map((page) => ({
				page,
				depth: 0,
				childCount: 0,
				hasChildren: false,
				isExpanded: false
			}))
		}
		return buildDocTree(filteredPages, expandedIds)
	}, [expandedIds, filteredPages, query])

	function toggleExpand(pageId: string) {
		void hapticSelection()
		setExpandedIds((prev) => {
			const next = new Set(prev)
			if (next.has(pageId)) next.delete(pageId)
			else next.add(pageId)
			return next
		})
	}

	async function handleCreateDoc() {
		if (creating) return
		setCreating(true)
		try {
			const slug = `doc-${Date.now()}`
			await engine.createDocPage({
				title: 'Untitled page',
				slug,
				...(selectedTeamspaceId ? { teamspaceId: selectedTeamspaceId } : {})
			})
			void hapticSuccess()
			router.push(`/doc/${slug}` as never)
		} finally {
			setCreating(false)
		}
	}

	async function handleCreateBoard() {
		if (creating) return
		setCreating(true)
		try {
			if (runtime && !runtime.isPreview) {
				const created = await runtime.api.createWhiteboard({
					title: 'Untitled board',
					...(selectedTeamspaceId ? { teamspaceId: selectedTeamspaceId } : {})
				})
				engine.collections.docPagesManaged.upsertMany([created])
				void hapticSuccess()
				router.push(`/doc/${created.slug}` as never)
			} else {
				const slug = `board-${Date.now()}`
				const created = await engine.createDocPage({
					title: 'Untitled board',
					slug,
					...(selectedTeamspaceId ? { teamspaceId: selectedTeamspaceId } : {})
				})
				engine.collections.docPagesManaged.upsertMany([{ ...created, pageKind: 'whiteboard' }])
				void hapticSuccess()
				router.push(`/doc/${slug}` as never)
			}
		} finally {
			setCreating(false)
		}
	}

	return (
		<Container
			scroll={false}
			padding="none"
			header={
				<View className="px-4 pt-2.5 pb-2 gap-2.5 border-b" style={{ borderBottomColor: colors.border }}>
					<View className="flex-row items-center gap-2">
						<View
							className="flex-1 flex-row items-center gap-2 rounded-2xl px-3.5 py-2 border"
							style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
						>
							<Search size={15} color={colors.muted} />
							<TextInput
								value={query}
								onChangeText={setQuery}
								placeholder="Search workspace docs…"
								placeholderTextColor={colors.inkTertiary}
								className="flex-1 text-sm py-0.5"
								style={{ color: colors.foreground }}
							/>
						</View>
						<Pressable
							accessibilityRole="button"
							accessibilityLabel="New document"
							disabled={creating}
							onPress={() => void handleCreateDoc()}
							className="h-11 px-3.5 rounded-2xl flex-row items-center gap-1"
							style={{ backgroundColor: colors.accent }}
						>
							<Plus size={15} color={colors.accentForeground} />
							<Text className="text-xs font-semibold" style={{ color: colors.accentForeground }}>
								New
							</Text>
						</Pressable>
					</View>

					<ScrollView
						horizontal
						showsHorizontalScrollIndicator={false}
						contentContainerClassName="gap-2 items-center"
					>
						<Pill
							label={`Databases${databases.length > 0 ? ` (${databases.length})` : ''}`}
							tone="primary"
							tabularNums
							icon={<Database size={12} color={colors.accent} />}
							onPress={() => router.push('/databases' as never)}
						/>
						<Pill
							label="+ Board"
							icon={<LayoutGrid size={12} color={colors.foreground} />}
							onPress={() => void handleCreateBoard()}
						/>
						<Pill
							label="All Pages"
							active={selectedTeamspaceId === null}
							onPress={() => setSelectedTeamspaceId(null)}
						/>
						{teamspaces.map((ts) => (
							<Pill
								key={ts.id}
								label={`${ts.icon ? `${ts.icon} ` : ''}${ts.name}`}
								active={selectedTeamspaceId === ts.id}
								icon={
									ts.icon ? undefined : (
										<FolderKanban
											size={12}
											color={selectedTeamspaceId === ts.id ? colors.accentForeground : colors.muted}
										/>
									)
								}
								onPress={() => setSelectedTeamspaceId(ts.id)}
							/>
						))}
					</ScrollView>
				</View>
			}
		>
			<FlashList
				data={treeNodes}
				keyExtractor={(item) => item.page.id}
				contentContainerClassName="p-4 pt-3 pb-24"
				ListHeaderComponent={
					favoriteOrRecent.length > 0 && !query.trim() ? (
						<View className="mb-4 gap-2">
							<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
								Favorites & Recents
							</Text>
							<ScrollView
								horizontal
								showsHorizontalScrollIndicator={false}
								contentContainerClassName="gap-2.5"
							>
								{favoriteOrRecent.map((item) => {
									const verif = verificationBadgeMeta(item.verificationStatus, item.verificationExpiresAt)
									return (
										<Pressable
											key={item.id}
											accessibilityRole="button"
											onPress={() => {
												void hapticSelection()
												router.push(`/doc/${item.slug}` as never)
											}}
											className="w-44 rounded-2xl p-3.5 gap-2"
											style={{
												backgroundColor: colors.surface,
												borderWidth: StyleSheet.hairlineWidth,
												borderColor: colors.border
											}}
										>
											<View className="flex-row items-center justify-between gap-1">
												<Text className="text-base">{item.icon ?? '📄'}</Text>
												<View className="flex-row items-center gap-1">
													{item.isFavorite ? <Star size={12} color={colors.warning} /> : null}
													{item.verificationStatus === 'verified' ? (
														<ShieldCheck size={12} color={colors.success} />
													) : null}
												</View>
											</View>
											<Text
												numberOfLines={2}
												className="text-sm font-semibold"
												style={{ color: colors.foreground }}
											>
												{item.title}
											</Text>
											<Text className="text-[11px]" style={{ color: colors.muted }} numberOfLines={1}>
												{verif.label}
											</Text>
										</Pressable>
									)
								})}
							</ScrollView>
							<Text className="text-xs font-semibold pt-2" style={{ color: colors.muted }}>
								Page Tree
							</Text>
						</View>
					) : null
				}
				renderItem={({ item }) => {
					const verif = verificationBadgeMeta(item.page.verificationStatus, item.page.verificationExpiresAt)
					return (
						<View
							className="mb-2 rounded-2xl flex-row items-center pe-3 py-2.5 min-h-12"
							style={{
								paddingStart: 12 + item.depth * 18,
								backgroundColor: colors.surface,
								borderWidth: StyleSheet.hairlineWidth,
								borderColor: colors.border
							}}
						>
							{item.hasChildren ? (
								<Pressable
									accessibilityRole="button"
									accessibilityLabel={item.isExpanded ? 'Collapse subpages' : 'Expand subpages'}
									hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
									onPress={() => toggleExpand(item.page.id)}
									className="h-8 w-8 items-center justify-center rounded-lg me-1"
								>
									{item.isExpanded ? (
										<ChevronDown size={15} color={colors.muted} />
									) : (
										<ChevronRight size={15} color={colors.muted} />
									)}
								</Pressable>
							) : (
								<View className="w-6 items-center justify-center me-1">
									{item.page.pageKind === 'whiteboard' ? (
										<LayoutGrid size={14} color={colors.accent} />
									) : (
										<FileText size={14} color={colors.muted} />
									)}
								</View>
							)}

							<Pressable
								accessibilityRole="button"
								onPress={() => {
									void hapticSelection()
									router.push(`/doc/${item.page.slug}` as never)
								}}
								className="flex-1 flex-row items-center justify-between gap-2"
							>
								<View className="flex-row items-center gap-2 flex-1">
									{item.page.icon ? <Text className="text-sm">{item.page.icon}</Text> : null}
									<View className="flex-1">
										<Text
											numberOfLines={1}
											className="text-sm font-medium"
											style={{ color: colors.foreground }}
										>
											{item.page.title}
										</Text>
										<Text numberOfLines={1} className="text-[11px] font-mono" style={{ color: colors.muted }}>
											/{item.page.slug}
										</Text>
									</View>
								</View>

								<View className="flex-row items-center gap-1.5">
									{item.hasChildren ? (
										<Text className="text-[11px]" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
											{item.childCount}
										</Text>
									) : null}
									{item.page.verificationStatus ? (
										<StatusBadge
											label={verif.tone === 'success' ? 'Verified' : 'Review'}
											tone={
												verif.tone === 'success'
													? 'success'
													: verif.tone === 'warning'
														? 'warning'
														: 'default'
											}
											icon={
												<ShieldCheck
													size={10}
													color={verif.tone === 'success' ? colors.success : colors.warning}
												/>
											}
										/>
									) : null}
								</View>
							</Pressable>
						</View>
					)
				}}
				ListEmptyComponent={
					<EmptyStateView
						icon={<FileText size={22} color={colors.muted} />}
						title="No documents matched"
						description="Documents synced into SQLite appear here for offline reading and editing."
						actionLabel="Create page"
						onAction={() => void handleCreateDoc()}
					/>
				}
			/>
		</Container>
	)
}

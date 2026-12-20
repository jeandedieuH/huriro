import type { ProjectDto } from '@huriro/contracts'
import { computeProjectSummary, useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { ArrowLeft, FolderKanban, Plus, RotateCcw, Search, Star } from 'lucide-react-native'
import { useEffect, useMemo, useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Container } from '../../src/components/app/container'
import { CreateProjectSheet } from '../../src/components/projects/create-project-sheet'
import { EmptyStateView, FlashList, Pill } from '../../src/components/ui'
import { hapticSelection, hapticSuccess } from '../../src/lib/haptics'
import { useMobileRuntime } from '../../src/lib/runtime-context'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../src/lib/theme'

export default function ProjectsDirectoryScreen() {
	const router = useRouter()
	const insets = useSafeAreaInsets()
	const { archived: archivedParam } = useLocalSearchParams<{ archived?: string }>()
	const engine = useSyncEngine()
	const { runtime } = useMobileRuntime()
	const colors = useHuriroColors()

	const syncedProjects = useCollectionItems(engine.collections.projects)
	const favorites = useCollectionItems(engine.collections.projectFavorites)
	const tasks = useCollectionItems(engine.collections.tasks).filter((t) => t.deletedAt === null)
	const statuses = useCollectionItems(engine.collections.projectStatuses)

	const [tab, setTab] = useState<'active' | 'archived'>(archivedParam === '1' ? 'archived' : 'active')
	const [query, setQuery] = useState('')
	const [archivedRemote, setArchivedRemote] = useState<ProjectDto[]>([])
	const [createOpen, setCreateOpen] = useState(false)

	useEffect(() => {
		if (tab !== 'archived' || !runtime || runtime.isPreview) return
		let cancelled = false
		void runtime.api
			.listArchivedProjects()
			.then((rows) => {
				if (!cancelled) setArchivedRemote(rows)
			})
			.catch(() => {})
		return () => {
			cancelled = true
		}
	}, [runtime, tab])

	const favoriteProjectIds = useMemo(
		() => new Set(favorites.filter((f) => f.userId === engine.currentUserId).map((f) => f.projectId)),
		[engine.currentUserId, favorites]
	)

	const visibleProjects = useMemo(() => {
		const q = query.trim().toLowerCase()
		const base =
			tab === 'active'
				? syncedProjects.filter((p) => p.archivedAt === null)
				: (() => {
						const map = new Map<string, ProjectDto>()
						for (const p of syncedProjects.filter((x) => x.archivedAt !== null)) map.set(p.id, p)
						for (const p of archivedRemote) map.set(p.id, p)
						return [...map.values()]
					})()

		const filtered = q
			? base.filter((p) => p.name.toLowerCase().includes(q) || p.key.toLowerCase().includes(q))
			: base

		return [...filtered].sort((a, b) => {
			const favA = favoriteProjectIds.has(a.id) ? 0 : 1
			const favB = favoriteProjectIds.has(b.id) ? 0 : 1
			if (favA !== favB) return favA - favB
			return a.name.localeCompare(b.name)
		})
	}, [archivedRemote, favoriteProjectIds, query, syncedProjects, tab])

	async function handleToggleFavorite(project: ProjectDto) {
		const nextFav = !favoriteProjectIds.has(project.id)
		void hapticSelection()
		if (nextFav) {
			engine.collections.projectFavoritesManaged.upsertMany([
				{
					id: `${project.id}-${engine.currentUserId}`,
					workspaceId: engine.workspaceId,
					projectId: project.id,
					userId: engine.currentUserId,
					createdAt: new Date().toISOString()
				}
			])
		} else {
			const toRemove = favorites
				.filter((f) => f.projectId === project.id && f.userId === engine.currentUserId)
				.map((f) => f.id)
			engine.collections.projectFavoritesManaged.deleteMany(toRemove)
		}
		if (runtime && !runtime.isPreview) {
			await runtime.api.toggleProjectFavorite(project.id, nextFav).catch(() => {})
		}
	}

	async function handleRestoreProject(project: ProjectDto) {
		await engine.updateProject(project.id, { archived: false })
		setArchivedRemote((prev) => prev.filter((p) => p.id !== project.id))
		void hapticSuccess()
	}

	return (
		<Container
			scroll={false}
			edges={['bottom']}
			padding="none"
			header={
				<View
					className="px-4 pb-3 gap-3 border-b"
					style={{
						paddingTop: Math.max(insets.top, 10) + 4,
						backgroundColor: colors.surface,
						borderBottomColor: colors.border
					}}
				>
					<View className="flex-row items-center justify-between gap-2">
						<View className="flex-row items-center gap-2.5">
							<Pressable
								accessibilityRole="button"
								accessibilityLabel="Back"
								hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
								onPress={() => router.back()}
								className="h-10 w-10 rounded-full items-center justify-center"
								style={{ backgroundColor: colors.surfaceSecondary }}
							>
								<ArrowLeft size={17} color={colors.foreground} />
							</Pressable>
							<Text className="text-lg font-bold" style={{ color: colors.foreground }}>
								Projects
							</Text>
						</View>

						<Pressable
							accessibilityRole="button"
							accessibilityLabel="New project"
							onPress={() => setCreateOpen(true)}
							className="h-10 px-3.5 rounded-full flex-row items-center gap-1"
							style={{ backgroundColor: colors.accent }}
						>
							<Plus size={15} color={colors.accentForeground} />
							<Text className="text-xs font-semibold" style={{ color: colors.accentForeground }}>
								New
							</Text>
						</Pressable>
					</View>

					<View
						className="flex-row items-center gap-2 rounded-2xl px-3.5 py-2 border"
						style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
					>
						<Search size={15} color={colors.muted} />
						<TextInput
							value={query}
							onChangeText={setQuery}
							placeholder="Search projects or keys…"
							placeholderTextColor={colors.inkTertiary}
							className="flex-1 text-sm py-0.5"
							style={{ color: colors.foreground }}
						/>
					</View>

					<View className="flex-row items-center gap-2">
						<Pill label="Active" active={tab === 'active'} onPress={() => setTab('active')} />
						<Pill label="Archived" active={tab === 'archived'} onPress={() => setTab('archived')} />
					</View>
				</View>
			}
		>
			<FlashList
				data={visibleProjects}
				keyExtractor={(item) => item.id}
				contentContainerClassName="p-4 gap-2.5 pb-16"
				renderItem={({ item: project }) => {
					const summary = computeProjectSummary({ project, tasks, statuses })
					const isFav = favoriteProjectIds.has(project.id)
					const isArchived = project.archivedAt !== null
					return (
						<Pressable
							accessibilityRole="button"
							onPress={() => {
								void hapticSelection()
								router.push(`/projects/${encodeURIComponent(project.key)}` as never)
							}}
							className="mb-2.5 rounded-2xl p-4 gap-2.5 border"
							style={{ backgroundColor: colors.surface, borderColor: colors.border }}
						>
							<View className="flex-row items-center justify-between gap-2">
								<View className="flex-row items-center gap-2.5 flex-1">
									<View
										className="h-10 w-10 rounded-xl items-center justify-center"
										style={{ backgroundColor: colors.surfaceSecondary }}
									>
										<Text className="text-lg">{project.icon ?? '📁'}</Text>
									</View>
									<View className="flex-1">
										<View className="flex-row items-center gap-2">
											<Text className="text-xs font-mono font-bold" style={{ color: colors.accent }}>
												{project.key}
											</Text>
											{project.visibility === 'private' ? (
												<Text className="text-[10px] font-semibold uppercase" style={{ color: colors.muted }}>
													Private
												</Text>
											) : null}
										</View>
										<Text
											numberOfLines={1}
											className="text-base font-semibold"
											style={{ color: colors.foreground }}
										>
											{project.name}
										</Text>
									</View>
								</View>

								{isArchived ? (
									<Pressable
										accessibilityRole="button"
										accessibilityLabel={`Restore ${project.name}`}
										onPress={(e) => {
											e.stopPropagation()
											void handleRestoreProject(project)
										}}
										className="flex-row items-center gap-1 rounded-full px-3 py-1.5 border"
										style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
									>
										<RotateCcw size={12} color={colors.accent} />
										<Text className="text-xs font-semibold" style={{ color: colors.accent }}>
											Restore
										</Text>
									</Pressable>
								) : (
									<Pressable
										accessibilityRole="button"
										accessibilityLabel={isFav ? `Unfavorite ${project.name}` : `Favorite ${project.name}`}
										hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
										onPress={(e) => {
											e.stopPropagation()
											void handleToggleFavorite(project)
										}}
										className="h-9 w-9 rounded-full items-center justify-center"
										style={{ backgroundColor: colors.surfaceSecondary }}
									>
										<Star
											size={16}
											color={isFav ? colors.warning : colors.muted}
											fill={isFav ? colors.warning : 'transparent'}
										/>
									</Pressable>
								)}
							</View>

							{project.goal || project.description ? (
								<Text numberOfLines={2} className="text-xs leading-4" style={{ color: colors.muted }}>
									{project.goal || project.description}
								</Text>
							) : null}

							<View className="gap-1">
								<View
									className="h-1.5 rounded-full overflow-hidden"
									style={{ backgroundColor: colors.surfaceSecondary }}
								>
									<View
										className="h-full rounded-full"
										style={{ width: `${summary.percentCompleted ?? 0}%`, backgroundColor: colors.accent }}
									/>
								</View>
								<Text className="text-[11px]" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
									{summary.open} open · {summary.completed} done
									{summary.percentCompleted !== null ? ` (${summary.percentCompleted}%)` : ''}
								</Text>
							</View>
						</Pressable>
					)
				}}
				ListEmptyComponent={
					<EmptyStateView
						icon={<FolderKanban size={22} color={colors.muted} />}
						title={tab === 'active' ? 'No projects found' : 'No archived projects'}
						description={
							tab === 'active'
								? 'Create a project to organize tasks, cycles, modules, and briefs.'
								: 'Archived projects appear here and can be restored anytime.'
						}
						{...(tab === 'active' ? { actionLabel: 'New project', onAction: () => setCreateOpen(true) } : {})}
					/>
				}
			/>

			<CreateProjectSheet
				visible={createOpen}
				onClose={() => setCreateOpen(false)}
				onCreated={(proj) => router.push(`/projects/${encodeURIComponent(proj.key)}` as never)}
			/>
		</Container>
	)
}

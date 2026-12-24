import type { ProjectPageSummaryDto } from '@huriro/contracts'
import { computeBlockedTaskIds } from '@huriro/domain'
import { isCommittedTask, useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import * as Linking from 'expo-linking'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { ArrowLeft, Bookmark, CheckSquare, ExternalLink, Plus, Star } from 'lucide-react-native'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Container } from '../../src/components/app/container'
import { ProjectCyclesTab } from '../../src/components/projects/project-cycles-tab'
import { ProjectIntakeTab } from '../../src/components/projects/project-intake-tab'
import { ProjectModulesTab } from '../../src/components/projects/project-modules-tab'
import { ProjectOverviewTab } from '../../src/components/projects/project-overview-tab'
import { ProjectPagesTab } from '../../src/components/projects/project-pages-tab'
import { createTaskMetaData } from '../../src/components/tasks/task-helpers'
import { TaskRow } from '../../src/components/tasks/task-row'
import { EmptyStateView, Pill } from '../../src/components/ui'
import { hapticLight, hapticSelection, hapticSuccess } from '../../src/lib/haptics'
import { useMobileRuntime } from '../../src/lib/runtime-context'
import { useHuriroColors } from '../../src/lib/theme'
import { useMobileUiStore } from '../../src/stores/mobile-ui-store'

type ProjectSection = 'overview' | 'tasks' | 'cycles' | 'modules' | 'pages' | 'views' | 'intake'

export default function ProjectHomeScreen() {
	const router = useRouter()
	const insets = useSafeAreaInsets()
	const { key, section: sectionParam } = useLocalSearchParams<{ key: string; section?: string }>()
	const engine = useSyncEngine()
	const { runtime } = useMobileRuntime()
	const colors = useHuriroColors()
	const session = useMobileUiStore((s) => s.session)

	const projects = useCollectionItems(engine.collections.projects)
	const favorites = useCollectionItems(engine.collections.projectFavorites)
	const tasks = useCollectionItems(engine.collections.tasks).filter((t) => t.deletedAt === null)
	const statuses = useCollectionItems(engine.collections.projectStatuses)
	const cycles = useCollectionItems(engine.collections.cycles)
	const modules = useCollectionItems(engine.collections.projectModules)
	const milestones = useCollectionItems(engine.collections.projectMilestones)
	const labels = useCollectionItems(engine.collections.labels)
	const taskTypes = useCollectionItems(engine.collections.projectTaskTypes)
	const taskRelations = useCollectionItems(engine.collections.taskRelations)
	const updates = useCollectionItems(engine.collections.projectUpdates)
	const savedViews = useCollectionItems(engine.collections.savedViews)
	const docPages = useCollectionItems(engine.collections.docPages)
	const projectPageLinks = useCollectionItems(engine.collections.projectPageLinks)

	const project = useMemo(
		() => projects.find((p) => p.id === key || p.key.toLowerCase() === (key ?? '').toLowerCase()) ?? null,
		[key, projects]
	)

	const [section, setSection] = useState<ProjectSection>(() => {
		const valid: readonly ProjectSection[] = [
			'overview',
			'tasks',
			'cycles',
			'modules',
			'pages',
			'views',
			'intake'
		]
		return valid.includes(sectionParam as ProjectSection) ? (sectionParam as ProjectSection) : 'overview'
	})
	const [draftTitle, setDraftTitle] = useState('')
	const [creating, setCreating] = useState(false)
	const [remotePages, setRemotePages] = useState<ProjectPageSummaryDto[] | null>(null)

	const loadProjectPages = useCallback(async () => {
		if (!project || !runtime || runtime.isPreview) return
		const data = await runtime.api.listProjectPages(project.id).catch(() => null)
		if (data) setRemotePages(data)
	}, [project, runtime])

	useEffect(() => {
		void loadProjectPages()
	}, [loadProjectPages])

	const isFavorite = useMemo(
		() =>
			Boolean(
				project && favorites.some((f) => f.projectId === project.id && f.userId === engine.currentUserId)
			),
		[engine.currentUserId, favorites, project]
	)

	const localPages = useMemo<ProjectPageSummaryDto[]>(() => {
		if (!project) return []
		const docById = new Map(docPages.map((d) => [d.id, d]))
		return projectPageLinks
			.filter((link) => link.projectId === project.id)
			.map((link) => {
				const doc = docById.get(link.pageId)
				if (!doc) return null
				return {
					pageId: doc.id,
					title: doc.title,
					slug: doc.slug,
					icon: doc.icon,
					pinned: link.pinned,
					position: link.position
				}
			})
			.filter((p): p is ProjectPageSummaryDto => p !== null)
	}, [docPages, project, projectPageLinks])

	const pages = remotePages ?? localPages
	const blockedTaskIds = useMemo(() => {
		const categoryByStatusId = new Map(statuses.map((s) => [s.id, s.category]))
		return computeBlockedTaskIds(tasks, categoryByStatusId, taskRelations)
	}, [tasks, statuses, taskRelations])
	const taskLookups = useMemo(
		() =>
			createTaskMetaData({
				labels,
				taskTypes,
				cycles,
				milestones,
				modules,
				blockedTaskIds
			}),
		[blockedTaskIds, cycles, labels, milestones, modules, taskTypes]
	)

	if (!project) {
		return (
			<Container edges={['top', 'bottom']}>
				<EmptyStateView
					title="Project unavailable"
					description="This project does not exist, was archived, or has not synced to this device."
					actionLabel="Browse projects"
					onAction={() => router.replace('/projects' as never)}
				/>
			</Container>
		)
	}

	const availableTabs: ReadonlyArray<{ readonly key: ProjectSection; readonly label: string }> = [
		{ key: 'overview', label: 'Overview' },
		{ key: 'tasks', label: 'Tasks' },
		...(project.features.cycles ? ([{ key: 'cycles', label: 'Cycles' }] as const) : []),
		...(project.features.modules ? ([{ key: 'modules', label: 'Modules' }] as const) : []),
		...(project.features.pages ? ([{ key: 'pages', label: 'Pages' }] as const) : []),
		...(project.features.views ? ([{ key: 'views', label: 'Views' }] as const) : []),
		...(project.features.intake ? ([{ key: 'intake', label: 'Intake' }] as const) : [])
	]

	const projectTasks = tasks.filter((t) => t.projectId === project.id && isCommittedTask(t))
	const statusById = new Map(statuses.map((s) => [s.id, s]))
	const projectViews = savedViews.filter((v) => v.projectId === project.id)
	const webBaseUrl = (session?.serverUrl ?? 'https://app.huriro.xyz').replace(/\/$/, '')

	async function handleToggleFavorite() {
		if (!project) return
		const next = !isFavorite
		void hapticSelection()
		if (next) {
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
			engine.collections.projectFavoritesManaged.deleteMany(
				favorites
					.filter((f) => f.projectId === project.id && f.userId === engine.currentUserId)
					.map((f) => f.id)
			)
		}
		if (runtime && !runtime.isPreview) {
			await runtime.api.toggleProjectFavorite(project.id, next).catch(() => {})
		}
	}

	async function handleQuickAdd() {
		if (!project || !draftTitle.trim() || creating) return
		setCreating(true)
		try {
			await engine.createTask({
				projectId: project.id,
				title: draftTitle.trim(),
				priority: 2
			})
			setDraftTitle('')
			void hapticSuccess()
		} finally {
			setCreating(false)
		}
	}

	return (
		<Container
			edges={['bottom']}
			padding="none"
			header={
				<View
					className="border-b"
					style={{
						paddingTop: Math.max(insets.top, 10) + 4,
						backgroundColor: colors.surface,
						borderBottomColor: colors.border
					}}
				>
					<View className="flex-row items-center justify-between gap-2 px-4 pb-2.5">
						<View className="flex-row items-center gap-2.5 flex-1">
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
							<Text className="text-xl">{project.icon ?? '📁'}</Text>
							<View className="flex-1">
								<Text className="text-[11px] font-mono font-bold" style={{ color: colors.accent }}>
									{project.key}
								</Text>
								<Text numberOfLines={1} className="text-base font-bold" style={{ color: colors.foreground }}>
									{project.name}
								</Text>
							</View>
						</View>

						<View className="flex-row items-center gap-1.5">
							<Pressable
								accessibilityRole="button"
								accessibilityLabel={isFavorite ? 'Remove favorite' : 'Add favorite'}
								onPress={() => void handleToggleFavorite()}
								className="h-9 w-9 rounded-full items-center justify-center"
								style={{ backgroundColor: colors.surfaceSecondary }}
							>
								<Star
									size={16}
									color={isFavorite ? colors.warning : colors.muted}
									fill={isFavorite ? colors.warning : 'transparent'}
								/>
							</Pressable>
							<Pressable
								accessibilityRole="link"
								accessibilityLabel="Open project settings on web"
								onPress={() =>
									void Linking.openURL(`${webBaseUrl}/projects/${encodeURIComponent(project.key)}/settings`)
								}
								className="h-9 px-3 rounded-full flex-row items-center gap-1 border"
								style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
							>
								<ExternalLink size={12} color={colors.foreground} />
								<Text className="text-[11px] font-semibold" style={{ color: colors.foreground }}>
									Settings
								</Text>
							</Pressable>
						</View>
					</View>

					<ScrollView
						horizontal
						showsHorizontalScrollIndicator={false}
						contentContainerClassName="px-4 pb-2.5 gap-1.5"
					>
						{availableTabs.map((tab) => (
							<Pill
								key={tab.key}
								label={tab.label}
								active={section === tab.key}
								onPress={() => setSection(tab.key)}
							/>
						))}
					</ScrollView>
				</View>
			}
		>
			<View className="px-4 pt-4">
				{section === 'overview' ? (
					<ProjectOverviewTab
						project={project}
						tasks={tasks}
						statuses={statuses}
						cycles={cycles}
						modules={modules}
						milestones={milestones}
						updates={updates}
						pages={pages}
						onOpenSection={(target) => setSection(target)}
					/>
				) : section === 'tasks' ? (
					<View className="gap-3 pb-12">
						<View className="flex-row items-center gap-2">
							<TextInput
								value={draftTitle}
								onChangeText={setDraftTitle}
								placeholder={`Add task to ${project.key}…`}
								placeholderTextColor={colors.inkTertiary}
								returnKeyType="done"
								onSubmitEditing={() => void handleQuickAdd()}
								className="flex-1 text-sm px-3.5 py-2.5 rounded-2xl border"
								style={{
									color: colors.foreground,
									backgroundColor: colors.surfaceSecondary,
									borderColor: colors.border
								}}
							/>
							<Pressable
								accessibilityRole="button"
								disabled={!draftTitle.trim() || creating}
								onPress={() => {
									void hapticLight()
									void handleQuickAdd()
								}}
								className="h-11 px-3.5 rounded-2xl flex-row items-center gap-1"
								style={{ backgroundColor: draftTitle.trim() ? colors.accent : colors.border }}
							>
								<Plus size={15} color={colors.accentForeground} />
							</Pressable>
						</View>

						<Pill
							label="Open Board & Calendar in Tasks"
							tone="primary"
							icon={<CheckSquare size={12} color={colors.accent} />}
							onPress={() =>
								router.push(`/(tabs)/tasks?projectId=${encodeURIComponent(project.id)}` as never)
							}
						/>

						{projectTasks.length === 0 ? (
							<EmptyStateView
								icon={<CheckSquare size={22} color={colors.muted} />}
								title="No open tasks"
								description={`Add the first task for ${project.name} above.`}
							/>
						) : (
							projectTasks.map((task) => (
								<TaskRow
									key={task.id}
									task={task}
									status={statusById.get(task.statusId)}
									lookups={taskLookups}
									onPress={(pressed) => router.push(`/task/${pressed.id}` as never)}
								/>
							))
						)}
					</View>
				) : section === 'cycles' ? (
					<ProjectCyclesTab project={project} cycles={cycles} tasks={tasks} statuses={statuses} />
				) : section === 'modules' ? (
					<ProjectModulesTab project={project} modules={modules} tasks={tasks} statuses={statuses} />
				) : section === 'pages' ? (
					<ProjectPagesTab
						project={project}
						pages={pages}
						allDocs={docPages}
						onChanged={() => void loadProjectPages()}
					/>
				) : section === 'views' ? (
					<View className="gap-2.5 pb-12">
						{projectViews.length === 0 ? (
							<EmptyStateView
								icon={<Bookmark size={22} color={colors.muted} />}
								title="No project views"
								description="Create saved views in Huriro web to share custom filters and layouts here."
							/>
						) : (
							projectViews.map((view) => (
								<Pressable
									key={view.id}
									accessibilityRole="button"
									onPress={() => router.push(`/(tabs)/tasks?viewId=${encodeURIComponent(view.id)}` as never)}
									className="flex-row items-center justify-between rounded-2xl px-4 py-3.5 border"
									style={{ backgroundColor: colors.surface, borderColor: colors.border }}
								>
									<View className="flex-row items-center gap-2.5 flex-1">
										<Bookmark size={15} color={colors.accent} />
										<Text
											numberOfLines={1}
											className="text-sm font-semibold flex-1"
											style={{ color: colors.foreground }}
										>
											{view.name}
										</Text>
									</View>
									<Text className="text-xs capitalize" style={{ color: colors.muted }}>
										{view.layout}
									</Text>
								</Pressable>
							))
						)}
					</View>
				) : (
					<ProjectIntakeTab project={project} tasks={tasks} />
				)}
			</View>
		</Container>
	)
}

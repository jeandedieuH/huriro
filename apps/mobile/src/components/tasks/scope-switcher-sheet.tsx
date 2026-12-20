import type {
	CycleDto,
	InitiativeDto,
	ProjectDto,
	ProjectModuleDto,
	ProjectStatusDto,
	SavedViewDto,
	TaskDto
} from '@huriro/contracts'
import {
	Bookmark,
	Check,
	Compass,
	FolderKanban,
	Inbox,
	Layers,
	Repeat,
	Star,
	Trash2
} from 'lucide-react-native'
import { Pressable, Text, View } from 'react-native'
import { hapticSelection } from '../../lib/haptics'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../lib/theme'
import { ModalSheet } from '../ui'
import { computeCycleBurnup, type TaskScope } from './task-helpers'

interface ScopeSwitcherSheetProps {
	readonly visible: boolean
	readonly scope: TaskScope
	readonly projects: readonly ProjectDto[]
	readonly favoriteProjectIds?: ReadonlySet<string>
	readonly cycles: readonly CycleDto[]
	readonly modules?: readonly ProjectModuleDto[]
	readonly initiatives: readonly InitiativeDto[]
	readonly views: readonly SavedViewDto[]
	readonly tasks: readonly TaskDto[]
	readonly statuses: readonly ProjectStatusDto[]
	readonly onSelect: (scope: TaskScope) => void
	readonly onOpenProjectsDirectory?: () => void
	readonly onOpenTrash?: () => void
	readonly onClose: () => void
}

/**
 * Scope Switcher bottom sheet for Tasks: My Work, Triage Queue, All Tasks,
 * Projects (with favorite stars), Modules, Cycles (with burnup progress bar),
 * Initiatives, Saved Views, plus quick links to Projects Directory & Trash.
 */
export function ScopeSwitcherSheet({
	visible,
	scope,
	projects,
	favoriteProjectIds,
	cycles,
	modules = [],
	initiatives,
	views,
	tasks,
	statuses,
	onSelect,
	onOpenProjectsDirectory,
	onOpenTrash,
	onClose
}: ScopeSwitcherSheetProps) {
	const colors = useHuriroColors()
	const activeProjects = projects.filter((p) => p.archivedAt === null)
	const activeModules = modules.filter((m) => m.archivedAt === null)

	const selectScope = (next: TaskScope) => {
		void hapticSelection()
		onSelect(next)
		onClose()
	}

	const isSelected = (candidate: TaskScope) => {
		if (candidate.kind !== scope.kind) return false
		if ('id' in candidate && 'id' in scope) return candidate.id === scope.id
		return true
	}

	return (
		<ModalSheet
			visible={visible}
			title="Task Scopes"
			subtitle="Switch view across work, projects, and cycles"
			onClose={onClose}
		>
			<View className="gap-4">
				<View className="gap-1.5">
					{(
						[
							{ kind: 'my-work', label: 'My Work', icon: <Layers size={16} color={colors.accent} /> },
							{ kind: 'triage', label: 'Triage Queue', icon: <Inbox size={16} color={colors.warning} /> },
							{
								kind: 'all',
								label: 'All Workspace Tasks',
								icon: <FolderKanban size={16} color={colors.muted} />
							}
						] as const
					).map((item) => {
						const active = isSelected({ kind: item.kind })
						return (
							<Pressable
								key={item.kind}
								accessibilityRole="button"
								onPress={() => selectScope({ kind: item.kind })}
								className="flex-row items-center justify-between rounded-2xl px-4 py-3 min-h-12 border"
								style={{
									backgroundColor: active ? `${colors.accent}14` : colors.surfaceSecondary,
									borderColor: active ? colors.accent : colors.border
								}}
							>
								<View className="flex-row items-center gap-3">
									{item.icon}
									<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
										{item.label}
									</Text>
								</View>
								{active ? <Check size={16} color={colors.accent} /> : null}
							</Pressable>
						)
					})}
				</View>

				{activeProjects.length > 0 ? (
					<View className="gap-1.5">
						<Text className="text-xs font-semibold px-1" style={{ color: colors.muted }}>
							Projects
						</Text>
						{activeProjects.map((proj) => {
							const active = isSelected({ kind: 'project', id: proj.id })
							const count = tasks.filter((i) => i.projectId === proj.id).length
							const isFav = favoriteProjectIds?.has(proj.id) ?? false
							return (
								<Pressable
									key={proj.id}
									accessibilityRole="button"
									onPress={() => selectScope({ kind: 'project', id: proj.id })}
									className="flex-row items-center justify-between rounded-2xl px-4 py-3 min-h-12 border"
									style={{
										backgroundColor: active ? `${colors.accent}14` : colors.surface,
										borderColor: active ? colors.accent : colors.border
									}}
								>
									<View className="flex-row items-center gap-2.5 flex-1">
										{proj.icon ? <Text className="text-sm">{proj.icon}</Text> : null}
										<Text className="text-xs font-mono font-bold" style={{ color: colors.accent }}>
											{proj.key}
										</Text>
										<Text
											numberOfLines={1}
											className="text-sm font-medium flex-1"
											style={{ color: colors.foreground }}
										>
											{proj.name}
										</Text>
										{isFav ? <Star size={12} color={colors.warning} fill={colors.warning} /> : null}
									</View>
									<Text className="text-xs" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
										{count}
									</Text>
								</Pressable>
							)
						})}
					</View>
				) : null}

				{activeModules.length > 0 ? (
					<View className="gap-1.5">
						<Text className="text-xs font-semibold px-1" style={{ color: colors.muted }}>
							Modules
						</Text>
						{activeModules.map((mod) => {
							const active = isSelected({ kind: 'module', id: mod.id })
							const count = tasks.filter((i) => (i.moduleIds ?? []).includes(mod.id)).length
							return (
								<Pressable
									key={mod.id}
									accessibilityRole="button"
									onPress={() => selectScope({ kind: 'module', id: mod.id })}
									className="flex-row items-center justify-between rounded-2xl px-4 py-3 min-h-12 border"
									style={{
										backgroundColor: active ? `${colors.accent}14` : colors.surface,
										borderColor: active ? colors.accent : colors.border
									}}
								>
									<View className="flex-row items-center gap-2.5 flex-1">
										<Layers size={14} color={colors.accent} />
										<Text
											numberOfLines={1}
											className="text-sm font-medium flex-1"
											style={{ color: colors.foreground }}
										>
											{mod.name}
										</Text>
									</View>
									<Text className="text-xs" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
										{count}
									</Text>
								</Pressable>
							)
						})}
					</View>
				) : null}

				{cycles.length > 0 ? (
					<View className="gap-1.5">
						<Text className="text-xs font-semibold px-1" style={{ color: colors.muted }}>
							Cycles & Burnup
						</Text>
						{cycles.map((cycle) => {
							const active = isSelected({ kind: 'cycle', id: cycle.id })
							const stats = computeCycleBurnup(cycle, tasks, statuses)
							return (
								<Pressable
									key={cycle.id}
									accessibilityRole="button"
									onPress={() => selectScope({ kind: 'cycle', id: cycle.id })}
									className="rounded-2xl p-3.5 gap-2 border"
									style={{
										backgroundColor: active ? `${colors.accent}14` : colors.surface,
										borderColor: active ? colors.accent : colors.border
									}}
								>
									<View className="flex-row items-center justify-between gap-2">
										<View className="flex-row items-center gap-2 flex-1">
											<Repeat size={14} color={colors.accent} />
											<Text
												numberOfLines={1}
												className="text-sm font-semibold flex-1"
												style={{ color: colors.foreground }}
											>
												{cycle.name}
											</Text>
										</View>
										<Text className="text-xs font-mono" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
											{stats.completed}/{stats.total} ({stats.percent}%)
										</Text>
									</View>
									<View
										className="h-1.5 w-full rounded-full overflow-hidden"
										style={{ backgroundColor: colors.surfaceSecondary }}
									>
										<View
											className="h-full rounded-full"
											style={{ width: `${stats.percent}%`, backgroundColor: colors.accent }}
										/>
									</View>
								</Pressable>
							)
						})}
					</View>
				) : null}

				{initiatives.length > 0 ? (
					<View className="gap-1.5">
						<Text className="text-xs font-semibold px-1" style={{ color: colors.muted }}>
							Initiatives
						</Text>
						{initiatives.map((init) => {
							const active = isSelected({ kind: 'initiative', id: init.id })
							return (
								<Pressable
									key={init.id}
									accessibilityRole="button"
									onPress={() => selectScope({ kind: 'initiative', id: init.id })}
									className="flex-row items-center justify-between rounded-2xl px-4 py-3 min-h-12 border"
									style={{
										backgroundColor: active ? `${colors.accent}14` : colors.surface,
										borderColor: active ? colors.accent : colors.border
									}}
								>
									<View className="flex-row items-center gap-2.5 flex-1">
										<Compass size={15} color={colors.info} />
										<Text
											numberOfLines={1}
											className="text-sm font-medium flex-1"
											style={{ color: colors.foreground }}
										>
											{init.name}
										</Text>
									</View>
									{active ? <Check size={16} color={colors.accent} /> : null}
								</Pressable>
							)
						})}
					</View>
				) : null}

				{views.length > 0 ? (
					<View className="gap-1.5">
						<Text className="text-xs font-semibold px-1" style={{ color: colors.muted }}>
							Saved Views
						</Text>
						{views.map((view) => {
							const active = isSelected({ kind: 'view', id: view.id })
							return (
								<Pressable
									key={view.id}
									accessibilityRole="button"
									onPress={() => selectScope({ kind: 'view', id: view.id })}
									className="flex-row items-center justify-between rounded-2xl px-4 py-3 min-h-12 border"
									style={{
										backgroundColor: active ? `${colors.accent}14` : colors.surface,
										borderColor: active ? colors.accent : colors.border
									}}
								>
									<View className="flex-row items-center gap-2.5 flex-1">
										<Bookmark size={14} color={colors.muted} />
										<Text
											numberOfLines={1}
											className="text-sm font-medium flex-1"
											style={{ color: colors.foreground }}
										>
											{view.name}
										</Text>
									</View>
									{active ? <Check size={16} color={colors.accent} /> : null}
								</Pressable>
							)
						})}
					</View>
				) : null}
				{onOpenProjectsDirectory || onOpenTrash ? (
					<View className="flex-row gap-2 pt-1">
						{onOpenProjectsDirectory ? (
							<Pressable
								accessibilityRole="button"
								onPress={() => {
									onClose()
									onOpenProjectsDirectory()
								}}
								className="flex-1 flex-row items-center justify-center gap-1.5 rounded-2xl py-3 border min-h-11"
								style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
							>
								<FolderKanban size={14} color={colors.accent} />
								<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
									All Projects
								</Text>
							</Pressable>
						) : null}
						{onOpenTrash ? (
							<Pressable
								accessibilityRole="button"
								onPress={() => {
									onClose()
									onOpenTrash()
								}}
								className="flex-row items-center justify-center gap-1.5 rounded-2xl px-4 py-3 border min-h-11"
								style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
							>
								<Trash2 size={14} color={colors.muted} />
								<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
									Trash
								</Text>
							</Pressable>
						) : null}
					</View>
				) : null}
			</View>
		</ModalSheet>
	)
}

import type { ModuleStatus, ProjectDto, ProjectModuleDto, ProjectStatusDto, TaskDto } from '@huriro/contracts'
import { computeModuleProgress } from '@huriro/domain'
import { useSyncEngine } from '@huriro/sync-client'
import { useRouter } from 'expo-router'
import { Archive, Layers, Plus } from 'lucide-react-native'
import { useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { hapticSelection, hapticSuccess } from '../../lib/haptics'
import { useMobileRuntime } from '../../lib/runtime-context'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../lib/theme'
import { ModalSheet, Pill, StatusBadge } from '../ui'

const MODULE_STATUS_META: Record<
	ModuleStatus,
	{ readonly label: string; readonly tone: 'default' | 'primary' | 'success' | 'warning' | 'danger' }
> = {
	backlog: { label: 'Backlog', tone: 'default' },
	planned: { label: 'Planned', tone: 'default' },
	in_progress: { label: 'In progress', tone: 'primary' },
	paused: { label: 'Paused', tone: 'warning' },
	completed: { label: 'Completed', tone: 'success' },
	cancelled: { label: 'Cancelled', tone: 'danger' }
}

interface ProjectModulesTabProps {
	readonly project: ProjectDto
	readonly modules: readonly ProjectModuleDto[]
	readonly tasks: readonly TaskDto[]
	readonly statuses: readonly ProjectStatusDto[]
}

export function ProjectModulesTab({ project, modules, tasks, statuses }: ProjectModulesTabProps) {
	const router = useRouter()
	const engine = useSyncEngine()
	const { runtime } = useMobileRuntime()
	const colors = useHuriroColors()

	const [filter, setFilter] = useState<'active' | 'archived'>('active')
	const [createOpen, setCreateOpen] = useState(false)
	const [selectedModule, setSelectedModule] = useState<ProjectModuleDto | null>(null)
	const [name, setName] = useState('')
	const [description, setDescription] = useState('')
	const [status, setStatus] = useState<ModuleStatus>('planned')
	const [error, setError] = useState<string | null>(null)
	const [busy, setBusy] = useState(false)

	const statusById = new Map(statuses.map((s) => [s.id, s]))
	const visibleModules = modules.filter(
		(m) => m.projectId === project.id && (filter === 'active' ? m.archivedAt === null : m.archivedAt !== null)
	)

	async function handleCreateModule() {
		if (!name.trim() || busy) return
		if (!runtime || runtime.isPreview) {
			setError('Creating modules requires a live workspace connection.')
			return
		}
		setBusy(true)
		setError(null)
		try {
			const created = await runtime.api.createModule(project.id, {
				name: name.trim(),
				description: description.trim(),
				status
			})
			engine.collections.projectModulesManaged.upsertMany([created])
			setName('')
			setDescription('')
			setStatus('planned')
			setCreateOpen(false)
			void hapticSuccess()
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Unable to create module.')
		} finally {
			setBusy(false)
		}
	}

	async function handleUpdateModule(
		mod: ProjectModuleDto,
		patch: { status?: ModuleStatus; archived?: boolean }
	) {
		if (!runtime || runtime.isPreview || busy) return
		setBusy(true)
		setError(null)
		try {
			const updated = await runtime.api.updateModule(project.id, mod.id, {
				...patch,
				version: mod.version
			})
			engine.collections.projectModulesManaged.upsertMany([updated])
			setSelectedModule(updated)
			void hapticSuccess()
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to update module.')
		} finally {
			setBusy(false)
		}
	}

	const selectedTasks = selectedModule
		? tasks.filter((t) => t.projectId === project.id && (t.moduleIds ?? []).includes(selectedModule.id))
		: []

	return (
		<View className="gap-3.5 pb-10">
			<View className="flex-row items-center justify-between gap-2">
				<View className="flex-row items-center gap-1.5">
					<Pill label="Active" active={filter === 'active'} onPress={() => setFilter('active')} />
					<Pill label="Archived" active={filter === 'archived'} onPress={() => setFilter('archived')} />
				</View>
				<Pill
					label="New module"
					tone="primary"
					icon={<Plus size={12} color={colors.accent} />}
					onPress={() => {
						setError(null)
						setCreateOpen(true)
					}}
				/>
			</View>

			{visibleModules.length === 0 ? (
				<Text className="text-xs text-center py-8" style={{ color: colors.muted }}>
					{filter === 'active' ? 'No active modules in this project.' : 'No archived modules.'}
				</Text>
			) : (
				visibleModules.map((mod) => {
					const modTasks = tasks.filter(
						(t) => t.projectId === project.id && (t.moduleIds ?? []).includes(mod.id)
					)
					const progress = computeModuleProgress(modTasks, (sid) => statusById.get(sid)?.category)
					const meta = MODULE_STATUS_META[mod.status]
					return (
						<Pressable
							key={mod.id}
							accessibilityRole="button"
							onPress={() => {
								void hapticSelection()
								setError(null)
								setSelectedModule(mod)
							}}
							className="rounded-2xl p-4 gap-2.5 border"
							style={{ backgroundColor: colors.surface, borderColor: colors.border }}
						>
							<View className="flex-row items-center justify-between gap-2">
								<View className="flex-row items-center gap-2 flex-1">
									<Layers size={15} color={colors.accent} />
									<Text
										numberOfLines={1}
										className="text-sm font-semibold flex-1"
										style={{ color: colors.foreground }}
									>
										{mod.name}
									</Text>
								</View>
								<StatusBadge label={meta.label} tone={meta.tone} />
							</View>
							{mod.description ? (
								<Text numberOfLines={2} className="text-xs" style={{ color: colors.muted }}>
									{mod.description}
								</Text>
							) : null}
							<View className="gap-1">
								<View
									className="h-1.5 rounded-full overflow-hidden"
									style={{ backgroundColor: colors.surfaceSecondary }}
								>
									<View
										className="h-full rounded-full"
										style={{ width: `${progress.percentCompleted ?? 0}%`, backgroundColor: colors.accent }}
									/>
								</View>
								<Text className="text-[11px]" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
									{progress.completed}/{progress.denominator} done
									{mod.endDate ? ` · Due ${mod.endDate}` : ''}
								</Text>
							</View>
						</Pressable>
					)
				})
			)}

			<ModalSheet visible={createOpen} title="New Module" onClose={() => setCreateOpen(false)}>
				<View className="gap-3">
					<TextInput
						value={name}
						onChangeText={setName}
						placeholder="Module name"
						placeholderTextColor={colors.inkTertiary}
						className="text-sm px-3.5 py-2.5 rounded-xl border"
						style={{
							color: colors.foreground,
							backgroundColor: colors.surfaceSecondary,
							borderColor: colors.border
						}}
					/>
					<TextInput
						value={description}
						onChangeText={setDescription}
						placeholder="Description (optional)"
						placeholderTextColor={colors.inkTertiary}
						multiline
						className="text-sm px-3.5 py-2.5 rounded-xl border min-h-16"
						textAlignVertical="top"
						style={{
							color: colors.foreground,
							backgroundColor: colors.surfaceSecondary,
							borderColor: colors.border
						}}
					/>
					<View className="flex-row flex-wrap gap-1.5">
						{(['backlog', 'planned', 'in_progress', 'paused', 'completed', 'cancelled'] as const).map((s) => (
							<Pill
								key={s}
								label={MODULE_STATUS_META[s].label}
								active={status === s}
								onPress={() => setStatus(s)}
							/>
						))}
					</View>
					{error ? (
						<Text className="text-xs" style={{ color: colors.danger }}>
							{error}
						</Text>
					) : null}
					<Pressable
						accessibilityRole="button"
						disabled={!name.trim() || busy}
						onPress={() => void handleCreateModule()}
						className="rounded-2xl py-3.5 items-center justify-center min-h-12"
						style={{ backgroundColor: name.trim() ? colors.accent : colors.border }}
					>
						<Text className="text-sm font-semibold" style={{ color: colors.accentForeground }}>
							{busy ? 'Creating…' : 'Create module'}
						</Text>
					</Pressable>
				</View>
			</ModalSheet>

			<ModalSheet
				visible={Boolean(selectedModule)}
				title={selectedModule?.name ?? 'Module'}
				subtitle={selectedModule?.description || undefined}
				onClose={() => setSelectedModule(null)}
			>
				{selectedModule ? (
					<View className="gap-3.5">
						<View className="gap-1.5">
							<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
								Status
							</Text>
							<View className="flex-row flex-wrap gap-1.5">
								{(['backlog', 'planned', 'in_progress', 'paused', 'completed', 'cancelled'] as const).map(
									(s) => (
										<Pill
											key={s}
											label={MODULE_STATUS_META[s].label}
											active={selectedModule.status === s}
											onPress={() => void handleUpdateModule(selectedModule, { status: s })}
										/>
									)
								)}
							</View>
						</View>

						<View className="gap-1.5">
							<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
								Tasks ({selectedTasks.length})
							</Text>
							{selectedTasks.length === 0 ? (
								<Text className="text-xs" style={{ color: colors.inkTertiary }}>
									No tasks linked to this module yet.
								</Text>
							) : (
								selectedTasks.slice(0, 12).map((t) => (
									<Pressable
										key={t.id}
										accessibilityRole="button"
										onPress={() => {
											setSelectedModule(null)
											router.push(`/task/${t.id}` as never)
										}}
										className="flex-row items-center gap-2 rounded-xl px-3 py-2.5 border"
										style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
									>
										<Text className="text-xs font-mono" style={{ color: colors.muted }}>
											{t.identifier}
										</Text>
										<Text
											numberOfLines={1}
											className="text-xs font-medium flex-1"
											style={{ color: colors.foreground }}
										>
											{t.title}
										</Text>
									</Pressable>
								))
							)}
						</View>

						{error ? (
							<Text className="text-xs" style={{ color: colors.danger }}>
								{error}
							</Text>
						) : null}

						<Pressable
							accessibilityRole="button"
							disabled={busy}
							onPress={() =>
								void handleUpdateModule(selectedModule, {
									archived: selectedModule.archivedAt === null
								})
							}
							className="flex-row items-center justify-center gap-1.5 rounded-2xl py-3 border min-h-11"
							style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
						>
							<Archive size={14} color={colors.foreground} />
							<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
								{selectedModule.archivedAt === null ? 'Archive module' : 'Unarchive module'}
							</Text>
						</Pressable>
					</View>
				) : null}
			</ModalSheet>
		</View>
	)
}

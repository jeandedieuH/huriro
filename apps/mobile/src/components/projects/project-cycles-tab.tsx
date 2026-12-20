import type {
	CycleCompletionPreviewDto,
	CycleDto,
	ProjectDto,
	ProjectStatusDto,
	TaskDto
} from '@huriro/contracts'
import { computeCycleBurnup, useSyncEngine } from '@huriro/sync-client'
import { useRouter } from 'expo-router'
import { CheckCircle2, Plus, Repeat } from 'lucide-react-native'
import { useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { hapticSelection, hapticSuccess } from '../../lib/haptics'
import { useMobileRuntime } from '../../lib/runtime-context'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../lib/theme'
import { ModalSheet, Pill, StatusBadge } from '../ui'

interface ProjectCyclesTabProps {
	readonly project: ProjectDto
	readonly cycles: readonly CycleDto[]
	readonly tasks: readonly TaskDto[]
	readonly statuses: readonly ProjectStatusDto[]
}

export function ProjectCyclesTab({ project, cycles, tasks, statuses }: ProjectCyclesTabProps) {
	const router = useRouter()
	const engine = useSyncEngine()
	const { runtime } = useMobileRuntime()
	const colors = useHuriroColors()

	const [createOpen, setCreateOpen] = useState(false)
	const [name, setName] = useState('')
	const [startsAt, setStartsAt] = useState('')
	const [endsAt, setEndsAt] = useState('')
	const [error, setError] = useState<string | null>(null)
	const [busy, setBusy] = useState(false)

	const [completingCycle, setCompletingCycle] = useState<CycleDto | null>(null)
	const [preview, setPreview] = useState<CycleCompletionPreviewDto | null>(null)
	const [previewError, setPreviewError] = useState<string | null>(null)

	const projectCycles = cycles.filter((c) => c.projectId === project.id)
	const activeCycles = projectCycles.filter((c) => c.status === 'active')
	const plannedCycles = projectCycles.filter((c) => c.status === 'planned')
	const completedCycles = projectCycles.filter((c) => c.status === 'completed')

	async function handleCreateCycle() {
		if (!name.trim() || busy) return
		const startClean = startsAt.trim()
		const endClean = endsAt.trim()
		const hasDates = startClean.length > 0 || endClean.length > 0
		if (hasDates && (!/^\d{4}-\d{2}-\d{2}$/.test(startClean) || !/^\d{4}-\d{2}-\d{2}$/.test(endClean))) {
			setError('Provide both start and end dates as YYYY-MM-DD, or leave both blank for an undated draft.')
			return
		}
		if (!runtime || runtime.isPreview) {
			setError('Creating cycles requires a live workspace connection.')
			return
		}
		setBusy(true)
		setError(null)
		try {
			const created = await runtime.api.createCycle({
				projectId: project.id,
				name: name.trim(),
				isDraft: !hasDates,
				...(hasDates ? { startsAt: startClean, endsAt: endClean } : {})
			})
			engine.collections.cyclesManaged.upsertMany([created])
			setName('')
			setStartsAt('')
			setEndsAt('')
			setCreateOpen(false)
			void hapticSuccess()
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Unable to create cycle.')
		} finally {
			setBusy(false)
		}
	}

	async function openCompletePreview(cycle: CycleDto) {
		setCompletingCycle(cycle)
		setPreview(null)
		setPreviewError(null)
		if (!runtime || runtime.isPreview) {
			setPreviewError('Completing cycles requires a live workspace connection.')
			return
		}
		try {
			const data = await runtime.api.getCycleCompletionPreview(cycle.id)
			setPreview(data)
		} catch (err) {
			setPreviewError(err instanceof Error ? err.message : 'Failed to load completion preview.')
		}
	}

	async function handleConfirmComplete() {
		if (!completingCycle || !runtime || runtime.isPreview || busy) return
		setBusy(true)
		setPreviewError(null)
		try {
			const res = await runtime.api.completeCycle(completingCycle.id, {
				version: completingCycle.version
			})
			engine.collections.cyclesManaged.upsertMany([res.cycle])
			setCompletingCycle(null)
			setPreview(null)
			void hapticSuccess()
		} catch (err) {
			setPreviewError(err instanceof Error ? err.message : 'Failed to complete cycle.')
		} finally {
			setBusy(false)
		}
	}

	function renderGroup(title: string, items: readonly CycleDto[]) {
		if (items.length === 0) return null
		return (
			<View className="gap-2">
				<Text className="text-xs font-bold uppercase tracking-wider px-0.5" style={{ color: colors.muted }}>
					{title} ({items.length})
				</Text>
				{items.map((cycle) => {
					const stats = computeCycleBurnup(cycle, tasks, statuses)
					return (
						<View
							key={cycle.id}
							className="rounded-2xl p-4 gap-2.5 border"
							style={{ backgroundColor: colors.surface, borderColor: colors.border }}
						>
							<Pressable
								accessibilityRole="button"
								onPress={() => {
									void hapticSelection()
									router.push(`/(tabs)/tasks?projectId=${encodeURIComponent(project.id)}` as never)
								}}
								className="gap-2"
							>
								<View className="flex-row items-center justify-between gap-2">
									<View className="flex-row items-center gap-2 flex-1">
										<Repeat size={15} color={cycle.status === 'active' ? colors.accent : colors.muted} />
										<Text
											numberOfLines={1}
											className="text-sm font-semibold flex-1"
											style={{ color: colors.foreground }}
										>
											{cycle.name}
										</Text>
									</View>
									<StatusBadge
										label={cycle.isDraft ? 'Draft' : cycle.status}
										tone={
											cycle.status === 'active'
												? 'primary'
												: cycle.status === 'completed'
													? 'success'
													: 'default'
										}
									/>
								</View>

								<Text className="text-xs font-mono" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
									{cycle.startsAt && cycle.endsAt ? `${cycle.startsAt} → ${cycle.endsAt}` : 'Undated draft'}
								</Text>

								<View className="gap-1">
									<View
										className="h-1.5 rounded-full overflow-hidden"
										style={{ backgroundColor: colors.surfaceSecondary }}
									>
										<View
											className="h-full rounded-full"
											style={{ width: `${stats.percent}%`, backgroundColor: colors.accent }}
										/>
									</View>
									<Text className="text-[11px]" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
										{stats.completed}/{stats.total} completed ({stats.percent}%)
									</Text>
								</View>
							</Pressable>

							{cycle.status === 'active' ? (
								<Pressable
									accessibilityRole="button"
									onPress={() => void openCompletePreview(cycle)}
									className="flex-row items-center justify-center gap-1.5 rounded-xl py-2.5 border min-h-10"
									style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
								>
									<CheckCircle2 size={14} color={colors.success} />
									<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
										Complete cycle…
									</Text>
								</Pressable>
							) : null}
						</View>
					)
				})}
			</View>
		)
	}

	return (
		<View className="gap-4 pb-10">
			<View className="flex-row justify-end">
				<Pill
					label="New cycle"
					tone="primary"
					icon={<Plus size={12} color={colors.accent} />}
					onPress={() => {
						setError(null)
						setCreateOpen(true)
					}}
				/>
			</View>

			{projectCycles.length === 0 ? (
				<Text className="text-xs text-center py-8" style={{ color: colors.muted }}>
					No cycles yet. Create an undated draft or schedule a sprint.
				</Text>
			) : (
				<>
					{renderGroup('Active', activeCycles)}
					{renderGroup('Planned & Drafts', plannedCycles)}
					{renderGroup('Completed', completedCycles)}
				</>
			)}

			<ModalSheet visible={createOpen} title="New Cycle" onClose={() => setCreateOpen(false)}>
				<View className="gap-3">
					<TextInput
						value={name}
						onChangeText={setName}
						placeholder="Cycle name (e.g. Cycle 15)"
						placeholderTextColor={colors.inkTertiary}
						className="text-sm px-3.5 py-2.5 rounded-xl border"
						style={{
							color: colors.foreground,
							backgroundColor: colors.surfaceSecondary,
							borderColor: colors.border
						}}
					/>
					<View className="flex-row gap-2">
						<TextInput
							value={startsAt}
							onChangeText={setStartsAt}
							placeholder="Start YYYY-MM-DD"
							placeholderTextColor={colors.inkTertiary}
							className="flex-1 text-xs font-mono px-3 py-2.5 rounded-xl border"
							style={{
								color: colors.foreground,
								backgroundColor: colors.surfaceSecondary,
								borderColor: colors.border
							}}
						/>
						<TextInput
							value={endsAt}
							onChangeText={setEndsAt}
							placeholder="End YYYY-MM-DD"
							placeholderTextColor={colors.inkTertiary}
							className="flex-1 text-xs font-mono px-3 py-2.5 rounded-xl border"
							style={{
								color: colors.foreground,
								backgroundColor: colors.surfaceSecondary,
								borderColor: colors.border
							}}
						/>
					</View>
					<Text className="text-[11px]" style={{ color: colors.muted }}>
						Leave dates blank to create an undated draft cycle.
					</Text>
					{error ? (
						<Text className="text-xs" style={{ color: colors.danger }}>
							{error}
						</Text>
					) : null}
					<Pressable
						accessibilityRole="button"
						disabled={!name.trim() || busy}
						onPress={() => void handleCreateCycle()}
						className="rounded-2xl py-3.5 items-center justify-center min-h-12"
						style={{ backgroundColor: name.trim() ? colors.accent : colors.border }}
					>
						<Text className="text-sm font-semibold" style={{ color: colors.accentForeground }}>
							{busy ? 'Creating…' : 'Create cycle'}
						</Text>
					</Pressable>
				</View>
			</ModalSheet>

			<ModalSheet
				visible={Boolean(completingCycle)}
				title="Complete Cycle"
				subtitle={completingCycle?.name}
				onClose={() => setCompletingCycle(null)}
			>
				<View className="gap-3">
					{previewError ? (
						<Text className="text-xs" style={{ color: colors.danger }}>
							{previewError}
						</Text>
					) : !preview ? (
						<Text className="text-xs" style={{ color: colors.muted }}>
							Loading rollover preview…
						</Text>
					) : (
						<>
							<Text className="text-xs leading-5" style={{ color: colors.foreground }}>
								{preview.unfinishedCount} unfinished task(s) ({preview.unfinishedEstimate} pts) will follow{' '}
								<Text className="font-semibold">{preview.rolloverMode.replace('_', ' ')}</Text>
								{preview.targetCycleName ? ` → ${preview.targetCycleName}` : ''}.
							</Text>
							<Pressable
								accessibilityRole="button"
								disabled={busy}
								onPress={() => void handleConfirmComplete()}
								className="rounded-2xl py-3.5 items-center justify-center min-h-12"
								style={{ backgroundColor: colors.accent }}
							>
								<Text className="text-sm font-semibold" style={{ color: colors.accentForeground }}>
									{busy ? 'Completing…' : 'Confirm & Complete Cycle'}
								</Text>
							</Pressable>
						</>
					)}
				</View>
			</ModalSheet>
		</View>
	)
}

import type {
	CycleDto,
	PlanningHealth,
	ProjectDto,
	ProjectMilestoneDto,
	ProjectModuleDto,
	ProjectOverviewDto,
	ProjectPageSummaryDto,
	ProjectStatusDto,
	ProjectUpdateDto,
	TaskDto
} from '@huriro/contracts'
import { computeProjectSummary, useSyncEngine } from '@huriro/sync-client'
import { useRouter } from 'expo-router'
import { AlertTriangle, FileText, Flag, Plus, Repeat } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { hapticSelection, hapticSuccess } from '../../lib/haptics'
import { useMobileRuntime } from '../../lib/runtime-context'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../lib/theme'
import { useMobileAvailabilityStore } from '../../stores/availability-store'
import { ModalSheet, Pill, StatusBadge, UserAvatar } from '../ui'

const HEALTH_META: Record<
	PlanningHealth,
	{ readonly label: string; readonly tone: 'success' | 'warning' | 'danger' | 'primary' }
> = {
	on_track: { label: 'On track', tone: 'success' },
	at_risk: { label: 'At risk', tone: 'warning' },
	off_track: { label: 'Off track', tone: 'danger' },
	completed: { label: 'Completed', tone: 'primary' }
}

interface ProjectOverviewTabProps {
	readonly project: ProjectDto
	readonly tasks: readonly TaskDto[]
	readonly statuses: readonly ProjectStatusDto[]
	readonly cycles: readonly CycleDto[]
	readonly modules: readonly ProjectModuleDto[]
	readonly milestones: readonly ProjectMilestoneDto[]
	readonly updates: readonly ProjectUpdateDto[]
	readonly pages: readonly ProjectPageSummaryDto[]
	readonly onOpenSection: (section: 'tasks' | 'cycles' | 'modules' | 'pages') => void
}

export function ProjectOverviewTab({
	project,
	tasks,
	statuses,
	cycles,
	modules,
	milestones,
	updates,
	pages,
	onOpenSection
}: ProjectOverviewTabProps) {
	const router = useRouter()
	const engine = useSyncEngine()
	const { runtime } = useMobileRuntime()
	const colors = useHuriroColors()
	const byUser = useMobileAvailabilityStore((s) => s.byUser)

	const [serverOverview, setServerOverview] = useState<ProjectOverviewDto | null>(null)
	const [isOfflineFallback, setIsOfflineFallback] = useState(false)
	const [updateSheetOpen, setUpdateSheetOpen] = useState(false)
	const [milestoneSheetOpen, setMilestoneSheetOpen] = useState(false)

	const [updateHealth, setUpdateHealth] = useState<PlanningHealth>('on_track')
	const [updateBody, setUpdateBody] = useState('')
	const [milestoneName, setMilestoneName] = useState('')
	const [milestoneDate, setMilestoneDate] = useState('')
	const [saving, setSaving] = useState(false)

	useEffect(() => {
		if (!runtime || runtime.isPreview) return
		let cancelled = false
		void runtime.api
			.getProjectOverview(project.id)
			.then((data) => {
				if (cancelled) return
				setServerOverview(data)
				setIsOfflineFallback(false)
			})
			.catch(() => {
				if (!cancelled) setIsOfflineFallback(true)
			})
		return () => {
			cancelled = true
		}
	}, [project.id, runtime])

	const localSummary = computeProjectSummary({
		project,
		tasks,
		statuses,
		cycles,
		modules,
		milestones,
		updates
	})

	const counts = serverOverview?.counts ?? {
		total: localSummary.total,
		open: localSummary.open,
		completed: localSummary.completed,
		cancelled: localSummary.cancelled,
		overdue: localSummary.overdue,
		blocked: 0,
		unestimated: 0
	}
	const percentCompleted = serverOverview
		? serverOverview.progress.percentCompleted
		: localSummary.percentCompleted
	const latestUpdate = serverOverview?.latestUpdates[0] ?? localSummary.latestUpdate
	const health = serverOverview?.health ?? latestUpdate?.health ?? null
	const activeCycle = serverOverview?.activeCycle ?? localSummary.activeCycle
	const shownMilestones = serverOverview?.milestones ?? milestones
	const shownPages = serverOverview?.pages ?? pages

	const leadProfile = project.leadUserId ? byUser[project.leadUserId] : null
	const leadName = leadProfile?.displayName ?? leadProfile?.handle ?? 'No lead assigned'

	async function handlePostUpdate() {
		if (!updateBody.trim() || saving) return
		setSaving(true)
		try {
			await engine.createProjectUpdate(project.id, {
				health: updateHealth,
				bodyText: updateBody.trim(),
				completedTasks: counts.completed,
				totalTasks: counts.total
			})
			setUpdateBody('')
			setUpdateSheetOpen(false)
			void hapticSuccess()
		} finally {
			setSaving(false)
		}
	}

	async function handleAddMilestone() {
		if (!milestoneName.trim() || saving) return
		setSaving(true)
		try {
			const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(milestoneDate.trim()) ? milestoneDate.trim() : null
			await engine.createProjectMilestone(project.id, {
				name: milestoneName.trim(),
				targetDate: cleanDate
			})
			setMilestoneName('')
			setMilestoneDate('')
			setMilestoneSheetOpen(false)
			void hapticSuccess()
		} finally {
			setSaving(false)
		}
	}

	const healthBadge = health ? HEALTH_META[health] : null

	return (
		<View className="gap-4 pb-10">
			{isOfflineFallback ? (
				<View
					className="flex-row items-center gap-2 rounded-xl px-3 py-2 border"
					style={{ backgroundColor: `${colors.warning}12`, borderColor: `${colors.warning}35` }}
				>
					<AlertTriangle size={13} color={colors.warning} />
					<Text className="text-[11px] flex-1" style={{ color: colors.foreground }}>
						Showing local replica counts — reconnect for full server overview aggregates.
					</Text>
				</View>
			) : null}

			{/* Goal, Lead & Health Card */}
			<View
				className="rounded-2xl p-4 gap-3 border"
				style={{ backgroundColor: colors.surface, borderColor: colors.border }}
			>
				<View className="flex-row items-center justify-between gap-2">
					<View className="flex-row items-center gap-2 flex-1">
						<UserAvatar name={leadName} size={26} />
						<View className="flex-1">
							<Text className="text-[11px]" style={{ color: colors.muted }}>
								Project Lead
							</Text>
							<Text numberOfLines={1} className="text-xs font-semibold" style={{ color: colors.foreground }}>
								{leadName}
							</Text>
						</View>
					</View>
					{healthBadge ? <StatusBadge label={healthBadge.label} tone={healthBadge.tone} /> : null}
				</View>

				{project.goal || project.description ? (
					<Text className="text-sm leading-5" style={{ color: colors.foreground }}>
						{project.goal || project.description}
					</Text>
				) : (
					<Text className="text-xs" style={{ color: colors.inkTertiary }}>
						No project goal written yet.
					</Text>
				)}

				<View className="gap-1.5">
					<View className="flex-row items-center justify-between">
						<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
							Progress
						</Text>
						<Text
							className="text-xs font-mono font-semibold"
							style={[TABULAR_NUMS_STYLE, { color: colors.foreground }]}
						>
							{percentCompleted !== null ? `${percentCompleted}%` : 'No scope'}
						</Text>
					</View>
					<View
						className="h-2 rounded-full overflow-hidden"
						style={{ backgroundColor: colors.surfaceSecondary }}
					>
						<View
							className="h-full rounded-full"
							style={{ width: `${percentCompleted ?? 0}%`, backgroundColor: colors.accent }}
						/>
					</View>
				</View>
			</View>

			{/* Stat Grid */}
			<View className="flex-row flex-wrap gap-2">
				{[
					{ label: 'Open', value: counts.open, color: colors.foreground },
					{ label: 'Completed', value: counts.completed, color: colors.success },
					{
						label: 'Overdue',
						value: counts.overdue,
						color: counts.overdue > 0 ? colors.danger : colors.muted
					},
					{
						label: 'Blocked',
						value: counts.blocked,
						color: counts.blocked > 0 ? colors.warning : colors.muted
					}
				].map((stat) => (
					<Pressable
						key={stat.label}
						accessibilityRole="button"
						onPress={() => onOpenSection('tasks')}
						className="w-[48.5%] rounded-2xl p-3.5 border gap-0.5"
						style={{ backgroundColor: colors.surface, borderColor: colors.border }}
					>
						<Text className="text-xl font-bold" style={[TABULAR_NUMS_STYLE, { color: stat.color }]}>
							{stat.value}
						</Text>
						<Text className="text-xs" style={{ color: colors.muted }}>
							{stat.label}
						</Text>
					</Pressable>
				))}
			</View>

			{/* Active Cycle */}
			{project.features.cycles && activeCycle ? (
				<Pressable
					accessibilityRole="button"
					onPress={() => onOpenSection('cycles')}
					className="rounded-2xl p-4 gap-1.5 border"
					style={{ backgroundColor: colors.surface, borderColor: colors.border }}
				>
					<View className="flex-row items-center gap-2">
						<Repeat size={15} color={colors.accent} />
						<Text className="text-xs font-bold uppercase tracking-wider" style={{ color: colors.muted }}>
							Active Cycle
						</Text>
					</View>
					<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
						{activeCycle.name}
					</Text>
					<Text className="text-xs font-mono" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
						{activeCycle.startsAt && activeCycle.endsAt
							? `${activeCycle.startsAt} → ${activeCycle.endsAt}`
							: 'Undated draft'}
					</Text>
				</Pressable>
			) : null}

			{/* Milestones */}
			{project.features.milestones ? (
				<View className="gap-2">
					<View className="flex-row items-center justify-between px-0.5">
						<Text className="text-xs font-bold uppercase tracking-wider" style={{ color: colors.muted }}>
							Milestones ({shownMilestones.length})
						</Text>
						<Pill
							label="Add"
							icon={<Plus size={11} color={colors.accent} />}
							tone="primary"
							onPress={() => {
								void hapticSelection()
								setMilestoneSheetOpen(true)
							}}
						/>
					</View>
					{shownMilestones.length === 0 ? (
						<Text className="text-xs px-1" style={{ color: colors.inkTertiary }}>
							No milestones scheduled yet.
						</Text>
					) : (
						shownMilestones.slice(0, 4).map((ms) => (
							<View
								key={ms.id}
								className="flex-row items-center justify-between rounded-2xl px-3.5 py-3 border"
								style={{ backgroundColor: colors.surface, borderColor: colors.border }}
							>
								<View className="flex-row items-center gap-2.5 flex-1">
									<Flag
										size={14}
										color={
											ms.status === 'completed'
												? colors.success
												: ms.status === 'missed'
													? colors.danger
													: colors.accent
										}
									/>
									<View className="flex-1">
										<Text
											numberOfLines={1}
											className="text-sm font-medium"
											style={{ color: colors.foreground }}
										>
											{ms.name}
										</Text>
										{ms.targetDate ? (
											<Text
												className="text-[11px] font-mono"
												style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}
											>
												{ms.targetDate}
											</Text>
										) : null}
									</View>
								</View>
								<StatusBadge
									label={ms.status}
									tone={ms.status === 'completed' ? 'success' : ms.status === 'missed' ? 'danger' : 'default'}
								/>
							</View>
						))
					)}
				</View>
			) : null}

			{/* Latest Status Updates */}
			{project.features.updates ? (
				<View className="gap-2">
					<View className="flex-row items-center justify-between px-0.5">
						<Text className="text-xs font-bold uppercase tracking-wider" style={{ color: colors.muted }}>
							Updates
						</Text>
						<Pill
							label="Post update"
							icon={<Plus size={11} color={colors.accent} />}
							tone="primary"
							onPress={() => {
								void hapticSelection()
								setUpdateSheetOpen(true)
							}}
						/>
					</View>
					{latestUpdate ? (
						<View
							className="rounded-2xl p-4 gap-2 border"
							style={{ backgroundColor: colors.surface, borderColor: colors.border }}
						>
							<View className="flex-row items-center justify-between">
								<StatusBadge
									label={HEALTH_META[latestUpdate.health].label}
									tone={HEALTH_META[latestUpdate.health].tone}
								/>
								<Text className="text-[11px] font-mono" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
									{latestUpdate.createdAt.slice(0, 10)}
								</Text>
							</View>
							<Text className="text-sm leading-5" style={{ color: colors.foreground }}>
								{latestUpdate.bodyText}
							</Text>
							<Text className="text-[11px]" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
								Snapshot: {latestUpdate.completedTasks}/{latestUpdate.totalTasks} completed
							</Text>
						</View>
					) : (
						<Text className="text-xs px-1" style={{ color: colors.inkTertiary }}>
							No health updates posted yet.
						</Text>
					)}
				</View>
			) : null}

			{/* Pinned Briefs / Pages */}
			{shownPages.length > 0 ? (
				<View className="gap-2">
					<View className="flex-row items-center justify-between px-0.5">
						<Text className="text-xs font-bold uppercase tracking-wider" style={{ color: colors.muted }}>
							Linked Pages ({shownPages.length})
						</Text>
						<Pill label="View all" onPress={() => onOpenSection('pages')} />
					</View>
					{shownPages.slice(0, 3).map((page) => (
						<Pressable
							key={page.pageId}
							accessibilityRole="button"
							onPress={() => router.push(`/doc/${page.slug}` as never)}
							className="flex-row items-center gap-2.5 rounded-2xl px-3.5 py-3 border"
							style={{ backgroundColor: colors.surface, borderColor: colors.border }}
						>
							{page.icon ? (
								<Text className="text-base">{page.icon}</Text>
							) : (
								<FileText size={15} color={colors.muted} />
							)}
							<Text
								numberOfLines={1}
								className="text-sm font-medium flex-1"
								style={{ color: colors.foreground }}
							>
								{page.title}
							</Text>
						</Pressable>
					))}
				</View>
			) : null}

			<ModalSheet
				visible={updateSheetOpen}
				title="Post Project Update"
				onClose={() => setUpdateSheetOpen(false)}
			>
				<View className="gap-3">
					<View className="flex-row flex-wrap gap-2">
						{(['on_track', 'at_risk', 'off_track', 'completed'] as const).map((h) => (
							<Pill
								key={h}
								label={HEALTH_META[h].label}
								active={updateHealth === h}
								onPress={() => setUpdateHealth(h)}
							/>
						))}
					</View>
					<TextInput
						value={updateBody}
						onChangeText={setUpdateBody}
						placeholder="Summarize progress, risks, and next steps..."
						placeholderTextColor={colors.inkTertiary}
						multiline
						textAlignVertical="top"
						className="text-sm px-3.5 py-3 rounded-xl border min-h-24"
						style={{
							color: colors.foreground,
							backgroundColor: colors.surfaceSecondary,
							borderColor: colors.border
						}}
					/>
					<Pressable
						accessibilityRole="button"
						disabled={!updateBody.trim() || saving}
						onPress={() => void handlePostUpdate()}
						className="rounded-2xl py-3.5 items-center justify-center min-h-12"
						style={{ backgroundColor: updateBody.trim() ? colors.accent : colors.border }}
					>
						<Text className="text-sm font-semibold" style={{ color: colors.accentForeground }}>
							{saving ? 'Posting…' : 'Post update'}
						</Text>
					</Pressable>
				</View>
			</ModalSheet>

			<ModalSheet
				visible={milestoneSheetOpen}
				title="New Milestone"
				onClose={() => setMilestoneSheetOpen(false)}
			>
				<View className="gap-3">
					<TextInput
						value={milestoneName}
						onChangeText={setMilestoneName}
						placeholder="Milestone name (e.g. Beta ready)"
						placeholderTextColor={colors.inkTertiary}
						className="text-sm px-3.5 py-2.5 rounded-xl border"
						style={{
							color: colors.foreground,
							backgroundColor: colors.surfaceSecondary,
							borderColor: colors.border
						}}
					/>
					<TextInput
						value={milestoneDate}
						onChangeText={setMilestoneDate}
						placeholder="Target date YYYY-MM-DD (optional)"
						placeholderTextColor={colors.inkTertiary}
						className="text-sm font-mono px-3.5 py-2.5 rounded-xl border"
						style={{
							color: colors.foreground,
							backgroundColor: colors.surfaceSecondary,
							borderColor: colors.border
						}}
					/>
					<Pressable
						accessibilityRole="button"
						disabled={!milestoneName.trim() || saving}
						onPress={() => void handleAddMilestone()}
						className="rounded-2xl py-3.5 items-center justify-center min-h-12"
						style={{ backgroundColor: milestoneName.trim() ? colors.accent : colors.border }}
					>
						<Text className="text-sm font-semibold" style={{ color: colors.accentForeground }}>
							{saving ? 'Saving…' : 'Add milestone'}
						</Text>
					</Pressable>
				</View>
			</ModalSheet>
		</View>
	)
}

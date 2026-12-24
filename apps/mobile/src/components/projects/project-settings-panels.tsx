import type {
	CycleAutoRolloverMode,
	ProjectDto,
	ProjectEstimatePreset,
	ProjectFeatures,
	ProjectFeaturesPatch,
	ProjectVisibility,
	UpdateProjectBody
} from '@huriro/contracts'
import { isValidIanaTimezone } from '@huriro/domain'
import { useRouter } from 'expo-router'
import { Archive, Check, ChevronDown, Clock, Lock, RotateCcw } from 'lucide-react-native'
import { type ReactNode, useMemo, useState } from 'react'
import { Pressable, Switch, Text, TextInput, View } from 'react-native'
import { hapticSelection } from '../../lib/haptics'
import { type HuriroMobileColors, useHuriroColors } from '../../lib/theme'
import { ModalSheet, Pill } from '../ui'

export const PROJECT_ICON_PRESETS = ['🛠️', '🚀', '📱', '📦', '✨', '📊', '🔒', '🎯'] as const

export interface ProjectSettingsMember {
	readonly userId: string
	readonly label: string
}

export type ProjectSettingsSave = (
	patch: Omit<UpdateProjectBody, 'version'>,
	successMessage?: string
) => Promise<boolean>

export interface ProjectSettingsPanelProps {
	readonly project: ProjectDto
	readonly members: readonly ProjectSettingsMember[]
	readonly canEdit: boolean
	readonly canManage: boolean
	readonly saving: boolean
	readonly error: string | null
	readonly onSave: ProjectSettingsSave
}

type ToggleableFeatureKey = Exclude<keyof ProjectFeatures, 'overview' | 'tasks'>

const TOGGLEABLE_FEATURES: ReadonlyArray<{
	readonly key: ToggleableFeatureKey
	readonly label: string
	readonly description: string
}> = [
	{ key: 'views', label: 'Views', description: 'Saved team views for custom filters and layouts' },
	{ key: 'pages', label: 'Pages', description: 'Project briefs and linked docs' },
	{ key: 'cycles', label: 'Cycles', description: 'Timeboxed sprints with burnup & rollover' },
	{ key: 'modules', label: 'Modules', description: 'Cross-cutting deliverables with progress' },
	{ key: 'milestones', label: 'Milestones', description: 'Target release dates & checkpoints' },
	{ key: 'intake', label: 'Intake', description: 'Triage queue before work hits the backlog' },
	{ key: 'updates', label: 'Updates', description: 'Periodic health check-ins & snapshots' }
]

const WEEKDAYS = [
	{ value: 0, label: 'Sun' },
	{ value: 1, label: 'Mon' },
	{ value: 2, label: 'Tue' },
	{ value: 3, label: 'Wed' },
	{ value: 4, label: 'Thu' },
	{ value: 5, label: 'Fri' },
	{ value: 6, label: 'Sat' }
] as const

const ROLLOVER_OPTIONS: ReadonlyArray<{ readonly value: CycleAutoRolloverMode; readonly label: string }> = [
	{ value: 'next_cycle', label: 'Next cycle' },
	{ value: 'backlog', label: 'Backlog' },
	{ value: 'none', label: 'No rollover' }
]

function inputStyle(colors: HuriroMobileColors) {
	return {
		color: colors.foreground,
		backgroundColor: colors.surfaceSecondary,
		borderColor: colors.border
	}
}

function Field({
	label,
	hint,
	children
}: {
	readonly label: string
	readonly hint?: string | undefined
	readonly children: ReactNode
}) {
	const colors = useHuriroColors()
	return (
		<View className="gap-1">
			<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
				{label}
			</Text>
			{children}
			{hint ? (
				<Text className="text-[11px] leading-4" style={{ color: colors.muted }}>
					{hint}
				</Text>
			) : null}
		</View>
	)
}

function SaveButton({
	label = 'Save changes',
	saving,
	disabled,
	onPress
}: {
	readonly label?: string
	readonly saving: boolean
	readonly disabled: boolean
	readonly onPress: () => void
}) {
	const colors = useHuriroColors()
	const inactive = disabled || saving
	return (
		<Pressable
			accessibilityRole="button"
			disabled={inactive}
			onPress={onPress}
			className="rounded-2xl py-3.5 items-center justify-center min-h-12"
			style={{ backgroundColor: inactive ? colors.border : colors.accent }}
		>
			<Text
				className="text-sm font-semibold"
				style={{ color: inactive ? colors.muted : colors.accentForeground }}
			>
				{saving ? 'Saving…' : label}
			</Text>
		</Pressable>
	)
}

function ErrorNotice({ message }: { readonly message: string | null }) {
	const colors = useHuriroColors()
	if (!message) return null
	return (
		<View
			className="rounded-xl px-3 py-2.5 border"
			style={{ backgroundColor: `${colors.danger}12`, borderColor: `${colors.danger}35` }}
		>
			<Text className="text-xs leading-4" style={{ color: colors.danger }}>
				{message}
			</Text>
		</View>
	)
}

function ReadOnlyNotice() {
	const colors = useHuriroColors()
	return (
		<View
			className="flex-row items-center gap-2 rounded-xl px-3 py-2.5 border"
			style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
		>
			<Lock size={13} color={colors.muted} />
			<Text className="text-xs flex-1 leading-4" style={{ color: colors.muted }}>
				Read-only access. Ask a project manager for write access to edit these settings.
			</Text>
		</View>
	)
}

export function ProjectSettingsManagerRequired() {
	const colors = useHuriroColors()
	return (
		<View
			className="items-center gap-2 rounded-2xl p-6 border"
			style={{ backgroundColor: colors.surface, borderColor: colors.border }}
		>
			<View
				className="h-11 w-11 rounded-2xl items-center justify-center"
				style={{ backgroundColor: colors.surfaceSecondary }}
			>
				<Lock size={18} color={colors.muted} />
			</View>
			<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
				Project manager access required
			</Text>
			<Text className="text-xs text-center leading-4" style={{ color: colors.muted }}>
				Ask a project manager or workspace admin to change features, cycle rules, or archive this project.
			</Text>
		</View>
	)
}

export function ProjectGeneralPanel({
	project,
	members,
	canEdit,
	canManage,
	saving,
	error,
	onSave
}: ProjectSettingsPanelProps) {
	const colors = useHuriroColors()
	const [name, setName] = useState(project.name)
	const [goal, setGoal] = useState(project.goal)
	const [description, setDescription] = useState(project.description)
	const [icon, setIcon] = useState(project.icon ?? '')
	const [timezone, setTimezone] = useState(project.timezone ?? 'UTC')
	const [visibility, setVisibility] = useState<ProjectVisibility>(project.visibility)
	const [estimatePreset, setEstimatePreset] = useState<ProjectEstimatePreset>(project.estimatePreset)
	const [leadUserId, setLeadUserId] = useState(project.leadUserId ?? '')
	const [leadOpen, setLeadOpen] = useState(false)
	const [validationError, setValidationError] = useState<string | null>(null)

	const leadMissing = Boolean(project.leadUserId) && !members.some((m) => m.userId === project.leadUserId)
	const leadOptions = useMemo<readonly ProjectSettingsMember[]>(() => {
		if (leadMissing && project.leadUserId) {
			return [{ userId: project.leadUserId, label: 'Unavailable member' }, ...members]
		}
		return members
	}, [leadMissing, members, project.leadUserId])
	const currentLeadLabel =
		leadUserId === ''
			? 'Unassigned'
			: (leadOptions.find((member) => member.userId === leadUserId)?.label ?? 'Unavailable member')

	const iconChoices = useMemo(() => {
		const base: string[] = [...PROJECT_ICON_PRESETS]
		if (icon && !base.includes(icon)) base.unshift(icon)
		return base
	}, [icon])

	const estimateHint =
		estimatePreset === 'points'
			? 'Tasks estimate with Fibonacci points (1, 2, 3, 5, 8, 13, 21).'
			: estimatePreset === 'numeric'
				? 'Tasks estimate with any whole number.'
				: 'Estimation is turned off for this project.'

	const canManageSettings = canEdit && canManage

	async function handleSave() {
		if (!canEdit || saving) return
		const trimmedName = name.trim()
		if (!trimmedName) {
			setValidationError('Enter a project name.')
			return
		}
		const trimmedTimezone = timezone.trim()
		if (trimmedTimezone && !isValidIanaTimezone(trimmedTimezone)) {
			setValidationError('Enter a valid IANA timezone, e.g. Africa/Nairobi or UTC.')
			return
		}
		setValidationError(null)
		await onSave(
			{
				name: trimmedName,
				description: description.trim(),
				goal: goal.trim(),
				icon: icon.trim() ? icon.trim().slice(0, 32) : null,
				timezone: trimmedTimezone ? trimmedTimezone : null,
				leadUserId: leadUserId ? leadUserId : null,
				...(canManage ? { visibility, estimatePreset } : {})
			},
			'Project details saved'
		)
	}

	return (
		<View className="gap-3.5">
			{!canEdit ? <ReadOnlyNotice /> : null}

			<View
				className="rounded-2xl p-4 gap-3.5 border"
				style={{ backgroundColor: colors.surface, borderColor: colors.border }}
			>
				<Field label="Icon">
					<View className="flex-row flex-wrap gap-2">
						{iconChoices.map((preset) => {
							const active = icon === preset
							return (
								<Pressable
									key={preset}
									accessibilityRole="button"
									accessibilityLabel={`Use ${preset} as project icon`}
									accessibilityState={{ selected: active, disabled: !canEdit }}
									disabled={!canEdit}
									onPress={() => {
										void hapticSelection()
										setIcon(preset)
									}}
									className="h-10 w-10 rounded-xl items-center justify-center border"
									style={{
										backgroundColor: active ? `${colors.accent}18` : colors.surfaceSecondary,
										borderColor: active ? colors.accent : colors.border
									}}
								>
									<Text className="text-base">{preset}</Text>
								</Pressable>
							)
						})}
						<Pill
							label="None"
							active={icon === ''}
							onPress={
								canEdit
									? () => {
											void hapticSelection()
											setIcon('')
										}
									: undefined
							}
						/>
					</View>
				</Field>

				<Field label="Name">
					<TextInput
						value={name}
						onChangeText={setName}
						editable={canEdit}
						maxLength={120}
						placeholder="Project name"
						placeholderTextColor={colors.inkTertiary}
						className="text-sm px-3.5 py-2.5 rounded-xl border"
						style={inputStyle(colors)}
					/>
				</Field>

				<Field label="Key" hint="Project keys are permanent.">
					<View
						className="rounded-xl px-3.5 py-2.5 border"
						style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
					>
						<Text className="text-sm font-mono font-bold" style={{ color: colors.accent }}>
							{project.key}
						</Text>
					</View>
				</Field>

				<Field label="Goal">
					<TextInput
						value={goal}
						onChangeText={setGoal}
						editable={canEdit}
						maxLength={2000}
						multiline
						placeholder="What outcome does this project deliver?"
						placeholderTextColor={colors.inkTertiary}
						className="text-sm px-3.5 py-2.5 rounded-xl border min-h-16"
						textAlignVertical="top"
						style={inputStyle(colors)}
					/>
				</Field>

				<Field label="Description">
					<TextInput
						value={description}
						onChangeText={setDescription}
						editable={canEdit}
						maxLength={2000}
						multiline
						placeholder="Scope, context, or notes for the team"
						placeholderTextColor={colors.inkTertiary}
						className="text-sm px-3.5 py-2.5 rounded-xl border min-h-20"
						textAlignVertical="top"
						style={inputStyle(colors)}
					/>
				</Field>
			</View>

			<View
				className="rounded-2xl p-4 gap-3.5 border"
				style={{ backgroundColor: colors.surface, borderColor: colors.border }}
			>
				<Field label="Project lead" hint="The lead appears on the project overview and guides planning.">
					<Pressable
						accessibilityRole="button"
						accessibilityLabel="Project lead"
						accessibilityState={{ disabled: !canEdit }}
						disabled={!canEdit}
						onPress={() => {
							void hapticSelection()
							setLeadOpen(true)
						}}
						className="flex-row items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 border"
						style={{ ...inputStyle(colors), opacity: canEdit ? 1 : 0.6 }}
					>
						<Text numberOfLines={1} className="text-sm flex-1" style={{ color: colors.foreground }}>
							{currentLeadLabel}
						</Text>
						<ChevronDown size={15} color={colors.muted} />
					</Pressable>
				</Field>

				<Field label="Visibility" hint="Private projects are only visible to explicit members and managers.">
					<View className="flex-row gap-2">
						<Pill
							label="Workspace"
							active={visibility === 'workspace'}
							onPress={canManageSettings ? () => setVisibility('workspace') : undefined}
						/>
						<Pill
							label="Private"
							active={visibility === 'private'}
							onPress={canManageSettings ? () => setVisibility('private') : undefined}
						/>
					</View>
				</Field>

				<Field label="Estimates" hint={estimateHint}>
					<View className="flex-row gap-2">
						{(['points', 'numeric', 'none'] as const).map((preset) => (
							<Pill
								key={preset}
								label={preset === 'points' ? 'Points' : preset === 'numeric' ? 'Numeric' : 'Off'}
								active={estimatePreset === preset}
								onPress={canManageSettings ? () => setEstimatePreset(preset) : undefined}
							/>
						))}
					</View>
				</Field>

				<Field label="Timezone" hint="Used for project dates, cycles, and overdue calculations.">
					<View className="gap-2">
						<TextInput
							value={timezone}
							onChangeText={setTimezone}
							editable={canEdit}
							maxLength={64}
							autoCapitalize="none"
							autoCorrect={false}
							placeholder="UTC"
							placeholderTextColor={colors.inkTertiary}
							className="text-sm px-3.5 py-2.5 rounded-xl border"
							style={inputStyle(colors)}
						/>
						<View className="flex-row">
							<Pill
								label="Use device timezone"
								onPress={
									canEdit
										? () => {
												const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone
												setTimezone(resolved || 'UTC')
											}
										: undefined
								}
							/>
						</View>
					</View>
				</Field>
			</View>

			<ErrorNotice message={validationError ?? error} />
			<SaveButton disabled={!canEdit || !name.trim()} saving={saving} onPress={() => void handleSave()} />

			<ModalSheet
				visible={leadOpen}
				title="Project lead"
				subtitle={project.name}
				onClose={() => setLeadOpen(false)}
			>
				<View className="gap-2 pb-2">
					<Pressable
						accessibilityRole="button"
						accessibilityLabel="Unassigned"
						accessibilityState={{ selected: leadUserId === '' }}
						onPress={() => {
							void hapticSelection()
							setLeadUserId('')
							setLeadOpen(false)
						}}
						className="flex-row items-center justify-between gap-2 rounded-xl px-3.5 py-3 border"
						style={{
							backgroundColor: leadUserId === '' ? `${colors.accent}14` : colors.surfaceSecondary,
							borderColor: leadUserId === '' ? colors.accent : colors.border
						}}
					>
						<Text className="text-sm font-medium" style={{ color: colors.foreground }}>
							Unassigned
						</Text>
						{leadUserId === '' ? <Check size={15} color={colors.accent} /> : null}
					</Pressable>
					{leadOptions.map((member) => {
						const selected = leadUserId === member.userId
						return (
							<Pressable
								key={member.userId}
								accessibilityRole="button"
								accessibilityLabel={member.label}
								accessibilityState={{ selected }}
								onPress={() => {
									void hapticSelection()
									setLeadUserId(member.userId)
									setLeadOpen(false)
								}}
								className="flex-row items-center justify-between gap-2 rounded-xl px-3.5 py-3 border"
								style={{
									backgroundColor: selected ? `${colors.accent}14` : colors.surfaceSecondary,
									borderColor: selected ? colors.accent : colors.border
								}}
							>
								<Text
									numberOfLines={1}
									className="text-sm font-medium flex-1"
									style={{ color: colors.foreground }}
								>
									{member.label}
								</Text>
								{selected ? <Check size={15} color={colors.accent} /> : null}
							</Pressable>
						)
					})}
				</View>
			</ModalSheet>
		</View>
	)
}

export function ProjectFeaturesPanel({
	project,
	canEdit,
	canManage,
	saving,
	error,
	onSave
}: ProjectSettingsPanelProps) {
	const colors = useHuriroColors()
	const editable = canEdit && canManage

	async function handleToggle(key: ToggleableFeatureKey, next: boolean, label: string) {
		if (!editable || saving) return
		void hapticSelection()
		const featuresPatch: ProjectFeaturesPatch = {}
		featuresPatch[key] = next
		await onSave({ features: featuresPatch }, `${label} ${next ? 'enabled' : 'disabled'}`)
	}

	return (
		<View className="gap-3">
			<View
				className="rounded-2xl p-4 border"
				style={{ backgroundColor: colors.surface, borderColor: colors.border }}
			>
				<Text className="text-xs leading-4" style={{ color: colors.muted }}>
					Overview and Tasks are always enabled. Toggle optional tools for this project — turning a feature
					off hides its surface but preserves existing data.
				</Text>
			</View>

			{TOGGLEABLE_FEATURES.map((feature) => {
				const enabled = project.features[feature.key]
				return (
					<View
						key={feature.key}
						className="flex-row items-center justify-between gap-3 rounded-2xl px-4 py-3.5 border"
						style={{ backgroundColor: colors.surface, borderColor: colors.border }}
					>
						<View className="flex-1 gap-0.5">
							<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
								{feature.label}
							</Text>
							<Text className="text-xs leading-4" style={{ color: colors.muted }}>
								{feature.description}
							</Text>
						</View>
						<Switch
							value={enabled}
							disabled={!editable || saving}
							onValueChange={(next) => void handleToggle(feature.key, next, feature.label)}
							trackColor={{ false: colors.border, true: colors.accent }}
						/>
					</View>
				)
			})}

			<ErrorNotice message={error} />
		</View>
	)
}

export function ProjectCyclesPanel({
	project,
	canEdit,
	canManage,
	saving,
	error,
	onSave
}: ProjectSettingsPanelProps) {
	const colors = useHuriroColors()
	const editable = canEdit && canManage
	const [enabled, setEnabled] = useState(project.features.cycles && project.cycleEnabled)
	const [duration, setDuration] = useState(String(project.cycleDurationDays))
	const [cooldown, setCooldown] = useState(String(project.cycleCooldownDays))
	const [weekday, setWeekday] = useState(project.cycleStartWeekday)
	const [rollover, setRollover] = useState<CycleAutoRolloverMode>(project.cycleAutoRolloverMode)
	const [validationError, setValidationError] = useState<string | null>(null)

	async function handleSave() {
		if (!editable || saving) return
		const durationDays = Number(duration.trim())
		const cooldownDays = Number(cooldown.trim())
		if (!Number.isInteger(durationDays) || durationDays < 1 || durationDays > 90) {
			setValidationError('Cycle length must be a whole number between 1 and 90 days.')
			return
		}
		if (!Number.isInteger(cooldownDays) || cooldownDays < 0 || cooldownDays > 30) {
			setValidationError('Cooldown must be a whole number between 0 and 30 days.')
			return
		}
		setValidationError(null)
		await onSave(
			{
				features: { cycles: enabled },
				cycleEnabled: enabled,
				cycleDurationDays: durationDays,
				cycleCooldownDays: cooldownDays,
				cycleStartWeekday: weekday,
				cycleAutoRolloverMode: rollover
			},
			'Cycle settings saved'
		)
	}

	return (
		<View className="gap-3.5">
			<View
				className="flex-row items-center justify-between gap-3 rounded-2xl px-4 py-3.5 border"
				style={{ backgroundColor: colors.surface, borderColor: colors.border }}
			>
				<View className="flex-1 gap-0.5">
					<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
						Enable cycles
					</Text>
					<Text className="text-xs leading-4" style={{ color: colors.muted }}>
						Show the Cycles tab for timeboxed sprints. Existing cycles and tasks are kept if turned off.
					</Text>
				</View>
				<Switch
					value={enabled}
					disabled={!editable || saving}
					onValueChange={(next) => {
						void hapticSelection()
						setEnabled(next)
					}}
					trackColor={{ false: colors.border, true: colors.accent }}
				/>
			</View>

			<View
				className="rounded-2xl p-4 gap-3.5 border"
				style={{ backgroundColor: colors.surface, borderColor: colors.border }}
			>
				<View className="flex-row gap-3">
					<View className="flex-1">
						<Field label="Cycle length (days)">
							<TextInput
								value={duration}
								onChangeText={setDuration}
								editable={editable}
								keyboardType="number-pad"
								maxLength={2}
								placeholder="14"
								placeholderTextColor={colors.inkTertiary}
								className="text-sm px-3.5 py-2.5 rounded-xl border"
								style={inputStyle(colors)}
							/>
						</Field>
					</View>
					<View className="flex-1">
						<Field label="Cooldown (days)">
							<TextInput
								value={cooldown}
								onChangeText={setCooldown}
								editable={editable}
								keyboardType="number-pad"
								maxLength={2}
								placeholder="0"
								placeholderTextColor={colors.inkTertiary}
								className="text-sm px-3.5 py-2.5 rounded-xl border"
								style={inputStyle(colors)}
							/>
						</Field>
					</View>
				</View>

				<Field label="Start day of week">
					<View className="flex-row flex-wrap gap-1.5">
						{WEEKDAYS.map((day) => (
							<Pill
								key={day.value}
								label={day.label}
								active={weekday === day.value}
								onPress={editable ? () => setWeekday(day.value) : undefined}
							/>
						))}
					</View>
				</Field>

				<Field label="Unfinished tasks roll over to">
					<View className="flex-row flex-wrap gap-1.5">
						{ROLLOVER_OPTIONS.map((option) => (
							<Pill
								key={option.value}
								label={option.label}
								active={rollover === option.value}
								onPress={editable ? () => setRollover(option.value) : undefined}
							/>
						))}
					</View>
				</Field>
			</View>

			<ErrorNotice message={validationError ?? error} />
			<SaveButton
				label="Save cycle settings"
				disabled={!editable}
				saving={saving}
				onPress={() => void handleSave()}
			/>
		</View>
	)
}

export function ProjectArchivePanel({
	project,
	canEdit,
	canManage,
	saving,
	error,
	onSave
}: ProjectSettingsPanelProps) {
	const router = useRouter()
	const colors = useHuriroColors()
	const editable = canEdit && canManage
	const [confirmOpen, setConfirmOpen] = useState(false)
	const isArchived = project.archivedAt !== null

	async function handleArchive() {
		if (!editable || saving) return
		const ok = await onSave({ archived: true }, 'Project archived')
		if (ok) {
			setConfirmOpen(false)
			router.replace('/projects?archived=1' as never)
		}
	}

	async function handleRestore() {
		if (!editable || saving) return
		const ok = await onSave({ archived: false }, 'Project restored')
		if (ok) {
			router.replace(`/projects/${encodeURIComponent(project.key)}` as never)
		}
	}

	if (isArchived) {
		return (
			<View className="gap-3.5">
				<View
					className="rounded-2xl p-4 gap-3 border"
					style={{ backgroundColor: colors.surface, borderColor: colors.border }}
				>
					<View className="flex-row items-center gap-2">
						<Clock size={16} color={colors.warning} />
						<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
							Project archived
						</Text>
					</View>
					<Text className="text-xs leading-4" style={{ color: colors.muted }}>
						This project is hidden from active lists. Restore it to make it active again — all tasks, cycles,
						modules, and pages are intact.
					</Text>
				</View>
				<ErrorNotice message={error} />
				<Pressable
					accessibilityRole="button"
					disabled={!editable || saving}
					onPress={() => void handleRestore()}
					className="flex-row items-center justify-center gap-2 rounded-2xl py-3.5 border min-h-12"
					style={{
						backgroundColor: editable ? colors.accent : colors.border,
						borderColor: editable ? colors.accent : colors.border
					}}
				>
					<RotateCcw size={15} color={colors.accentForeground} />
					<Text className="text-sm font-semibold" style={{ color: colors.accentForeground }}>
						{saving ? 'Restoring…' : 'Restore project'}
					</Text>
				</Pressable>
			</View>
		)
	}

	return (
		<View className="gap-3.5">
			<View
				className="rounded-2xl p-4 gap-2.5 border"
				style={{ backgroundColor: colors.surface, borderColor: colors.border }}
			>
				<View className="flex-row items-center gap-2">
					<Archive size={16} color={colors.muted} />
					<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
						Archive project
					</Text>
				</View>
				<Text className="text-xs leading-4" style={{ color: colors.muted }}>
					Archiving hides this project from active lists and day-to-day views. Nothing is deleted, and you can
					restore it anytime from Projects → Archived.
				</Text>
				<Text className="text-xs leading-4" style={{ color: colors.muted }}>
					This is distinct from deleting tasks: archived projects keep all tasks, cycles, modules, and pages
					intact.
				</Text>
			</View>

			<ErrorNotice message={error} />
			<Pressable
				accessibilityRole="button"
				disabled={!editable || saving}
				onPress={() => {
					void hapticSelection()
					setConfirmOpen(true)
				}}
				className="flex-row items-center justify-center gap-2 rounded-2xl py-3.5 border min-h-12"
				style={{
					backgroundColor: `${colors.danger}16`,
					borderColor: `${colors.danger}40`
				}}
			>
				<Archive size={15} color={colors.danger} />
				<Text className="text-sm font-semibold" style={{ color: colors.danger }}>
					Archive project
				</Text>
			</Pressable>

			<ModalSheet
				visible={confirmOpen}
				title="Archive project?"
				subtitle={project.name}
				onClose={() => setConfirmOpen(false)}
			>
				<View className="gap-3.5">
					<Text className="text-sm leading-5" style={{ color: colors.foreground }}>
						{project.name} will move to Projects → Archived. You can restore it anytime.
					</Text>
					<ErrorNotice message={error} />
					<View className="flex-row gap-2.5">
						<Pressable
							accessibilityRole="button"
							disabled={saving}
							onPress={() => setConfirmOpen(false)}
							className="flex-1 rounded-2xl py-3.5 items-center justify-center border min-h-12"
							style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
						>
							<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
								Cancel
							</Text>
						</Pressable>
						<Pressable
							accessibilityRole="button"
							disabled={saving}
							onPress={() => void handleArchive()}
							className="flex-1 rounded-2xl py-3.5 items-center justify-center min-h-12"
							style={{ backgroundColor: colors.danger }}
						>
							<Text className="text-sm font-semibold" style={{ color: colors.dangerForeground }}>
								{saving ? 'Archiving…' : 'Archive'}
							</Text>
						</Pressable>
					</View>
				</View>
			</ModalSheet>
		</View>
	)
}

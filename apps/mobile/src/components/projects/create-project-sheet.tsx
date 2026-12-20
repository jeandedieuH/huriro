import type { ProjectDto, ProjectEstimatePreset, ProjectVisibility } from '@huriro/contracts'
import { defaultProjectFeatures, type ProjectFeatureKey } from '@huriro/domain'
import { normalizeProjectKey, useSyncEngine } from '@huriro/sync-client'
import { ArrowLeft, Check } from 'lucide-react-native'
import { useState } from 'react'
import { Pressable, Switch, Text, TextInput, View } from 'react-native'
import { hapticSelection, hapticSuccess } from '../../lib/haptics'
import { useHuriroColors } from '../../lib/theme'
import { ModalSheet, Pill } from '../ui'

const ICON_PRESETS = ['🛠️', '🚀', '📱', '📦', '✨', '📊', '🔒', '🎯'] as const

const OPTIONAL_FEATURES: ReadonlyArray<{
	readonly key: Extract<ProjectFeatureKey, 'cycles' | 'modules' | 'milestones' | 'intake' | 'updates'>
	readonly label: string
	readonly description: string
}> = [
	{ key: 'cycles', label: 'Cycles', description: 'Timeboxed sprints with burnup & rollover' },
	{ key: 'modules', label: 'Modules', description: 'Cross-cutting deliverables with progress' },
	{ key: 'milestones', label: 'Milestones', description: 'Target release dates & checkpoints' },
	{ key: 'intake', label: 'Intake', description: 'Triage queue before work hits the backlog' },
	{ key: 'updates', label: 'Updates', description: 'Periodic health check-ins & snapshots' }
]

interface CreateProjectSheetProps {
	readonly visible: boolean
	readonly onClose: () => void
	readonly onCreated: (project: ProjectDto) => void
}

/**
 * Two-step project creation sheet mirroring web's `create-project-dialog`:
 * Step 1 captures identity & estimation, Step 2 toggles optional planning tools.
 */
export function CreateProjectSheet({ visible, onClose, onCreated }: CreateProjectSheetProps) {
	const engine = useSyncEngine()
	const colors = useHuriroColors()

	const [step, setStep] = useState<1 | 2>(1)
	const [name, setName] = useState('')
	const [key, setKey] = useState('')
	const [keyEdited, setKeyEdited] = useState(false)
	const [icon, setIcon] = useState<string>('🛠️')
	const [goal, setGoal] = useState('')
	const [visibility, setVisibility] = useState<ProjectVisibility>('workspace')
	const [estimatePreset, setEstimatePreset] = useState<ProjectEstimatePreset>('points')
	const [features, setFeatures] = useState(() => defaultProjectFeatures({ existing: false }))
	const [error, setError] = useState<string | null>(null)
	const [creating, setCreating] = useState(false)

	function resetAndClose() {
		setStep(1)
		setName('')
		setKey('')
		setKeyEdited(false)
		setIcon('🛠️')
		setGoal('')
		setVisibility('workspace')
		setEstimatePreset('points')
		setFeatures(defaultProjectFeatures({ existing: false }))
		setError(null)
		onClose()
	}

	function handleNameChange(next: string) {
		setName(next)
		if (!keyEdited) setKey(normalizeProjectKey(next))
	}

	function handleNext() {
		const trimmedName = name.trim()
		const normalizedKey = key.trim().toUpperCase()
		if (!trimmedName) {
			setError('Enter a project name.')
			return
		}
		if (!/^[A-Z][A-Z0-9]{1,9}$/.test(normalizedKey)) {
			setError('Key must be 2–10 uppercase letters or numbers starting with a letter.')
			return
		}
		setError(null)
		setKey(normalizedKey)
		setStep(2)
	}

	async function handleCreate() {
		if (creating) return
		setCreating(true)
		setError(null)
		try {
			const created = await engine.createProject({
				name: name.trim(),
				key: key.trim().toUpperCase(),
				icon,
				goal: goal.trim(),
				description: goal.trim(),
				visibility,
				estimatePreset,
				triageEnabled: features.intake,
				cycleEnabled: features.cycles,
				features
			})
			void hapticSuccess()
			onCreated(created)
			resetAndClose()
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Unable to create project.')
		} finally {
			setCreating(false)
		}
	}

	return (
		<ModalSheet
			visible={visible}
			title={step === 1 ? 'New Project' : 'Choose Features'}
			subtitle={step === 1 ? 'Step 1 of 2 · Details & estimation' : 'Step 2 of 2 · Optional planning tools'}
			onClose={resetAndClose}
		>
			{step === 1 ? (
				<View className="gap-3.5">
					<View className="gap-1.5">
						<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
							Icon
						</Text>
						<View className="flex-row flex-wrap gap-2">
							{ICON_PRESETS.map((preset) => {
								const active = icon === preset
								return (
									<Pressable
										key={preset}
										accessibilityRole="button"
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
						</View>
					</View>

					<View className="flex-row gap-2.5">
						<View className="flex-1 gap-1">
							<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
								Name
							</Text>
							<TextInput
								value={name}
								onChangeText={handleNameChange}
								placeholder="Mobile App"
								placeholderTextColor={colors.inkTertiary}
								className="text-sm px-3.5 py-2.5 rounded-xl border"
								style={{
									color: colors.foreground,
									backgroundColor: colors.surfaceSecondary,
									borderColor: colors.border
								}}
							/>
						</View>
						<View className="w-28 gap-1">
							<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
								Key
							</Text>
							<TextInput
								value={key}
								onChangeText={(next) => {
									setKeyEdited(true)
									setKey(next.toUpperCase())
								}}
								autoCapitalize="characters"
								maxLength={10}
								placeholder="MOB"
								placeholderTextColor={colors.inkTertiary}
								className="text-sm font-mono font-semibold px-3 py-2.5 rounded-xl border"
								style={{
									color: colors.foreground,
									backgroundColor: colors.surfaceSecondary,
									borderColor: colors.border
								}}
							/>
						</View>
					</View>

					<View className="gap-1">
						<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
							Goal / Description
						</Text>
						<TextInput
							value={goal}
							onChangeText={setGoal}
							placeholder="What outcome does this project deliver?"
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
					</View>

					<View className="gap-1.5">
						<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
							Visibility
						</Text>
						<View className="flex-row gap-2">
							<Pill
								label="Workspace"
								active={visibility === 'workspace'}
								onPress={() => setVisibility('workspace')}
							/>
							<Pill
								label="Private"
								active={visibility === 'private'}
								onPress={() => setVisibility('private')}
							/>
						</View>
					</View>

					<View className="gap-1.5">
						<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
							Estimates
						</Text>
						<View className="flex-row gap-2">
							{(['points', 'numeric', 'none'] as const).map((preset) => (
								<Pill
									key={preset}
									label={preset === 'points' ? 'Points' : preset === 'numeric' ? 'Numeric' : 'Off'}
									active={estimatePreset === preset}
									onPress={() => setEstimatePreset(preset)}
								/>
							))}
						</View>
					</View>

					{error ? (
						<Text className="text-xs" style={{ color: colors.danger }}>
							{error}
						</Text>
					) : null}

					<Pressable
						accessibilityRole="button"
						onPress={handleNext}
						className="rounded-2xl py-3.5 items-center justify-center min-h-12"
						style={{ backgroundColor: colors.accent }}
					>
						<Text className="text-sm font-semibold" style={{ color: colors.accentForeground }}>
							Next: Choose features
						</Text>
					</Pressable>
				</View>
			) : (
				<View className="gap-3">
					<Text className="text-xs leading-4" style={{ color: colors.muted }}>
						Overview, Tasks, Views, and Pages are always enabled. Toggle optional planning tools below:
					</Text>
					{OPTIONAL_FEATURES.map((feat) => (
						<View
							key={feat.key}
							className="flex-row items-center justify-between gap-3 rounded-2xl px-3.5 py-3 border"
							style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
						>
							<View className="flex-1 gap-0.5">
								<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
									{feat.label}
								</Text>
								<Text className="text-xs" style={{ color: colors.muted }}>
									{feat.description}
								</Text>
							</View>
							<Switch
								value={features[feat.key]}
								onValueChange={(next) => {
									void hapticSelection()
									setFeatures((prev) => ({ ...prev, [feat.key]: next }))
								}}
								trackColor={{ false: colors.border, true: colors.accent }}
							/>
						</View>
					))}

					{error ? (
						<Text className="text-xs" style={{ color: colors.danger }}>
							{error}
						</Text>
					) : null}

					<View className="flex-row gap-2.5 pt-1">
						<Pressable
							accessibilityRole="button"
							disabled={creating}
							onPress={() => setStep(1)}
							className="flex-row items-center justify-center gap-1 rounded-2xl px-4 py-3.5 border min-h-12"
							style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
						>
							<ArrowLeft size={15} color={colors.foreground} />
							<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
								Back
							</Text>
						</Pressable>
						<Pressable
							accessibilityRole="button"
							disabled={creating}
							onPress={() => void handleCreate()}
							className="flex-1 flex-row items-center justify-center gap-1.5 rounded-2xl py-3.5 min-h-12"
							style={{ backgroundColor: colors.accent }}
						>
							<Check size={16} color={colors.accentForeground} />
							<Text className="text-sm font-semibold" style={{ color: colors.accentForeground }}>
								{creating ? 'Creating…' : 'Create project'}
							</Text>
						</Pressable>
					</View>
				</View>
			)}
		</ModalSheet>
	)
}

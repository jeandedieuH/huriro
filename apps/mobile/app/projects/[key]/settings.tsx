import type { ProjectAccessDto, UpdateProjectBody } from '@huriro/contracts'
import { useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { CheckCircle2 } from 'lucide-react-native'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Text, View } from 'react-native'
import { Container } from '../../../src/components/app/container'
import {
	PROJECT_ICON_PRESETS,
	ProjectArchivePanel,
	ProjectCyclesPanel,
	ProjectFeaturesPanel,
	ProjectGeneralPanel,
	ProjectSettingsManagerRequired,
	type ProjectSettingsMember,
	type ProjectSettingsSave
} from '../../../src/components/projects/project-settings-panels'
import { EmptyStateView, Pill } from '../../../src/components/ui'
import { hapticSuccess } from '../../../src/lib/haptics'
import { useMobileRuntime } from '../../../src/lib/runtime-context'
import { useHuriroColors } from '../../../src/lib/theme'
import { useMobileAvailabilityStore } from '../../../src/stores/availability-store'

type ProjectSettingsSection = 'general' | 'features' | 'cycles' | 'archive'

const SECTIONS: ReadonlyArray<{ readonly key: ProjectSettingsSection; readonly label: string }> = [
	{ key: 'general', label: 'General' },
	{ key: 'features', label: 'Features' },
	{ key: 'cycles', label: 'Cycles' },
	{ key: 'archive', label: 'Archive' }
]

export default function ProjectSettingsScreen() {
	const router = useRouter()
	const engine = useSyncEngine()
	const { runtime } = useMobileRuntime()
	const colors = useHuriroColors()
	const { key } = useLocalSearchParams<{ key: string }>()

	const projects = useCollectionItems(engine.collections.projects)
	const byUser = useMobileAvailabilityStore((s) => s.byUser)

	const project = useMemo(
		() => projects.find((p) => p.id === key || p.key.toLowerCase() === (key ?? '').toLowerCase()) ?? null,
		[key, projects]
	)

	const [section, setSection] = useState<ProjectSettingsSection>('general')
	const [access, setAccess] = useState<ProjectAccessDto | null>(null)
	const [remoteMembers, setRemoteMembers] = useState<readonly ProjectSettingsMember[]>([])
	const [saving, setSaving] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const [savedMessage, setSavedMessage] = useState<string | null>(null)

	const projectId = project?.id ?? null

	useEffect(() => {
		setAccess(null)
		if (!projectId || !runtime || runtime.isPreview) return
		let cancelled = false
		void runtime.api
			.getProjectAccess(projectId)
			.then((next) => {
				if (!cancelled) setAccess(next)
			})
			.catch(() => {})
		return () => {
			cancelled = true
		}
	}, [projectId, runtime])

	useEffect(() => {
		if (!runtime || runtime.isPreview) return
		let cancelled = false
		void runtime.api
			.listMembers()
			.then((rows) => {
				if (cancelled) return
				setRemoteMembers(
					rows.map((member) => ({
						userId: member.userId,
						label: member.displayName || member.email || 'Member'
					}))
				)
			})
			.catch(() => {})
		return () => {
			cancelled = true
		}
	}, [runtime])

	useEffect(() => {
		if (!savedMessage) return
		const timer = setTimeout(() => setSavedMessage(null), 2600)
		return () => clearTimeout(timer)
	}, [savedMessage])

	const members = useMemo<readonly ProjectSettingsMember[]>(() => {
		if (remoteMembers.length > 0) return remoteMembers
		return Object.values(byUser).map((member) => ({
			userId: member.userId,
			label: member.displayName ?? member.handle ?? 'Member'
		}))
	}, [byUser, remoteMembers])

	const handleSave = useCallback<ProjectSettingsSave>(
		async (patch: Omit<UpdateProjectBody, 'version'>, successMessage = 'Project settings saved') => {
			if (!project || saving) return false
			setSaving(true)
			setError(null)
			try {
				await engine.updateProject(project.id, patch)
				void hapticSuccess()
				setSavedMessage(successMessage)
				return true
			} catch (err) {
				setError(err instanceof Error ? err.message : 'Unable to save project settings.')
				return false
			} finally {
				setSaving(false)
			}
		},
		[engine, project, saving]
	)

	if (!project) {
		return (
			<Container padding="md" justify="center">
				<EmptyStateView
					icon={<Text className="text-2xl">{PROJECT_ICON_PRESETS[0]}</Text>}
					title="Project unavailable"
					description="This project does not exist, was archived, or has not synced to this device."
					actionLabel="Browse projects"
					onAction={() => router.replace('/projects' as never)}
				/>
			</Container>
		)
	}

	const canEdit = access === null ? true : access.canWrite || access.canManage
	const canManage = access === null ? true : access.canManage
	const managerBlocked = section !== 'general' && access !== null && !access.canManage
	const roleLabel = access ? (access.canManage ? 'Manager' : access.canWrite ? 'Editor' : 'Viewer') : null

	const panelProps = {
		project,
		members,
		canEdit,
		canManage,
		saving,
		error,
		onSave: handleSave
	}

	return (
		<Container padding="md" gap={14}>
			<View
				className="flex-row items-center gap-3 rounded-2xl p-4 border"
				style={{ backgroundColor: colors.surface, borderColor: colors.border }}
			>
				<View
					className="h-12 w-12 rounded-xl items-center justify-center"
					style={{ backgroundColor: colors.surfaceSecondary }}
				>
					<Text className="text-2xl">{project.icon ?? '📁'}</Text>
				</View>
				<View className="flex-1">
					<Text className="text-[11px] font-mono font-bold" style={{ color: colors.accent }}>
						{project.key}
					</Text>
					<Text numberOfLines={1} className="text-base font-bold" style={{ color: colors.foreground }}>
						{project.name}
					</Text>
					<Text className="text-[11px]" style={{ color: colors.muted }}>
						{project.visibility === 'private' ? 'Private project' : 'Workspace project'}
						{roleLabel ? ` · ${roleLabel}` : ''}
					</Text>
				</View>
			</View>

			<View className="flex-row flex-wrap gap-1.5">
				{SECTIONS.map((item) => (
					<Pill
						key={item.key}
						label={item.label}
						active={section === item.key}
						onPress={() => {
							setError(null)
							setSection(item.key)
						}}
					/>
				))}
			</View>

			{savedMessage ? (
				<View
					className="flex-row items-center gap-2 rounded-xl px-3 py-2.5 border"
					style={{ backgroundColor: `${colors.success}12`, borderColor: `${colors.success}35` }}
				>
					<CheckCircle2 size={14} color={colors.success} />
					<Text className="text-xs font-medium flex-1" style={{ color: colors.success }}>
						{savedMessage}
					</Text>
				</View>
			) : null}

			{managerBlocked ? (
				<ProjectSettingsManagerRequired />
			) : section === 'general' ? (
				<ProjectGeneralPanel {...panelProps} />
			) : section === 'features' ? (
				<ProjectFeaturesPanel {...panelProps} />
			) : section === 'cycles' ? (
				<ProjectCyclesPanel {...panelProps} />
			) : (
				<ProjectArchivePanel {...panelProps} />
			)}
		</Container>
	)
}

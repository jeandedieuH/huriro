import type { MoveTaskPreviewDto, ProjectDto, TaskDto, TaskSubscriptionDto } from '@huriro/contracts'
import { useSyncEngine } from '@huriro/sync-client'
import * as Linking from 'expo-linking'
import { useRouter } from 'expo-router'
import { Bell, BellOff, Copy, ExternalLink, FolderInput, Share2, Trash2 } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Alert, Pressable, Share, Text, View } from 'react-native'
import { hapticSelection, hapticSuccess, hapticWarning } from '../../lib/haptics'
import { useMobileRuntime } from '../../lib/runtime-context'
import { useHuriroColors } from '../../lib/theme'
import { useMobileUiStore } from '../../stores/mobile-ui-store'
import { ModalSheet } from '../ui'

interface TaskActionsSheetProps {
	readonly visible: boolean
	readonly task: TaskDto
	readonly projects: readonly ProjectDto[]
	readonly onClose: () => void
}

export function TaskActionsSheet({ visible, task, projects, onClose }: TaskActionsSheetProps) {
	const router = useRouter()
	const engine = useSyncEngine()
	const { runtime } = useMobileRuntime()
	const colors = useHuriroColors()
	const session = useMobileUiStore((s) => s.session)

	const [sub, setSub] = useState<TaskSubscriptionDto | null>(null)
	const [moveTargetProject, setMoveTargetProject] = useState<ProjectDto | null>(null)
	const [movePreview, setMovePreview] = useState<MoveTaskPreviewDto | null>(null)
	const [moveBusy, setMoveBusy] = useState(false)
	const [error, setError] = useState<string | null>(null)

	useEffect(() => {
		if (!visible || !runtime || runtime.isPreview) return
		let cancelled = false
		void runtime.api
			.getTaskSubscription(task.id)
			.then((data) => {
				if (!cancelled) setSub(data)
			})
			.catch(() => {})
		return () => {
			cancelled = true
		}
	}, [runtime, task.id, visible])

	const webBaseUrl = (session?.serverUrl ?? 'https://app.huriro.xyz').replace(/\/$/, '')
	const canonicalUrl = `${webBaseUrl}/projects/${encodeURIComponent(task.projectKey)}/tasks/${encodeURIComponent(task.identifier)}?workspace=${encodeURIComponent(engine.workspaceId)}`
	const otherProjects = projects.filter((p) => p.archivedAt === null && p.id !== task.projectId)

	async function handleToggleSubscribe() {
		if (!runtime || runtime.isPreview) return
		const nextSubscribed = !(sub?.subscribed ?? false)
		try {
			const updated = await runtime.api.updateTaskSubscription(task.id, {
				subscribed: nextSubscribed,
				muted: !nextSubscribed
			})
			setSub(updated)
			void hapticSelection()
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Unable to update notifications.')
		}
	}

	async function handleDuplicate() {
		if (!runtime || runtime.isPreview) {
			setError('Duplicating tasks requires a live workspace connection.')
			return
		}
		try {
			const clone = await runtime.api.duplicateTask(task.id, {
				title: `${task.title} (Copy)`,
				include: { description: true, priority: true, labels: true, estimate: true }
			})
			engine.collections.tasksManaged.upsertMany([clone])
			void hapticSuccess()
			onClose()
			router.push(`/task/${clone.id}` as never)
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Unable to duplicate task.')
		}
	}

	async function handleSelectMoveTarget(project: ProjectDto) {
		setMoveTargetProject(project)
		setMovePreview(null)
		setError(null)
		if (!runtime || runtime.isPreview) return
		try {
			const preview = await runtime.api.previewTaskMove(task.id, { projectId: project.id })
			setMovePreview(preview)
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Unable to preview move.')
		}
	}

	async function handleConfirmMove() {
		if (!moveTargetProject || moveBusy) return
		setMoveBusy(true)
		try {
			await engine.updateTask(task.id, {
				projectId: moveTargetProject.id,
				...(movePreview ? { statusId: movePreview.targetStatusId } : {})
			})
			void hapticSuccess()
			setMoveTargetProject(null)
			setMovePreview(null)
			onClose()
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Unable to move task.')
		} finally {
			setMoveBusy(false)
		}
	}

	return (
		<ModalSheet
			visible={visible}
			title={moveTargetProject ? `Move to ${moveTargetProject.name}` : `${task.identifier} Actions`}
			onClose={() => {
				setMoveTargetProject(null)
				setMovePreview(null)
				setError(null)
				onClose()
			}}
		>
			{moveTargetProject ? (
				<View className="gap-3">
					<Text className="text-xs leading-5" style={{ color: colors.foreground }}>
						Moving <Text className="font-semibold">{task.identifier}</Text> to{' '}
						<Text className="font-semibold">{moveTargetProject.key}</Text>.
						{movePreview
							? ` Status will map to "${movePreview.targetStatusName}".`
							: ' Cycle, parent, and incompatible modules may be cleared.'}
					</Text>
					{movePreview?.warnings.map((w) => (
						<Text key={w} className="text-[11px]" style={{ color: colors.warning }}>
							• {w}
						</Text>
					))}
					<View className="flex-row gap-2">
						<Pressable
							accessibilityRole="button"
							onPress={() => {
								setMoveTargetProject(null)
								setMovePreview(null)
							}}
							className="flex-1 rounded-2xl py-3 items-center border"
							style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
						>
							<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
								Cancel
							</Text>
						</Pressable>
						<Pressable
							accessibilityRole="button"
							disabled={moveBusy}
							onPress={() => void handleConfirmMove()}
							className="flex-1 rounded-2xl py-3 items-center"
							style={{ backgroundColor: colors.accent }}
						>
							<Text className="text-xs font-semibold" style={{ color: colors.accentForeground }}>
								{moveBusy ? 'Moving…' : 'Confirm move'}
							</Text>
						</Pressable>
					</View>
				</View>
			) : (
				<View className="gap-2">
					{error ? (
						<Text className="text-xs px-1" style={{ color: colors.danger }}>
							{error}
						</Text>
					) : null}

					{runtime && !runtime.isPreview ? (
						<Pressable
							accessibilityRole="button"
							onPress={() => void handleToggleSubscribe()}
							className="flex-row items-center gap-3 rounded-2xl px-4 py-3.5 border min-h-12"
							style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
						>
							{sub?.subscribed ? (
								<BellOff size={16} color={colors.foreground} />
							) : (
								<Bell size={16} color={colors.accent} />
							)}
							<Text className="text-sm font-medium" style={{ color: colors.foreground }}>
								{sub?.subscribed ? 'Unsubscribe / Mute notifications' : 'Subscribe to updates'}
							</Text>
						</Pressable>
					) : null}

					<Pressable
						accessibilityRole="button"
						onPress={() => {
							void Share.share({ message: canonicalUrl, url: canonicalUrl })
						}}
						className="flex-row items-center gap-3 rounded-2xl px-4 py-3.5 border min-h-12"
						style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
					>
						<Share2 size={16} color={colors.foreground} />
						<Text className="text-sm font-medium" style={{ color: colors.foreground }}>
							Share task link
						</Text>
					</Pressable>

					<Pressable
						accessibilityRole="button"
						onPress={() => void handleDuplicate()}
						className="flex-row items-center gap-3 rounded-2xl px-4 py-3.5 border min-h-12"
						style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
					>
						<Copy size={16} color={colors.foreground} />
						<Text className="text-sm font-medium" style={{ color: colors.foreground }}>
							Duplicate task
						</Text>
					</Pressable>

					{otherProjects.map((proj) => (
						<Pressable
							key={proj.id}
							accessibilityRole="button"
							onPress={() => void handleSelectMoveTarget(proj)}
							className="flex-row items-center gap-3 rounded-2xl px-4 py-3 border min-h-11"
							style={{ backgroundColor: colors.surface, borderColor: colors.border }}
						>
							<FolderInput size={15} color={colors.accent} />
							<Text className="text-sm font-medium flex-1" style={{ color: colors.foreground }}>
								Move to {proj.key} · {proj.name}
							</Text>
						</Pressable>
					))}

					<Pressable
						accessibilityRole="link"
						onPress={() => void Linking.openURL(canonicalUrl)}
						className="flex-row items-center gap-3 rounded-2xl px-4 py-3.5 border min-h-12"
						style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
					>
						<ExternalLink size={16} color={colors.foreground} />
						<Text className="text-sm font-medium" style={{ color: colors.foreground }}>
							Open on web
						</Text>
					</Pressable>

					<Pressable
						accessibilityRole="button"
						onPress={() => {
							void hapticWarning()
							Alert.alert(
								'Delete task',
								`${task.identifier} moves to Trash and can be restored per workspace retention policy.`,
								[
									{ text: 'Cancel', style: 'cancel' },
									{
										text: 'Delete',
										style: 'destructive',
										onPress: () => {
											onClose()
											void engine.deleteTask(task.id).then(() => router.back())
										}
									}
								]
							)
						}}
						className="flex-row items-center gap-3 rounded-2xl px-4 py-3.5 border min-h-12"
						style={{ backgroundColor: `${colors.danger}12`, borderColor: `${colors.danger}35` }}
					>
						<Trash2 size={16} color={colors.danger} />
						<Text className="text-sm font-semibold" style={{ color: colors.danger }}>
							Move to Trash
						</Text>
					</Pressable>
				</View>
			)}
		</ModalSheet>
	)
}

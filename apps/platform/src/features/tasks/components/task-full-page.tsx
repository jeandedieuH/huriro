/**
 * Full-page task destination (`/projects/:key/tasks/:identifier`). Shares the
 * exact TaskDetailPanel model used by the side panel and focused overlay, so
 * drafts, comments, activity and collaboration behaviors stay identical.
 */
import { t } from '@huriro/i18n'
import { useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Skeleton } from '@/components/ui/skeleton'
import { switchActiveWorkspace } from '@/lib/active-workspace'
import { navigateToProject } from '@/lib/navigation'
import { useWorkspace } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'
import { TaskDetailPanel } from './task-detail-panel'

export function TaskFullPage({
	taskRef,
	workspaceHint
}: {
	readonly taskRef: string
	readonly workspaceHint: string | null
}) {
	const { api, workspaceId, workspaces } = useWorkspace()
	const engine = useSyncEngine()
	const selectTask = useUiStore((s) => s.selectTask)
	const [resolvedId, setResolvedId] = useState<string | null>(null)
	const [unavailable, setUnavailable] = useState(false)
	const tasks = useCollectionItems(engine.collections.tasks)
	const statuses = useCollectionItems(engine.collections.projectStatuses)
	const labels = useCollectionItems(engine.collections.labels)
	const cycles = useCollectionItems(engine.collections.cycles)
	const milestones = useCollectionItems(engine.collections.projectMilestones)
	const projects = useCollectionItems(engine.collections.projects)
	const [members, setMembers] = useState<Awaited<ReturnType<typeof api.listMembers>>>([])

	useEffect(() => {
		let cancelled = false
		void api
			.listMembers()
			.then((rows) => {
				if (!cancelled) setMembers(rows)
			})
			.catch(() => {})
		return () => {
			cancelled = true
		}
	}, [api])

	const currentWorkspaceSlug = workspaces.find((w) => w.id === workspaceId)?.slug ?? null
	const workspaceMismatch =
		workspaceHint !== null && workspaceHint !== workspaceId && workspaceHint !== currentWorkspaceSlug
	const mismatchWorkspace = workspaceMismatch
		? (workspaces.find((w) => w.slug === workspaceHint || w.id === workspaceHint) ?? null)
		: null

	useEffect(() => {
		if (workspaceMismatch) return
		const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(taskRef)
		const local = tasks.find(
			(task) =>
				task.deletedAt === null &&
				(isUuid ? task.id === taskRef : task.identifier.toUpperCase() === taskRef.toUpperCase())
		)
		if (local) {
			setResolvedId(local.id)
			setUnavailable(false)
			return
		}
		let cancelled = false
		void api
			.resolveTask(taskRef)
			.then((task) => {
				if (cancelled) return
				if (task && task.deletedAt === null) {
					engine.collections.tasksManaged.upsertMany([task])
					setResolvedId(task.id)
					setUnavailable(false)
				} else {
					setUnavailable(true)
				}
			})
			.catch(() => {
				if (!cancelled) setUnavailable(true)
			})
		return () => {
			cancelled = true
		}
	}, [api, engine, taskRef, tasks, workspaceMismatch])

	const task = useMemo(
		() => (resolvedId ? (tasks.find((row) => row.id === resolvedId) ?? null) : null),
		[resolvedId, tasks]
	)
	const project = task ? projects.find((p) => p.id === task.projectId) : undefined

	if (workspaceMismatch) {
		return (
			<div className="p-6">
				<EmptyState
					title={t('tasks.deep-link.mismatch-title')}
					hint={
						mismatchWorkspace
							? t('tasks.deep-link.mismatch-hint')
							: t('projects.link.wrong-workspace-not-member')
					}
					action={
						mismatchWorkspace ? (
							<Button
								type="button"
								size="sm"
								tone="outline"
								onClick={() => switchActiveWorkspace(mismatchWorkspace.id)}
							>
								{t('tasks.deep-link.switch-workspace', { name: mismatchWorkspace.name })}
							</Button>
						) : undefined
					}
				/>
			</div>
		)
	}

	if (unavailable) {
		return (
			<div className="p-6">
				<EmptyState
					title={t('tasks.deep-link.unavailable-title')}
					hint={t('tasks.deep-link.unavailable-hint')}
					action={
						<Button
							type="button"
							size="sm"
							tone="outline"
							onClick={() => navigateToProject(project?.key ?? taskRef.split('-')[0] ?? '', 'tasks')}
						>
							{t('tasks.detail.back-to-tasks')}
						</Button>
					}
				/>
			</div>
		)
	}

	if (!task) {
		return (
			<div className="space-y-3 p-6">
				<Skeleton className="h-8 w-64" />
				<Skeleton className="h-72 w-full" />
			</div>
		)
	}

	const projectKey = project?.key ?? task.projectKey
	return (
		<div className="h-full min-h-0">
			<TaskDetailPanel
				key={task.id}
				task={task}
				allTasks={tasks}
				statuses={statuses}
				labels={labels}
				cycles={cycles}
				milestones={milestones}
				members={members}
				api={api}
				presentation="page"
				onClose={() => navigateToProject(projectKey, 'tasks')}
				onUpdateTask={(id, patch) => engine.updateTask(id, patch)}
				onCreateSubTask={async (parentId, title) => {
					const parent = engine.collections.tasks.get(parentId)
					if (!parent) return
					await engine.createTask({ projectId: parent.projectId, parentId, title })
				}}
				onDeleteTask={async (id) => {
					await engine.deleteTask(id)
					selectTask(null, false)
					navigateToProject(projectKey, 'tasks')
				}}
			/>
		</div>
	)
}

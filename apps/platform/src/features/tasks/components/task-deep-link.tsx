/**
 * Task deep-link resolution (§3.6): `/tasks?task=<ref>&workspace=<id>` and the
 * canonical/legacy alias routes all land here. Resolution order: workspace
 * guard → local replica hit (id or key) → cold bridge fetch. Unknown or
 * forbidden refs surface an explicit unavailable state — never a silent fall
 * back to the unfiltered workspace list.
 */
import { t } from '@huriro/i18n'
import { useSyncEngine } from '@huriro/sync-client'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { switchActiveWorkspace } from '@/lib/active-workspace'
import { useWorkspace } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'

type ResolveState =
	| { readonly kind: 'resolving' }
	| { readonly kind: 'done' }
	| { readonly kind: 'unavailable' }
	| { readonly kind: 'workspace-mismatch'; readonly targetWorkspaceId: string }

export function TaskDeepLinkResolver({
	taskRef,
	workspaceHint,
	onConsumed
}: {
	readonly taskRef: string
	readonly workspaceHint: string | null
	/** Called once the link is fully handled (resolved or terminal state) so the router can strip the params. */
	readonly onConsumed: () => void
}) {
	const { api, workspaceId, workspaces } = useWorkspace()
	const engine = useSyncEngine()
	const selectTask = useUiStore((s) => s.selectTask)
	const [state, setState] = useState<ResolveState>({ kind: 'resolving' })
	const generation = useRef(0)

	useEffect(() => {
		const gen = ++generation.current
		// Workspace guard FIRST: a link into another workspace never resolves
		// against this replica — offer the switch only for known memberships.
		if (workspaceHint && workspaceHint !== workspaceId) {
			setState({ kind: 'workspace-mismatch', targetWorkspaceId: workspaceHint })
			return
		}
		const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(taskRef)
		const local = engine.collections.tasks.toArray.find(
			(task) =>
				task.deletedAt === null &&
				(isUuid ? task.id === taskRef : task.identifier.toUpperCase() === taskRef.toUpperCase())
		)
		if (local) {
			selectTask(local.id, true)
			setState({ kind: 'done' })
			onConsumed()
			return
		}
		let cancelled = false
		void api
			.resolveTask(taskRef)
			.then((task) => {
				// Stale-response cancellation: a newer navigation supersedes this one.
				if (cancelled || generation.current !== gen) return
				if (task && task.deletedAt === null) {
					// Guarded upsert: only rows still permitted (the bridge already
					// ACL-checked — a 403/404 resolves to null above).
					engine.collections.tasksManaged.upsertMany([task])
					selectTask(task.id, true)
					setState({ kind: 'done' })
					onConsumed()
				} else {
					setState({ kind: 'unavailable' })
				}
			})
			.catch(() => {
				if (!cancelled && generation.current === gen) setState({ kind: 'unavailable' })
			})
		return () => {
			cancelled = true
		}
	}, [api, engine, onConsumed, selectTask, taskRef, workspaceHint, workspaceId])

	if (state.kind === 'workspace-mismatch') {
		const membership = workspaces.find((w) => w.id === state.targetWorkspaceId)
		return (
			<EmptyState
				className="m-6"
				title={t('tasks.deep-link.mismatch-title')}
				hint={t('tasks.deep-link.mismatch-hint')}
				action={
					membership ? (
						<Button
							type="button"
							size="sm"
							tone="outline"
							onClick={() => {
								// switchActiveWorkspace persists the choice and reloads —
								// the deep-link params survive in the URL.
								switchActiveWorkspace(state.targetWorkspaceId)
							}}
						>
							{t('tasks.deep-link.switch-workspace', { name: membership.name })}
						</Button>
					) : undefined
				}
			/>
		)
	}
	if (state.kind === 'unavailable') {
		return (
			<EmptyState
				className="m-6"
				title={t('tasks.deep-link.unavailable-title')}
				hint={t('tasks.deep-link.unavailable-hint')}
			/>
		)
	}
	return null
}

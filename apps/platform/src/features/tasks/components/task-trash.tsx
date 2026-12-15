/**
 * Trash recovery listing (§3.5): keyset-paged from the server (never the
 * replica — trash visibility is an ACL decision), restore-once rows with
 * honest stale-conflict and incomplete-link surfacing.
 */
import type { TrashedTaskDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { generateUuidV7, useSyncInvalidation } from '@huriro/sync-client'
import { RotateCcw } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { ErrorState } from '@/components/ui/error-state'
import { useWorkspace } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'

type RowState =
	| { readonly kind: 'idle' }
	| { readonly kind: 'restoring' }
	| { readonly kind: 'restored' }
	| { readonly kind: 'conflict' }
	| { readonly kind: 'error' }

export function TaskTrash() {
	const { api } = useWorkspace()
	const pushToast = useUiStore((s) => s.pushToast)
	const [rows, setRows] = useState<readonly TrashedTaskDto[]>([])
	const [nextCursor, setNextCursor] = useState<string | null>(null)
	const [loading, setLoading] = useState(true)
	const [loadingMore, setLoadingMore] = useState(false)
	const [loadError, setLoadError] = useState<string | null>(null)
	const [rowStates, setRowStates] = useState<Readonly<Record<string, RowState>>>({})
	const [notice, setNotice] = useState<string | null>(null)
	const generation = useRef(0)

	const loadFirstPage = useCallback(async () => {
		const gen = ++generation.current
		setLoading(true)
		setLoadError(null)
		try {
			const page = await api.listTaskTrash()
			if (generation.current !== gen) return
			setRows(page.data)
			setNextCursor(page.nextCursor)
		} catch (err) {
			if (generation.current !== gen) return
			setLoadError(err instanceof Error ? err.message : 'error')
		} finally {
			if (generation.current === gen) setLoading(false)
		}
	}, [api])

	useEffect(() => {
		void loadFirstPage()
	}, [loadFirstPage])

	// Any task change (a delete elsewhere, a restore, a sync batch) refreshes
	// the first page — trash membership is server truth, not replica state.
	useSyncInvalidation(
		(change) => change.entity === 'task',
		() => {
			void loadFirstPage()
		}
	)

	async function loadMore() {
		if (!nextCursor || loadingMore) return
		setLoadingMore(true)
		try {
			const page = await api.listTaskTrash(nextCursor)
			setRows((prev) => {
				const seen = new Set(prev.map((r) => r.id))
				return [...prev, ...page.data.filter((r) => !seen.has(r.id))]
			})
			setNextCursor(page.nextCursor)
		} catch {
			pushToast({ title: t('tasks.trash.load-error'), tone: 'danger' })
		} finally {
			setLoadingMore(false)
		}
	}

	async function restore(row: TrashedTaskDto) {
		// Restore once: the row state machine has no path back to 'idle', so a
		// double click or retry-after-success can never write twice.
		// Conflict rows are retryable: the automatic first-page refresh after a
		// 409 brings the fresh version in, so a deliberate second attempt is the
		// correct resolution path — only in-flight/succeeded rows stay locked.
		if (rowStates[row.id]?.kind === 'restoring' || rowStates[row.id]?.kind === 'restored') return
		setRowStates((prev) => ({ ...prev, [row.id]: { kind: 'restoring' } }))
		try {
			const res = await api.restoreTask(row.id, row.version, generateUuidV7())
			setRowStates((prev) => ({ ...prev, [row.id]: { kind: 'restored' } }))
			setRows((prev) => prev.filter((r) => r.id !== row.id))
			if (res.linksIncomplete) setNotice(t('tasks.trash.restored-links-incomplete'))
			else if (res.parentDetached) setNotice(t('tasks.trash.restored-parent-detached'))
			else setNotice(null)
			pushToast({ title: t('tasks.trash.restored', { identifier: row.identifier }), tone: 'success' })
		} catch (err) {
			// Live-bridge errors carry the structured problem fields — the message
			// is the human detail string and must not be parsed for the code.
			const status = (err as { status?: number } | null)?.status
			const code = (err as { code?: string } | null)?.code
			const message = err instanceof Error ? err.message : ''
			const stale =
				status === 409 ||
				code === 'stale_version' ||
				code === 'task_not_deleted' ||
				message.includes('stale_version')
			setRowStates((prev) => ({ ...prev, [row.id]: { kind: stale ? 'conflict' : 'error' } }))
			if (stale) void loadFirstPage()
		}
	}

	if (loading) {
		return <div className="p-6 text-sm text-muted-foreground">{t('tasks.trash.loading')}</div>
	}
	if (loadError !== null) {
		return (
			<ErrorState
				className="m-6"
				title={t('tasks.trash.load-error')}
				action={
					<Button type="button" size="sm" tone="outline" onClick={() => void loadFirstPage()}>
						{t('error.retry')}
					</Button>
				}
			/>
		)
	}
	if (rows.length === 0) {
		return (
			<EmptyState className="m-6" title={t('tasks.trash.empty-title')} hint={t('tasks.trash.empty-hint')} />
		)
	}

	return (
		<div className="flex flex-col gap-2 p-4">
			<p className="text-xs text-muted-foreground">{t('tasks.trash.retention-hint')}</p>
			{notice ? (
				<div role="status" className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-xs">
					{notice}
				</div>
			) : null}
			<ul className="divide-y divide-border rounded-lg border border-border">
				{rows.map((row) => {
					const state = rowStates[row.id] ?? { kind: 'idle' }
					return (
						<li key={row.id} className="flex items-center gap-3 px-3 py-2.5">
							<div className="min-w-0 flex-1">
								<div className="flex items-center gap-2">
									<span className="shrink-0 font-mono text-xs text-muted-foreground">{row.identifier}</span>
									<span className="truncate text-sm">{row.title}</span>
								</div>
								<div className="text-xs text-muted-foreground">
									{t('tasks.trash.deleted-at', { date: row.deletedAt?.slice(0, 10) ?? '' })}
								</div>
							</div>
							{state.kind === 'conflict' ? (
								<span className="text-xs text-danger">{t('tasks.trash.restore-conflict')}</span>
							) : null}
							{state.kind === 'error' ? (
								<span className="text-xs text-danger">{t('tasks.trash.restore-error')}</span>
							) : null}
							<Button
								type="button"
								size="sm"
								tone="outline"
								className="gap-1"
								disabled={state.kind === 'restoring' || state.kind === 'restored'}
								aria-label={`${t('tasks.trash.restore')} ${row.identifier}`}
								onClick={() => void restore(row)}
							>
								<RotateCcw className="size-3.5" aria-hidden />
								{state.kind === 'restoring' ? t('tasks.trash.restoring') : t('tasks.trash.restore')}
							</Button>
						</li>
					)
				})}
			</ul>
			{nextCursor ? (
				<Button type="button" size="sm" tone="outline" disabled={loadingMore} onClick={() => void loadMore()}>
					{loadingMore ? t('tasks.trash.loading') : t('tasks.trash.load-more')}
				</Button>
			) : null}
		</div>
	)
}

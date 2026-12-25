import { LinkedViewBlockExtension } from '@huriro/editor'
import { t } from '@huriro/i18n'
import { useCollectionItems } from '@huriro/sync-client'
import { type NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react'
import { Database, Plus } from 'lucide-react'
import { lazy, Suspense, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useWorkspace } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'
import { TaskSavedViewEmbed } from './task-saved-view'

const LazyDatabaseWorkspace = lazy(() =>
	import('@/features/databases/components/database-workspace').then((module) => ({
		default: module.DatabaseWorkspace
	}))
)

export interface LinkedViewNodeViewOptions {
	readonly pageId?: string | undefined
}

function DatabasePicker(props: NodeViewProps) {
	const { engine, api } = useWorkspace()
	const pushToast = useUiStore((state) => state.pushToast)
	const databases = useCollectionItems(engine.collections.docDatabases)
	const savedViews = useCollectionItems(engine.collections.savedViews)
	const [busy, setBusy] = useState(false)
	const [sourceKind, setSourceKind] = useState<'database' | 'task_saved_view'>('database')
	const pageId = (props.extension.options as LinkedViewNodeViewOptions).pageId

	useEffect(() => {
		if (!api.listDocDatabases) return
		let cancelled = false
		void api
			.listDocDatabases()
			.then((items) => {
				if (!cancelled && items.length > 0) {
					engine.collections.docDatabasesManaged.upsertMany(items)
				}
			})
			.catch(() => {})
		return () => {
			cancelled = true
		}
	}, [api, engine])

	const chooseDatabase = (sourceId: string) => {
		if (!sourceId) return
		props.updateAttributes({ sourceType: 'database', sourceId, viewId: '' })
	}
	const chooseTaskView = (sourceId: string) => {
		if (!sourceId) return
		props.updateAttributes({ sourceType: 'task_saved_view', sourceId, viewId: '' })
	}
	const createDatabase = () => {
		setBusy(true)
		void engine
			.createDocDatabase({
				title: t('databases.new-title'),
				isInline: true,
				...(pageId ? { parentPageId: pageId } : {})
			})
			.then((detail) => {
				props.updateAttributes({
					sourceType: 'database',
					sourceId: detail.database.id,
					viewId: detail.views[0]?.id ?? ''
				})
			})
			.catch((error: unknown) => {
				pushToast({
					tone: 'danger',
					title: t('databases.error.create-database'),
					description: error instanceof Error ? error.message : undefined
				})
			})
			.finally(() => setBusy(false))
	}
	return (
		<div className="flex flex-wrap items-center gap-2 rounded-lg border border-border/70 border-dashed p-3">
			<Database className="size-4 text-muted-foreground" aria-hidden />
			<Select
				value={sourceKind}
				onValueChange={(value) => setSourceKind(value === 'task_saved_view' ? 'task_saved_view' : 'database')}
			>
				<SelectTrigger aria-label={t('databases.linked.source-type')} className="h-8 w-40">
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
					<SelectItem value="database">{t('databases.linked.database')}</SelectItem>
					<SelectItem value="task_saved_view">{t('databases.linked.task-saved-view')}</SelectItem>
				</SelectContent>
			</Select>
			{sourceKind === 'database' ? (
				<>
					<span className="text-muted-foreground text-sm">{t('databases.linked.choose')}</span>
					<Select onValueChange={chooseDatabase}>
						<SelectTrigger aria-label={t('databases.linked.select')} className="h-8 w-56">
							<SelectValue placeholder={t('databases.linked.select-placeholder')} />
						</SelectTrigger>
						<SelectContent>
							{databases.map((database) => (
								<SelectItem key={database.id} value={database.id}>
									{database.title}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
					{props.editor.isEditable ? (
						<Button type="button" size="sm" tone="outline" disabled={busy} onClick={createDatabase}>
							<Plus className="size-3.5" aria-hidden />
							{t('databases.linked.create')}
						</Button>
					) : null}
				</>
			) : (
				<>
					<span className="text-muted-foreground text-sm">{t('databases.linked.choose-task-view')}</span>
					<Select onValueChange={chooseTaskView}>
						<SelectTrigger aria-label={t('databases.linked.task-saved-view')} className="h-8 w-56">
							<SelectValue placeholder={t('databases.linked.task-view-placeholder')} />
						</SelectTrigger>
						<SelectContent>
							{savedViews.map((view) => (
								<SelectItem key={view.id} value={view.id}>
									{view.name}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				</>
			)}
		</div>
	)
}

function LinkedViewNodeView(props: NodeViewProps) {
	const rawSourceType = String(props.node.attrs['sourceType'] ?? 'database')
	// `issue_saved_view` is the pre-0041 persisted spelling; read it as `task_saved_view`.
	const sourceType = rawSourceType === 'issue_saved_view' ? 'task_saved_view' : rawSourceType
	const sourceId = String(props.node.attrs['sourceId'] ?? '')
	const viewId = String(props.node.attrs['viewId'] ?? '') || undefined
	return (
		<NodeViewWrapper data-linked-view="true" contentEditable={false} className="my-4">
			{sourceType === 'database' && sourceId ? (
				<Suspense fallback={<Skeleton className="h-56 w-full" />}>
					<LazyDatabaseWorkspace
						databaseId={sourceId}
						viewId={viewId}
						compact
						readOnly={!props.editor.isEditable}
					/>
				</Suspense>
			) : sourceType === 'task_saved_view' && sourceId ? (
				<TaskSavedViewEmbed savedViewId={sourceId} compact />
			) : sourceType === 'database' || sourceType === 'task_saved_view' ? (
				<DatabasePicker {...props} />
			) : (
				<div className="rounded-lg border border-border/70 border-dashed p-4 text-muted-foreground text-sm">
					{t('databases.linked.unsupported')}
				</div>
			)}
		</NodeViewWrapper>
	)
}

export function createLinkedViewNodeViewExtension(options: LinkedViewNodeViewOptions = {}) {
	return LinkedViewBlockExtension.extend({
		addOptions() {
			return options
		},
		addNodeView() {
			return ReactNodeViewRenderer(LinkedViewNodeView)
		}
	})
}

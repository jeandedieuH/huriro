import { LinkedViewBlockExtension } from '@huriro/editor'
import { t } from '@huriro/i18n'
import { useCollectionItems } from '@huriro/sync-client'
import { type NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react'
import { Database, Pencil, Plus } from 'lucide-react'
import { lazy, Suspense, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useWorkspace } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'
import { nodeViewBlockAttrs } from './node-view-attrs'
import { TaskSavedViewEmbed } from './task-saved-view'

const LazyDatabaseWorkspace = lazy(() =>
	import('@/features/databases/components/database-workspace').then((module) => ({
		default: module.DatabaseWorkspace
	}))
)

export interface LinkedViewNodeViewOptions {
	readonly pageId?: string | undefined
}

function DatabasePicker({
	props,
	canCancel,
	onCancel,
	onPicked
}: {
	readonly props: NodeViewProps
	readonly canCancel: boolean
	readonly onCancel: () => void
	readonly onPicked: () => void
}) {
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

	if (!props.editor.isEditable) {
		return (
			<div className="flex items-center gap-2 rounded-lg border border-dashed border-border/70 bg-muted/20 p-3 text-xs text-muted-foreground">
				<Database className="size-4 shrink-0" aria-hidden />
				<span>{t('databases.linked.empty-readonly')}</span>
			</div>
		)
	}

	const chooseDatabase = (sourceId: string) => {
		if (!sourceId) return
		props.updateAttributes({ sourceType: 'database', sourceId, viewId: '' })
		onPicked()
	}
	const chooseTaskView = (sourceId: string) => {
		if (!sourceId) return
		props.updateAttributes({ sourceType: 'task_saved_view', sourceId, viewId: '' })
		onPicked()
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
				onPicked()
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
					<Select disabled={databases.length === 0} onValueChange={chooseDatabase}>
						<SelectTrigger aria-label={t('databases.linked.select')} className="h-8 w-56">
							<SelectValue
								placeholder={
									databases.length === 0
										? t('databases.linked.none-available')
										: t('databases.linked.select-placeholder')
								}
							/>
						</SelectTrigger>
						<SelectContent>
							{databases.map((database) => (
								<SelectItem key={database.id} value={database.id}>
									{database.title}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
					<Button type="button" size="sm" tone="outline" disabled={busy} onClick={createDatabase}>
						<Plus className="size-3.5" aria-hidden />
						{t('databases.linked.create')}
					</Button>
				</>
			) : (
				<>
					<span className="text-muted-foreground text-sm">{t('databases.linked.choose-task-view')}</span>
					<Select disabled={savedViews.length === 0} onValueChange={chooseTaskView}>
						<SelectTrigger aria-label={t('databases.linked.task-saved-view')} className="h-8 w-56">
							<SelectValue
								placeholder={
									savedViews.length === 0
										? t('databases.linked.no-task-views')
										: t('databases.linked.task-view-placeholder')
								}
							/>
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
			{canCancel ? (
				<Button type="button" size="sm" tone="ghost" onClick={onCancel}>
					{t('common.cancel')}
				</Button>
			) : null}
		</div>
	)
}

function LinkedViewNodeView(props: NodeViewProps) {
	const rawSourceType = String(props.node.attrs['sourceType'] ?? 'database')
	// `issue_saved_view` is the pre-0041 persisted spelling; read it as `task_saved_view`.
	const sourceType = rawSourceType === 'issue_saved_view' ? 'task_saved_view' : rawSourceType
	const sourceId = String(props.node.attrs['sourceId'] ?? '')
	const viewId = String(props.node.attrs['viewId'] ?? '') || undefined
	const [editing, setEditing] = useState(!sourceId)

	const hasConfiguredSource = Boolean(
		sourceId && (sourceType === 'database' || sourceType === 'task_saved_view')
	)

	return (
		<NodeViewWrapper
			{...nodeViewBlockAttrs(props.node)}
			data-linked-view="true"
			contentEditable={false}
			className="group relative my-4"
		>
			{hasConfiguredSource && !editing ? (
				<div className="relative">
					{sourceType === 'database' ? (
						<Suspense fallback={<Skeleton className="h-56 w-full" />}>
							<LazyDatabaseWorkspace
								databaseId={sourceId}
								viewId={viewId}
								compact
								readOnly={!props.editor.isEditable}
							/>
						</Suspense>
					) : (
						<TaskSavedViewEmbed savedViewId={sourceId} compact />
					)}
					{props.editor.isEditable ? (
						<Button
							type="button"
							size="icon"
							tone="secondary"
							aria-label={t('databases.linked.change')}
							className="absolute top-2 right-2 z-10 size-7 opacity-0 shadow-sm transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
							onClick={() => setEditing(true)}
						>
							<Pencil className="size-3.5" aria-hidden />
						</Button>
					) : null}
				</div>
			) : sourceType === 'database' || sourceType === 'task_saved_view' ? (
				<DatabasePicker
					props={props}
					canCancel={hasConfiguredSource}
					onCancel={() => setEditing(false)}
					onPicked={() => setEditing(false)}
				/>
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

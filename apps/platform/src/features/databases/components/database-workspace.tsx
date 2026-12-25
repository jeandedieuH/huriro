import type { MailConversationDto } from '@huriro/contracts'
import {
	compareDatabaseRows,
	type DatabaseFilterExpr,
	type DatabaseSortSpec,
	evaluateDatabaseFilter
} from '@huriro/domain'
import { t } from '@huriro/i18n'
import { useCollectionItems, useSyncScope } from '@huriro/sync-client'
import { useNavigate } from '@tanstack/react-router'
import {
	BookmarkPlus,
	Calendar,
	GalleryVertical,
	Import,
	Kanban,
	List,
	Plus,
	Settings2,
	Smile,
	Table2,
	Timeline,
	Trash2
} from 'lucide-react'
import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger
} from '@/components/ui/dialog'
import { IconPicker } from '@/components/ui/icon-picker'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import type { WorkspaceMemberSummary } from '@/lib/api-bridge'
import { useWorkspace } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'
import type { DatabaseCellValue } from './cell-editor'
import { PropertyConfigForm, ViewConfigForm } from './database-config'
import { DatabaseWorkspaceContextProvider } from './database-context'
import { DatabaseViewRenderer } from './database-views'
import { PropertyEditorDialog } from './property-editor-dialog'

const VIEW_ICONS: Record<string, ReactNode> = {
	table: <Table2 className="size-3.5" aria-hidden />,
	board: <Kanban className="size-3.5" aria-hidden />,
	gallery: <GalleryVertical className="size-3.5" aria-hidden />,
	calendar: <Calendar className="size-3.5" aria-hidden />,
	timeline: <Timeline className="size-3.5" aria-hidden />,
	list: <List className="size-3.5" aria-hidden />
}
const VIEW_TYPES = ['table', 'board', 'gallery', 'calendar', 'timeline', 'list'] as const
const PROPERTY_TYPES = [
	'text',
	'number',
	'select',
	'multi_select',
	'status',
	'date',
	'person',
	'checkbox',
	'url',
	'email',
	'phone',
	'file',
	'relation',
	'rollup',
	'formula'
] as const

function sortedByPosition<T extends { readonly position: string; readonly id: string }>(
	items: readonly T[]
): T[] {
	return [...items].sort((a, b) =>
		a.position < b.position ? -1 : a.position > b.position ? 1 : a.id.localeCompare(b.id)
	)
}

function DatabaseRelationScope({ databaseId }: { readonly databaseId: string }) {
	useSyncScope(`db:${databaseId}`)
	return null
}

export interface DatabaseWorkspaceProps {
	readonly databaseId: string
	readonly viewId?: string | undefined
	readonly compact?: boolean
	readonly readOnly?: boolean
}

function defaultPropertyConfig(propType: (typeof PROPERTY_TYPES)[number]): Record<string, unknown> {
	if (propType === 'relation') return { targetType: 'database' }
	if (propType === 'rollup') return { aggregation: 'count' }
	if (propType === 'number') return { format: 'number' }
	return {}
}

export function DatabaseWorkspace({
	databaseId,
	viewId,
	compact = false,
	readOnly = false
}: DatabaseWorkspaceProps) {
	const { engine, api } = useWorkspace()
	const navigate = useNavigate()
	const pushToast = useUiStore((state) => state.pushToast)
	const scope = useSyncScope(`db:${databaseId}`, { pinned: true })
	const databases = useCollectionItems(engine.collections.docDatabases)
	const allProperties = useCollectionItems(engine.collections.docDatabaseProperties)
	const allViews = useCollectionItems(engine.collections.docDatabaseViews)
	const allRows = useCollectionItems(engine.collections.docDatabaseRows)
	const tasks = useCollectionItems(engine.collections.tasks)
	const projects = useCollectionItems(engine.collections.projects)
	const [members, setMembers] = useState<WorkspaceMemberSummary[]>([])
	const [mailConversations, setMailConversations] = useState<MailConversationDto[]>([])
	const properties = useMemo(
		() => sortedByPosition(allProperties.filter((item) => item.databaseId === databaseId)),
		[allProperties, databaseId]
	)
	const hasMailRelation = useMemo(
		() =>
			properties.some(
				(property) => property.propType === 'relation' && property.config['targetType'] === 'mail'
			),
		[properties]
	)
	useEffect(() => {
		let cancelled = false
		void api
			.listMembers()
			.then((list) => {
				if (!cancelled) setMembers(list)
			})
			.catch(() => {})
		if (api.listDocDatabases) {
			void api
				.listDocDatabases()
				.then((list) => {
					if (!cancelled && list.length > 0) engine.collections.docDatabasesManaged.upsertMany(list)
				})
				.catch(() => {})
		}
		return () => {
			cancelled = true
		}
	}, [api, engine])
	useEffect(() => {
		if (!hasMailRelation) return
		let cancelled = false
		void api
			.listMailConversations({})
			.then((page) => {
				if (!cancelled) setMailConversations(page.data)
			})
			.catch(() => {})
		return () => {
			cancelled = true
		}
	}, [api, hasMailRelation])
	const databaseContext = useMemo(
		() => ({
			allRows,
			tasks,
			projects,
			mailConversations,
			members,
			uploadFile: api.uploadFile ? api.uploadFile.bind(api) : null,
			onUploadError: (message: string | undefined) => {
				pushToast({ tone: 'danger', title: t('databases.error.upload'), description: message })
			}
		}),
		[allRows, api, tasks, projects, mailConversations, members, pushToast]
	)
	const database = databases.find((item) => item.id === databaseId)
	const relationTargetDatabaseIds = useMemo(
		() => [
			...new Set(
				properties
					.filter((property) => property.propType === 'relation')
					.map((property) => property.config['targetDatabaseId'])
					.filter((id): id is string => typeof id === 'string' && id.length > 0 && id !== databaseId)
			)
		],
		[databaseId, properties]
	)
	const views = useMemo(
		() => sortedByPosition(allViews.filter((item) => item.databaseId === databaseId)),
		[allViews, databaseId]
	)
	const rows = useMemo(
		() =>
			sortedByPosition(allRows.filter((item) => item.databaseId === databaseId && item.archivedAt === null)),
		[allRows, databaseId]
	)
	const [selectedViewId, setSelectedViewId] = useState(viewId)
	useEffect(() => setSelectedViewId(viewId), [viewId])
	const activeView = views.find((view) => view.id === (selectedViewId ?? viewId)) ?? views[0]
	const viewConfig = (activeView?.config ?? {}) as Record<string, unknown>
	const visibleRows = useMemo(() => {
		let result = rows
		const filter = viewConfig['filter'] as DatabaseFilterExpr | undefined
		if (filter) result = result.filter((row) => evaluateDatabaseFilter(filter, row, properties))
		const sorts = Array.isArray(viewConfig['sorts']) ? (viewConfig['sorts'] as DatabaseSortSpec[]) : []
		if (sorts.length > 0) result = [...result].sort((a, b) => compareDatabaseRows(a, b, sorts, properties))
		return result
	}, [properties, rows, viewConfig])
	const hiddenPropertyIds = useMemo(
		() =>
			new Set(
				Array.isArray(viewConfig['hiddenPropertyIds']) ? (viewConfig['hiddenPropertyIds'] as string[]) : []
			),
		[viewConfig]
	)
	const visibleProperties = useMemo(() => {
		const configuredOrder = Array.isArray(viewConfig['propertyOrder'])
			? (viewConfig['propertyOrder'] as unknown[]).filter((id): id is string => typeof id === 'string')
			: []
		const rank = new Map(configuredOrder.map((id, index) => [id, index]))
		const ordered = [...properties].sort((a, b) => {
			const ar = rank.get(a.id) ?? Number.MAX_SAFE_INTEGER
			const br = rank.get(b.id) ?? Number.MAX_SAFE_INTEGER
			if (ar !== br) return ar - br
			return a.position < b.position ? -1 : a.position > b.position ? 1 : a.id.localeCompare(b.id)
		})
		return ordered.filter((property) => !hiddenPropertyIds.has(property.id))
	}, [hiddenPropertyIds, properties, viewConfig])
	const [addViewOpen, setAddViewOpen] = useState(false)
	const [newViewType, setNewViewType] = useState<(typeof VIEW_TYPES)[number]>('table')
	const [newViewName, setNewViewName] = useState('')
	const [addPropertyOpen, setAddPropertyOpen] = useState(false)
	const [propertyName, setPropertyName] = useState('')
	const [propertyType, setPropertyType] = useState<(typeof PROPERTY_TYPES)[number]>('text')
	const [propertyConfig, setPropertyConfig] = useState<Record<string, unknown>>({})
	const [viewConfigOpen, setViewConfigOpen] = useState(false)
	const [importOpen, setImportOpen] = useState(false)
	const [importFormat, setImportFormat] = useState<'csv' | 'json'>('csv')
	const [importData, setImportData] = useState('')
	const [busy, setBusy] = useState(false)
	const databaseTitle = database?.title
	const [titleDraft, setTitleDraft] = useState(databaseTitle ?? '')
	useEffect(() => {
		if (databaseTitle !== undefined) setTitleDraft(databaseTitle)
	}, [databaseTitle])

	if (!database) {
		if (scope.state === 'error') {
			return (
				<div
					role="alert"
					className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-destructive text-sm"
				>
					{t('databases.error.load')}
				</div>
			)
		}
		return scope.ready ? (
			<div className="rounded-lg border border-border/70 p-4 text-muted-foreground text-sm">
				{t('databases.not-found')}
			</div>
		) : (
			<Skeleton className="h-48 w-full" />
		)
	}
	if (!scope.ready && scope.state !== 'error' && rows.length === 0)
		return <Skeleton className="h-56 w-full" />

	const commitCell = (rowId: string, propertyId: string, cell: DatabaseCellValue, title?: string) => {
		if (readOnly) return
		void engine
			.updateDocDatabaseRow(databaseId, rowId, {
				cells: { [propertyId]: cell },
				...(title !== undefined ? { title } : {})
			})
			.catch((error: unknown) =>
				pushToast({
					title: t('databases.error.save'),
					description: error instanceof Error ? error.message : undefined,
					tone: 'danger'
				})
			)
	}

	const openRow = async (rowId: string) => {
		try {
			const row = rows.find((item) => item.id === rowId)
			let pageId = row?.pageId ?? null
			if (!pageId) {
				if (readOnly) return
				const allocated = await api.ensureDocDatabaseRowPage(databaseId, rowId)
				pageId = allocated.pageId
			}
			const detail = await api.getDocDetail(pageId)
			void navigate({ to: '/docs/$slug', params: { slug: detail.page.slug } })
		} catch (error) {
			pushToast({
				title: t('databases.error.open-row'),
				description: error instanceof Error ? error.message : undefined,
				tone: 'danger'
			})
		}
	}

	const archiveRow = (rowId: string) => {
		if (readOnly) return
		void engine.archiveDocDatabaseRow(databaseId, rowId).catch((error: unknown) =>
			pushToast({
				title: t('databases.error.save'),
				description: error instanceof Error ? error.message : undefined,
				tone: 'danger'
			})
		)
	}

	const commitRename = () => {
		const next = titleDraft.trim()
		if (!next || next === database.title) {
			setTitleDraft(database.title)
			return
		}
		void engine.updateDocDatabase(databaseId, { title: next }).catch((error: unknown) => {
			setTitleDraft(database.title)
			pushToast({
				title: t('databases.error.rename'),
				description: error instanceof Error ? error.message : undefined,
				tone: 'danger'
			})
		})
	}

	const deleteDatabase = () => {
		if (readOnly || !window.confirm(t('databases.delete.confirm'))) return
		void engine
			.deleteDocDatabase(databaseId)
			.then(() => {
				if (!compact) void navigate({ to: '/docs/databases' })
			})
			.catch((error: unknown) =>
				pushToast({
					title: t('databases.error.delete'),
					description: error instanceof Error ? error.message : undefined,
					tone: 'danger'
				})
			)
	}

	const deleteView = (targetViewId: string) => {
		if (readOnly || views.length <= 1) return
		void engine
			.deleteDocDatabaseView(databaseId, targetViewId)
			.then(() => setSelectedViewId(undefined))
			.catch((error: unknown) =>
				pushToast({
					title: t('databases.error.delete-view'),
					description: error instanceof Error ? error.message : undefined,
					tone: 'danger'
				})
			)
	}

	const addRow = () => {
		void engine.createDocDatabaseRow(databaseId, { title: '' }).catch((error: unknown) =>
			pushToast({
				title: t('databases.error.add-row'),
				description: error instanceof Error ? error.message : undefined,
				tone: 'danger'
			})
		)
	}

	const createView = () => {
		void engine
			.createDocDatabaseView(databaseId, {
				name: newViewName || t(`databases.view.${newViewType}`),
				viewType: newViewType,
				config: {}
			})
			.then(() => {
				setAddViewOpen(false)
				setNewViewName('')
			})
			.catch((error: unknown) =>
				pushToast({
					title: t('databases.error.add-view'),
					description: error instanceof Error ? error.message : undefined,
					tone: 'danger'
				})
			)
	}

	const createProperty = () => {
		const config = { ...propertyConfig }
		void engine
			.createDocDatabaseProperty(databaseId, {
				name: propertyName || t('databases.property.untitled'),
				propType: propertyType,
				config
			})
			.then(() => {
				setAddPropertyOpen(false)
				setPropertyName('')
				setPropertyConfig({})
			})
			.catch((error: unknown) =>
				pushToast({
					title: t('databases.error.add-property'),
					description: error instanceof Error ? error.message : undefined,
					tone: 'danger'
				})
			)
	}

	const runImport = () => {
		setBusy(true)
		void api
			.importDocDatabaseRows(databaseId, { format: importFormat, data: importData })
			.then(async (result) => {
				setImportOpen(false)
				setImportData('')
				pushToast({
					title:
						result.skipped > 0
							? t('databases.import.partial', { created: result.created, skipped: result.skipped })
							: t('databases.import.complete', { count: result.created }),
					tone: result.skipped > 0 ? 'warning' : 'success'
				})
				await engine.refreshScope(`db:${databaseId}`).catch(() => engine.syncNow())
			})
			.catch((error: unknown) =>
				pushToast({
					title: t('databases.error.import'),
					description: error instanceof Error ? error.message : undefined,
					tone: 'danger'
				})
			)
			.finally(() => setBusy(false))
	}

	const runExport = (format: 'csv' | 'json') => {
		void api
			.exportDocDatabaseRows(databaseId, format, activeView?.id)
			.then((data) => {
				const blob = new Blob([data], { type: format === 'csv' ? 'text/csv' : 'application/json' })
				const url = URL.createObjectURL(blob)
				const link = document.createElement('a')
				link.href = url
				link.download = `${database.title || 'database'}.${format}`
				link.click()
				setTimeout(() => URL.revokeObjectURL(url), 1000)
			})
			.catch((error: unknown) =>
				pushToast({
					title: t('databases.error.export'),
					description: error instanceof Error ? error.message : undefined,
					tone: 'danger'
				})
			)
	}

	return (
		<DatabaseWorkspaceContextProvider value={databaseContext}>
			{relationTargetDatabaseIds.map((id) => (
				<DatabaseRelationScope key={id} databaseId={id} />
			))}
			<section
				aria-label={database.title}
				className="space-y-3 rounded-xl border border-border/80 bg-background p-3"
			>
				<header className="flex flex-wrap items-center justify-between gap-2">
					<div className="min-w-0">
						<div className="flex items-center gap-2">
							{readOnly ? (
								<h2 className="truncate font-semibold text-lg">
									{database.icon} {database.title}
								</h2>
							) : (
								<>
									<IconPicker
										icon={database.icon}
										labels={{
											label: t('databases.icon.label'),
											remove: t('docs.icon.remove'),
											customPlaceholder: t('docs.icon.custom-placeholder'),
											save: t('common.save')
										}}
										onSelect={(nextIcon) => {
											void engine.updateDocDatabase(database.id, { icon: nextIcon })
										}}
										trigger={
											<button
												type="button"
												aria-label={t('databases.icon.label')}
												className="flex size-8 shrink-0 items-center justify-center rounded-md border border-transparent text-lg hover:border-border hover:bg-accent"
											>
												{database.icon ? (
													<span aria-hidden>{database.icon}</span>
												) : (
													<Smile className="size-4 text-muted-foreground" aria-hidden />
												)}
											</button>
										}
									/>
									<Input
										aria-label={t('databases.rename')}
										value={titleDraft}
										onChange={(event) => setTitleDraft(event.target.value)}
										onBlur={commitRename}
										onKeyDown={(event) => {
											if (event.key === 'Enter') event.currentTarget.blur()
											if (event.key === 'Escape') {
												setTitleDraft(database.title)
												event.currentTarget.blur()
											}
										}}
										className="h-8 max-w-xs border-transparent bg-transparent px-1 font-semibold text-lg shadow-none hover:border-border focus-visible:border-border"
									/>
								</>
							)}
							<Badge tone="secondary">{rows.length}</Badge>
						</div>
						{!compact ? <p className="text-muted-foreground text-xs">{t('databases.subtitle')}</p> : null}
					</div>
					<div className="flex flex-wrap items-center gap-1.5">
						{!readOnly ? (
							<Button
								type="button"
								size="sm"
								tone="outline"
								onClick={() => {
									const next = !database.isTemplate
									void engine
										.updateDocDatabase(database.id, { isTemplate: next })
										.then(() =>
											pushToast({
												tone: 'success',
												title: next ? t('databases.template.saved') : database.title
											})
										)
										.catch((err: unknown) =>
											pushToast({
												tone: 'danger',
												title: err instanceof Error ? err.message : 'Failed to update template'
											})
										)
								}}
							>
								<BookmarkPlus className="size-3.5" aria-hidden />
								{database.isTemplate ? t('databases.template.saved') : t('databases.template.save')}
							</Button>
						) : null}
						{!readOnly ? (
							<Dialog open={importOpen} onOpenChange={setImportOpen}>
								<DialogTrigger asChild>
									<Button type="button" size="sm" tone="outline">
										<Import className="size-3.5" aria-hidden />
										{t('databases.import.action')}
									</Button>
								</DialogTrigger>
								<DialogContent>
									<DialogHeader>
										<DialogTitle>{t('databases.import.title')}</DialogTitle>
										<DialogDescription>{t('databases.import.description')}</DialogDescription>
									</DialogHeader>
									<Select
										value={importFormat}
										onValueChange={(value) => setImportFormat(value === 'json' ? 'json' : 'csv')}
									>
										<SelectTrigger aria-label={t('databases.import.format')}>
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="csv">CSV</SelectItem>
											<SelectItem value="json">JSON</SelectItem>
										</SelectContent>
									</Select>
									<Textarea
										aria-label={t('databases.import.data')}
										value={importData}
										onChange={(event) => setImportData(event.target.value)}
										rows={9}
										className="font-mono text-xs"
									/>
									<DialogFooter>
										<Button type="button" disabled={busy || !importData.trim()} onClick={runImport}>
											{t('databases.import.run')}
										</Button>
									</DialogFooter>
								</DialogContent>
							</Dialog>
						) : null}
						<Button type="button" size="sm" tone="outline" onClick={() => runExport('csv')}>
							{t('databases.export.csv')}
						</Button>
						<Button type="button" size="sm" tone="outline" onClick={() => runExport('json')}>
							{t('databases.export.json')}
						</Button>
						{!readOnly ? (
							<Button
								type="button"
								size="sm"
								tone="ghost"
								aria-label={t('databases.delete')}
								onClick={deleteDatabase}
							>
								<Trash2 className="size-3.5" aria-hidden />
							</Button>
						) : null}
						{!readOnly ? (
							<Button type="button" size="sm" onClick={addRow}>
								<Plus className="size-3.5" aria-hidden />
								{t('databases.row.add')}
							</Button>
						) : null}
					</div>
				</header>

				<div className="flex flex-wrap items-center gap-1.5">
					{views.map((view) => (
						<Button
							key={view.id}
							type="button"
							size="sm"
							tone={view.id === activeView?.id ? 'secondary' : 'ghost'}
							className="h-7 gap-1 text-xs"
							onClick={() => setSelectedViewId(view.id)}
						>
							{VIEW_ICONS[view.viewType]}
							{view.name}
						</Button>
					))}
					{!readOnly ? (
						<Dialog open={addViewOpen} onOpenChange={setAddViewOpen}>
							<DialogTrigger asChild>
								<Button type="button" size="sm" tone="ghost" className="h-7 text-xs">
									<Plus className="size-3" aria-hidden />
									{t('databases.view.add')}
								</Button>
							</DialogTrigger>
							<DialogContent>
								<DialogHeader>
									<DialogTitle>{t('databases.view.add-title')}</DialogTitle>
								</DialogHeader>
								<Input
									aria-label={t('databases.view.name')}
									value={newViewName}
									onChange={(event) => setNewViewName(event.target.value)}
								/>
								<Select
									value={newViewType}
									onValueChange={(value) => setNewViewType(value as (typeof VIEW_TYPES)[number])}
								>
									<SelectTrigger aria-label={t('databases.view.type')}>
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										{VIEW_TYPES.map((type) => (
											<SelectItem key={type} value={type}>
												{t(`databases.view.${type}`)}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
								<DialogFooter>
									<Button type="button" onClick={createView}>
										{t('databases.view.create')}
									</Button>
								</DialogFooter>
							</DialogContent>
						</Dialog>
					) : null}
					{!readOnly ? (
						<Dialog open={addPropertyOpen} onOpenChange={setAddPropertyOpen}>
							<DialogTrigger asChild>
								<Button type="button" size="sm" tone="ghost" className="h-7 text-xs">
									<Plus className="size-3" aria-hidden />
									{t('databases.property.add')}
								</Button>
							</DialogTrigger>
							<DialogContent className="max-w-2xl">
								<DialogHeader>
									<DialogTitle>{t('databases.property.add-title')}</DialogTitle>
								</DialogHeader>
								<Input
									aria-label={t('databases.property.name')}
									value={propertyName}
									onChange={(event) => setPropertyName(event.target.value)}
								/>
								<Select
									value={propertyType}
									onValueChange={(value) => {
										const nextType = value as (typeof PROPERTY_TYPES)[number]
										setPropertyType(nextType)
										setPropertyConfig(defaultPropertyConfig(nextType))
									}}
								>
									<SelectTrigger aria-label={t('databases.property.type')}>
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										{PROPERTY_TYPES.map((type) => (
											<SelectItem key={type} value={type}>
												{t(`databases.property-type.${type}`)}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
								<PropertyConfigForm
									propType={propertyType}
									propertyName={propertyName}
									config={propertyConfig}
									properties={properties}
									allProperties={allProperties}
									sampleRow={rows[0]}
									databases={databases}
									onChange={setPropertyConfig}
								/>
								<DialogFooter>
									<Button
										type="button"
										disabled={
											!propertyName.trim() ||
											(propertyType === 'formula' &&
												(typeof propertyConfig['formulaSource'] !== 'string' ||
													!propertyConfig['formulaSource'].trim()))
										}
										onClick={createProperty}
									>
										{t('databases.property.create')}
									</Button>
								</DialogFooter>
							</DialogContent>
						</Dialog>
					) : null}
					{!readOnly && activeView ? (
						<Dialog open={viewConfigOpen} onOpenChange={setViewConfigOpen}>
							<DialogTrigger asChild>
								<Button
									type="button"
									size="sm"
									tone="ghost"
									className="h-7 text-xs"
									aria-label={t('databases.config.view-settings')}
								>
									<Settings2 className="size-3" aria-hidden />
								</Button>
							</DialogTrigger>
							<DialogContent className="max-w-2xl">
								<DialogHeader>
									<DialogTitle>{t('databases.config.view-settings')}</DialogTitle>
								</DialogHeader>
								<ViewConfigForm
									key={activeView.id}
									view={activeView}
									properties={properties}
									onSave={async (config) => {
										await engine.updateDocDatabaseView(databaseId, activeView.id, { config })
										setViewConfigOpen(false)
									}}
								/>
								{views.length > 1 ? (
									<div className="border-border/70 border-t pt-3">
										<Button
											type="button"
											size="sm"
											tone="outline"
											onClick={() => {
												setViewConfigOpen(false)
												deleteView(activeView.id)
											}}
										>
											{t('databases.view.delete')}
										</Button>
									</div>
								) : null}
							</DialogContent>
						</Dialog>
					) : null}
				</div>

				<DatabaseViewRenderer
					databaseId={databaseId}
					viewType={activeView?.viewType ?? 'table'}
					rows={visibleRows}
					properties={visibleProperties}
					readOnly={readOnly}
					compact={compact}
					config={viewConfig}
					onConfigChange={
						!readOnly && activeView
							? (patch) => {
									void engine.updateDocDatabaseView(databaseId, activeView.id, {
										config: { ...viewConfig, ...patch }
									})
								}
							: undefined
					}
					propertyActions={
						readOnly
							? undefined
							: (property) => (
									<PropertyEditorDialog
										property={property}
										properties={properties}
										allProperties={allProperties}
										sampleRow={rows[0]}
										databases={databases}
										onSave={async (patch) => {
											await engine.updateDocDatabaseProperty(databaseId, property.id, patch)
										}}
										onDelete={
											property.propType !== 'title'
												? async () => {
														await engine.deleteDocDatabaseProperty(databaseId, property.id)
													}
												: undefined
										}
									/>
								)
					}
					onCellCommit={commitCell}
					onOpenRow={(row) => void openRow(row.id)}
					onArchiveRow={readOnly ? undefined : (row) => archiveRow(row.id)}
				/>
			</section>
		</DatabaseWorkspaceContextProvider>
	)
}

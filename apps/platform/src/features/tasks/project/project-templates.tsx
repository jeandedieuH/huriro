import type {
	CreateTaskRecurrenceBody,
	ProjectDto,
	ProjectPropertyDto,
	ProjectPropertyType,
	ProjectTaskTypeDto,
	ProjectTemplateDto,
	TaskRecurrenceDto
} from '@huriro/contracts'
import { PROJECT_PROPERTY_TYPES } from '@huriro/domain'
import { t } from '@huriro/i18n'
import { useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import { Plus, Smile, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { ColorPicker, ColorSwatch } from '@/components/ui/color-picker'
import { DatePicker } from '@/components/ui/date-picker'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle
} from '@/components/ui/dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { IconPicker } from '@/components/ui/icon-picker'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useWorkspace } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'
import { ColorTokenBadge, colorPickerLabels, useProjectAccessContext } from './project-shared'

type TemplateTab = 'types' | 'templates' | 'recurrences'

const PROPERTY_TYPE_KEYS: Record<ProjectPropertyType, string> = {
	text: 'projects.types.property-type.text',
	number: 'projects.types.property-type.number',
	date: 'projects.types.property-type.date',
	checkbox: 'projects.types.property-type.checkbox',
	single_select: 'projects.types.property-type.single-select',
	multi_select: 'projects.types.property-type.multi-select',
	person: 'projects.types.property-type.person',
	url: 'projects.types.property-type.url',
	currency: 'projects.types.property-type.currency'
}

const RECURRENCE_FREQUENCIES = ['daily', 'weekly', 'monthly'] as const

function todayIsoDate(): string {
	const now = new Date()
	return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

export function ProjectTemplatesPage({ project }: { readonly project: ProjectDto }) {
	const { api } = useWorkspace()
	const engine = useSyncEngine()
	const access = useProjectAccessContext()
	const pushToast = useUiStore((s) => s.pushToast)
	const canManage = access ? access.canManage : true
	const canWrite = access ? access.canWrite : true

	const projectTaskTypes = useCollectionItems(engine.collections.projectTaskTypes)
	const projectProperties = useCollectionItems(engine.collections.projectProperties)
	const allTaskTemplates = useCollectionItems(engine.collections.taskTemplates)
	const allRecurrences = useCollectionItems(engine.collections.taskRecurrences)
	const allTasks = useCollectionItems(engine.collections.tasks)

	const types = useMemo(
		() =>
			projectTaskTypes
				.filter((row) => row.projectId === project.id)
				.sort((a, b) => a.position.localeCompare(b.position)),
		[projectTaskTypes, project.id]
	)
	const properties = useMemo(
		() =>
			projectProperties
				.filter((row) => row.projectId === project.id)
				.sort((a, b) => a.position.localeCompare(b.position)),
		[projectProperties, project.id]
	)
	const taskTemplates = useMemo(
		() =>
			allTaskTemplates
				.filter((row) => row.projectId === project.id)
				.sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
		[allTaskTemplates, project.id]
	)
	const recurrences = useMemo(
		() =>
			allRecurrences
				.filter((row) => row.projectId === project.id)
				.sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
		[allRecurrences, project.id]
	)
	const tasks = useMemo(
		() =>
			allTasks
				.filter((row) => row.projectId === project.id && row.deletedAt === null)
				.sort((a, b) => b.identifier.localeCompare(a.identifier)),
		[allTasks, project.id]
	)

	const [tab, setTab] = useState<TemplateTab>('types')
	const [projectTemplates, setProjectTemplates] = useState<ProjectTemplateDto[]>([])
	const [templatesError, setTemplatesError] = useState(false)
	const [projectTemplatePreview, setProjectTemplatePreview] = useState<{
		readonly template: ProjectTemplateDto
		readonly data: Awaited<ReturnType<typeof api.previewProjectTemplate>>
	} | null>(null)
	const [instantiateTemplate, setInstantiateTemplate] = useState<ProjectTemplateDto | null>(null)
	const [instanceKey, setInstanceKey] = useState('NEW')
	const [instanceName, setInstanceName] = useState('')
	const [busy, setBusy] = useState(false)

	const loadProjectTemplates = useCallback(() => {
		void api
			.listProjectTemplates()
			.then((rows) => {
				setProjectTemplates(rows)
				setTemplatesError(false)
			})
			.catch(() => setTemplatesError(true))
	}, [api])

	useEffect(() => {
		loadProjectTemplates()
	}, [loadProjectTemplates])

	async function refreshCollections() {
		await engine.syncNow().catch(() => {})
	}

	return (
		<div className="space-y-5 p-6">
			<header>
				<h2 className="text-lg font-semibold">{t('projects.templates.title')}</h2>
				<p className="text-xs text-muted-foreground">{t('projects.templates.subtitle')}</p>
			</header>

			<div className="flex flex-wrap gap-1" role="tablist" aria-label={t('projects.templates.title')}>
				{(['types', 'templates', 'recurrences'] as const).map((item) => (
					<button
						key={item}
						type="button"
						role="tab"
						aria-selected={tab === item}
						onClick={() => setTab(item)}
						className={`rounded-md px-3 py-1.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring ${
							tab === item ? 'bg-accent font-medium text-foreground' : 'text-muted-foreground'
						}`}
					>
						{t(`projects.templates.tab.${item}` as never)}
					</button>
				))}
			</div>

			{tab === 'types' ? (
				<TypesTab
					project={project}
					types={types}
					properties={properties}
					canManage={canManage}
					api={api}
					engine={engine}
					pushToast={pushToast}
				/>
			) : tab === 'templates' ? (
				<div className="space-y-6">
					<section className="space-y-3">
						<div className="flex flex-wrap items-center justify-between gap-2">
							<div>
								<h3 className="text-sm font-semibold">{t('projects.templates.project-title')}</h3>
								<p className="text-xs text-muted-foreground">{t('projects.templates.project-hint')}</p>
							</div>
							{canManage ? (
								<CreateProjectTemplateButton
									project={project}
									api={api}
									onCreated={(template) => {
										setProjectTemplates((prev) => [template, ...prev])
										pushToast({ tone: 'success', title: t('projects.templates.project-created') })
									}}
								/>
							) : null}
						</div>
						{templatesError ? (
							<EmptyState
								title={t('projects.templates.load-failed')}
								action={
									<Button type="button" size="sm" tone="outline" onClick={loadProjectTemplates}>
										{t('error.retry')}
									</Button>
								}
							/>
						) : projectTemplates.length === 0 ? (
							<EmptyState
								title={t('projects.templates.project-empty-title')}
								hint={t('projects.templates.project-empty-hint')}
							/>
						) : (
							<ul className="space-y-2">
								{projectTemplates.map((template) => (
									<li
										key={template.id}
										className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3"
									>
										<div className="min-w-0">
											<p className="text-sm font-medium">{template.name}</p>
											{template.description ? (
												<p className="text-xs text-muted-foreground">{template.description}</p>
											) : null}
										</div>
										<div className="flex flex-wrap gap-1.5">
											<Button
												type="button"
												size="sm"
												tone="outline"
												onClick={() => {
													setBusy(true)
													void api
														.previewProjectTemplate(template.id, { key: 'NEW', name: template.name })
														.then((data) => setProjectTemplatePreview({ template, data }))
														.catch((err) =>
															pushToast({
																tone: 'danger',
																title: err instanceof Error ? err.message : t('error.title')
															})
														)
														.finally(() => setBusy(false))
												}}
											>
												{t('projects.templates.preview')}
											</Button>
											{canManage ? (
												<>
													<Button
														type="button"
														size="sm"
														onClick={() => {
															setInstantiateTemplate(template)
															setInstanceKey('NEW')
															setInstanceName(`${template.name} copy`)
														}}
													>
														{t('projects.templates.instantiate')}
													</Button>
													<Button
														type="button"
														size="sm"
														tone="ghost"
														aria-label={t('projects.templates.delete', { name: template.name })}
														onClick={() => {
															void api
																.deleteProjectTemplate(template.id)
																.then(() => {
																	setProjectTemplates((prev) => prev.filter((p) => p.id !== template.id))
																})
																.catch((err) =>
																	pushToast({
																		tone: 'danger',
																		title: err instanceof Error ? err.message : t('error.title')
																	})
																)
														}}
													>
														<Trash2 className="size-3.5" aria-hidden />
													</Button>
												</>
											) : null}
										</div>
									</li>
								))}
							</ul>
						)}
					</section>

					<section className="space-y-3">
						<div className="flex flex-wrap items-center justify-between gap-2">
							<div>
								<h3 className="text-sm font-semibold">{t('projects.templates.task-title')}</h3>
								<p className="text-xs text-muted-foreground">{t('projects.templates.task-hint')}</p>
							</div>
							{canWrite ? (
								<CreateTaskTemplateButton
									project={project}
									tasks={tasks}
									api={api}
									engine={engine}
									pushToast={pushToast}
								/>
							) : null}
						</div>
						{taskTemplates.filter((template) => template.archivedAt === null).length === 0 ? (
							<EmptyState
								title={t('projects.templates.task-empty-title')}
								hint={t('projects.templates.task-empty-hint')}
							/>
						) : (
							<ul className="space-y-2">
								{taskTemplates
									.filter((template) => template.archivedAt === null)
									.map((template) => (
										<li
											key={template.id}
											className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3"
										>
											<div className="min-w-0">
												<p className="text-sm font-medium">{template.name}</p>
												{template.description ? (
													<p className="text-xs text-muted-foreground">{template.description}</p>
												) : null}
											</div>
											<div className="flex flex-wrap gap-1.5">
												<Button
													type="button"
													size="sm"
													tone="outline"
													onClick={() => {
														void api
															.previewTaskTemplate(template.id, {})
															.then((preview) => {
																const root = preview.tasks[0]
																pushToast({
																	tone: 'success',
																	title: t('projects.templates.task-preview-toast', {
																		title: root?.title ?? template.name,
																		subtasks: root?.subtasks.length ?? 0
																	})
																})
															})
															.catch((err) =>
																pushToast({
																	tone: 'danger',
																	title: err instanceof Error ? err.message : t('error.title')
																})
															)
													}}
												>
													{t('projects.templates.preview')}
												</Button>
												{canWrite ? (
													<Button
														type="button"
														size="sm"
														loading={busy}
														onClick={() => {
															setBusy(true)
															void api
																.instantiateTaskTemplate(template.id, {})
																.then(async (result) => {
																	engine.collections.tasksManaged.upsertMany(result.tasks)
																	await refreshCollections()
																	pushToast({
																		tone: 'success',
																		title: t('projects.templates.task-instantiated', {
																			count: result.tasks.length
																		})
																	})
																})
																.catch((err) =>
																	pushToast({
																		tone: 'danger',
																		title: err instanceof Error ? err.message : t('error.title')
																	})
																)
																.finally(() => setBusy(false))
														}}
													>
														{t('projects.templates.instantiate')}
													</Button>
												) : null}
												{canWrite ? (
													<Button
														type="button"
														size="sm"
														tone="ghost"
														onClick={() => {
															void api
																.updateTaskTemplate(template.id, {
																	archived: true,
																	version: template.version
																})
																.then(async (updated) => {
																	engine.collections.taskTemplatesManaged.upsertMany([updated])
																	await refreshCollections()
																})
																.catch((err) =>
																	pushToast({
																		tone: 'danger',
																		title: err instanceof Error ? err.message : t('error.title')
																	})
																)
														}}
													>
														{t('projects.templates.archive')}
													</Button>
												) : null}
											</div>
										</li>
									))}
							</ul>
						)}
					</section>
				</div>
			) : (
				<RecurrencesTab
					project={project}
					recurrences={recurrences}
					api={api}
					engine={engine}
					canWrite={canWrite}
					pushToast={pushToast}
				/>
			)}

			<Dialog
				open={projectTemplatePreview !== null}
				onOpenChange={(open) => {
					if (!open) setProjectTemplatePreview(null)
				}}
			>
				<DialogContent className="max-w-lg">
					<DialogHeader>
						<DialogTitle>{t('projects.templates.preview-title')}</DialogTitle>
						<DialogDescription>{projectTemplatePreview?.template.name}</DialogDescription>
					</DialogHeader>
					{projectTemplatePreview ? (
						<div className="space-y-2 text-xs">
							<div className="flex flex-wrap gap-2">
								<Badge tone="outline">
									{t('projects.templates.preview-states', {
										count: projectTemplatePreview.data.states.length
									})}
								</Badge>
								<Badge tone="outline">
									{t('projects.templates.preview-views', {
										count: projectTemplatePreview.data.views.length
									})}
								</Badge>
								<Badge tone="outline">
									{t('projects.templates.preview-modules', {
										count: projectTemplatePreview.data.modules.length
									})}
								</Badge>
								<Badge tone="outline">
									{t('projects.templates.preview-labels', {
										count: projectTemplatePreview.data.labels.length
									})}
								</Badge>
							</div>
							<ul className="list-inside list-disc text-muted-foreground">
								{projectTemplatePreview.data.excluded.map((item) => (
									<li key={item}>{item}</li>
								))}
							</ul>
						</div>
					) : null}
					<DialogFooter>
						<Button type="button" tone="outline" onClick={() => setProjectTemplatePreview(null)}>
							{t('common.close')}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			<Dialog
				open={instantiateTemplate !== null}
				onOpenChange={(open) => {
					if (!open) setInstantiateTemplate(null)
				}}
			>
				<DialogContent className="max-w-md">
					<DialogHeader>
						<DialogTitle>{t('projects.templates.instantiate-title')}</DialogTitle>
						<DialogDescription>{instantiateTemplate?.name}</DialogDescription>
					</DialogHeader>
					<div className="space-y-3">
						<div className="space-y-1">
							<label htmlFor="template-instance-key" className="text-xs font-medium">
								{t('projects.templates.instance-key')}
							</label>
							<Input
								id="template-instance-key"
								value={instanceKey}
								onChange={(ev) =>
									setInstanceKey(
										ev.target.value
											.toUpperCase()
											.replace(/[^A-Z0-9]/g, '')
											.slice(0, 10)
									)
								}
							/>
						</div>
						<div className="space-y-1">
							<label htmlFor="template-instance-name" className="text-xs font-medium">
								{t('projects.templates.instance-name')}
							</label>
							<Input
								id="template-instance-name"
								value={instanceName}
								onChange={(ev) => setInstanceName(ev.target.value)}
							/>
						</div>
					</div>
					<DialogFooter>
						<Button type="button" tone="outline" onClick={() => setInstantiateTemplate(null)}>
							{t('common.cancel')}
						</Button>
						<Button
							type="button"
							loading={busy}
							disabled={
								!instantiateTemplate || !/^[A-Z][A-Z0-9]{1,9}$/.test(instanceKey) || !instanceName.trim()
							}
							onClick={() => {
								if (!instantiateTemplate) return
								setBusy(true)
								void api
									.instantiateProjectTemplate(instantiateTemplate.id, {
										key: instanceKey,
										name: instanceName.trim()
									})
									.then(async (result) => {
										engine.collections.projectsManaged.upsertMany([result.project])
										if (result.projectStatuses.length > 0) {
											engine.collections.statusesManaged.upsertMany(result.projectStatuses)
										}
										if (result.modules.length > 0) {
											engine.collections.projectModulesManaged.upsertMany(result.modules)
										}
										if (result.views.length > 0) {
											engine.collections.viewsManaged.upsertMany(result.views)
										}
										await refreshCollections()
										setInstantiateTemplate(null)
										pushToast({
											tone: 'success',
											title: t('projects.templates.instantiated', { name: result.project.name })
										})
									})
									.catch((err) =>
										pushToast({
											tone: 'danger',
											title: err instanceof Error ? err.message : t('error.title')
										})
									)
									.finally(() => setBusy(false))
							}}
						>
							{t('projects.templates.instantiate')}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</div>
	)
}

function TypesTab({
	project,
	types,
	properties,
	canManage,
	api,
	engine,
	pushToast
}: {
	readonly project: ProjectDto
	readonly types: readonly ProjectTaskTypeDto[]
	readonly properties: readonly ProjectPropertyDto[]
	readonly canManage: boolean
	readonly api: ReturnType<typeof useWorkspace>['api']
	readonly engine: ReturnType<typeof useSyncEngine>
	readonly pushToast: ReturnType<typeof useUiStore.getState>['pushToast']
}) {
	const [propertyOpen, setPropertyOpen] = useState(false)
	const [typeOpen, setTypeOpen] = useState(false)
	const [editingType, setEditingType] = useState<ProjectTaskTypeDto | null>(null)
	const [propName, setPropName] = useState('')
	const [propType, setPropType] = useState<ProjectPropertyType>('text')
	const [propOptions, setPropOptions] = useState('')
	const [propRequired, setPropRequired] = useState(false)
	const [typeName, setTypeName] = useState('')
	const [typeIcon, setTypeIcon] = useState<string | null>(null)
	const [typeColor, setTypeColor] = useState('neutral')
	const [typeProps, setTypeProps] = useState<string[]>([])
	const [busy, setBusy] = useState(false)

	const propertyById = useMemo(() => new Map(properties.map((p) => [p.id, p])), [properties])

	function openCreateType() {
		setEditingType(null)
		setTypeName('')
		setTypeIcon(null)
		setTypeColor('neutral')
		setTypeProps([])
		setTypeOpen(true)
	}

	function openEditType(type: ProjectTaskTypeDto) {
		setEditingType(type)
		setTypeName(type.name)
		setTypeIcon(type.icon)
		setTypeColor(type.color || 'neutral')
		setTypeProps([...type.propertyIds])
		setTypeOpen(true)
	}

	async function createProperty() {
		if (!propName.trim() || busy) return
		setBusy(true)
		try {
			const options =
				propType === 'single_select' || propType === 'multi_select'
					? propOptions
							.split(',')
							.map((part) => part.trim())
							.filter(Boolean)
							.map((name, index) => ({ id: `opt-${index + 1}`, name }))
					: undefined
			const created = await api.createProjectProperty(project.id, {
				name: propName.trim(),
				type: propType,
				...(options ? { options } : {}),
				...(propRequired ? { required: true } : {})
			})
			engine.collections.projectPropertiesManaged.upsertMany([created])
			await engine.syncNow().catch(() => {})
			setPropertyOpen(false)
			setPropName('')
			setPropOptions('')
			setPropRequired(false)
			pushToast({ tone: 'success', title: t('projects.types.property-created') })
		} catch (err) {
			pushToast({ tone: 'danger', title: err instanceof Error ? err.message : t('error.title') })
		} finally {
			setBusy(false)
		}
	}

	async function saveType() {
		if (!typeName.trim() || busy) return
		setBusy(true)
		try {
			if (editingType) {
				const updated = await api.updateProjectTaskType(project.id, editingType.id, {
					name: typeName.trim(),
					icon: typeIcon,
					color: typeColor || 'neutral',
					// Preserve per-type required flags so updating color/name does not wipe them.
					properties: typeProps.map((propertyId) => ({
						propertyId,
						...(editingType.requiredPropertyIds.includes(propertyId) ? { required: true } : {})
					})),
					version: editingType.version
				})
				engine.collections.projectTaskTypesManaged.upsertMany([updated])
				await engine.syncNow().catch(() => {})
				setTypeOpen(false)
				setEditingType(null)
				setTypeName('')
				setTypeIcon(null)
				setTypeColor('neutral')
				setTypeProps([])
				pushToast({ tone: 'success', title: t('projects.types.type-updated') })
			} else {
				const created = await api.createProjectTaskType(project.id, {
					name: typeName.trim(),
					icon: typeIcon,
					color: typeColor || 'neutral',
					properties: typeProps.map((propertyId) => ({ propertyId }))
				})
				engine.collections.projectTaskTypesManaged.upsertMany([created])
				await engine.syncNow().catch(() => {})
				setTypeOpen(false)
				setEditingType(null)
				setTypeName('')
				setTypeIcon(null)
				setTypeColor('neutral')
				setTypeProps([])
				pushToast({ tone: 'success', title: t('projects.types.type-created') })
			}
		} catch (err) {
			pushToast({ tone: 'danger', title: err instanceof Error ? err.message : t('error.title') })
		} finally {
			setBusy(false)
		}
	}

	return (
		<div className="space-y-6">
			<section className="space-y-3">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<div>
						<h3 className="text-sm font-semibold">{t('projects.types.properties-title')}</h3>
						<p className="text-xs text-muted-foreground">{t('projects.types.properties-hint')}</p>
					</div>
					{canManage ? (
						<Button type="button" size="sm" className="gap-1.5" onClick={() => setPropertyOpen(true)}>
							<Plus className="size-3.5" aria-hidden />
							{t('projects.types.new-property')}
						</Button>
					) : null}
				</div>
				{properties.length === 0 ? (
					<EmptyState
						title={t('projects.types.properties-empty-title')}
						hint={t('projects.types.properties-empty-hint')}
					/>
				) : (
					<ul className="space-y-2">
						{properties.map((property) => (
							<li
								key={property.id}
								className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3"
							>
								<div className="min-w-0">
									<p className="text-sm font-medium">
										{property.name}
										{property.required ? (
											<Badge tone="warning" className="ml-2">
												{t('projects.types.required')}
											</Badge>
										) : null}
									</p>
									<p className="text-xs text-muted-foreground">
										{t(PROPERTY_TYPE_KEYS[property.type] as never)}
										{property.options.length > 0
											? ` · ${property.options.map((o) => o.name).join(', ')}`
											: ''}
									</p>
								</div>
								{canManage && property.archivedAt === null ? (
									<Button
										type="button"
										size="sm"
										tone="ghost"
										onClick={() => {
											void api
												.updateProjectProperty(project.id, property.id, {
													archived: true,
													version: property.version
												})
												.then(async (updated) => {
													engine.collections.projectPropertiesManaged.upsertMany([updated])
													await engine.syncNow().catch(() => {})
												})
												.catch((err) =>
													pushToast({
														tone: 'danger',
														title: err instanceof Error ? err.message : t('error.title')
													})
												)
										}}
									>
										{t('projects.types.archive')}
									</Button>
								) : null}
							</li>
						))}
					</ul>
				)}
			</section>

			<section className="space-y-3">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<div>
						<h3 className="text-sm font-semibold">{t('projects.types.types-title')}</h3>
						<p className="text-xs text-muted-foreground">{t('projects.types.types-hint')}</p>
					</div>
					{canManage ? (
						<Button type="button" size="sm" className="gap-1.5" onClick={openCreateType}>
							<Plus className="size-3.5" aria-hidden />
							{t('projects.types.new-type')}
						</Button>
					) : null}
				</div>
				<ul className="space-y-2">
					{types
						.filter((row) => row.archivedAt === null)
						.map((type) => (
							<li
								key={type.id}
								className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3"
							>
								<div className="min-w-0">
									<p className="flex items-center gap-2 text-sm font-medium">
										<ColorSwatch value={type.color} className="size-2.5" />
										<span>{type.name}</span>
										{type.isDefault ? <Badge tone="info">{t('projects.types.default')}</Badge> : null}
									</p>
									<p className="text-xs text-muted-foreground">
										{type.propertyIds.length === 0
											? t('projects.types.no-properties')
											: type.propertyIds
													.map((id) => propertyById.get(id)?.name)
													.filter(Boolean)
													.join(', ')}
									</p>
								</div>
								<div className="flex flex-wrap items-center gap-1.5">
									<ColorTokenBadge color={type.color} />
									{canManage ? (
										<>
											<Button type="button" size="sm" tone="ghost" onClick={() => openEditType(type)}>
												{t('projects.types.edit')}
											</Button>
											{!type.isDefault ? (
												<Button
													type="button"
													size="sm"
													tone="outline"
													onClick={() => {
														void api
															.updateProjectTaskType(project.id, type.id, {
																isDefault: true,
																version: type.version
															})
															.then(async (updated) => {
																const siblings = engine.collections.projectTaskTypes.toArray
																	.filter((row) => row.projectId === project.id && row.id !== updated.id)
																	.map((row) => ({ ...row, isDefault: false }))
																engine.collections.projectTaskTypesManaged.upsertMany([...siblings, updated])
																await engine.syncNow().catch(() => {})
															})
															.catch((err) =>
																pushToast({
																	tone: 'danger',
																	title: err instanceof Error ? err.message : t('error.title')
																})
															)
													}}
												>
													{t('projects.types.make-default')}
												</Button>
											) : null}
											<Button
												type="button"
												size="sm"
												tone="ghost"
												onClick={() => {
													void api
														.updateProjectTaskType(project.id, type.id, {
															archived: true,
															version: type.version
														})
														.then(async (updated) => {
															engine.collections.projectTaskTypesManaged.upsertMany([updated])
															await engine.syncNow().catch(() => {})
														})
														.catch((err) =>
															pushToast({
																tone: 'danger',
																title: err instanceof Error ? err.message : t('error.title')
															})
														)
												}}
											>
												{t('projects.types.archive')}
											</Button>
										</>
									) : null}
								</div>
							</li>
						))}
				</ul>
			</section>

			<Dialog open={propertyOpen} onOpenChange={setPropertyOpen}>
				<DialogContent className="max-w-md">
					<DialogHeader>
						<DialogTitle>{t('projects.types.new-property')}</DialogTitle>
						<DialogDescription>{t('projects.types.new-property-hint')}</DialogDescription>
					</DialogHeader>
					<div className="space-y-3">
						<div className="space-y-1">
							<label htmlFor="new-property-name" className="text-xs font-medium">
								{t('projects.types.property-name')}
							</label>
							<Input
								id="new-property-name"
								value={propName}
								onChange={(ev) => setPropName(ev.target.value)}
							/>
						</div>
						<div className="space-y-1">
							<span className="text-xs font-medium">{t('projects.types.property-type-label')}</span>
							<Select value={propType} onValueChange={(value) => setPropType(value as ProjectPropertyType)}>
								<SelectTrigger aria-label={t('projects.types.property-type-label')}>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{PROJECT_PROPERTY_TYPES.map((type) => (
										<SelectItem key={type} value={type}>
											{t(PROPERTY_TYPE_KEYS[type] as never)}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
						{propType === 'single_select' || propType === 'multi_select' ? (
							<div className="space-y-1">
								<label htmlFor="new-property-options" className="text-xs font-medium">
									{t('projects.types.property-options')}
								</label>
								<Input
									id="new-property-options"
									value={propOptions}
									onChange={(ev) => setPropOptions(ev.target.value)}
									placeholder={t('projects.types.property-options-placeholder')}
								/>
							</div>
						) : null}
						<span className="flex items-center gap-2 text-xs">
							<Checkbox
								aria-label={t('projects.types.required')}
								checked={propRequired}
								onCheckedChange={(checked) => setPropRequired(checked === true)}
							/>
							<span>{t('projects.types.required')}</span>
						</span>
					</div>
					<DialogFooter>
						<Button type="button" tone="outline" onClick={() => setPropertyOpen(false)}>
							{t('common.cancel')}
						</Button>
						<Button
							type="button"
							loading={busy}
							disabled={!propName.trim()}
							onClick={() => void createProperty()}
						>
							{t('common.save')}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			<Dialog
				open={typeOpen}
				onOpenChange={(open) => {
					setTypeOpen(open)
					if (!open) setEditingType(null)
				}}
			>
				<DialogContent className="max-w-md">
					<DialogHeader>
						<DialogTitle>
							{editingType ? t('projects.types.edit-type') : t('projects.types.new-type')}
						</DialogTitle>
						<DialogDescription>{t('projects.types.new-type-hint')}</DialogDescription>
					</DialogHeader>
					<div className="space-y-3">
						<div className="flex items-end gap-2">
							<div className="space-y-1">
								<span className="text-xs font-medium">{t('projects.types.icon')}</span>
								<IconPicker
									icon={typeIcon}
									labels={{
										label: t('projects.types.icon-placeholder'),
										remove: t('projects.icon-picker.remove'),
										customPlaceholder: t('projects.icon-picker.custom-placeholder'),
										save: t('common.save')
									}}
									onSelect={setTypeIcon}
									trigger={
										<Button
											type="button"
											size="icon"
											tone="outline"
											aria-label={t('projects.types.icon-placeholder')}
											className="size-9 shrink-0"
										>
											{typeIcon ? (
												<span aria-hidden className="text-base leading-none">
													{typeIcon}
												</span>
											) : (
												<Smile className="size-4 text-muted-foreground" aria-hidden />
											)}
										</Button>
									}
								/>
							</div>
							<div className="flex-1 space-y-1">
								<label htmlFor="new-type-name" className="text-xs font-medium">
									{t('projects.types.type-name')}
								</label>
								<Input id="new-type-name" value={typeName} onChange={(ev) => setTypeName(ev.target.value)} />
							</div>
						</div>
						<div className="space-y-1">
							<label htmlFor="type-color" className="text-xs font-medium">
								{t('projects.types.color')}
							</label>
							<ColorPicker
								id="type-color"
								value={typeColor}
								onSelect={setTypeColor}
								labels={colorPickerLabels()}
							/>
						</div>
						<fieldset className="space-y-1">
							<legend className="text-xs font-medium">{t('projects.types.type-properties')}</legend>
							{properties.filter((p) => p.archivedAt === null).length === 0 ? (
								<p className="text-xs text-muted-foreground">{t('projects.types.no-properties')}</p>
							) : (
								<div className="flex flex-wrap gap-3">
									{properties
										.filter((p) => p.archivedAt === null)
										.map((property) => {
											const checked = typeProps.includes(property.id)
											return (
												<span key={property.id} className="flex items-center gap-1.5 text-xs">
													<Checkbox
														aria-label={property.name}
														checked={checked}
														onCheckedChange={() =>
															setTypeProps((prev) =>
																prev.includes(property.id)
																	? prev.filter((id) => id !== property.id)
																	: [...prev, property.id]
															)
														}
													/>
													<span>{property.name}</span>
												</span>
											)
										})}
								</div>
							)}
						</fieldset>
					</div>
					<DialogFooter>
						<Button type="button" tone="outline" onClick={() => setTypeOpen(false)}>
							{t('common.cancel')}
						</Button>
						<Button type="button" loading={busy} disabled={!typeName.trim()} onClick={() => void saveType()}>
							{t('common.save')}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</div>
	)
}

function CreateProjectTemplateButton({
	project,
	api,
	onCreated
}: {
	readonly project: ProjectDto
	readonly api: ReturnType<typeof useWorkspace>['api']
	readonly onCreated: (template: ProjectTemplateDto) => void
}) {
	const [open, setOpen] = useState(false)
	const [name, setName] = useState('')
	const [description, setDescription] = useState('')
	const [include, setInclude] = useState({
		states: true,
		views: true,
		modules: true,
		labels: true
	})
	const [busy, setBusy] = useState(false)
	const pushToast = useUiStore((s) => s.pushToast)

	return (
		<>
			<Button type="button" size="sm" className="gap-1.5" onClick={() => setOpen(true)}>
				<Plus className="size-3.5" aria-hidden />
				{t('projects.templates.new-project-template')}
			</Button>
			<Dialog open={open} onOpenChange={setOpen}>
				<DialogContent className="max-w-md">
					<DialogHeader>
						<DialogTitle>{t('projects.templates.new-project-template')}</DialogTitle>
						<DialogDescription>
							{t('projects.templates.new-project-template-hint', { name: project.name })}
						</DialogDescription>
					</DialogHeader>
					<div className="space-y-3">
						<div className="space-y-1">
							<label htmlFor="project-template-name" className="text-xs font-medium">
								{t('projects.templates.name')}
							</label>
							<Input id="project-template-name" value={name} onChange={(ev) => setName(ev.target.value)} />
						</div>
						<div className="space-y-1">
							<label htmlFor="project-template-description" className="text-xs font-medium">
								{t('projects.templates.description')}
							</label>
							<Textarea
								id="project-template-description"
								value={description}
								onChange={(ev) => setDescription(ev.target.value)}
								rows={2}
							/>
						</div>
						<fieldset className="space-y-1">
							<legend className="text-xs font-medium">{t('projects.templates.include')}</legend>
							<div className="flex flex-wrap gap-3">
								{(
									[
										['states', 'projects.templates.include-states'],
										['views', 'projects.templates.include-views'],
										['modules', 'projects.templates.include-modules'],
										['labels', 'projects.templates.include-labels']
									] as const
								).map(([key, label]) => (
									<span key={key} className="flex items-center gap-1.5 text-xs">
										<Checkbox
											aria-label={t(label)}
											checked={include[key]}
											onCheckedChange={(checked) =>
												setInclude((prev) => ({ ...prev, [key]: checked === true }))
											}
										/>
										<span>{t(label)}</span>
									</span>
								))}
							</div>
						</fieldset>
					</div>
					<DialogFooter>
						<Button type="button" tone="outline" onClick={() => setOpen(false)}>
							{t('common.cancel')}
						</Button>
						<Button
							type="button"
							loading={busy}
							disabled={!name.trim()}
							onClick={() => {
								setBusy(true)
								void api
									.createProjectTemplate({
										name: name.trim(),
										description: description.trim(),
										sourceProjectId: project.id,
										include
									})
									.then((created) => {
										onCreated(created)
										setOpen(false)
										setName('')
										setDescription('')
									})
									.catch((err) =>
										pushToast({
											tone: 'danger',
											title: err instanceof Error ? err.message : t('error.title')
										})
									)
									.finally(() => setBusy(false))
							}}
						>
							{t('common.save')}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</>
	)
}

function CreateTaskTemplateButton({
	project,
	tasks,
	api,
	engine,
	pushToast
}: {
	readonly project: ProjectDto
	readonly tasks: readonly { readonly id: string; readonly identifier: string; readonly title: string }[]
	readonly api: ReturnType<typeof useWorkspace>['api']
	readonly engine: ReturnType<typeof useSyncEngine>
	readonly pushToast: ReturnType<typeof useUiStore.getState>['pushToast']
}) {
	const [open, setOpen] = useState(false)
	const [name, setName] = useState('')
	const [description, setDescription] = useState('')
	const [sourceTaskId, setSourceTaskId] = useState('none')
	const [title, setTitle] = useState('')
	const [busy, setBusy] = useState(false)

	return (
		<>
			<Button type="button" size="sm" className="gap-1.5" onClick={() => setOpen(true)}>
				<Plus className="size-3.5" aria-hidden />
				{t('projects.templates.new-task-template')}
			</Button>
			<Dialog open={open} onOpenChange={setOpen}>
				<DialogContent className="max-w-md">
					<DialogHeader>
						<DialogTitle>{t('projects.templates.new-task-template')}</DialogTitle>
						<DialogDescription>{t('projects.templates.new-task-template-hint')}</DialogDescription>
					</DialogHeader>
					<div className="space-y-3">
						<div className="space-y-1">
							<label htmlFor="task-template-name" className="text-xs font-medium">
								{t('projects.templates.name')}
							</label>
							<Input id="task-template-name" value={name} onChange={(ev) => setName(ev.target.value)} />
						</div>
						<div className="space-y-1">
							<label htmlFor="task-template-description" className="text-xs font-medium">
								{t('projects.templates.description')}
							</label>
							<Textarea
								id="task-template-description"
								value={description}
								onChange={(ev) => setDescription(ev.target.value)}
								rows={2}
							/>
						</div>
						<div className="space-y-1">
							<span className="text-xs font-medium">{t('projects.templates.source-task')}</span>
							<Select value={sourceTaskId} onValueChange={setSourceTaskId}>
								<SelectTrigger aria-label={t('projects.templates.source-task')}>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="none">{t('projects.templates.from-scratch')}</SelectItem>
									{tasks.map((task) => (
										<SelectItem key={task.id} value={task.id}>
											{task.identifier} · {task.title}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
						{sourceTaskId === 'none' ? (
							<div className="space-y-1">
								<label htmlFor="task-template-title" className="text-xs font-medium">
									{t('projects.templates.starter-title')}
								</label>
								<Input id="task-template-title" value={title} onChange={(ev) => setTitle(ev.target.value)} />
							</div>
						) : null}
					</div>
					<DialogFooter>
						<Button type="button" tone="outline" onClick={() => setOpen(false)}>
							{t('common.cancel')}
						</Button>
						<Button
							type="button"
							loading={busy}
							disabled={!name.trim() || (sourceTaskId === 'none' && !title.trim())}
							onClick={() => {
								setBusy(true)
								void api
									.createTaskTemplate(project.id, {
										name: name.trim(),
										description: description.trim(),
										...(sourceTaskId !== 'none' ? { sourceTaskId } : { definition: { title: title.trim() } })
									})
									.then(async (created) => {
										engine.collections.taskTemplatesManaged.upsertMany([created])
										await engine.syncNow().catch(() => {})
										setOpen(false)
										setName('')
										setDescription('')
										setTitle('')
										pushToast({ tone: 'success', title: t('projects.templates.task-created') })
									})
									.catch((err) =>
										pushToast({
											tone: 'danger',
											title: err instanceof Error ? err.message : t('error.title')
										})
									)
									.finally(() => setBusy(false))
							}}
						>
							{t('common.save')}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</>
	)
}

function RecurrencesTab({
	project,
	recurrences,
	api,
	engine,
	canWrite,
	pushToast
}: {
	readonly project: ProjectDto
	readonly recurrences: readonly TaskRecurrenceDto[]
	readonly api: ReturnType<typeof useWorkspace>['api']
	readonly engine: ReturnType<typeof useSyncEngine>
	readonly canWrite: boolean
	readonly pushToast: ReturnType<typeof useUiStore.getState>['pushToast']
}) {
	const [open, setOpen] = useState(false)
	const [name, setName] = useState('')
	const [taskTitle, setTaskTitle] = useState('')
	const [frequency, setFrequency] = useState<(typeof RECURRENCE_FREQUENCIES)[number]>('weekly')
	const [interval, setIntervalValue] = useState('1')
	const [time, setTime] = useState('09:00')
	const [timezone, setTimezone] = useState('UTC')
	const [anchorDate, setAnchorDate] = useState(todayIsoDate())
	const [catchUp, setCatchUp] = useState<'latest' | 'skip'>('latest')
	const [busyId, setBusyId] = useState<string | null>(null)
	const [occurrencesByRecurrence, setOccurrencesByRecurrence] = useState<
		Record<string, readonly { readonly id: string; readonly occurrenceAt: string; readonly status: string }[]>
	>({})

	async function refreshCollections() {
		await engine.syncNow().catch(() => {})
	}

	async function reloadOccurrences(id: string) {
		try {
			const rows = await api.listTaskRecurrenceOccurrences(id)
			setOccurrencesByRecurrence((prev) => ({ ...prev, [id]: rows }))
		} catch (err) {
			pushToast({ tone: 'danger', title: err instanceof Error ? err.message : t('error.title') })
		}
	}

	return (
		<div className="space-y-3">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<div>
					<h3 className="text-sm font-semibold">{t('projects.recurrences.title')}</h3>
					<p className="text-xs text-muted-foreground">{t('projects.recurrences.hint')}</p>
				</div>
				{canWrite ? (
					<Button type="button" size="sm" className="gap-1.5" onClick={() => setOpen(true)}>
						<Plus className="size-3.5" aria-hidden />
						{t('projects.recurrences.new')}
					</Button>
				) : null}
			</div>
			{recurrences.length === 0 ? (
				<EmptyState
					title={t('projects.recurrences.empty-title')}
					hint={t('projects.recurrences.empty-hint')}
				/>
			) : (
				<ul className="space-y-2">
					{recurrences.map((recurrence) => (
						<li key={recurrence.id} className="space-y-2 rounded-lg border border-border p-3">
							<div className="flex flex-wrap items-start justify-between gap-2">
								<div className="min-w-0">
									<p className="text-sm font-medium">
										{recurrence.name}
										<Badge tone={recurrence.enabled ? 'success' : 'secondary'} className="ml-2">
											{recurrence.enabled
												? t('projects.recurrences.enabled')
												: t('projects.recurrences.disabled')}
										</Badge>
									</p>
									<p className="text-xs text-muted-foreground">
										{t('projects.recurrences.summary', {
											frequency: recurrence.rule.frequency,
											interval: recurrence.rule.interval,
											time: recurrence.rule.time,
											timezone: recurrence.timezone
										})}
									</p>
									<p className="text-xs text-muted-foreground">
										{recurrence.nextOccurrenceAt
											? t('projects.recurrences.next', {
													date: new Date(recurrence.nextOccurrenceAt).toLocaleString()
												})
											: t('projects.recurrences.no-next')}
									</p>
								</div>
								<div className="flex flex-wrap gap-1.5">
									<Button
										type="button"
										size="sm"
										tone="outline"
										onClick={() => void reloadOccurrences(recurrence.id)}
									>
										{t('projects.recurrences.history')}
									</Button>
									{canWrite ? (
										<>
											<Button
												type="button"
												size="sm"
												tone="outline"
												loading={busyId === recurrence.id}
												onClick={() => {
													setBusyId(recurrence.id)
													void api
														.runTaskRecurrence(recurrence.id)
														.then(async (result) => {
															pushToast({
																tone: 'success',
																title: t('projects.recurrences.ran', {
																	generated: result.generated,
																	skipped: result.skipped
																})
															})
															await refreshCollections()
															await reloadOccurrences(recurrence.id)
														})
														.catch((err) =>
															pushToast({
																tone: 'danger',
																title: err instanceof Error ? err.message : t('error.title')
															})
														)
														.finally(() => setBusyId(null))
												}}
											>
												{t('projects.recurrences.run')}
											</Button>
											<Button
												type="button"
												size="sm"
												tone="ghost"
												onClick={() => {
													void api
														.updateTaskRecurrence(recurrence.id, {
															enabled: !recurrence.enabled,
															version: recurrence.version
														})
														.then(async (updated) => {
															engine.collections.taskRecurrencesManaged.upsertMany([updated])
															await refreshCollections()
														})
														.catch((err) =>
															pushToast({
																tone: 'danger',
																title: err instanceof Error ? err.message : t('error.title')
															})
														)
												}}
											>
												{recurrence.enabled
													? t('projects.recurrences.disable')
													: t('projects.recurrences.enable')}
											</Button>
											{recurrence.nextOccurrenceAt ? (
												<Button
													type="button"
													size="sm"
													tone="ghost"
													onClick={() => {
														if (!recurrence.nextOccurrenceAt) return
														void api
															.createTaskRecurrenceException(recurrence.id, {
																occurrenceAt: recurrence.nextOccurrenceAt,
																action: 'skip'
															})
															.then(() => {
																pushToast({
																	tone: 'success',
																	title: t('projects.recurrences.skipped-next')
																})
																return reloadOccurrences(recurrence.id)
															})
															.catch((err) =>
																pushToast({
																	tone: 'danger',
																	title: err instanceof Error ? err.message : t('error.title')
																})
															)
													}}
												>
													{t('projects.recurrences.skip-next')}
												</Button>
											) : null}
										</>
									) : null}
								</div>
							</div>
							{occurrencesByRecurrence[recurrence.id] ? (
								occurrencesByRecurrence[recurrence.id]?.length ? (
									<ul className="space-y-1 rounded bg-muted/30 p-2 text-xs">
										{occurrencesByRecurrence[recurrence.id]?.map((occurrence) => (
											<li key={occurrence.id} className="flex justify-between gap-2">
												<span>{new Date(occurrence.occurrenceAt).toLocaleString()}</span>
												<span className="text-muted-foreground">{occurrence.status}</span>
											</li>
										))}
									</ul>
								) : (
									<p className="text-xs text-muted-foreground">{t('projects.recurrences.no-occurrences')}</p>
								)
							) : null}
						</li>
					))}
				</ul>
			)}

			<Dialog open={open} onOpenChange={setOpen}>
				<DialogContent className="max-w-md">
					<DialogHeader>
						<DialogTitle>{t('projects.recurrences.new')}</DialogTitle>
						<DialogDescription>{t('projects.recurrences.new-hint')}</DialogDescription>
					</DialogHeader>
					<div className="space-y-3">
						<div className="space-y-1">
							<label htmlFor="recurrence-name" className="text-xs font-medium">
								{t('projects.recurrences.name')}
							</label>
							<Input id="recurrence-name" value={name} onChange={(ev) => setName(ev.target.value)} />
						</div>
						<div className="space-y-1">
							<label htmlFor="recurrence-task-title" className="text-xs font-medium">
								{t('projects.recurrences.task-title')}
							</label>
							<Input
								id="recurrence-task-title"
								value={taskTitle}
								onChange={(ev) => setTaskTitle(ev.target.value)}
							/>
						</div>
						<div className="grid grid-cols-2 gap-2">
							<div className="space-y-1">
								<span className="text-xs font-medium">{t('projects.recurrences.frequency')}</span>
								<Select
									value={frequency}
									onValueChange={(value) => setFrequency(value as (typeof RECURRENCE_FREQUENCIES)[number])}
								>
									<SelectTrigger aria-label={t('projects.recurrences.frequency')}>
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										{RECURRENCE_FREQUENCIES.map((item) => (
											<SelectItem key={item} value={item}>
												{t(`projects.recurrences.frequency.${item}` as never)}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							</div>
							<div className="space-y-1">
								<label htmlFor="recurrence-interval" className="text-xs font-medium">
									{t('projects.recurrences.interval')}
								</label>
								<Input
									id="recurrence-interval"
									type="number"
									min={1}
									value={interval}
									onChange={(ev) => setIntervalValue(ev.target.value)}
								/>
							</div>
							<div className="space-y-1">
								<label htmlFor="recurrence-time" className="text-xs font-medium">
									{t('projects.recurrences.time')}
								</label>
								<Input
									id="recurrence-time"
									value={time}
									onChange={(ev) => setTime(ev.target.value)}
									placeholder="09:00"
								/>
							</div>
							<div className="space-y-1">
								<label htmlFor="recurrence-anchor" className="text-xs font-medium">
									{t('projects.recurrences.anchor-date')}
								</label>
								<DatePicker id="recurrence-anchor" value={anchorDate} onChange={setAnchorDate} />
							</div>
							<div className="space-y-1">
								<label htmlFor="recurrence-timezone" className="text-xs font-medium">
									{t('projects.recurrences.timezone')}
								</label>
								<Input
									id="recurrence-timezone"
									value={timezone}
									onChange={(ev) => setTimezone(ev.target.value)}
								/>
							</div>
							<div className="space-y-1">
								<span className="text-xs font-medium">{t('projects.recurrences.catch-up')}</span>
								<Select value={catchUp} onValueChange={(value) => setCatchUp(value as 'latest' | 'skip')}>
									<SelectTrigger aria-label={t('projects.recurrences.catch-up')}>
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="latest">{t('projects.recurrences.catch-up.latest')}</SelectItem>
										<SelectItem value="skip">{t('projects.recurrences.catch-up.skip')}</SelectItem>
									</SelectContent>
								</Select>
							</div>
						</div>
					</div>
					<DialogFooter>
						<Button type="button" tone="outline" onClick={() => setOpen(false)}>
							{t('common.cancel')}
						</Button>
						<Button
							type="button"
							loading={busyId === 'new'}
							disabled={!name.trim() || !taskTitle.trim() || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)}
							onClick={() => {
								const rule: CreateTaskRecurrenceBody['rule'] = {
									frequency,
									interval: Math.max(1, Number(interval) || 1),
									time,
									...(frequency === 'weekly' ? { weekdays: [1] } : {}),
									...(frequency === 'monthly'
										? { dayOfMonth: Math.max(1, Math.min(31, Number(anchorDate.slice(8, 10)) || 1)) }
										: {})
								}
								setBusyId('new')
								void api
									.createTaskRecurrence(project.id, {
										name: name.trim(),
										definition: { title: taskTitle.trim() },
										rule,
										timezone: timezone.trim() || 'UTC',
										anchorDate,
										catchUp
									})
									.then(async (created) => {
										engine.collections.taskRecurrencesManaged.upsertMany([created])
										await refreshCollections()
										setOpen(false)
										setName('')
										setTaskTitle('')
										pushToast({ tone: 'success', title: t('projects.recurrences.created') })
									})
									.catch((err) =>
										pushToast({
											tone: 'danger',
											title: err instanceof Error ? err.message : t('error.title')
										})
									)
									.finally(() => setBusyId(null))
							}}
						>
							{t('common.save')}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</div>
	)
}

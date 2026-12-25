import type {
	CreateTaskBody,
	CycleDto,
	LabelDto,
	ProjectDto,
	ProjectMilestoneDto,
	ProjectStatusDto,
	TaskDto
} from '@huriro/contracts'
import { comparePositions } from '@huriro/domain'
import { t } from '@huriro/i18n'
import { useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { ColorSwatch } from '@/components/ui/color-picker'
import { DatePicker } from '@/components/ui/date-picker'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { WorkspaceMemberSummary } from '@/lib/sync-bootstrap'
import { useUiStore } from '@/stores/ui-store'

const LazyRichTextEditor = lazy(() =>
	import('./rich-text-editor/rich-text-editor').then((module) => ({ default: module.RichTextEditor }))
)
const LazyPropertyFields = lazy(() =>
	import('./task-advanced-sections').then((module) => ({ default: module.PropertyFields }))
)

export interface CreateTaskDialogProps {
	readonly projects: readonly ProjectDto[]
	readonly statuses: readonly ProjectStatusDto[]
	readonly members?: readonly WorkspaceMemberSummary[]
	readonly labels?: readonly LabelDto[]
	readonly cycles?: readonly CycleDto[]
	readonly milestones?: readonly ProjectMilestoneDto[]
	readonly tasks?: readonly TaskDto[]
	readonly defaultTriage?: boolean
	readonly onSubmit: (input: Omit<CreateTaskBody, 'id' | 'position'>) => Promise<void>
}

export function CreateTaskDialog({
	projects,
	statuses,
	members = [],
	labels = [],
	cycles = [],
	milestones = [],
	tasks = [],
	defaultTriage = false,
	onSubmit
}: CreateTaskDialogProps) {
	const open = useUiStore((s) => s.createTaskOpen)
	const setOpen = useUiStore((s) => s.setCreateTaskOpen)
	const createTaskDefaults = useUiStore((s) => s.createTaskDefaults)
	const activeProjectId = useUiStore((s) => s.activeProjectId)
	const pushToast = useUiStore((s) => s.pushToast)
	const engine = useSyncEngine()
	const allTaskTypes = useCollectionItems(engine.collections.projectTaskTypes)
	const allTaskProperties = useCollectionItems(engine.collections.projectProperties)

	const defaultProjectId = activeProjectId ?? projects[0]?.id ?? ''
	const [projectId, setProjectId] = useState(defaultProjectId)
	const [title, setTitle] = useState('')
	const [description, setDescription] = useState<Record<string, unknown> | null>(null)
	const [descriptionText, setDescriptionText] = useState('')
	const [priority, setPriority] = useState('2')
	const [statusId, setStatusId] = useState('')
	const [assigneeId, setAssigneeId] = useState('unassigned')
	const [cycleId, setCycleId] = useState('none')
	const [milestoneId, setMilestoneId] = useState('none')
	const [parentId, setParentId] = useState('none')
	const [startDate, setStartDate] = useState('')
	const [dueDate, setDueDate] = useState('')
	const [estimate, setEstimate] = useState('')
	const [selectedLabelIds, setSelectedLabelIds] = useState<string[]>([])
	const [typeId, setTypeId] = useState('')
	const [propertyValues, setPropertyValues] = useState<Record<string, unknown>>({})
	const [secondaryAssigneeIds, setSecondaryAssigneeIds] = useState<string[]>([])
	const [sendToTriage, setSendToTriage] = useState(false)
	const [submitting, setSubmitting] = useState(false)

	useEffect(() => {
		if (!open) return
		const pid = createTaskDefaults?.projectId ?? activeProjectId ?? projects[0]?.id ?? ''
		setProjectId(pid)
		const proj = projects.find((p) => p.id === pid)
		const projStatuses = statuses.filter((s) => s.projectId === pid)
		setStatusId(projStatuses.find((s) => s.isDefault)?.id ?? projStatuses[0]?.id ?? '')
		setAssigneeId('unassigned')
		setCycleId('none')
		setMilestoneId('none')
		setParentId('none')
		setStartDate(createTaskDefaults?.startDate ?? '')
		setDueDate(createTaskDefaults?.dueDate ?? '')
		setEstimate('')
		setSelectedLabelIds([])
		setTypeId('')
		setPropertyValues({})
		setSecondaryAssigneeIds([])
		setSendToTriage(Boolean(defaultTriage && proj?.triageEnabled))
	}, [open, activeProjectId, createTaskDefaults, projects, statuses, defaultTriage])

	const selectedProject = projects.find((p) => p.id === projectId)
	const projectTaskTypes = useMemo(
		() =>
			allTaskTypes
				.filter((type) => type.projectId === projectId && type.archivedAt === null)
				.sort((a, b) => a.position.localeCompare(b.position)),
		[allTaskTypes, projectId]
	)
	const projectTaskProperties = useMemo(
		() => allTaskProperties.filter((property) => property.projectId === projectId),
		[allTaskProperties, projectId]
	)
	const currentType =
		projectTaskTypes.find((type) => type.id === typeId) ??
		projectTaskTypes.find((type) => type.isDefault) ??
		projectTaskTypes[0] ??
		null
	const typeProperties = useMemo(
		() =>
			currentType
				? currentType.propertyIds
						.map((id) => projectTaskProperties.find((property) => property.id === id))
						.filter((property): property is NonNullable<typeof property> => Boolean(property))
				: [],
		[currentType, projectTaskProperties]
	)
	const projectStatuses = statuses
		.filter((s) => s.projectId === projectId)
		.sort((a, b) => comparePositions(a.position, b.position))
	const projectCycles = cycles.filter((c) => c.projectId === projectId)
	const projectMilestones = milestones.filter((m) => m.projectId === projectId)
	const parentCandidates = tasks.filter((i) => i.projectId === projectId && i.deletedAt === null)

	async function handleSubmit(ev: React.FormEvent) {
		ev.preventDefault()
		if (!projectId || !title.trim() || submitting) return
		setSubmitting(true)
		try {
			const parsedEstimate = estimate.trim() === '' ? undefined : Number(estimate)
			await onSubmit({
				projectId,
				title: title.trim(),
				...(description ? { description } : {}),
				descriptionText,
				statusId: statusId || (projectStatuses[0]?.id ?? ''),
				priority: Number(priority),
				...(assigneeId !== 'unassigned' ? { assigneeId, assigneeType: 'user' as const } : {}),
				...(cycleId !== 'none' ? { cycleId } : {}),
				...(milestoneId !== 'none' ? { milestoneId } : {}),
				...(parentId !== 'none' ? { parentId } : {}),
				...(startDate ? { startDate } : {}),
				...(dueDate ? { dueDate } : {}),
				...(parsedEstimate !== undefined && Number.isFinite(parsedEstimate) && parsedEstimate >= 0
					? { estimate: parsedEstimate }
					: {}),
				...(selectedLabelIds.length > 0 ? { labelIds: selectedLabelIds } : {}),
				...(currentType ? { typeId: currentType.id } : {}),
				...(Object.keys(propertyValues).length > 0 ? { propertyValues } : {}),
				...(secondaryAssigneeIds.length > 0 ? { secondaryAssigneeIds } : {}),
				...(selectedProject?.triageEnabled && sendToTriage ? { triage: true } : {})
			})
			setTitle('')
			setDescription(null)
			setDescriptionText('')
			setOpen(false)
		} catch (err) {
			pushToast({
				title: t('tasks.create.submit'),
				description: err instanceof Error ? err.message : undefined,
				tone: 'danger'
			})
		} finally {
			setSubmitting(false)
		}
	}

	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogContent className="max-h-[85vh] overflow-y-auto">
				<DialogHeader>
					<DialogTitle>{t('tasks.new-task')}</DialogTitle>
					<DialogDescription>
						Offline writes save locally right away and sync when reconnected.
					</DialogDescription>
				</DialogHeader>

				<form onSubmit={(ev) => void handleSubmit(ev)} className="space-y-4">
					<div className="space-y-1.5">
						<label htmlFor="create-task-title" className="text-xs font-medium">
							{t('tasks.create.title-label')}
						</label>
						<Input
							id="create-task-title"
							value={title}
							onChange={(ev) => setTitle(ev.target.value)}
							placeholder={t('tasks.create.title-placeholder')}
							required
						/>
					</div>

					<div className="grid grid-cols-3 gap-2">
						<div className="space-y-1">
							<span className="text-xs font-medium">{t('tasks.create.project-label')}</span>
							<Select
								value={projectId}
								onValueChange={(nextPid) => {
									setProjectId(nextPid)
									const nextProj = projects.find((p) => p.id === nextPid)
									const nextStatuses = statuses.filter((s) => s.projectId === nextPid)
									setStatusId(nextStatuses.find((s) => s.isDefault)?.id ?? nextStatuses[0]?.id ?? '')
									setCycleId('none')
									setMilestoneId('none')
									setParentId('none')
									setTypeId('')
									setPropertyValues({})
									setSecondaryAssigneeIds([])
									setSendToTriage(Boolean(defaultTriage && nextProj?.triageEnabled))
								}}
							>
								<SelectTrigger aria-label={t('tasks.create.project-label')} className="h-8 text-xs">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{projects.map((p) => (
										<SelectItem key={p.id} value={p.id}>
											{p.key} · {p.name}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>

						<div className="space-y-1">
							<span className="text-xs font-medium">{t('tasks.detail.status')}</span>
							<Select value={statusId} onValueChange={setStatusId}>
								<SelectTrigger aria-label={t('tasks.detail.status')} className="h-8 text-xs">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{projectStatuses.map((s) => (
										<SelectItem key={s.id} value={s.id}>
											{s.name}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>

						<div className="space-y-1">
							<span className="text-xs font-medium">{t('tasks.detail.priority')}</span>
							<Select value={priority} onValueChange={setPriority}>
								<SelectTrigger aria-label={t('tasks.detail.priority')} className="h-8 text-xs">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="0">{t('tasks.priority.0')}</SelectItem>
									<SelectItem value="1">{t('tasks.priority.1')}</SelectItem>
									<SelectItem value="2">{t('tasks.priority.2')}</SelectItem>
									<SelectItem value="3">{t('tasks.priority.3')}</SelectItem>
									<SelectItem value="4">{t('tasks.priority.4')}</SelectItem>
								</SelectContent>
							</Select>
						</div>
					</div>

					{projectTaskTypes.length > 0 ? (
						<div className="grid grid-cols-2 gap-2">
							<div className="space-y-1">
								<span className="text-xs font-medium">{t('tasks.detail.type')}</span>
								<Select
									value={currentType?.id ?? 'none'}
									onValueChange={(value) => {
										setTypeId(value)
										setPropertyValues({})
									}}
								>
									<SelectTrigger aria-label={t('tasks.detail.type')} className="h-8 text-xs">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										{projectTaskTypes.map((type) => (
											<SelectItem key={type.id} value={type.id}>
												<span className="inline-flex items-center gap-1.5">
													<ColorSwatch value={type.color} className="size-2 border-0 shadow-none" />
													<span>{type.name}</span>
												</span>
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							</div>
						</div>
					) : null}

					{typeProperties.length > 0 ? (
						<div className="space-y-1.5 rounded-md border border-border p-2.5">
							<p className="text-xs font-medium text-muted-foreground">{t('tasks.create.type-fields')}</p>
							<Suspense
								fallback={<div className="h-8 rounded-md border border-input bg-muted/20" aria-hidden />}
							>
								<LazyPropertyFields
									properties={typeProperties}
									values={propertyValues}
									members={members}
									idPrefix="create-property"
									onChange={(next) => setPropertyValues(next)}
								/>
							</Suspense>
						</div>
					) : null}

					<div className="grid grid-cols-2 gap-2">
						<div className="space-y-1">
							<span className="text-xs font-medium">{t('tasks.create.assignee-label')}</span>
							<Select
								value={assigneeId}
								onValueChange={(value) => {
									setAssigneeId(value)
									if (value !== 'unassigned') {
										setSecondaryAssigneeIds((prev) => prev.filter((id) => id !== value))
									}
								}}
							>
								<SelectTrigger aria-label={t('tasks.create.assignee-label')} className="h-8 text-xs">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="unassigned">{t('tasks.detail.unassigned')}</SelectItem>
									{members.map((m) => (
										<SelectItem key={m.userId} value={m.userId}>
											{m.displayName}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>

						<div className="space-y-1">
							<label htmlFor="create-task-estimate" className="text-xs font-medium">
								{t('tasks.create.estimate')}
							</label>
							<Input
								id="create-task-estimate"
								type="number"
								min={0}
								step="any"
								value={estimate}
								onChange={(ev) => setEstimate(ev.target.value)}
								placeholder={t('tasks.create.estimate-placeholder')}
								className="h-8 text-xs"
							/>
						</div>

						<div className="space-y-1">
							<label htmlFor="create-task-start-date" className="text-xs font-medium">
								{t('tasks.create.start-date')}
							</label>
							<DatePicker id="create-task-start-date" value={startDate} clearable onChange={setStartDate} />
						</div>

						<div className="space-y-1">
							<label htmlFor="create-task-due-date" className="text-xs font-medium">
								{t('tasks.create.due-date')}
							</label>
							<DatePicker
								id="create-task-due-date"
								value={dueDate}
								invalid={Boolean(startDate && dueDate && startDate > dueDate)}
								clearable
								onChange={setDueDate}
							/>
						</div>

						{startDate && dueDate && startDate > dueDate ? (
							<div
								role="alert"
								className="col-span-2 flex items-center justify-between gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive"
							>
								<span>{t('tasks.dates.invalid-range-warning')}</span>
								<Button
									type="button"
									size="sm"
									tone="ghost"
									className="h-6 px-2 text-xs text-destructive hover:bg-destructive/15"
									onClick={() => setDueDate(startDate)}
								>
									{t('tasks.dates.fix-range')}
								</Button>
							</div>
						) : null}

						{projectCycles.length > 0 || selectedProject?.cycleEnabled ? (
							<div className="space-y-1">
								<span className="text-xs font-medium">{t('tasks.create.cycle-label')}</span>
								<Select value={cycleId} onValueChange={setCycleId}>
									<SelectTrigger aria-label={t('tasks.create.cycle-label')} className="h-8 text-xs">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="none">{t('tasks.bulk.no-cycle')}</SelectItem>
										{projectCycles.map((c) => (
											<SelectItem key={c.id} value={c.id}>
												{c.name}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							</div>
						) : null}

						{projectMilestones.length > 0 ? (
							<div className="space-y-1">
								<span className="text-xs font-medium">{t('tasks.create.milestone-label')}</span>
								<Select value={milestoneId} onValueChange={setMilestoneId}>
									<SelectTrigger aria-label={t('tasks.create.milestone-label')} className="h-8 text-xs">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="none">{t('tasks.create.no-milestone')}</SelectItem>
										{projectMilestones.map((m) => (
											<SelectItem key={m.id} value={m.id}>
												{m.name}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							</div>
						) : null}

						{parentCandidates.length > 0 ? (
							<div className="col-span-2 space-y-1">
								<span className="text-xs font-medium">{t('tasks.create.parent-label')}</span>
								<Select value={parentId} onValueChange={setParentId}>
									<SelectTrigger aria-label={t('tasks.create.parent-label')} className="h-8 text-xs">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="none">{t('tasks.create.no-parent')}</SelectItem>
										{parentCandidates.map((candidate) => (
											<SelectItem key={candidate.id} value={candidate.id}>
												{candidate.identifier} · {candidate.title}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							</div>
						) : null}
					</div>

					{members.length > 1 ? (
						<fieldset className="space-y-1.5">
							<legend className="text-xs font-medium">{t('tasks.detail.secondary-assignees')}</legend>
							<div className="flex flex-wrap gap-3">
								{members
									.filter((member) => member.userId !== assigneeId)
									.map((member) => {
										const checked = secondaryAssigneeIds.includes(member.userId)
										return (
											<span key={member.userId} className="flex items-center gap-1.5 text-xs">
												<Checkbox
													aria-label={member.displayName || member.email}
													checked={checked}
													onCheckedChange={(value) =>
														setSecondaryAssigneeIds((prev) =>
															value === true
																? [...prev, member.userId]
																: prev.filter((id) => id !== member.userId)
														)
													}
												/>
												<span>{member.displayName || member.email}</span>
											</span>
										)
									})}
							</div>
						</fieldset>
					) : null}

					{labels.length > 0 ? (
						<div className="space-y-1.5">
							<p className="text-xs font-medium">{t('tasks.detail.labels')}</p>
							<div className="flex flex-wrap gap-1.5">
								{labels.map((label) => {
									const selected = selectedLabelIds.includes(label.id)
									return (
										<button
											key={label.id}
											type="button"
											aria-pressed={selected}
											onClick={() =>
												setSelectedLabelIds((prev) =>
													selected ? prev.filter((id) => id !== label.id) : [...prev, label.id]
												)
											}
										>
											<Badge tone={selected ? 'info' : 'outline'}>{label.name}</Badge>
										</button>
									)
								})}
							</div>
						</div>
					) : null}

					<div className="space-y-1.5">
						<span id="create-task-desc-label" className="block text-xs font-medium">
							{t('tasks.create.description-label')}
						</span>
						<Suspense
							fallback={<div className="h-32 rounded-md border border-input bg-muted/20" aria-hidden />}
						>
							<LazyRichTextEditor
								id="create-task-desc"
								value={description}
								placeholder={t('tasks.richtext.placeholder')}
								ariaLabelledBy="create-task-desc-label"
								onChange={(next) => {
									setDescription(next.document)
									setDescriptionText(next.text)
								}}
							/>
						</Suspense>
					</div>

					{selectedProject?.triageEnabled ? (
						<div className="flex items-start gap-2 rounded-md border border-border px-3 py-2">
							<Checkbox
								id="create-task-triage"
								checked={sendToTriage}
								onCheckedChange={(checked) => setSendToTriage(checked === true)}
							/>
							<div className="space-y-0.5 text-xs">
								<label htmlFor="create-task-triage" className="cursor-pointer font-medium leading-none">
									{t('tasks.create.send-to-triage')}
								</label>
								<p className="text-muted-foreground">{t('tasks.create.send-to-triage-hint')}</p>
							</div>
						</div>
					) : null}

					<DialogFooter>
						<Button type="button" tone="outline" onClick={() => setOpen(false)}>
							{t('common.cancel')}
						</Button>
						<Button type="submit" disabled={!title.trim() || !projectId} loading={submitting}>
							{t('tasks.create.submit')}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	)
}

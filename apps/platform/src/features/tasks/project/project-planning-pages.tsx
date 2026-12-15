import type {
	CreateProjectMilestoneBody,
	PlanningHealth,
	ProjectDto,
	ProjectMilestoneDto
} from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import { Flag, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle
} from '@/components/ui/dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useWorkspace } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'
import { TriageInbox } from '../components/triage-inbox'
import {
	formatShortDate,
	formatShortDateTime,
	healthTone,
	memberDisplayName,
	useProjectCanWrite,
	useWorkspaceMembers
} from './project-shared'

const HEALTHS: readonly PlanningHealth[] = ['on_track', 'at_risk', 'off_track', 'completed']
const MILESTONE_STATUSES: readonly ProjectMilestoneDto['status'][] = ['planned', 'completed', 'missed']

export function ProjectMilestonesPage({ project }: { readonly project: ProjectDto }) {
	const engine = useSyncEngine()
	const pushToast = useUiStore((s) => s.pushToast)
	const canWrite = useProjectCanWrite()
	const milestones = useCollectionItems(engine.collections.projectMilestones)
	const rows = useMemo(
		() =>
			milestones
				.filter((m) => m.projectId === project.id)
				.sort((a, b) => a.position.localeCompare(b.position)),
		[milestones, project.id]
	)
	const [editor, setEditor] = useState<{ mode: 'create' | 'edit'; milestone?: ProjectMilestoneDto } | null>(
		null
	)
	const [pendingDelete, setPendingDelete] = useState<ProjectMilestoneDto | null>(null)

	return (
		<div className="space-y-4 p-6">
			<header className="flex flex-wrap items-start justify-between gap-3">
				<div>
					<h2 className="text-lg font-semibold">{t('projects.milestones.title')}</h2>
					<p className="text-xs text-muted-foreground">{t('projects.milestones.subtitle')}</p>
				</div>
				{canWrite ? (
					<Button type="button" size="sm" className="gap-1.5" onClick={() => setEditor({ mode: 'create' })}>
						<Plus className="size-3.5" aria-hidden />
						{t('projects.milestones.new')}
					</Button>
				) : null}
			</header>

			{rows.length === 0 ? (
				<EmptyState
					title={t('projects.milestones.empty-title')}
					hint={t('projects.milestones.empty-hint')}
					action={
						<Button type="button" size="sm" tone="outline" onClick={() => setEditor({ mode: 'create' })}>
							{t('projects.milestones.new')}
						</Button>
					}
				/>
			) : (
				<ul className="divide-y divide-border rounded-lg border border-border">
					{rows.map((milestone) => (
						<li key={milestone.id} className="flex flex-wrap items-center gap-2 px-3 py-2.5">
							<Flag className="size-4 shrink-0 text-muted-foreground" aria-hidden />
							<div className="min-w-48 flex-1">
								<p className="text-sm font-medium">{milestone.name}</p>
								<p className="text-xs text-muted-foreground">
									{formatShortDate(milestone.targetDate)}
									{milestone.description ? ` · ${milestone.description}` : ''}
								</p>
							</div>
							<Badge
								tone={
									milestone.status === 'completed'
										? 'success'
										: milestone.status === 'missed'
											? 'danger'
											: 'outline'
								}
							>
								{t(`projects.milestone.status.${milestone.status}` as never)}
							</Badge>
							{canWrite ? (
								<>
									<Button
										type="button"
										size="sm"
										tone="outline"
										className="h-7 px-2 text-xs"
										onClick={() => setEditor({ mode: 'edit', milestone })}
									>
										{t('projects.milestones.edit')}
									</Button>
									<Button
										type="button"
										size="sm"
										tone="ghost"
										className="h-7 px-2 text-xs text-destructive"
										onClick={() => setPendingDelete(milestone)}
									>
										{t('projects.milestones.delete')}
									</Button>
								</>
							) : null}
						</li>
					))}
				</ul>
			)}

			<MilestoneDialog
				state={editor}
				onClose={() => setEditor(null)}
				onSubmit={async (input) => {
					try {
						if (editor?.mode === 'edit' && editor.milestone) {
							await engine.updateProjectMilestone(project.id, editor.milestone.id, {
								name: input.name,
								description: input.description ?? '',
								targetDate: input.targetDate ?? null,
								status: input.status ?? 'planned'
							})
							pushToast({ tone: 'success', title: t('projects.milestones.saved') })
						} else {
							await engine.createProjectMilestone(project.id, input)
							pushToast({ tone: 'success', title: t('projects.milestones.created') })
						}
						setEditor(null)
					} catch (err) {
						pushToast({
							tone: 'danger',
							title: err instanceof Error ? err.message : t('error.title')
						})
					}
				}}
			/>

			<Dialog open={pendingDelete !== null} onOpenChange={(open) => !open && setPendingDelete(null)}>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>
							{t('projects.milestones.delete-title', { name: pendingDelete?.name ?? '' })}
						</DialogTitle>
						<DialogDescription>{t('projects.milestones.delete-hint')}</DialogDescription>
					</DialogHeader>
					<DialogFooter>
						<Button type="button" tone="outline" onClick={() => setPendingDelete(null)}>
							{t('common.cancel')}
						</Button>
						<Button
							type="button"
							tone="destructive"
							onClick={() => {
								const target = pendingDelete
								setPendingDelete(null)
								if (!target) return
								void engine
									.deleteProjectMilestone(project.id, target.id)
									.then(() => pushToast({ tone: 'success', title: t('projects.milestones.deleted') }))
									.catch((err) =>
										pushToast({
											tone: 'danger',
											title: err instanceof Error ? err.message : t('error.title')
										})
									)
							}}
						>
							{t('projects.milestones.delete')}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</div>
	)
}

function MilestoneDialog({
	state,
	onClose,
	onSubmit
}: {
	readonly state: { readonly mode: 'create' | 'edit'; readonly milestone?: ProjectMilestoneDto } | null
	readonly onClose: () => void
	readonly onSubmit: (input: Omit<CreateProjectMilestoneBody, 'id' | 'position'>) => Promise<void> | void
}) {
	const editing = state?.mode === 'edit' ? state.milestone : undefined
	const [name, setName] = useState('')
	const [description, setDescription] = useState('')
	const [targetDate, setTargetDate] = useState('')
	const [status, setStatus] = useState<ProjectMilestoneDto['status']>('planned')
	const [saving, setSaving] = useState(false)
	const [initializedFor, setInitializedFor] = useState<string | null>(null)
	const key = state ? (state.milestone?.id ?? 'new') : null
	if (state && initializedFor !== key) {
		setInitializedFor(key)
		setName(editing?.name ?? '')
		setDescription(editing?.description ?? '')
		setTargetDate(editing?.targetDate ?? '')
		setStatus(editing?.status ?? 'planned')
	}
	if (!state && initializedFor !== null) setInitializedFor(null)

	async function submit(ev: React.FormEvent) {
		ev.preventDefault()
		if (!name.trim() || saving) return
		setSaving(true)
		try {
			await onSubmit({
				name: name.trim(),
				description: description.trim(),
				targetDate: targetDate ? targetDate : null,
				status
			})
		} finally {
			setSaving(false)
		}
	}

	return (
		<Dialog open={state !== null} onOpenChange={(open) => !open && onClose()}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>
						{editing ? t('projects.milestones.edit-title') : t('projects.milestones.new-title')}
					</DialogTitle>
					<DialogDescription>{t('projects.milestones.dialog-description')}</DialogDescription>
				</DialogHeader>
				<form onSubmit={(ev) => void submit(ev)} className="space-y-3">
					<div className="space-y-1">
						<label htmlFor="milestone-name" className="text-xs font-medium">
							{t('projects.milestones.name')}
						</label>
						<Input
							id="milestone-name"
							value={name}
							onChange={(ev) => setName(ev.target.value)}
							maxLength={160}
							required
						/>
					</div>
					<div className="grid grid-cols-2 gap-3">
						<div className="space-y-1">
							<label htmlFor="milestone-date" className="text-xs font-medium">
								{t('projects.milestones.target-date')}
							</label>
							<Input
								id="milestone-date"
								type="date"
								value={targetDate}
								onChange={(ev) => setTargetDate(ev.target.value)}
							/>
						</div>
						<div className="space-y-1">
							<span className="text-xs font-medium">{t('projects.milestones.status-label')}</span>
							<Select value={status} onValueChange={(v) => setStatus(v as ProjectMilestoneDto['status'])}>
								<SelectTrigger aria-label={t('projects.milestones.status-label')}>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{MILESTONE_STATUSES.map((item) => (
										<SelectItem key={item} value={item}>
											{t(`projects.milestone.status.${item}` as never)}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
					</div>
					<div className="space-y-1">
						<label htmlFor="milestone-desc" className="text-xs font-medium">
							{t('tasks.create.description-label')}
						</label>
						<Textarea
							id="milestone-desc"
							value={description}
							onChange={(ev) => setDescription(ev.target.value)}
							rows={2}
						/>
					</div>
					<DialogFooter>
						<Button type="button" tone="outline" onClick={onClose}>
							{t('common.cancel')}
						</Button>
						<Button type="submit" disabled={!name.trim()} loading={saving}>
							{editing ? t('projects.milestones.save') : t('projects.milestones.create')}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	)
}

export function ProjectUpdatesPage({ project }: { readonly project: ProjectDto }) {
	const { api, currentUserId } = useWorkspace()
	const engine = useSyncEngine()
	const pushToast = useUiStore((s) => s.pushToast)
	const canWrite = useProjectCanWrite()
	const updates = useCollectionItems(engine.collections.projectUpdates)
	const { members } = useWorkspaceMembers(api)
	const [health, setHealth] = useState<PlanningHealth>('on_track')
	const [bodyText, setBodyText] = useState('')
	const [submitting, setSubmitting] = useState(false)

	const rows = useMemo(
		() =>
			updates
				.filter((u) => u.projectId === project.id)
				.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
		[updates, project.id]
	)

	async function submit(ev: React.FormEvent) {
		ev.preventDefault()
		if (submitting) return
		setSubmitting(true)
		try {
			await engine.createProjectUpdate(project.id, {
				health,
				bodyText: bodyText.trim()
			})
			setBodyText('')
			setHealth('on_track')
			pushToast({ tone: 'success', title: t('projects.updates.posted') })
		} catch (err) {
			pushToast({
				tone: 'danger',
				title: err instanceof Error ? err.message : t('error.title')
			})
		} finally {
			setSubmitting(false)
		}
	}

	return (
		<div className="space-y-5 p-6">
			<header>
				<h2 className="text-lg font-semibold">{t('projects.updates.title')}</h2>
				<p className="text-xs text-muted-foreground">{t('projects.updates.subtitle')}</p>
			</header>

			{canWrite ? (
				<form
					onSubmit={(ev) => void submit(ev)}
					className="max-w-2xl space-y-3 rounded-xl border border-border bg-card p-4"
				>
					<div className="space-y-1">
						<span className="text-xs font-medium">{t('projects.updates.health-label')}</span>
						<Select value={health} onValueChange={(v) => setHealth(v as PlanningHealth)}>
							<SelectTrigger aria-label={t('projects.updates.health-label')} className="w-56">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{HEALTHS.map((item) => (
									<SelectItem key={item} value={item}>
										{t(`projects.health.${item}` as never)}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>
					<div className="space-y-1">
						<label htmlFor="updates-body" className="text-xs font-medium">
							{t('projects.updates.body-label')}
						</label>
						<Textarea
							id="updates-body"
							value={bodyText}
							onChange={(ev) => setBodyText(ev.target.value)}
							rows={3}
							placeholder={t('projects.updates.body-placeholder')}
						/>
					</div>
					<div className="flex items-center justify-between gap-2">
						<p className="text-xs text-muted-foreground">{t('projects.updates.as-of-hint')}</p>
						<Button type="submit" size="sm" loading={submitting}>
							{t('projects.updates.post')}
						</Button>
					</div>
				</form>
			) : null}

			{rows.length === 0 ? (
				<EmptyState title={t('projects.updates.empty-title')} hint={t('projects.updates.empty-hint')} />
			) : (
				<ul className="max-w-2xl space-y-3">
					{rows.map((update) => (
						<li key={update.id} className="rounded-xl border border-border bg-card p-4">
							<div className="flex flex-wrap items-center gap-2">
								<Badge tone={healthTone(update.health)}>
									{t(`projects.health.${update.health}` as never)}
								</Badge>
								<span className="text-xs text-muted-foreground">{formatShortDateTime(update.createdAt)}</span>
								<span className="text-xs text-muted-foreground">
									{memberDisplayName(
										members,
										update.createdBy ?? currentUserId,
										t('projects.member-unavailable')
									)}
								</span>
								<span className="ml-auto text-xs text-muted-foreground tnum">
									{t('projects.updates.as-of-counts', {
										completed: update.completedTasks,
										total: update.totalTasks
									})}
								</span>
							</div>
							{update.bodyText ? <p className="mt-2 whitespace-pre-wrap text-sm">{update.bodyText}</p> : null}
						</li>
					))}
				</ul>
			)}
		</div>
	)
}

export function ProjectIntakePage({ project }: { readonly project: ProjectDto }) {
	if (!project.triageEnabled) {
		return (
			<div className="p-6">
				<EmptyState title={t('projects.intake.disabled-title')} hint={t('projects.intake.disabled-hint')} />
			</div>
		)
	}
	return (
		<div className="min-h-0">
			<TriageInbox key={project.id} projectId={project.id} />
		</div>
	)
}

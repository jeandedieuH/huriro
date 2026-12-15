import type {
	IntakeConfigDto,
	IntakeRequestDto,
	IntakeRequestState,
	IntakeSubmitterRole,
	ProjectDto
} from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { useWorkspace } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'
import { ProjectIntakeExternalSections } from './project-intake-external'
import { useProjectAccessContext, useWorkspaceMembers } from './project-shared'

const ROLES: readonly IntakeSubmitterRole[] = ['owner', 'admin', 'member', 'guest']
const STATES: readonly IntakeRequestState[] = ['pending', 'snoozed', 'resolved']

export function ProjectIntakePage({ project }: { readonly project: ProjectDto }) {
	const { api } = useWorkspace()
	const engine = useSyncEngine()
	const pushToast = useUiStore((s) => s.pushToast)
	const access = useProjectAccessContext()
	const canManage = access ? access.canManage : true
	const canWrite = access ? access.canWrite : true
	const { members } = useWorkspaceMembers(api)
	const statuses = useCollectionItems(engine.collections.projectStatuses).filter(
		(s) => s.projectId === project.id
	)
	const labels = useCollectionItems(engine.collections.labels)
	const [state, setState] = useState<IntakeRequestState>('pending')
	const [requests, setRequests] = useState<IntakeRequestDto[]>([])
	const [loading, setLoading] = useState(true)
	const [error, setError] = useState(false)
	const [config, setConfig] = useState<IntakeConfigDto | null>(null)
	const [savingConfig, setSavingConfig] = useState(false)
	const [submitTitle, setSubmitTitle] = useState('')
	const [submitContext, setSubmitContext] = useState('')
	const [submitting, setSubmitting] = useState(false)
	const [busyTaskId, setBusyTaskId] = useState<string | null>(null)
	const [actionNotes, setActionNotes] = useState<Record<string, string>>({})
	const [actionTargets, setActionTargets] = useState<Record<string, string>>({})
	const [actionStatuses, setActionStatuses] = useState<Record<string, string>>({})
	const [actionAssignees, setActionAssignees] = useState<Record<string, string>>({})

	const load = useCallback(() => {
		setLoading(true)
		setError(false)
		void api
			.listIntakeRequests(project.id, state)
			.then((rows) => setRequests(rows))
			.catch(() => setError(true))
			.finally(() => setLoading(false))
	}, [api, project.id, state])

	useEffect(() => {
		load()
	}, [load])

	useEffect(() => {
		if (!canManage) return
		void api
			.getProjectIntakeConfig(project.id)
			.then(setConfig)
			.catch(() => {})
	}, [api, canManage, project.id])

	const mergeTargets = useMemo(
		() =>
			engine.collections.tasks.toArray
				.filter(
					(task) =>
						task.projectId === project.id &&
						task.deletedAt === null &&
						(task.triageStatus === 'none' || task.triageStatus === 'accepted')
				)
				.slice(0, 100),
		[engine.collections.tasks, project.id]
	)

	async function act(taskId: string, body: Parameters<typeof api.triageTask>[1]) {
		setBusyTaskId(taskId)
		try {
			await api.triageTask(taskId, body)
			await engine.syncNow().catch(() => {})
			load()
		} catch (err) {
			pushToast({ tone: 'danger', title: err instanceof Error ? err.message : t('error.title') })
		} finally {
			setBusyTaskId(null)
		}
	}

	async function saveConfig() {
		if (!config) return
		setSavingConfig(true)
		try {
			const saved = await api.updateProjectIntakeConfig(project.id, config)
			setConfig(saved)
			await engine.syncNow().catch(() => {})
			pushToast({ tone: 'success', title: t('projects.intake.config-saved') })
		} catch (err) {
			pushToast({ tone: 'danger', title: err instanceof Error ? err.message : t('error.title') })
		} finally {
			setSavingConfig(false)
		}
	}

	async function submit() {
		const title = submitTitle.trim()
		if (!title || submitting) return
		setSubmitting(true)
		try {
			await api.submitIntakeRequest(project.id, {
				title,
				descriptionText: submitContext,
				sourceKind: 'form'
			})
			setSubmitTitle('')
			setSubmitContext('')
			await engine.syncNow().catch(() => {})
			load()
			pushToast({ tone: 'success', title: t('projects.intake.submitted') })
		} catch (err) {
			pushToast({ tone: 'danger', title: err instanceof Error ? err.message : t('error.title') })
		} finally {
			setSubmitting(false)
		}
	}

	return (
		<div className="space-y-5 p-6">
			<header>
				<h2 className="text-lg font-semibold">{t('projects.intake.title')}</h2>
				<p className="text-xs text-muted-foreground">{t('projects.intake.subtitle')}</p>
			</header>

			{canManage && config ? (
				<section className="space-y-3 rounded-lg border border-border p-3">
					<h3 className="text-sm font-semibold">{t('projects.intake.config-title')}</h3>
					<fieldset className="space-y-1">
						<legend className="text-xs font-medium">{t('projects.intake.allowed-roles')}</legend>
						<div className="flex flex-wrap gap-3">
							{ROLES.map((role) => {
								const checked = config.allowedSubmitterRoles.includes(role)
								return (
									<span key={role} className="flex items-center gap-1.5 text-xs">
										<Checkbox
											aria-label={t(`projects.intake.role.${role}` as never)}
											checked={checked}
											onCheckedChange={() =>
												setConfig({
													...config,
													allowedSubmitterRoles: checked
														? config.allowedSubmitterRoles.filter((r) => r !== role)
														: [...config.allowedSubmitterRoles, role]
												})
											}
										/>
										{t(`projects.intake.role.${role}` as never)}
									</span>
								)
							})}
						</div>
					</fieldset>
					<div className="grid gap-3 sm:grid-cols-2">
						<div className="space-y-1">
							<span className="text-xs font-medium">{t('projects.intake.default-status')}</span>
							<Select
								value={config.defaultStatusId ?? 'none'}
								onValueChange={(v) => setConfig({ ...config, defaultStatusId: v === 'none' ? null : v })}
							>
								<SelectTrigger aria-label={t('projects.intake.default-status')} className="h-8 text-xs">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="none">{t('projects.intake.use-project-default')}</SelectItem>
									{statuses.map((status) => (
										<SelectItem key={status.id} value={status.id}>
											{status.name}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
						<div className="space-y-1">
							<span className="text-xs font-medium">{t('projects.intake.default-assignee')}</span>
							<Select
								value={config.defaultAssigneeId ?? 'none'}
								onValueChange={(v) => setConfig({ ...config, defaultAssigneeId: v === 'none' ? null : v })}
							>
								<SelectTrigger aria-label={t('projects.intake.default-assignee')} className="h-8 text-xs">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="none">{t('projects.member-unassigned')}</SelectItem>
									{members.map((m) => (
										<SelectItem key={m.userId} value={m.userId}>
											{m.displayName || m.email}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
					</div>
					<fieldset className="space-y-1">
						<legend className="text-xs font-medium">{t('projects.intake.reviewers')}</legend>
						<div className="flex max-h-28 flex-wrap gap-3 overflow-y-auto rounded-md border border-border p-2">
							{members.map((m) => {
								const checked = config.reviewerUserIds.includes(m.userId)
								return (
									<span key={m.userId} className="flex items-center gap-1.5 text-xs">
										<Checkbox
											aria-label={m.displayName || m.email}
											checked={checked}
											onCheckedChange={() =>
												setConfig({
													...config,
													reviewerUserIds: checked
														? config.reviewerUserIds.filter((id) => id !== m.userId)
														: [...config.reviewerUserIds, m.userId]
												})
											}
										/>
										{m.displayName || m.email}
									</span>
								)
							})}
						</div>
					</fieldset>
					<fieldset className="space-y-1">
						<legend className="text-xs font-medium">{t('projects.intake.default-labels')}</legend>
						<div className="flex flex-wrap gap-3">
							{labels.map((label) => {
								const checked = config.defaultLabelIds.includes(label.id)
								return (
									<span key={label.id} className="flex items-center gap-1.5 text-xs">
										<Checkbox
											aria-label={label.name}
											checked={checked}
											onCheckedChange={() =>
												setConfig({
													...config,
													defaultLabelIds: checked
														? config.defaultLabelIds.filter((id) => id !== label.id)
														: [...config.defaultLabelIds, label.id]
												})
											}
										/>
										{label.name}
									</span>
								)
							})}
						</div>
					</fieldset>
					<Button type="button" size="sm" loading={savingConfig} onClick={() => void saveConfig()}>
						{t('projects.intake.save-config')}
					</Button>
				</section>
			) : null}

			{canWrite || config?.allowedSubmitterRoles.length ? (
				<section className="space-y-2 rounded-lg border border-border p-3">
					<h3 className="text-sm font-semibold">{t('projects.intake.submit-title')}</h3>
					<Input
						value={submitTitle}
						onChange={(e) => setSubmitTitle(e.target.value)}
						placeholder={t('projects.intake.submit-title-placeholder')}
						aria-label={t('projects.intake.submit-title-placeholder')}
					/>
					<Textarea
						value={submitContext}
						onChange={(e) => setSubmitContext(e.target.value)}
						rows={2}
						placeholder={t('projects.intake.submit-context-placeholder')}
						aria-label={t('projects.intake.submit-context-placeholder')}
					/>
					<Button
						type="button"
						size="sm"
						disabled={!submitTitle.trim()}
						loading={submitting}
						onClick={() => void submit()}
					>
						{t('projects.intake.submit')}
					</Button>
				</section>
			) : null}

			<div className="flex items-center gap-1" role="tablist" aria-label={t('projects.intake.title')}>
				{STATES.map((option) => (
					<button
						key={option}
						type="button"
						role="tab"
						aria-selected={state === option}
						onClick={() => setState(option)}
						className={`rounded-md px-3 py-1 text-xs ${
							state === option ? 'bg-accent font-medium text-foreground' : 'text-muted-foreground'
						}`}
					>
						{t(`projects.intake.state.${option}` as never)}
					</button>
				))}
			</div>

			{loading && requests.length === 0 ? (
				<Skeleton className="h-32 w-full" />
			) : error ? (
				<EmptyState
					title={t('projects.intake.load-failed')}
					action={
						<Button type="button" size="sm" tone="outline" onClick={load}>
							{t('error.retry')}
						</Button>
					}
				/>
			) : requests.length === 0 ? (
				<EmptyState title={t('projects.intake.empty-title')} hint={t('projects.intake.empty-hint')} />
			) : (
				<ul className="space-y-3">
					{requests.map((request) => {
						const task = request.task
						const busy = busyTaskId === task.id
						const note = actionNotes[task.id] ?? ''
						const target = actionTargets[task.id] ?? ''
						const statusId = actionStatuses[task.id] ?? statuses.find((s) => s.isDefault)?.id ?? ''
						const assigneeId = actionAssignees[task.id] ?? 'none'
						return (
							<li key={task.id} className="space-y-2 rounded-lg border border-border p-3">
								<div className="flex flex-wrap items-start justify-between gap-2">
									<div className="min-w-0">
										<p className="text-sm font-medium">
											<span className="font-mono text-xs text-muted-foreground">{task.identifier}</span>{' '}
											{task.title}
										</p>
										<div className="mt-1 flex flex-wrap gap-1.5">
											<Badge tone="outline">{t(`tasks.source.${task.sourceKind}` as never)}</Badge>
											<Badge tone="secondary">{t(`tasks.triagestatus.${task.triageStatus}` as never)}</Badge>
											<span className="text-xs text-muted-foreground">
												{t('projects.intake.owner', {
													name:
														members.find((m) => m.userId === request.requestOwnerId)?.displayName ??
														request.requestOwnerId.slice(0, 8)
												})}
											</span>
										</div>
										{request.context ? (
											<p className="mt-1 text-xs text-muted-foreground">{request.context}</p>
										) : null}
									</div>
								</div>
								{request.comments.length > 0 ? (
									<ul className="space-y-1 rounded-md bg-muted/30 p-2 text-xs">
										{request.comments.map((comment) => (
											<li key={comment.id}>
												<span className="font-medium">
													{members.find((m) => m.userId === comment.authorId)?.displayName ??
														comment.authorId.slice(0, 8)}
												</span>
												: {comment.bodyText}
											</li>
										))}
									</ul>
								) : null}
								{request.outcome.infoRequestNote ? (
									<p className="text-xs text-warning">
										{t('projects.intake.info-requested', { note: request.outcome.infoRequestNote })}
									</p>
								) : null}
								{request.outcome.reason ? (
									<p className="text-xs text-muted-foreground">
										{t('projects.intake.reason-value', { reason: request.outcome.reason })}
									</p>
								) : null}
								{request.outcome.mergedIntoIdentifier ? (
									<p className="text-xs text-muted-foreground">
										{t('projects.intake.merged-into', {
											identifier: request.outcome.mergedIntoIdentifier
										})}
									</p>
								) : null}
								{canWrite && (task.triageStatus === 'pending' || task.triageStatus === 'snoozed') ? (
									<div className="space-y-2 border-t border-border pt-2">
										<div className="flex flex-wrap items-center gap-1.5">
											<Select
												value={statusId}
												onValueChange={(v) => setActionStatuses((prev) => ({ ...prev, [task.id]: v }))}
											>
												<SelectTrigger
													aria-label={t('projects.intake.accept-status')}
													className="h-8 w-40 text-xs"
												>
													<SelectValue />
												</SelectTrigger>
												<SelectContent>
													{statuses.map((status) => (
														<SelectItem key={status.id} value={status.id}>
															{status.name}
														</SelectItem>
													))}
												</SelectContent>
											</Select>
											<Select
												value={assigneeId}
												onValueChange={(v) => setActionAssignees((prev) => ({ ...prev, [task.id]: v }))}
											>
												<SelectTrigger
													aria-label={t('projects.intake.accept-assignee')}
													className="h-8 w-40 text-xs"
												>
													<SelectValue />
												</SelectTrigger>
												<SelectContent>
													<SelectItem value="none">{t('tasks.detail.unassigned')}</SelectItem>
													{members.map((m) => (
														<SelectItem key={m.userId} value={m.userId}>
															{m.displayName || m.email}
														</SelectItem>
													))}
												</SelectContent>
											</Select>
											<Button
												type="button"
												size="sm"
												disabled={busy}
												onClick={() =>
													void act(task.id, {
														action: 'accept',
														...(statusId ? { statusId } : {}),
														...(assigneeId !== 'none' ? { assigneeId } : {}),
														version: task.version
													})
												}
											>
												{t('projects.intake.accept')}
											</Button>
										</div>
										<div className="flex flex-wrap items-center gap-1.5">
											<Input
												value={note}
												onChange={(e) => setActionNotes((prev) => ({ ...prev, [task.id]: e.target.value }))}
												placeholder={t('projects.intake.note-placeholder')}
												aria-label={t('projects.intake.note-placeholder')}
												className="h-8 flex-1 text-xs"
											/>
											<Button
												type="button"
												size="sm"
												tone="outline"
												disabled={busy || !note.trim()}
												onClick={() =>
													void act(task.id, {
														action: 'request_info',
														note: note.trim(),
														version: task.version
													})
												}
											>
												{t('projects.intake.request-info')}
											</Button>
											<Button
												type="button"
												size="sm"
												tone="outline"
												disabled={busy || !note.trim()}
												onClick={() =>
													void act(task.id, {
														action: 'decline',
														reason: note.trim(),
														version: task.version
													})
												}
											>
												{t('projects.intake.decline')}
											</Button>
										</div>
										<div className="flex flex-wrap items-center gap-1.5">
											<Select
												value={target}
												onValueChange={(v) => setActionTargets((prev) => ({ ...prev, [task.id]: v }))}
											>
												<SelectTrigger
													aria-label={t('projects.intake.merge-target')}
													className="h-8 w-64 text-xs"
												>
													<SelectValue placeholder={t('projects.intake.merge-target')} />
												</SelectTrigger>
												<SelectContent>
													{mergeTargets.map((candidate) => (
														<SelectItem key={candidate.id} value={candidate.id}>
															{candidate.identifier} · {candidate.title}
														</SelectItem>
													))}
												</SelectContent>
											</Select>
											<Button
												type="button"
												size="sm"
												tone="outline"
												disabled={busy || !target}
												onClick={() =>
													void act(task.id, {
														action: 'merge',
														duplicateOfTaskId: target,
														version: task.version
													})
												}
											>
												{t('projects.intake.merge')}
											</Button>
										</div>
									</div>
								) : null}
							</li>
						)
					})}
				</ul>
			)}

			<ProjectIntakeExternalSections project={project} canManage={canManage} />
		</div>
	)
}

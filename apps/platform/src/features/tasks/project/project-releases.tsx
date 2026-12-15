import type {
	CreateRoadmapPublicationBody,
	ProjectDto,
	ProjectReleaseDto,
	ReleaseStatus,
	RoadmapPublicationDto,
	RoadmapTargetType
} from '@huriro/contracts'
import { normalizeRoadmapFieldAllowlist, PUBLIC_ROADMAP_FIELDS } from '@huriro/domain'
import { t } from '@huriro/i18n'
import { useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import { Copy, Plus, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Badge, type BadgeProps } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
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
import { useProjectAccessContext, useWorkspaceMembers } from './project-shared'

const RELEASE_STATUS_KEYS: Record<ReleaseStatus, string> = {
	planned: 'projects.releases.status.planned',
	in_progress: 'projects.releases.status.in-progress',
	frozen: 'projects.releases.status.frozen',
	released: 'projects.releases.status.released',
	cancelled: 'projects.releases.status.cancelled'
}

const RELEASE_STATUS_TONES: Record<ReleaseStatus, NonNullable<BadgeProps['tone']>> = {
	planned: 'outline',
	in_progress: 'info',
	frozen: 'warning',
	released: 'success',
	cancelled: 'secondary'
}

export function ProjectReleasesPage({ project }: { readonly project: ProjectDto }) {
	const { api } = useWorkspace()
	const engine = useSyncEngine()
	const access = useProjectAccessContext()
	const canWrite = access?.canWrite ?? true
	const canManage = access?.canManage ?? true
	const pushToast = useUiStore((s) => s.pushToast)
	const { members } = useWorkspaceMembers(api)

	const allReleases = useCollectionItems(engine.collections.projectReleases)
	const allTasks = useCollectionItems(engine.collections.tasks)
	const allViews = useCollectionItems(engine.collections.savedViews)
	const releases = useMemo(
		() =>
			allReleases
				.filter((release) => release.projectId === project.id)
				.sort((a, b) => (b.releaseDate ?? '').localeCompare(a.releaseDate ?? '')),
		[allReleases, project.id]
	)
	const projectTasks = useMemo(
		() =>
			allTasks
				.filter(
					(task) =>
						task.projectId === project.id &&
						task.deletedAt === null &&
						(task.triageStatus === 'none' || task.triageStatus === 'accepted')
				)
				.sort((a, b) => a.identifier.localeCompare(b.identifier)),
		[allTasks, project.id]
	)
	const projectViews = useMemo(
		() => allViews.filter((view) => view.projectId === null || view.projectId === project.id),
		[allViews, project.id]
	)

	const [createOpen, setCreateOpen] = useState(false)
	const [releaseName, setReleaseName] = useState('')
	const [releaseDescription, setReleaseDescription] = useState('')
	const [releaseDate, setReleaseDate] = useState('')
	const [releaseStatus, setReleaseStatus] = useState<ReleaseStatus>('planned')
	const [busy, setBusy] = useState(false)

	const [scopeRelease, setScopeRelease] = useState<ProjectReleaseDto | null>(null)
	const [scopeTaskIds, setScopeTaskIds] = useState<string[]>([])
	const [changelog, setChangelog] = useState<Awaited<
		ReturnType<typeof api.getReleaseChangelogPreview>
	> | null>(null)

	const [publications, setPublications] = useState<RoadmapPublicationDto[]>([])
	const [publicationsError, setPublicationsError] = useState(false)
	const [publicationOpen, setPublicationOpen] = useState(false)
	const [publicationName, setPublicationName] = useState('')
	const [targetType, setTargetType] = useState<RoadmapTargetType>('releases')
	const [targetReleaseId, setTargetReleaseId] = useState('')
	const [targetViewId, setTargetViewId] = useState('')
	const [allowlist, setAllowlist] = useState<string[]>(['identifier', 'title', 'status'])
	const [publicationPreview, setPublicationPreview] = useState<Awaited<
		ReturnType<typeof api.previewRoadmapPublication>
	> | null>(null)

	const loadPublications = useCallback(() => {
		void api
			.listRoadmapPublications(project.id)
			.then((rows) => {
				setPublications(rows)
				setPublicationsError(false)
			})
			.catch(() => setPublicationsError(true))
	}, [api, project.id])

	useEffect(() => {
		loadPublications()
	}, [loadPublications])

	async function refreshCollections() {
		await engine.syncNow().catch(() => {})
	}

	async function changeReleaseStatus(release: ProjectReleaseDto, status: ReleaseStatus) {
		try {
			const updated = await api.updateProjectRelease(release.id, {
				status,
				version: release.version
			})
			engine.collections.projectReleasesManaged.upsertMany([updated])
			await refreshCollections()
			pushToast({ tone: 'success', title: t('projects.releases.status-updated') })
		} catch (err) {
			pushToast({ tone: 'danger', title: err instanceof Error ? err.message : t('error.title') })
		}
	}

	function buildPublicationBody(): CreateRoadmapPublicationBody {
		const base = {
			name: publicationName.trim(),
			fieldAllowlist: normalizeRoadmapFieldAllowlist(allowlist)
		}
		return targetType === 'releases'
			? { ...base, targetType: 'releases', releaseId: targetReleaseId || null }
			: { ...base, targetType: 'view', viewId: targetViewId || null }
	}

	return (
		<div className="space-y-6 p-6">
			<header className="flex flex-wrap items-start justify-between gap-3">
				<div>
					<h2 className="text-lg font-semibold">{t('projects.releases.title')}</h2>
					<p className="text-xs text-muted-foreground">{t('projects.releases.subtitle')}</p>
				</div>
				{canWrite ? (
					<Button type="button" size="sm" className="gap-1.5" onClick={() => setCreateOpen(true)}>
						<Plus className="size-3.5" aria-hidden />
						{t('projects.releases.new')}
					</Button>
				) : null}
			</header>

			<section className="space-y-3">
				{releases.length === 0 ? (
					<EmptyState title={t('projects.releases.empty-title')} hint={t('projects.releases.empty-hint')} />
				) : (
					<ul className="space-y-3">
						{releases.map((release) => {
							const owner = members.find((member) => member.userId === release.ownerUserId)
							const locked =
								release.status === 'frozen' || release.status === 'released' || release.status === 'cancelled'
							return (
								<li key={release.id} className="space-y-2 rounded-lg border border-border p-3">
									<div className="flex flex-wrap items-start justify-between gap-2">
										<div className="min-w-0">
											<p className="flex flex-wrap items-center gap-2 text-sm font-medium">
												{release.name}
												<Badge tone={RELEASE_STATUS_TONES[release.status]}>
													{t(RELEASE_STATUS_KEYS[release.status] as never)}
												</Badge>
											</p>
											<p className="text-xs text-muted-foreground">
												{release.releaseDate
													? t('projects.releases.date-line', { date: release.releaseDate })
													: t('projects.releases.no-date')}
												{owner ? ` · ${t('projects.releases.owner-line', { name: owner.displayName })}` : ''}
											</p>
											{release.description ? (
												<p className="mt-1 text-xs text-muted-foreground">{release.description}</p>
											) : null}
											<p className="mt-1 text-xs text-muted-foreground">
												{t('projects.releases.scope-count', { count: release.taskIds.length })}
											</p>
										</div>
										{canWrite ? (
											<div className="flex flex-wrap gap-1.5">
												<Button
													type="button"
													size="sm"
													tone="outline"
													onClick={() => {
														setScopeRelease(release)
														setScopeTaskIds([...release.taskIds])
													}}
												>
													{t('projects.releases.manage-scope')}
												</Button>
												<Button
													type="button"
													size="sm"
													tone="outline"
													onClick={() => {
														void api
															.getReleaseChangelogPreview(release.id)
															.then(setChangelog)
															.catch((err) =>
																pushToast({
																	tone: 'danger',
																	title: err instanceof Error ? err.message : t('error.title')
																})
															)
													}}
												>
													{t('projects.releases.changelog')}
												</Button>
												{!locked ? (
													<>
														<Button
															type="button"
															size="sm"
															tone="outline"
															onClick={() => void changeReleaseStatus(release, 'frozen')}
														>
															{t('projects.releases.freeze')}
														</Button>
														<Button
															type="button"
															size="sm"
															tone="outline"
															onClick={() => void changeReleaseStatus(release, 'released')}
														>
															{t('projects.releases.mark-released')}
														</Button>
													</>
												) : null}
											</div>
										) : null}
									</div>
								</li>
							)
						})}
					</ul>
				)}
			</section>

			<section className="space-y-3 border-t border-border pt-5">
				<div className="flex flex-wrap items-start justify-between gap-2">
					<div>
						<h3 className="text-sm font-semibold">{t('projects.releases.roadmaps-title')}</h3>
						<p className="text-xs text-muted-foreground">{t('projects.releases.roadmaps-hint')}</p>
					</div>
					{canManage ? (
						<Button
							type="button"
							size="sm"
							className="gap-1.5"
							onClick={() => {
								setPublicationOpen(true)
								setPublicationPreview(null)
								setPublicationName('')
								setTargetReleaseId(releases[0]?.id ?? '')
								setTargetViewId(projectViews[0]?.id ?? '')
							}}
						>
							<Plus className="size-3.5" aria-hidden />
							{t('projects.releases.new-roadmap')}
						</Button>
					) : null}
				</div>
				{publicationsError ? (
					<EmptyState
						title={t('projects.releases.roadmaps-load-failed')}
						action={
							<Button type="button" size="sm" tone="outline" onClick={loadPublications}>
								{t('error.retry')}
							</Button>
						}
					/>
				) : publications.length === 0 ? (
					<EmptyState
						title={t('projects.releases.roadmaps-empty-title')}
						hint={t('projects.releases.roadmaps-empty-hint')}
					/>
				) : (
					<ul className="space-y-2">
						{publications.map((publication) => (
							<li
								key={publication.id}
								className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3"
							>
								<div className="min-w-0">
									<p className="flex flex-wrap items-center gap-2 text-sm font-medium">
										{publication.name}
										<Badge
											tone={
												publication.status === 'published'
													? 'success'
													: publication.status === 'revoked'
														? 'danger'
														: 'outline'
											}
										>
											{t(`projects.releases.publication-status.${publication.status}` as never)}
										</Badge>
									</p>
									<p className="text-xs text-muted-foreground">
										{t('projects.releases.publication-allowlist', {
											fields: publication.fieldAllowlist.join(', ')
										})}
									</p>
									{publication.status === 'published' ? (
										<p className="font-mono text-xs text-muted-foreground">/roadmap/{publication.token}</p>
									) : null}
								</div>
								{canManage ? (
									<div className="flex flex-wrap gap-1.5">
										{publication.status === 'draft' ? (
											<Button
												type="button"
												size="sm"
												onClick={() => {
													void api
														.publishRoadmapPublication(publication.id)
														.then((updated) => {
															setPublications((prev) => prev.map((p) => (p.id === updated.id ? updated : p)))
															pushToast({
																tone: 'success',
																title: t('projects.releases.published')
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
												{t('projects.releases.publish')}
											</Button>
										) : null}
										{publication.status === 'published' ? (
											<>
												<Button
													type="button"
													size="sm"
													tone="outline"
													className="gap-1"
													onClick={() => {
														const url = `${window.location.origin}/roadmap/${publication.token}`
														void navigator.clipboard.writeText(url)
														pushToast({
															tone: 'success',
															title: t('projects.releases.roadmap-link-copied')
														})
													}}
												>
													<Copy className="size-3.5" aria-hidden />
													{t('projects.releases.copy-link')}
												</Button>
												<Button
													type="button"
													size="sm"
													tone="outline"
													onClick={() => {
														void api
															.revokeRoadmapPublication(publication.id)
															.then((updated) => {
																setPublications((prev) =>
																	prev.map((p) => (p.id === updated.id ? updated : p))
																)
																pushToast({
																	tone: 'success',
																	title: t('projects.releases.revoked')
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
													{t('projects.releases.revoke')}
												</Button>
											</>
										) : null}
										<Button
											type="button"
											size="sm"
											tone="ghost"
											aria-label={t('projects.releases.delete-publication', {
												name: publication.name
											})}
											onClick={() => {
												// Publications are drafts/published snapshots; revocation is the safe removal path.
												if (publication.status === 'published') {
													void api.revokeRoadmapPublication(publication.id).then((updated) => {
														setPublications((prev) => prev.map((p) => (p.id === updated.id ? updated : p)))
													})
												} else {
													setPublications((prev) => prev.filter((p) => p.id !== publication.id))
												}
											}}
										>
											<Trash2 className="size-3.5" aria-hidden />
										</Button>
									</div>
								) : null}
							</li>
						))}
					</ul>
				)}
			</section>

			<Dialog open={createOpen} onOpenChange={setCreateOpen}>
				<DialogContent className="max-w-md">
					<DialogHeader>
						<DialogTitle>{t('projects.releases.new')}</DialogTitle>
						<DialogDescription>{t('projects.releases.new-hint')}</DialogDescription>
					</DialogHeader>
					<div className="space-y-3">
						<div className="space-y-1">
							<label htmlFor="release-name" className="text-xs font-medium">
								{t('projects.releases.name')}
							</label>
							<Input
								id="release-name"
								value={releaseName}
								onChange={(ev) => setReleaseName(ev.target.value)}
							/>
						</div>
						<div className="space-y-1">
							<label htmlFor="release-description" className="text-xs font-medium">
								{t('projects.releases.description')}
							</label>
							<Textarea
								id="release-description"
								value={releaseDescription}
								onChange={(ev) => setReleaseDescription(ev.target.value)}
								rows={2}
							/>
						</div>
						<div className="grid grid-cols-2 gap-2">
							<div className="space-y-1">
								<label htmlFor="release-date" className="text-xs font-medium">
									{t('projects.releases.release-date')}
								</label>
								<Input
									id="release-date"
									type="date"
									value={releaseDate}
									onChange={(ev) => setReleaseDate(ev.target.value)}
								/>
							</div>
							<div className="space-y-1">
								<span className="text-xs font-medium">{t('projects.releases.status-label')}</span>
								<Select
									value={releaseStatus}
									onValueChange={(value) => setReleaseStatus(value as ReleaseStatus)}
								>
									<SelectTrigger aria-label={t('projects.releases.status-label')}>
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										{(['planned', 'in_progress'] as const).map((status) => (
											<SelectItem key={status} value={status}>
												{t(RELEASE_STATUS_KEYS[status] as never)}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							</div>
						</div>
					</div>
					<DialogFooter>
						<Button type="button" tone="outline" onClick={() => setCreateOpen(false)}>
							{t('common.cancel')}
						</Button>
						<Button
							type="button"
							loading={busy}
							disabled={!releaseName.trim()}
							onClick={() => {
								setBusy(true)
								void api
									.createProjectRelease(project.id, {
										name: releaseName.trim(),
										description: releaseDescription.trim(),
										status: releaseStatus,
										...(releaseDate ? { releaseDate } : {})
									})
									.then(async (created) => {
										engine.collections.projectReleasesManaged.upsertMany([created])
										await refreshCollections()
										setCreateOpen(false)
										setReleaseName('')
										setReleaseDescription('')
										setReleaseDate('')
										pushToast({ tone: 'success', title: t('projects.releases.created') })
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

			<Dialog
				open={scopeRelease !== null}
				onOpenChange={(open) => {
					if (!open) setScopeRelease(null)
				}}
			>
				<DialogContent className="max-w-lg">
					<DialogHeader>
						<DialogTitle>{t('projects.releases.scope-title')}</DialogTitle>
						<DialogDescription>{scopeRelease?.name}</DialogDescription>
					</DialogHeader>
					<div className="max-h-72 space-y-2 overflow-y-auto">
						{projectTasks.map((task) => {
							const checked = scopeTaskIds.includes(task.id)
							return (
								<span key={task.id} className="flex items-center gap-2 text-xs">
									<Checkbox
										aria-label={`${task.identifier} ${task.title}`}
										checked={checked}
										onCheckedChange={() =>
											setScopeTaskIds((prev) =>
												prev.includes(task.id) ? prev.filter((id) => id !== task.id) : [...prev, task.id]
											)
										}
									/>
									<span className="font-mono text-muted-foreground">{task.identifier}</span>
									<span className="truncate">{task.title}</span>
								</span>
							)
						})}
					</div>
					<DialogFooter>
						<Button type="button" tone="outline" onClick={() => setScopeRelease(null)}>
							{t('common.cancel')}
						</Button>
						<Button
							type="button"
							disabled={!scopeRelease}
							onClick={() => {
								if (!scopeRelease) return
								void api
									.setReleaseTasks(scopeRelease.id, {
										taskIds: scopeTaskIds,
										version: scopeRelease.version
									})
									.then(async (updated) => {
										engine.collections.projectReleasesManaged.upsertMany([updated])
										await refreshCollections()
										setScopeRelease(null)
										pushToast({ tone: 'success', title: t('projects.releases.scope-saved') })
									})
									.catch((err) =>
										pushToast({
											tone: 'danger',
											title: err instanceof Error ? err.message : t('error.title')
										})
									)
							}}
						>
							{t('common.save')}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			<Dialog
				open={changelog !== null}
				onOpenChange={(open) => {
					if (!open) setChangelog(null)
				}}
			>
				<DialogContent className="max-w-lg">
					<DialogHeader>
						<DialogTitle>{t('projects.releases.changelog-title')}</DialogTitle>
						<DialogDescription>
							{changelog
								? t('projects.releases.changelog-summary', {
										entries: changelog.entries.length,
										excluded: changelog.excludedOpen
									})
								: ''}
						</DialogDescription>
					</DialogHeader>
					<pre className="max-h-72 overflow-auto rounded-md border border-border bg-muted/40 p-3 text-xs whitespace-pre-wrap">
						{changelog?.markdown || t('projects.releases.changelog-empty')}
					</pre>
					<DialogFooter>
						<Button type="button" tone="outline" onClick={() => setChangelog(null)}>
							{t('common.close')}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			<Dialog open={publicationOpen} onOpenChange={setPublicationOpen}>
				<DialogContent className="max-w-lg">
					<DialogHeader>
						<DialogTitle>{t('projects.releases.new-roadmap')}</DialogTitle>
						<DialogDescription>{t('projects.releases.new-roadmap-hint')}</DialogDescription>
					</DialogHeader>
					<div className="space-y-3">
						<div className="space-y-1">
							<label htmlFor="publication-name" className="text-xs font-medium">
								{t('projects.releases.roadmap-name')}
							</label>
							<Input
								id="publication-name"
								value={publicationName}
								onChange={(ev) => {
									setPublicationName(ev.target.value)
									setPublicationPreview(null)
								}}
							/>
						</div>
						<div className="grid grid-cols-2 gap-2">
							<div className="space-y-1">
								<span className="text-xs font-medium">{t('projects.releases.target-type')}</span>
								<Select
									value={targetType}
									onValueChange={(value) => {
										setTargetType(value as RoadmapTargetType)
										setPublicationPreview(null)
									}}
								>
									<SelectTrigger aria-label={t('projects.releases.target-type')}>
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="releases">{t('projects.releases.target.releases')}</SelectItem>
										<SelectItem value="view">{t('projects.releases.target.view')}</SelectItem>
									</SelectContent>
								</Select>
							</div>
							{targetType === 'releases' ? (
								<div className="space-y-1">
									<span className="text-xs font-medium">{t('projects.releases.target-release')}</span>
									<Select value={targetReleaseId} onValueChange={setTargetReleaseId}>
										<SelectTrigger aria-label={t('projects.releases.target-release')}>
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											{releases.map((release) => (
												<SelectItem key={release.id} value={release.id}>
													{release.name}
												</SelectItem>
											))}
										</SelectContent>
									</Select>
								</div>
							) : (
								<div className="space-y-1">
									<span className="text-xs font-medium">{t('projects.releases.target-view')}</span>
									<Select value={targetViewId} onValueChange={setTargetViewId}>
										<SelectTrigger aria-label={t('projects.releases.target-view')}>
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											{projectViews.map((view) => (
												<SelectItem key={view.id} value={view.id}>
													{view.name}
												</SelectItem>
											))}
										</SelectContent>
									</Select>
								</div>
							)}
						</div>
						<fieldset className="space-y-1">
							<legend className="text-xs font-medium">{t('projects.releases.allowlist')}</legend>
							<p className="text-xs text-muted-foreground">{t('projects.releases.allowlist-hint')}</p>
							<div className="flex flex-wrap gap-3">
								{PUBLIC_ROADMAP_FIELDS.map((field) => (
									<span key={field} className="flex items-center gap-1.5 text-xs">
										<Checkbox
											aria-label={field}
											checked={allowlist.includes(field)}
											onCheckedChange={() => {
												setAllowlist((prev) =>
													prev.includes(field) ? prev.filter((item) => item !== field) : [...prev, field]
												)
												setPublicationPreview(null)
											}}
										/>
										<span>{field}</span>
									</span>
								))}
							</div>
						</fieldset>
						{publicationPreview ? (
							<div className="space-y-1 rounded-md border border-border bg-muted/30 p-2 text-xs">
								<p className="font-medium">
									{t('projects.releases.preview-counts', {
										tasks: (publicationPreview.projection['tasks'] as unknown[] | undefined)?.length ?? 0,
										releases:
											(publicationPreview.projection['releases'] as unknown[] | undefined)?.length ?? 0
									})}
								</p>
								<p className="text-muted-foreground">
									{t('projects.releases.preview-fields', {
										fields: publicationPreview.fieldAllowlist.join(', ') || '—'
									})}
								</p>
								{publicationPreview.ignoredFields.length > 0 ? (
									<p role="alert" className="text-warning">
										{t('projects.releases.preview-ignored', {
											fields: publicationPreview.ignoredFields.join(', ')
										})}
									</p>
								) : null}
							</div>
						) : null}
					</div>
					<DialogFooter>
						<Button type="button" tone="outline" onClick={() => setPublicationOpen(false)}>
							{t('common.cancel')}
						</Button>
						<Button
							type="button"
							tone="secondary"
							disabled={!publicationName.trim()}
							onClick={() => {
								const body = buildPublicationBody()
								void api
									.previewRoadmapPublication(project.id, {
										targetType: body.targetType,
										releaseId: body.targetType === 'releases' ? (body.releaseId ?? null) : null,
										viewId: body.targetType === 'view' ? (body.viewId ?? null) : null,
										fieldAllowlist: body.fieldAllowlist
									})
									.then(setPublicationPreview)
									.catch((err) =>
										pushToast({
											tone: 'danger',
											title: err instanceof Error ? err.message : t('error.title')
										})
									)
							}}
						>
							{t('projects.releases.preview')}
						</Button>
						<Button
							type="button"
							disabled={!publicationName.trim() || allowlist.length === 0}
							onClick={() => {
								const body = buildPublicationBody()
								void api
									.createRoadmapPublication(project.id, body)
									.then((created) => {
										setPublications((prev) => [created, ...prev])
										setPublicationOpen(false)
										pushToast({ tone: 'success', title: t('projects.releases.roadmap-created') })
									})
									.catch((err) =>
										pushToast({
											tone: 'danger',
											title: err instanceof Error ? err.message : t('error.title')
										})
									)
							}}
						>
							{t('projects.releases.save-draft')}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</div>
	)
}

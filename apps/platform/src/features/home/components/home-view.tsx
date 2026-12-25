import type { DocPageDto, NotificationDto, ProjectStatusDto, TaskDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import { Bell, FileText, FolderKanban, UserPlus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { StatusIcon } from '@/features/tasks/components/priority-status-badge'
import { InlineTemplateStrip } from '@/features/templates/components/inline-template-strip'
import { navigateToDoc, navigateToMail, navigateToSettingsSection } from '@/lib/navigation'
import { useWorkspace } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'

function getGreetingKey(hour: number) {
	if (hour < 12) return 'home.greeting.morning' as const
	if (hour < 17) return 'home.greeting.afternoon' as const
	return 'home.greeting.evening' as const
}

function getFirstName(displayName: string): string {
	const cleaned = displayName.replace(/\s*\(.*?\)\s*/g, '').trim()
	return cleaned.split(/\s+/)[0] || displayName
}

function formatRelativeShort(iso: string, nowMs: number): string {
	const ts = Date.parse(iso)
	if (Number.isNaN(ts)) return ''
	const diffMins = Math.max(0, Math.floor((nowMs - ts) / 60_000))
	if (diffMins < 60) return `${Math.max(1, diffMins)}m`
	const diffHours = Math.floor(diffMins / 60)
	if (diffHours < 24) return `${diffHours}h`
	const diffDays = Math.floor(diffHours / 24)
	return `${diffDays}d`
}

function formatDueLabel(dueIso: string | null, nowMs: number): string {
	if (!dueIso) return ''
	const dueDate = new Date(dueIso)
	if (Number.isNaN(dueDate.getTime())) return ''
	const todayStart = new Date(nowMs)
	todayStart.setHours(0, 0, 0, 0)
	const dueStart = new Date(dueDate)
	dueStart.setHours(0, 0, 0, 0)
	const dayDiff = Math.round((dueStart.getTime() - todayStart.getTime()) / 86_400_000)
	if (dayDiff === 0) return t('home.due.today')
	if (dayDiff === 1) return t('home.due.tomorrow')
	return new Intl.DateTimeFormat(undefined, {
		weekday: 'short',
		month: 'short',
		day: 'numeric'
	}).format(dueDate)
}

const FEATURED_STARTER_KIT_CHIPS = [
	{
		id: 'kit-product-launch',
		title: 'Product Launch OS',
		subtitle: 'Product Launch Hub (PRD) · Board · DB',
		emoji: '🚀',
		badge: 'Kit'
	},
	{
		id: 'kit-engineering-sprint',
		title: 'Engineering Delivery Kit',
		subtitle: 'Engineering Delivery Hub (RFC) · Board · DB',
		emoji: '⚙️',
		badge: 'Kit'
	},
	{
		id: 'kit-sales-engine',
		title: 'Revenue & Sales CRM Kit',
		subtitle: 'Revenue & Sales Hub · Board · DB',
		emoji: '💼',
		badge: 'Kit'
	},
	{
		id: 'kit-quarterly-planning',
		title: 'Quarterly Strategy & OKR Kit',
		subtitle: 'Quarterly Strategy & OKRs · Board · DB',
		emoji: '🎯',
		badge: 'Kit'
	}
] as const

export function HomeView() {
	const { userDisplayName, workspaceName, isPreview, api } = useWorkspace()
	const engine = useSyncEngine()
	const [launchingKitId, setLaunchingKitId] = useState<string | null>(null)
	const openTemplateGallery = useUiStore((s) => s.openTemplateGallery)
	const pushToast = useUiStore((s) => s.pushToast)

	const projects = useCollectionItems(engine.collections.projects)
	const tasks = useCollectionItems(engine.collections.tasks)
	const statuses = useCollectionItems(engine.collections.projectStatuses)
	const notifications = useCollectionItems(engine.collections.notifications)
	const docPages = useCollectionItems(engine.collections.docPages)
	const isBrandNewWorkspace =
		!isPreview && projects.length === 0 && tasks.length === 0 && docPages.length === 0

	const setDestination = useUiStore((s) => s.setDestination)
	const setTasksPreset = useUiStore((s) => s.setTasksPreset)
	const selectTask = useUiStore((s) => s.selectTask)

	const nowMs = Date.now()
	const greetingKey = getGreetingKey(new Date(nowMs).getHours())
	const firstName = getFirstName(userDisplayName)

	const statusesById = useMemo(
		() => new Map<string, ProjectStatusDto>(statuses.map((s) => [s.id, s])),
		[statuses]
	)

	const { dueTasks, dueCount } = useMemo(() => {
		const openTasks = tasks.filter((i) => i.deletedAt === null && i.closedAt === null)
		const weekEnd = nowMs + 7 * 86_400_000
		const withDueInWindow = openTasks
			.filter((i) => {
				if (!i.dueDate) return false
				const ms = Date.parse(i.dueDate)
				return !Number.isNaN(ms) && ms <= weekEnd
			})
			.sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''))

		if (withDueInWindow.length > 0) {
			return { dueTasks: withDueInWindow.slice(0, 6), dueCount: withDueInWindow.length }
		}
		return { dueTasks: openTasks.slice(0, 6), dueCount: openTasks.length }
	}, [tasks, nowMs])

	const unreadNotifications = useMemo<readonly NotificationDto[]>(() => {
		return notifications
			.filter((n) => n.archivedAt === null && n.readAt === null)
			.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
	}, [notifications])

	const recentDocs = useMemo<readonly DocPageDto[]>(() => {
		return docPages
			.filter((p) => p.archivedAt === null && !p.isTemplate)
			.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
			.slice(0, 7)
	}, [docPages])

	function handleOpenTask(task: TaskDto) {
		setDestination('tasks')
		selectTask(task.id, true)
	}

	function handleOpenNotification(n: NotificationDto) {
		void engine.markNotificationRead(n.id)
		if (n.entityType === 'task') {
			setDestination('tasks')
			selectTask(n.entityId, true)
			return
		}
		if (n.entityType === 'doc_page') {
			const slug =
				typeof n.metadata['slug'] === 'string'
					? n.metadata['slug']
					: engine.collections.docPages.get(n.entityId)?.slug
			if (slug) {
				navigateToDoc(slug)
				return
			}
			setDestination('docs')
			return
		}
		if (n.entityType === 'mail_conversation') {
			navigateToMail(n.entityId)
			return
		}
		setDestination('inbox')
	}

	const starterKitChips = FEATURED_STARTER_KIT_CHIPS

	async function handleLaunchKit(kitId: string) {
		if (launchingKitId || !api.instantiateStarterKit) return
		setLaunchingKitId(kitId)
		try {
			const res = await api.instantiateStarterKit({ kitId, includeSampleContent: true })
			engine.collections.docPagesManaged.upsertMany(res.pages)
			engine.collections.docDatabasesManaged.upsertMany(res.databases.map((d) => d.database))
			engine.collections.docDatabasePropertiesManaged.upsertMany(res.databases.flatMap((d) => d.properties))
			engine.collections.docDatabaseViewsManaged.upsertMany(res.databases.flatMap((d) => d.views))
			pushToast({ tone: 'success', title: `Created "${res.hubPage.title}"` })
			navigateToDoc(res.hubPage.slug)
		} catch (err) {
			pushToast({
				tone: 'danger',
				title: 'Could not launch starter kit',
				description: err instanceof Error ? err.message : undefined
			})
		} finally {
			setLaunchingKitId(null)
		}
	}

	return (
		<div className="mx-auto w-full max-w-5xl px-6 py-8 md:px-10 md:py-12">
			<header className="mb-8 space-y-1">
				<h1 className="text-2xl font-semibold tracking-tight text-foreground">
					{t(greetingKey, { name: firstName })}
				</h1>
				<p className="text-sm text-muted-foreground tnum">
					{t('home.summary', { tasks: dueCount, unread: unreadNotifications.length })}
				</p>
			</header>

			{isBrandNewWorkspace ? (
				<section
					aria-label={t('home.welcome.title', { workspace: workspaceName })}
					className="mb-6 rounded-xl border border-primary/20 bg-primary/5 p-5 shadow-(--shadow-1)"
				>
					<div className="space-y-1">
						<h2 className="text-base font-semibold text-foreground">
							{t('home.welcome.title', { workspace: workspaceName })}
						</h2>
						<p className="text-sm text-muted-foreground">{t('home.welcome.subtitle')}</p>
					</div>
					<div className="mt-4 flex flex-wrap gap-2">
						<Button type="button" size="sm" onClick={() => setDestination('tasks')}>
							<FolderKanban className="size-3.5" aria-hidden />
							<span>{t('home.welcome.action.project')}</span>
						</Button>
						<Button type="button" size="sm" tone="outline" onClick={() => setDestination('docs')}>
							<FileText className="size-3.5" aria-hidden />
							<span>{t('home.welcome.action.doc')}</span>
						</Button>
						<Button
							type="button"
							size="sm"
							tone="outline"
							onClick={() => navigateToSettingsSection('members')}
						>
							<UserPlus className="size-3.5" aria-hidden />
							<span>{t('home.welcome.action.invite')}</span>
						</Button>
					</div>
				</section>
			) : null}

			<div className="mb-6">
				<InlineTemplateStrip
					title={t('templates.home.title')}
					subtitle={t('templates.home.subtitle')}
					items={starterKitChips}
					browseLabel={t('templates.home.browse-all')}
					onSelect={(kitId) => void handleLaunchKit(kitId)}
					onBrowseAll={() => openTemplateGallery({ tab: 'kits' })}
				/>
			</div>

			<div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
				{/* Due this week */}
				<section
					aria-label={t('home.due-this-week')}
					className="flex flex-col overflow-hidden rounded-xl border border-border bg-card shadow-(--shadow-1)"
				>
					<div className="flex items-center justify-between border-b border-border px-4 py-3">
						<h2 className="text-sm font-semibold text-card-foreground">{t('home.due-this-week')}</h2>
						<button
							type="button"
							onClick={() => {
								setTasksPreset('this-week')
								setDestination('tasks')
							}}
							className="text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
						>
							{t('home.view-all')}
						</button>
					</div>

					{dueTasks.length === 0 ? (
						<p className="px-4 py-6 text-sm text-muted-foreground">{t('home.empty.tasks')}</p>
					) : (
						<ul className="divide-y divide-border/70">
							{dueTasks.map((task) => {
								const status = statusesById.get(task.statusId)
								const dueLabel = formatDueLabel(task.dueDate, nowMs)
								return (
									<li key={task.id}>
										<button
											type="button"
											onClick={() => handleOpenTask(task)}
											className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left transition-colors hover:bg-accent/50"
										>
											<StatusIcon category={status?.category ?? 'unstarted'} />
											<span className="shrink-0 font-mono text-xs text-muted-foreground tnum">
												{task.identifier}
											</span>
											<span className="min-w-0 flex-1 truncate text-sm text-foreground">{task.title}</span>
											{dueLabel ? (
												<span className="shrink-0 text-xs text-muted-foreground tnum">{dueLabel}</span>
											) : null}
										</button>
									</li>
								)
							})}
						</ul>
					)}
				</section>

				{/* Unread in Inbox */}
				<section
					aria-label={t('home.unread-inbox')}
					className="flex flex-col overflow-hidden rounded-xl border border-border bg-card shadow-(--shadow-1)"
				>
					<div className="flex items-center justify-between border-b border-border px-4 py-3">
						<h2 className="text-sm font-semibold text-card-foreground">{t('home.unread-inbox')}</h2>
						<button
							type="button"
							onClick={() => setDestination('inbox')}
							className="text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
						>
							{t('home.view-all')}
						</button>
					</div>

					{unreadNotifications.length === 0 ? (
						<p className="px-4 py-6 text-sm text-muted-foreground">{t('home.empty.inbox')}</p>
					) : (
						<ul className="divide-y divide-border/70">
							{unreadNotifications.slice(0, 6).map((n) => (
								<li key={n.id}>
									<button
										type="button"
										onClick={() => handleOpenNotification(n)}
										className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left transition-colors hover:bg-accent/50"
									>
										<Bell className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
										<span className="min-w-0 flex-1 truncate text-sm text-foreground">{n.title}</span>
										<span className="shrink-0 text-xs text-muted-foreground tnum">
											{formatRelativeShort(n.createdAt, nowMs)}
										</span>
									</button>
								</li>
							))}
						</ul>
					)}
				</section>

				{/* Recently updated docs */}
				<section
					aria-label={t('home.recent-docs')}
					className="flex flex-col overflow-hidden rounded-xl border border-border bg-card shadow-(--shadow-1)"
				>
					<div className="flex items-center justify-between border-b border-border px-4 py-3">
						<h2 className="text-sm font-semibold text-card-foreground">{t('home.recent-docs')}</h2>
						<button
							type="button"
							onClick={() => setDestination('docs')}
							className="text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
						>
							{t('home.view-all')}
						</button>
					</div>

					{recentDocs.length === 0 ? (
						<p className="px-4 py-6 text-sm text-muted-foreground">{t('home.empty.docs')}</p>
					) : (
						<ul className="divide-y divide-border/70">
							{recentDocs.map((doc) => (
								<li key={doc.id}>
									<button
										type="button"
										onClick={() => navigateToDoc(doc.slug)}
										className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left transition-colors hover:bg-accent/50"
									>
										<span className="flex size-4 shrink-0 items-center justify-center text-sm" aria-hidden>
											{doc.icon ?? <FileText className="size-3.5 text-muted-foreground" />}
										</span>
										<span className="min-w-0 flex-1 truncate text-sm text-foreground">{doc.title}</span>
										<span className="shrink-0 text-xs text-muted-foreground tnum">
											{formatRelativeShort(doc.updatedAt, nowMs)}
										</span>
									</button>
								</li>
							))}
						</ul>
					)}
				</section>
			</div>
		</div>
	)
}

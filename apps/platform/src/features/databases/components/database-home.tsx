import { t } from '@huriro/i18n'
import { useCollectionItems } from '@huriro/sync-client'
import { useNavigate } from '@tanstack/react-router'
import { Database, LayoutTemplate, Plus, Rows3 } from 'lucide-react'
import { type FormEvent, useEffect, useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
	Dialog,
	DialogContent,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { InlineTemplateStrip } from '@/features/templates/components/inline-template-strip'
import { useWorkspace } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'

const POPULAR_DB_TEMPLATE_CHIPS = [
	{
		id: 'sales-crm',
		title: 'Sales CRM',
		subtitle: '2 linked tables',
		emoji: '💼',
		badge: 'Paired'
	},
	{
		id: 'product-roadmap',
		title: 'Product Roadmap',
		subtitle: 'Formulas · Timeline',
		emoji: '🗺️'
	},
	{
		id: 'okr-tracker',
		title: 'Company OKRs',
		subtitle: '2 linked tables',
		emoji: '🎯',
		badge: 'Paired'
	},
	{
		id: 'bug-issue-tracker',
		title: 'Bug & Issue Tracker',
		subtitle: 'Formulas · Filtered List',
		emoji: '🐞'
	},
	{
		id: 'content-calendar',
		title: 'Content Calendar',
		subtitle: 'Calendar · Board',
		emoji: '🗓️'
	}
] as const

/** Standalone database index: full-page databases are first-class docs surfaces,
 * not only blocks embedded inside another page. */
export function DatabaseHome() {
	const { engine, api } = useWorkspace()
	const navigate = useNavigate()
	const pushToast = useUiStore((state) => state.pushToast)
	const openTemplateGallery = useUiStore((state) => state.openTemplateGallery)
	const databases = useCollectionItems(engine.collections.docDatabases)
	const rows = useCollectionItems(engine.collections.docDatabaseRows)
	const [open, setOpen] = useState(false)
	const [title, setTitle] = useState('')
	const [busy, setBusy] = useState(false)
	const [tplBusyId, setTplBusyId] = useState<string | null>(null)
	const [loading, setLoading] = useState(false)
	const [loadError, setLoadError] = useState<string | null>(null)

	useEffect(() => {
		if (!api.listDocDatabases) return
		let cancelled = false
		setLoading(true)
		setLoadError(null)
		void api
			.listDocDatabases()
			.then((items) => {
				if (!cancelled && items.length > 0) {
					engine.collections.docDatabasesManaged.upsertMany(items)
				}
			})
			.catch((error: unknown) => {
				if (!cancelled) {
					setLoadError(error instanceof Error ? error.message : t('databases.error.load'))
				}
			})
			.finally(() => {
				if (!cancelled) setLoading(false)
			})
		return () => {
			cancelled = true
		}
	}, [api, engine])

	const activeDatabases = useMemo(
		() => [...databases].filter((d) => !d.isTemplate).sort((a, b) => a.title.localeCompare(b.title)),
		[databases]
	)
	const workspaceTemplates = useMemo(
		() => [...databases].filter((d) => d.isTemplate).sort((a, b) => a.title.localeCompare(b.title)),
		[databases]
	)
	const rowCounts = useMemo(() => {
		const counts = new Map<string, number>()
		for (const row of rows) {
			if (row.archivedAt === null) counts.set(row.databaseId, (counts.get(row.databaseId) ?? 0) + 1)
		}
		return counts
	}, [rows])

	const popularChips = POPULAR_DB_TEMPLATE_CHIPS

	async function handleCreate(event: FormEvent) {
		event.preventDefault()
		if (busy || !title.trim()) return
		setBusy(true)
		try {
			const detail = await engine.createDocDatabase({ title: title.trim(), isInline: false })
			setOpen(false)
			setTitle('')
			void navigate({ to: '/docs/databases/$databaseId', params: { databaseId: detail.database.id } })
		} catch (error) {
			pushToast({
				tone: 'danger',
				title: t('databases.error.create-database'),
				description: error instanceof Error ? error.message : undefined
			})
		} finally {
			setBusy(false)
		}
	}

	async function handleUseTemplate(templateId: string) {
		if (tplBusyId || !api.instantiateDatabaseTemplate) return
		setTplBusyId(templateId)
		try {
			const res = await api.instantiateDatabaseTemplate({
				templateId,
				includeSampleContent: true
			})
			engine.collections.docDatabasesManaged.upsertMany(res.databases.map((d) => d.database))
			engine.collections.docDatabasePropertiesManaged.upsertMany(res.databases.flatMap((d) => d.properties))
			engine.collections.docDatabaseViewsManaged.upsertMany(res.databases.flatMap((d) => d.views))
			void navigate({
				to: '/docs/databases/$databaseId',
				params: { databaseId: res.primaryDatabaseId }
			})
		} catch (error) {
			pushToast({
				tone: 'danger',
				title: t('databases.error.create-database'),
				description: error instanceof Error ? error.message : undefined
			})
		} finally {
			setTplBusyId(null)
		}
	}

	return (
		<main className="mx-auto w-full max-w-6xl space-y-5 p-6">
			<header className="flex flex-wrap items-center justify-between gap-3">
				<div className="space-y-1">
					<h1 className="flex items-center gap-2 font-semibold text-2xl tracking-tight">
						<Database className="size-6 text-primary" aria-hidden />
						{t('databases.home.title')}
					</h1>
					<p className="text-muted-foreground text-sm">{t('databases.home.description')}</p>
				</div>
				<div className="flex flex-wrap items-center gap-2">
					<Button
						type="button"
						size="sm"
						tone="outline"
						onClick={() => openTemplateGallery({ tab: 'databases' })}
					>
						<LayoutTemplate className="size-4" aria-hidden />
						{t('databases.template.browse')}
					</Button>
					<Dialog open={open} onOpenChange={setOpen}>
						<DialogTrigger asChild>
							<Button type="button" size="sm">
								<Plus className="size-4" aria-hidden />
								{t('databases.home.new')}
							</Button>
						</DialogTrigger>
						<DialogContent>
							<DialogHeader>
								<DialogTitle>{t('databases.home.new-title')}</DialogTitle>
							</DialogHeader>
							<form onSubmit={(event) => void handleCreate(event)} className="space-y-3">
								<Input
									aria-label={t('databases.home.name')}
									value={title}
									onChange={(event) => setTitle(event.target.value)}
									placeholder={t('databases.home.name-placeholder')}
								/>
								<DialogFooter>
									<Button type="submit" disabled={busy || !title.trim()}>
										{t('common.save')}
									</Button>
								</DialogFooter>
							</form>
						</DialogContent>
					</Dialog>
				</div>
			</header>

			{loadError ? (
				<Card className="border-destructive/40 bg-destructive/5 p-3 text-destructive text-sm" role="alert">
					{loadError}
				</Card>
			) : null}

			{loading && activeDatabases.length === 0 ? (
				<Card className="flex flex-col items-center gap-2 border-dashed p-10 text-center text-muted-foreground text-sm">
					{t('databases.home.title')}…
				</Card>
			) : activeDatabases.length === 0 ? (
				<Card className="flex flex-col items-center gap-2 border-dashed p-10 text-center">
					<Database className="size-8 text-muted-foreground" aria-hidden />
					<h2 className="font-medium">{t('databases.home.empty-title')}</h2>
					<p className="max-w-md text-muted-foreground text-sm">{t('databases.home.empty-description')}</p>
				</Card>
			) : (
				<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
					{activeDatabases.map((database) => (
						<button
							key={database.id}
							type="button"
							onClick={() =>
								void navigate({ to: '/docs/databases/$databaseId', params: { databaseId: database.id } })
							}
							className="rounded-xl border border-border bg-card p-4 text-left shadow-(--shadow-1) transition-colors hover:border-primary/40 hover:bg-accent/40"
						>
							<div className="flex items-start justify-between gap-3">
								<div className="min-w-0">
									<h2 className="truncate font-medium">
										{database.icon ? `${database.icon} ` : ''}
										{database.title}
									</h2>
									<p className="mt-1 flex items-center gap-1 text-muted-foreground text-xs">
										<Rows3 className="size-3.5" aria-hidden />
										{t('databases.home.row-count', { count: rowCounts.get(database.id) ?? 0 })}
									</p>
								</div>
								{database.isInline ? (
									<Badge tone="outline">{t('databases.home.inline')}</Badge>
								) : (
									<Badge tone="secondary">{t('databases.home.full-page')}</Badge>
								)}
							</div>
						</button>
					))}
				</div>
			)}

			{workspaceTemplates.length > 0 ? (
				<section className="space-y-2.5">
					<h2 className="font-semibold text-sm text-foreground">{t('databases.template.workspace-title')}</h2>
					<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
						{workspaceTemplates.map((tpl) => (
							<div
								key={tpl.id}
								className="flex items-center justify-between gap-3 rounded-xl border border-dashed border-border bg-muted/20 p-3.5"
							>
								<div className="min-w-0">
									<div className="flex items-center gap-1.5">
										<span className="truncate font-medium text-sm">
											{tpl.icon ? `${tpl.icon} ` : ''}
											{tpl.title}
										</span>
										<Badge tone="secondary" className="text-[10px]">
											Template
										</Badge>
									</div>
								</div>
								<Button
									type="button"
									size="sm"
									tone="outline"
									disabled={tplBusyId !== null}
									loading={tplBusyId === tpl.id}
									onClick={() => void handleUseTemplate(tpl.id)}
									className="h-7 shrink-0 text-xs"
								>
									{t('databases.template.use')}
								</Button>
							</div>
						))}
					</div>
				</section>
			) : null}

			<InlineTemplateStrip
				title={t('databases.template.popular-title')}
				items={popularChips}
				browseLabel={t('databases.template.browse-all')}
				compact
				onSelect={(id) => void handleUseTemplate(id)}
				onBrowseAll={() => openTemplateGallery({ tab: 'databases' })}
			/>
		</main>
	)
}

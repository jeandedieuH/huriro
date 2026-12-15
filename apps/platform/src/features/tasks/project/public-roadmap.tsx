import type { PublicRoadmapResponseDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { Badge } from '@/components/ui/badge'

function formatFieldValue(value: unknown): string {
	if (value === null || value === undefined || value === '') return '—'
	if (typeof value === 'object') return JSON.stringify(value)
	return String(value)
}

export function PublicRoadmapView({ roadmap }: { readonly roadmap: PublicRoadmapResponseDto | null }) {
	if (!roadmap) {
		return (
			<main className="mx-auto flex min-h-dvh max-w-2xl flex-col items-center justify-center p-8 text-center">
				<h1 className="text-xl font-semibold text-foreground">{t('public.roadmap.not-found')}</h1>
			</main>
		)
	}
	const columns = roadmap.fieldAllowlist
	const releases = roadmap.releases as Array<Record<string, unknown>>
	const tasks = roadmap.tasks as Array<Record<string, unknown>>
	return (
		<main className="mx-auto min-h-dvh max-w-5xl space-y-8 p-6">
			<header className="space-y-2 border-b border-border pb-4">
				<Badge tone="outline">{t('public.roadmap.badge')}</Badge>
				<h1 className="text-2xl font-bold tracking-tight">{roadmap.projectName}</h1>
				<p className="text-xs text-muted-foreground">{t('public.roadmap.subtitle')}</p>
			</header>

			{releases.length > 0 ? (
				<section className="space-y-3">
					<h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
						{t('public.roadmap.releases')}
					</h2>
					<ul className="grid gap-3 sm:grid-cols-2">
						{releases.map((release, index) => (
							<li
								key={String(release['id'] ?? index)}
								className="rounded-xl border border-border bg-card p-4"
							>
								<p className="font-medium">{formatFieldValue(release['name'])}</p>
								<p className="mt-1 text-xs text-muted-foreground">
									{t('public.roadmap.release-line', {
										status: formatFieldValue(release['status']),
										date: formatFieldValue(release['releaseDate'])
									})}
								</p>
							</li>
						))}
					</ul>
				</section>
			) : null}

			<section className="space-y-3">
				<h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
					{t('public.roadmap.tasks')}
				</h2>
				{tasks.length === 0 ? (
					<p className="text-sm text-muted-foreground">{t('public.roadmap.empty')}</p>
				) : (
					<div className="overflow-x-auto rounded-xl border border-border">
						<table className="w-full text-left text-xs">
							<caption className="sr-only">{t('public.roadmap.tasks')}</caption>
							<thead className="bg-muted/40 text-muted-foreground">
								<tr>
									{columns.map((column) => (
										<th key={column} scope="col" className="px-3 py-2 font-medium">
											{t(`public.roadmap.field.${column}` as never)}
										</th>
									))}
								</tr>
							</thead>
							<tbody>
								{tasks.map((task, index) => (
									<tr key={String(task['identifier'] ?? index)} className="border-t border-border">
										{columns.map((column) => (
											<td key={column} className="px-3 py-2">
												{formatFieldValue(task[column])}
											</td>
										))}
									</tr>
								))}
							</tbody>
						</table>
					</div>
				)}
			</section>
		</main>
	)
}

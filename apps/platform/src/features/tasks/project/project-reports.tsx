import type {
	AutomationRuleDto,
	AutomationRunDto,
	CreateAutomationRuleBody,
	ProjectDto,
	SavedReportDto,
	SavedReportRunDto
} from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import { Download, Plus, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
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

const REPORT_METRICS = ['throughput', 'lead_time', 'cycle_time', 'scope_trend', 'workload'] as const

const METRIC_LABEL_KEYS: Record<(typeof REPORT_METRICS)[number], string> = {
	throughput: 'projects.reports.metric.throughput',
	lead_time: 'projects.reports.metric.lead-time',
	cycle_time: 'projects.reports.metric.cycle-time',
	scope_trend: 'projects.reports.metric.scope-trend',
	workload: 'projects.reports.metric.workload'
}

export function ProjectReportsPage({ project }: { readonly project: ProjectDto }) {
	const { api } = useWorkspace()
	const engine = useSyncEngine()
	const access = useProjectAccessContext()
	const canManage = access?.canManage ?? true
	const canWrite = access?.canWrite ?? true
	const pushToast = useUiStore((s) => s.pushToast)
	const allProperties = useCollectionItems(engine.collections.projectProperties)
	const allReleases = useCollectionItems(engine.collections.projectReleases)
	const { members } = useWorkspaceMembers(api)
	const properties = useMemo(
		() => allProperties.filter((p) => p.projectId === project.id && p.archivedAt === null),
		[allProperties, project.id]
	)
	const releases = useMemo(
		() => allReleases.filter((r) => r.projectId === project.id),
		[allReleases, project.id]
	)

	const [reports, setReports] = useState<SavedReportDto[]>([])
	const [reportsError, setReportsError] = useState(false)
	const [runs, setRuns] = useState<Record<string, SavedReportRunDto>>({})
	const [reportOpen, setReportOpen] = useState(false)
	const [reportName, setReportName] = useState('')
	const [reportDescription, setReportDescription] = useState('')
	const [reportMetrics, setReportMetrics] = useState<string[]>(['throughput', 'lead_time'])
	const [rangeDays, setRangeDays] = useState('30')
	const [compare, setCompare] = useState<'none' | 'previous_period'>('none')
	const [busyId, setBusyId] = useState<string | null>(null)

	const [automationRules, setAutomationRules] = useState<AutomationRuleDto[]>([])
	const [automationRuns, setAutomationRuns] = useState<AutomationRunDto[]>([])
	const [automationError, setAutomationError] = useState(false)
	const [ruleOpen, setRuleOpen] = useState(false)
	const [ruleName, setRuleName] = useState('')
	const [ruleEventType, setRuleEventType] = useState('tasks.task.created.v1')
	const [ruleActionKind, setRuleActionKind] = useState<
		'task.set_property' | 'task.set_assignees' | 'task.add_to_release'
	>('task.set_property')
	const [rulePropertyId, setRulePropertyId] = useState('')
	const [rulePropertyValue, setRulePropertyValue] = useState('')
	const [ruleSecondaryIds, setRuleSecondaryIds] = useState<string[]>([])
	const [ruleReleaseId, setRuleReleaseId] = useState('')
	const [maxRetries, setMaxRetries] = useState('1')
	const [retryDelaySeconds, setRetryDelaySeconds] = useState('60')
	const [ruleBusy, setRuleBusy] = useState(false)

	const loadReports = useCallback(() => {
		void api
			.listSavedReports(project.id)
			.then((rows) => {
				setReports(rows)
				setReportsError(false)
			})
			.catch(() => setReportsError(true))
	}, [api, project.id])

	const loadAutomation = useCallback(() => {
		void Promise.all([api.listAutomationRules(), api.listAutomationRuns({ limit: 25 })])
			.then(([rules, runRows]) => {
				setAutomationRules(rules)
				setAutomationRuns(runRows)
				setAutomationError(false)
			})
			.catch(() => setAutomationError(true))
	}, [api])

	useEffect(() => {
		loadReports()
	}, [loadReports])

	useEffect(() => {
		loadAutomation()
	}, [loadAutomation])

	useEffect(() => {
		if (!rulePropertyId && properties[0]) setRulePropertyId(properties[0].id)
	}, [properties, rulePropertyId])

	useEffect(() => {
		if (!ruleReleaseId && releases[0]) setRuleReleaseId(releases[0].id)
	}, [releases, ruleReleaseId])

	return (
		<div className="space-y-6 p-6">
			<header className="flex flex-wrap items-start justify-between gap-3">
				<div>
					<h2 className="text-lg font-semibold">{t('projects.reports.title')}</h2>
					<p className="text-xs text-muted-foreground">{t('projects.reports.subtitle')}</p>
				</div>
				{canWrite ? (
					<Button type="button" size="sm" className="gap-1.5" onClick={() => setReportOpen(true)}>
						<Plus className="size-3.5" aria-hidden />
						{t('projects.reports.new')}
					</Button>
				) : null}
			</header>

			<section className="space-y-3">
				{reportsError ? (
					<EmptyState
						title={t('projects.reports.load-failed')}
						action={
							<Button type="button" size="sm" tone="outline" onClick={loadReports}>
								{t('error.retry')}
							</Button>
						}
					/>
				) : reports.length === 0 ? (
					<EmptyState title={t('projects.reports.empty-title')} hint={t('projects.reports.empty-hint')} />
				) : (
					<ul className="space-y-3">
						{reports.map((report) => {
							const run = runs[report.id]
							return (
								<li key={report.id} className="space-y-3 rounded-lg border border-border p-3">
									<div className="flex flex-wrap items-start justify-between gap-2">
										<div className="min-w-0">
											<p className="text-sm font-medium">{report.name}</p>
											<p className="text-xs text-muted-foreground">
												{t('projects.reports.definition-line', {
													days: report.definition.rangeDays,
													metrics: report.definition.metrics
														.map((metric) => t(METRIC_LABEL_KEYS[metric] as never))
														.join(', ')
												})}
											</p>
											{report.description ? (
												<p className="mt-1 text-xs text-muted-foreground">{report.description}</p>
											) : null}
										</div>
										<div className="flex flex-wrap gap-1.5">
											<Button
												type="button"
												size="sm"
												loading={busyId === report.id}
												onClick={() => {
													setBusyId(report.id)
													void api
														.runSavedReport(report.id, {})
														.then((result) => {
															setRuns((prev) => ({ ...prev, [report.id]: result }))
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
												{t('projects.reports.run')}
											</Button>
											<Button
												type="button"
												size="sm"
												tone="outline"
												className="gap-1"
												onClick={() => {
													void api
														.exportSavedReportCsv(report.id)
														.then((csv) => {
															const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
															const url = URL.createObjectURL(blob)
															const anchor = document.createElement('a')
															anchor.href = url
															anchor.download = `${report.name.replace(/\s+/g, '-').toLowerCase()}.csv`
															anchor.click()
															URL.revokeObjectURL(url)
														})
														.catch((err) =>
															pushToast({
																tone: 'danger',
																title: err instanceof Error ? err.message : t('error.title')
															})
														)
												}}
											>
												<Download className="size-3.5" aria-hidden />
												{t('projects.reports.export')}
											</Button>
											{canWrite ? (
												<Button
													type="button"
													size="sm"
													tone="ghost"
													aria-label={t('projects.reports.delete', { name: report.name })}
													onClick={() => {
														void api
															.deleteSavedReport(report.id)
															.then(() => {
																setReports((prev) => prev.filter((r) => r.id !== report.id))
																setRuns((prev) => {
																	const next = { ...prev }
																	delete next[report.id]
																	return next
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
													<Trash2 className="size-3.5" aria-hidden />
												</Button>
											) : null}
										</div>
									</div>
									{run ? (
										<div className="space-y-2 rounded-md border border-border bg-muted/20 p-3 text-xs">
											<div className="flex flex-wrap items-center gap-2">
												<Badge tone="outline">
													{run.from} – {run.to}
												</Badge>
												{run.previousFrom && run.previousTo ? (
													<Badge tone="secondary">
														{t('projects.reports.compare-line', {
															from: run.previousFrom,
															to: run.previousTo
														})}
													</Badge>
												) : null}
												{run.missingHistoryData ? (
													<Badge tone="warning">{t('projects.reports.missing-history')}</Badge>
												) : null}
											</div>
											<p className="text-muted-foreground">
												{t('projects.reports.as-of', {
													date: new Date(run.asOf).toLocaleString()
												})}
											</p>
											{run.tables.map((table) => (
												<div key={table.metric} className="overflow-x-auto rounded border border-border">
													<table className="w-full text-left text-xs">
														<caption className="px-2 py-1 text-left font-medium">
															{t(METRIC_LABEL_KEYS[table.metric] as never)}
														</caption>
														<thead className="bg-muted/50 text-muted-foreground">
															<tr>
																{table.columns.map((column) => (
																	<th key={column} scope="col" className="px-2 py-1 font-medium">
																		{column}
																	</th>
																))}
															</tr>
														</thead>
														<tbody>
															{table.rows.slice(0, 12).map((row) => (
																<tr key={JSON.stringify(row)} className="border-t border-border">
																	{table.columns.map((column) => (
																		<td key={column} className="px-2 py-1 tnum">
																			{typeof row[column] === 'object'
																				? JSON.stringify(row[column])
																				: String(row[column] ?? '—')}
																		</td>
																	))}
																</tr>
															))}
														</tbody>
													</table>
												</div>
											))}
											<dl className="grid gap-1 sm:grid-cols-2">
												{Object.entries(run.metricDefinitions).map(([metric, definition]) => (
													<div key={metric}>
														<dt className="font-medium">
															{t(METRIC_LABEL_KEYS[metric as (typeof REPORT_METRICS)[number]] as never)}
														</dt>
														<dd className="text-muted-foreground">{definition}</dd>
													</div>
												))}
											</dl>
										</div>
									) : null}
								</li>
							)
						})}
					</ul>
				)}
			</section>

			<section className="space-y-3 border-t border-border pt-5">
				<div className="flex flex-wrap items-start justify-between gap-2">
					<div>
						<h3 className="text-sm font-semibold">{t('projects.reports.automation-title')}</h3>
						<p className="text-xs text-muted-foreground">{t('projects.reports.automation-hint')}</p>
					</div>
					<div className="flex gap-1.5">
						<Button type="button" size="sm" tone="outline" onClick={loadAutomation}>
							{t('projects.reports.refresh')}
						</Button>
						{canManage ? (
							<Button type="button" size="sm" className="gap-1.5" onClick={() => setRuleOpen(true)}>
								<Plus className="size-3.5" aria-hidden />
								{t('projects.reports.new-rule')}
							</Button>
						) : null}
					</div>
				</div>
				{automationError ? (
					<p role="alert" className="text-xs text-destructive">
						{t('projects.reports.automation-load-failed')}
					</p>
				) : (
					<div className="grid gap-4 lg:grid-cols-2">
						<div className="space-y-2">
							<h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
								{t('projects.reports.rules-heading')}
							</h4>
							{automationRules.length === 0 ? (
								<p className="text-xs text-muted-foreground">{t('projects.reports.rules-empty')}</p>
							) : (
								<ul className="space-y-2">
									{automationRules.map((rule) => (
										<li key={rule.id} className="rounded-lg border border-border p-3 text-xs">
											<div className="flex flex-wrap items-center gap-2">
												<span className="font-medium">{rule.name}</span>
												<Badge tone={rule.enabled ? 'success' : 'secondary'}>
													{rule.enabled
														? t('projects.reports.rule-enabled')
														: t('projects.reports.rule-disabled')}
												</Badge>
											</div>
											<p className="mt-1 text-muted-foreground">
												{t('projects.reports.rule-actions', { count: rule.actions.length })}
												{' · '}
												{t('projects.reports.rule-retries', {
													retries: rule.maxRetries ?? 0,
													delay: rule.retryDelaySeconds ?? 60
												})}
											</p>
											<p className="mt-1 text-muted-foreground">
												{rule.actions.map((action) => action.kind).join(', ')}
											</p>
										</li>
									))}
								</ul>
							)}
						</div>
						<div className="space-y-2">
							<h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
								{t('projects.reports.runs-heading')}
							</h4>
							{automationRuns.length === 0 ? (
								<p className="text-xs text-muted-foreground">{t('projects.reports.runs-empty')}</p>
							) : (
								<ul className="space-y-2">
									{automationRuns.map((run) => {
										const rule = automationRules.find((r) => r.id === run.ruleId)
										return (
											<li key={run.id} className="rounded-lg border border-border p-3 text-xs">
												<div className="flex flex-wrap items-center gap-2">
													<span className="font-medium">{rule?.name ?? run.ruleId.slice(0, 8)}</span>
													<Badge
														tone={
															run.status === 'succeeded'
																? 'success'
																: run.status === 'failed'
																	? 'danger'
																	: 'outline'
														}
													>
														{run.status}
													</Badge>
												</div>
												<p className="mt-1 text-muted-foreground">
													{t('projects.reports.run-attempt', {
														attempt: run.attempt ?? 1,
														max: run.maxAttempts ?? 1
													})}
													{run.errorDetail ? ` · ${run.errorDetail}` : ''}
												</p>
											</li>
										)
									})}
								</ul>
							)}
						</div>
					</div>
				)}
			</section>

			<Dialog open={reportOpen} onOpenChange={setReportOpen}>
				<DialogContent className="max-w-md">
					<DialogHeader>
						<DialogTitle>{t('projects.reports.new')}</DialogTitle>
						<DialogDescription>{t('projects.reports.new-hint')}</DialogDescription>
					</DialogHeader>
					<div className="space-y-3">
						<div className="space-y-1">
							<label htmlFor="report-name" className="text-xs font-medium">
								{t('projects.reports.name')}
							</label>
							<Input id="report-name" value={reportName} onChange={(ev) => setReportName(ev.target.value)} />
						</div>
						<div className="space-y-1">
							<label htmlFor="report-description" className="text-xs font-medium">
								{t('projects.reports.description')}
							</label>
							<Textarea
								id="report-description"
								value={reportDescription}
								onChange={(ev) => setReportDescription(ev.target.value)}
								rows={2}
							/>
						</div>
						<fieldset className="space-y-1">
							<legend className="text-xs font-medium">{t('projects.reports.metrics')}</legend>
							<div className="flex flex-wrap gap-3">
								{REPORT_METRICS.map((metric) => (
									<span key={metric} className="flex items-center gap-1.5 text-xs">
										<Checkbox
											aria-label={t(METRIC_LABEL_KEYS[metric] as never)}
											checked={reportMetrics.includes(metric)}
											onCheckedChange={() =>
												setReportMetrics((prev) =>
													prev.includes(metric) ? prev.filter((item) => item !== metric) : [...prev, metric]
												)
											}
										/>
										<span>{t(METRIC_LABEL_KEYS[metric] as never)}</span>
									</span>
								))}
							</div>
						</fieldset>
						<div className="grid grid-cols-2 gap-2">
							<div className="space-y-1">
								<label htmlFor="report-range-days" className="text-xs font-medium">
									{t('projects.reports.range-days')}
								</label>
								<Input
									id="report-range-days"
									type="number"
									min={1}
									max={366}
									value={rangeDays}
									onChange={(ev) => setRangeDays(ev.target.value)}
								/>
							</div>
							<div className="space-y-1">
								<span className="text-xs font-medium">{t('projects.reports.compare')}</span>
								<Select
									value={compare}
									onValueChange={(value) => setCompare(value as 'none' | 'previous_period')}
								>
									<SelectTrigger aria-label={t('projects.reports.compare')}>
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="none">{t('projects.reports.compare.none')}</SelectItem>
										<SelectItem value="previous_period">{t('projects.reports.compare.previous')}</SelectItem>
									</SelectContent>
								</Select>
							</div>
						</div>
					</div>
					<DialogFooter>
						<Button type="button" tone="outline" onClick={() => setReportOpen(false)}>
							{t('common.cancel')}
						</Button>
						<Button
							type="button"
							loading={busyId === 'new'}
							disabled={!reportName.trim() || reportMetrics.length === 0}
							onClick={() => {
								setBusyId('new')
								void api
									.createSavedReport({
										projectId: project.id,
										name: reportName.trim(),
										description: reportDescription.trim(),
										definition: {
											metrics: reportMetrics as SavedReportDto['definition']['metrics'],
											rangeDays: Math.max(1, Math.min(366, Number(rangeDays) || 30)),
											compare
										}
									})
									.then((created) => {
										setReports((prev) => [created, ...prev])
										setReportOpen(false)
										setReportName('')
										setReportDescription('')
										pushToast({ tone: 'success', title: t('projects.reports.created') })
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

			<Dialog open={ruleOpen} onOpenChange={setRuleOpen}>
				<DialogContent className="max-w-md">
					<DialogHeader>
						<DialogTitle>{t('projects.reports.new-rule')}</DialogTitle>
						<DialogDescription>{t('projects.reports.new-rule-hint')}</DialogDescription>
					</DialogHeader>
					<div className="space-y-3">
						<div className="space-y-1">
							<label htmlFor="rule-name" className="text-xs font-medium">
								{t('projects.reports.rule-name')}
							</label>
							<Input id="rule-name" value={ruleName} onChange={(ev) => setRuleName(ev.target.value)} />
						</div>
						<div className="space-y-1">
							<label htmlFor="rule-event-type" className="text-xs font-medium">
								{t('projects.reports.rule-event')}
							</label>
							<Input
								id="rule-event-type"
								value={ruleEventType}
								onChange={(ev) => setRuleEventType(ev.target.value)}
							/>
						</div>
						<div className="space-y-1">
							<span className="text-xs font-medium">{t('projects.reports.rule-action')}</span>
							<Select
								value={ruleActionKind}
								onValueChange={(value) =>
									setRuleActionKind(
										value as 'task.set_property' | 'task.set_assignees' | 'task.add_to_release'
									)
								}
							>
								<SelectTrigger aria-label={t('projects.reports.rule-action')}>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="task.set_property">
										{t('projects.reports.action.set-property')}
									</SelectItem>
									<SelectItem value="task.set_assignees">
										{t('projects.reports.action.set-assignees')}
									</SelectItem>
									<SelectItem value="task.add_to_release">
										{t('projects.reports.action.add-to-release')}
									</SelectItem>
								</SelectContent>
							</Select>
						</div>
						{ruleActionKind === 'task.set_property' ? (
							<>
								<div className="space-y-1">
									<span className="text-xs font-medium">{t('projects.reports.rule-property')}</span>
									<Select value={rulePropertyId} onValueChange={setRulePropertyId}>
										<SelectTrigger aria-label={t('projects.reports.rule-property')}>
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											{properties.map((property) => (
												<SelectItem key={property.id} value={property.id}>
													{property.name}
												</SelectItem>
											))}
										</SelectContent>
									</Select>
								</div>
								<div className="space-y-1">
									<label htmlFor="rule-property-value" className="text-xs font-medium">
										{t('projects.reports.rule-value')}
									</label>
									<Input
										id="rule-property-value"
										value={rulePropertyValue}
										onChange={(ev) => setRulePropertyValue(ev.target.value)}
									/>
								</div>
							</>
						) : null}
						{ruleActionKind === 'task.set_assignees' ? (
							<fieldset className="space-y-1">
								<legend className="text-xs font-medium">{t('projects.reports.rule-secondary')}</legend>
								<div className="flex flex-wrap gap-3">
									{members.map((member) => (
										<span key={member.userId} className="flex items-center gap-1.5 text-xs">
											<Checkbox
												aria-label={member.displayName || member.email}
												checked={ruleSecondaryIds.includes(member.userId)}
												onCheckedChange={() =>
													setRuleSecondaryIds((prev) =>
														prev.includes(member.userId)
															? prev.filter((id) => id !== member.userId)
															: [...prev, member.userId]
													)
												}
											/>
											<span>{member.displayName || member.email}</span>
										</span>
									))}
								</div>
							</fieldset>
						) : null}
						{ruleActionKind === 'task.add_to_release' ? (
							<div className="space-y-1">
								<span className="text-xs font-medium">{t('projects.reports.rule-release')}</span>
								<Select value={ruleReleaseId} onValueChange={setRuleReleaseId}>
									<SelectTrigger aria-label={t('projects.reports.rule-release')}>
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
						) : null}
						<div className="grid grid-cols-2 gap-2">
							<div className="space-y-1">
								<label htmlFor="rule-max-retries" className="text-xs font-medium">
									{t('projects.reports.rule-max-retries')}
								</label>
								<Input
									id="rule-max-retries"
									type="number"
									min={0}
									max={10}
									value={maxRetries}
									onChange={(ev) => setMaxRetries(ev.target.value)}
								/>
							</div>
							<div className="space-y-1">
								<label htmlFor="rule-retry-delay" className="text-xs font-medium">
									{t('projects.reports.rule-retry-delay')}
								</label>
								<Input
									id="rule-retry-delay"
									type="number"
									min={0}
									max={86400}
									value={retryDelaySeconds}
									onChange={(ev) => setRetryDelaySeconds(ev.target.value)}
								/>
							</div>
						</div>
					</div>
					<DialogFooter>
						<Button type="button" tone="outline" onClick={() => setRuleOpen(false)}>
							{t('common.cancel')}
						</Button>
						<Button
							type="button"
							loading={ruleBusy}
							disabled={
								!ruleName.trim() ||
								!ruleEventType.trim() ||
								(ruleActionKind === 'task.set_property' && (!rulePropertyId || !rulePropertyValue.trim())) ||
								(ruleActionKind === 'task.add_to_release' && !ruleReleaseId)
							}
							onClick={() => {
								const action: CreateAutomationRuleBody['actions'][number] =
									ruleActionKind === 'task.set_property'
										? {
												kind: 'task.set_property',
												taskId: '{{taskId}}',
												propertyId: rulePropertyId,
												value: rulePropertyValue
											}
										: ruleActionKind === 'task.set_assignees'
											? {
													kind: 'task.set_assignees',
													taskId: '{{taskId}}',
													secondaryUserIds: ruleSecondaryIds
												}
											: {
													kind: 'task.add_to_release',
													taskId: '{{taskId}}',
													releaseId: ruleReleaseId
												}
								setRuleBusy(true)
								void api
									.createAutomationRule({
										name: ruleName.trim(),
										enabled: true,
										triggerKind: 'event',
										triggerConfig: { eventTypes: [ruleEventType.trim()] },
										actions: [action],
										maxRetries: Math.max(0, Math.min(10, Number(maxRetries) || 0)),
										retryDelaySeconds: Math.max(0, Math.min(86400, Number(retryDelaySeconds) || 0))
									})
									.then((created) => {
										setAutomationRules((prev) => [created, ...prev])
										setRuleOpen(false)
										setRuleName('')
										setRulePropertyValue('')
										setRuleSecondaryIds([])
										pushToast({ tone: 'success', title: t('projects.reports.rule-created') })
									})
									.catch((err) =>
										pushToast({
											tone: 'danger',
											title: err instanceof Error ? err.message : t('error.title')
										})
									)
									.finally(() => setRuleBusy(false))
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

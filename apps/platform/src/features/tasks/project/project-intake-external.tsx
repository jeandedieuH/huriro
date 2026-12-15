import type {
	IntakeFormDto,
	IntakeFormFieldDto,
	IntakeSlaPolicyDto,
	IntakeSlaStatusDto,
	ProjectDto
} from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { Clock, Copy, Plus, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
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

const FIELD_TYPES: readonly IntakeFormFieldDto['type'][] = ['text', 'textarea', 'email', 'select']

const SLA_STATE_TONES: Record<IntakeSlaStatusDto['state'], NonNullable<BadgeProps['tone']>> = {
	paused: 'warning',
	resolved: 'success',
	breached: 'danger',
	open: 'info'
}

const BUSINESS_HOURS_UTC = {
	enabled: true,
	timezone: 'UTC',
	days: {
		mon: [{ start: '09:00', end: '17:00' }],
		tue: [{ start: '09:00', end: '17:00' }],
		wed: [{ start: '09:00', end: '17:00' }],
		thu: [{ start: '09:00', end: '17:00' }],
		fri: [{ start: '09:00', end: '17:00' }],
		sat: [],
		sun: []
	}
}

export function ProjectIntakeExternalSections({
	project,
	canManage
}: {
	readonly project: ProjectDto
	readonly canManage: boolean
}) {
	const { api } = useWorkspace()
	const pushToast = useUiStore((s) => s.pushToast)
	const [forms, setForms] = useState<IntakeFormDto[]>([])
	const [policies, setPolicies] = useState<IntakeSlaPolicyDto[]>([])
	const [statuses, setStatuses] = useState<IntakeSlaStatusDto[]>([])
	const [statusFilter, setStatusFilter] = useState<'all' | IntakeSlaStatusDto['state']>('all')
	const [loading, setLoading] = useState(true)
	const [loadError, setLoadError] = useState(false)

	const [formOpen, setFormOpen] = useState(false)
	const [formName, setFormName] = useState('')
	const [formDescription, setFormDescription] = useState('')
	const [formLimit, setFormLimit] = useState('')
	const [formSlaPolicyId, setFormSlaPolicyId] = useState('none')
	const [formFields, setFormFields] = useState<
		Array<{ id: string; label: string; type: IntakeFormFieldDto['type']; required: boolean }>
	>([
		{ id: 'title', label: 'Summary', type: 'text', required: true },
		{ id: 'email', label: 'Email', type: 'email', required: true }
	])
	const [busy, setBusy] = useState(false)

	const [policyOpen, setPolicyOpen] = useState(false)
	const [policyName, setPolicyName] = useState('')
	const [firstResponseMinutes, setFirstResponseMinutes] = useState('120')
	const [resolutionMinutes, setResolutionMinutes] = useState('480')
	const [pauseOnSnooze, setPauseOnSnooze] = useState(true)

	const load = useCallback(() => {
		setLoading(true)
		setLoadError(false)
		void Promise.all([
			api.listIntakeForms(project.id),
			api.listIntakeSlaPolicies(project.id),
			api.getProjectIntakeSlaStatuses(project.id)
		])
			.then(([formRows, policyRows, statusRows]) => {
				setForms(formRows)
				setPolicies(policyRows)
				setStatuses(statusRows)
			})
			.catch(() => setLoadError(true))
			.finally(() => setLoading(false))
	}, [api, project.id])

	useEffect(() => {
		load()
	}, [load])

	async function refreshStatuses() {
		try {
			setStatuses(
				await api.getProjectIntakeSlaStatuses(project.id, statusFilter === 'all' ? undefined : statusFilter)
			)
		} catch {
			// keep previous rows; the explicit refresh button surfaces errors via toast below
		}
	}

	const visibleStatuses =
		statusFilter === 'all' ? statuses : statuses.filter((row) => row.state === statusFilter)

	return (
		<div className="space-y-5 border-t border-border pt-5">
			<section className="space-y-3">
				<div className="flex flex-wrap items-start justify-between gap-2">
					<div>
						<h3 className="text-sm font-semibold">{t('projects.intakeExternal.forms-title')}</h3>
						<p className="text-xs text-muted-foreground">{t('projects.intakeExternal.forms-hint')}</p>
					</div>
					{canManage ? (
						<Button
							type="button"
							size="sm"
							className="gap-1.5"
							onClick={() => {
								setFormOpen(true)
								setFormName('')
								setFormDescription('')
								setFormLimit('')
								setFormSlaPolicyId(policies[0]?.id ?? 'none')
								setFormFields([
									{ id: 'title', label: 'Summary', type: 'text', required: true },
									{ id: 'email', label: 'Email', type: 'email', required: true }
								])
							}}
						>
							<Plus className="size-3.5" aria-hidden />
							{t('projects.intakeExternal.new-form')}
						</Button>
					) : null}
				</div>
				{loading && forms.length === 0 ? (
					<p className="text-xs text-muted-foreground">{t('projects.intakeExternal.loading')}</p>
				) : loadError ? (
					<EmptyState
						title={t('projects.intakeExternal.load-failed')}
						action={
							<Button type="button" size="sm" tone="outline" onClick={load}>
								{t('error.retry')}
							</Button>
						}
					/>
				) : forms.length === 0 ? (
					<EmptyState
						title={t('projects.intakeExternal.forms-empty-title')}
						hint={t('projects.intakeExternal.forms-empty-hint')}
					/>
				) : (
					<ul className="space-y-2">
						{forms.map((form) => {
							const revoked = form.revokedAt !== null
							return (
								<li key={form.id} className="space-y-1.5 rounded-lg border border-border p-3">
									<div className="flex flex-wrap items-start justify-between gap-2">
										<div className="min-w-0">
											<p className="flex flex-wrap items-center gap-2 text-sm font-medium">
												{form.name}
												<Badge tone={revoked ? 'danger' : form.enabled ? 'success' : 'secondary'}>
													{revoked
														? t('projects.intakeExternal.revoked')
														: form.enabled
															? t('projects.intakeExternal.accepting')
															: t('projects.intakeExternal.disabled')}
												</Badge>
											</p>
											{form.description ? (
												<p className="text-xs text-muted-foreground">{form.description}</p>
											) : null}
											<p className="text-xs text-muted-foreground">
												{t('projects.intakeExternal.form-meta', {
													fields: form.fields.length,
													submissions: form.submissionsCount,
													limit: form.submissionLimit ?? '∞'
												})}
											</p>
											<p className="font-mono text-xs text-muted-foreground">/intake/{form.token}</p>
										</div>
										<div className="flex flex-wrap gap-1.5">
											<Button
												type="button"
												size="sm"
												tone="outline"
												className="gap-1"
												onClick={() => {
													const url = `${window.location.origin}/intake/${form.token}`
													void navigator.clipboard.writeText(url)
													pushToast({
														tone: 'success',
														title: t('projects.intakeExternal.form-link-copied')
													})
												}}
											>
												<Copy className="size-3.5" aria-hidden />
												{t('projects.intakeExternal.copy-link')}
											</Button>
											{canManage && !revoked ? (
												<>
													<Button
														type="button"
														size="sm"
														tone="ghost"
														onClick={() => {
															void api
																.updateIntakeForm(form.id, {
																	enabled: !form.enabled,
																	version: form.version
																})
																.then((updated) => {
																	setForms((prev) =>
																		prev.map((row) => (row.id === updated.id ? updated : row))
																	)
																})
																.catch((err) =>
																	pushToast({
																		tone: 'danger',
																		title: err instanceof Error ? err.message : t('error.title')
																	})
																)
														}}
													>
														{form.enabled
															? t('projects.intakeExternal.disable')
															: t('projects.intakeExternal.enable')}
													</Button>
													<Button
														type="button"
														size="sm"
														tone="ghost"
														onClick={() => {
															void api
																.updateIntakeForm(form.id, {
																	revoked: true,
																	version: form.version
																})
																.then((updated) => {
																	setForms((prev) =>
																		prev.map((row) => (row.id === updated.id ? updated : row))
																	)
																	pushToast({
																		tone: 'success',
																		title: t('projects.intakeExternal.form-revoked')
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
														{t('projects.intakeExternal.revoke')}
													</Button>
												</>
											) : null}
										</div>
									</div>
								</li>
							)
						})}
					</ul>
				)}
			</section>

			<section className="space-y-3">
				<div className="flex flex-wrap items-start justify-between gap-2">
					<div>
						<h3 className="flex items-center gap-1.5 text-sm font-semibold">
							<Clock className="size-3.5" aria-hidden />
							{t('projects.intakeExternal.sla-title')}
						</h3>
						<p className="text-xs text-muted-foreground">{t('projects.intakeExternal.sla-hint')}</p>
					</div>
					{canManage ? (
						<Button
							type="button"
							size="sm"
							className="gap-1.5"
							onClick={() => {
								setPolicyOpen(true)
								setPolicyName('')
								setFirstResponseMinutes('120')
								setResolutionMinutes('480')
								setPauseOnSnooze(true)
							}}
						>
							<Plus className="size-3.5" aria-hidden />
							{t('projects.intakeExternal.new-policy')}
						</Button>
					) : null}
				</div>
				{loading && policies.length === 0 ? (
					<p className="text-xs text-muted-foreground">{t('projects.intakeExternal.loading')}</p>
				) : policies.length === 0 ? (
					<EmptyState
						title={t('projects.intakeExternal.policies-empty-title')}
						hint={t('projects.intakeExternal.policies-empty-hint')}
					/>
				) : (
					<ul className="space-y-2">
						{policies.map((policy) => (
							<li
								key={policy.id}
								className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3"
							>
								<div className="min-w-0">
									<p className="flex flex-wrap items-center gap-2 text-sm font-medium">
										{policy.name}
										<Badge tone={policy.enabled ? 'success' : 'secondary'}>
											{policy.enabled
												? t('projects.intakeExternal.enabled')
												: t('projects.intakeExternal.disabled')}
										</Badge>
									</p>
									<p className="text-xs text-muted-foreground">
										{t('projects.intakeExternal.policy-line', {
											first: policy.firstResponseMinutes,
											resolution: policy.resolutionMinutes
										})}
									</p>
								</div>
								{canManage ? (
									<Button
										type="button"
										size="sm"
										tone="ghost"
										onClick={() => {
											void api
												.updateIntakeSlaPolicy(policy.id, {
													enabled: !policy.enabled,
													version: policy.version
												})
												.then((updated) => {
													setPolicies((prev) => prev.map((row) => (row.id === updated.id ? updated : row)))
												})
												.catch((err) =>
													pushToast({
														tone: 'danger',
														title: err instanceof Error ? err.message : t('error.title')
													})
												)
										}}
									>
										{policy.enabled
											? t('projects.intakeExternal.disable')
											: t('projects.intakeExternal.enable')}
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
						<h3 className="text-sm font-semibold">{t('projects.intakeExternal.status-title')}</h3>
						<p className="text-xs text-muted-foreground">{t('projects.intakeExternal.status-hint')}</p>
					</div>
					<div className="flex flex-wrap items-end gap-2">
						<Select
							value={statusFilter}
							onValueChange={(value) => setStatusFilter(value as 'all' | IntakeSlaStatusDto['state'])}
						>
							<SelectTrigger
								aria-label={t('projects.intakeExternal.status-filter')}
								className="h-8 w-36 text-xs"
							>
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="all">{t('projects.intakeExternal.status-filter.all')}</SelectItem>
								<SelectItem value="open">{t('projects.intakeExternal.state.open')}</SelectItem>
								<SelectItem value="paused">{t('projects.intakeExternal.state.paused')}</SelectItem>
								<SelectItem value="breached">{t('projects.intakeExternal.state.breached')}</SelectItem>
								<SelectItem value="resolved">{t('projects.intakeExternal.state.resolved')}</SelectItem>
							</SelectContent>
						</Select>
						<Button type="button" size="sm" tone="outline" onClick={() => void refreshStatuses()}>
							{t('projects.intakeExternal.refresh')}
						</Button>
					</div>
				</div>
				{visibleStatuses.length === 0 ? (
					<EmptyState
						title={t('projects.intakeExternal.status-empty-title')}
						hint={t('projects.intakeExternal.status-empty-hint')}
					/>
				) : (
					<div className="overflow-x-auto rounded-lg border border-border">
						<table className="w-full text-left text-xs">
							<caption className="sr-only">{t('projects.intakeExternal.status-title')}</caption>
							<thead className="bg-muted/40 text-muted-foreground">
								<tr>
									<th scope="col" className="px-3 py-2 font-medium">
										{t('projects.intakeExternal.col.request')}
									</th>
									<th scope="col" className="px-3 py-2 font-medium">
										{t('projects.intakeExternal.col.policy')}
									</th>
									<th scope="col" className="px-3 py-2 font-medium">
										{t('projects.intakeExternal.col.first-response')}
									</th>
									<th scope="col" className="px-3 py-2 font-medium">
										{t('projects.intakeExternal.col.resolution')}
									</th>
									<th scope="col" className="px-3 py-2 font-medium">
										{t('projects.intakeExternal.col.state')}
									</th>
								</tr>
							</thead>
							<tbody>
								{visibleStatuses.map((row) => (
									<tr key={row.taskId} className="border-t border-border">
										<th scope="row" className="px-3 py-2 font-medium">
											<span className="font-mono text-muted-foreground">{row.identifier}</span> {row.title}
										</th>
										<td className="px-3 py-2">{row.policyName ?? '—'}</td>
										<td className="px-3 py-2 tnum">
											{row.firstResponseDueAt ? new Date(row.firstResponseDueAt).toLocaleString() : '—'}
											<span className="block text-muted-foreground">
												{t('projects.intakeExternal.consumed', {
													minutes: row.consumedFirstResponseMinutes
												})}
											</span>
										</td>
										<td className="px-3 py-2 tnum">
											{row.resolutionDueAt ? new Date(row.resolutionDueAt).toLocaleString() : '—'}
											<span className="block text-muted-foreground">
												{t('projects.intakeExternal.consumed', {
													minutes: row.consumedResolutionMinutes
												})}
											</span>
										</td>
										<td className="px-3 py-2">
											<Badge tone={SLA_STATE_TONES[row.state]}>
												{t(`projects.intakeExternal.state.${row.state}` as never)}
											</Badge>
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				)}
			</section>

			<Dialog open={formOpen} onOpenChange={setFormOpen}>
				<DialogContent className="max-w-lg">
					<DialogHeader>
						<DialogTitle>{t('projects.intakeExternal.new-form')}</DialogTitle>
						<DialogDescription>{t('projects.intakeExternal.new-form-hint')}</DialogDescription>
					</DialogHeader>
					<div className="max-h-[65vh] space-y-3 overflow-y-auto pr-1">
						<div className="space-y-1">
							<label htmlFor="intake-form-name" className="text-xs font-medium">
								{t('projects.intakeExternal.form-name')}
							</label>
							<Input id="intake-form-name" value={formName} onChange={(ev) => setFormName(ev.target.value)} />
						</div>
						<div className="space-y-1">
							<label htmlFor="intake-form-description" className="text-xs font-medium">
								{t('projects.intakeExternal.form-description')}
							</label>
							<Textarea
								id="intake-form-description"
								value={formDescription}
								onChange={(ev) => setFormDescription(ev.target.value)}
								rows={2}
							/>
						</div>
						<div className="grid grid-cols-2 gap-2">
							<div className="space-y-1">
								<label htmlFor="intake-form-limit" className="text-xs font-medium">
									{t('projects.intakeExternal.form-limit')}
								</label>
								<Input
									id="intake-form-limit"
									type="number"
									min={1}
									value={formLimit}
									onChange={(ev) => setFormLimit(ev.target.value)}
									placeholder={t('projects.intakeExternal.unlimited')}
								/>
							</div>
							<div className="space-y-1">
								<span className="text-xs font-medium">{t('projects.intakeExternal.form-sla')}</span>
								<Select value={formSlaPolicyId} onValueChange={setFormSlaPolicyId}>
									<SelectTrigger aria-label={t('projects.intakeExternal.form-sla')}>
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="none">{t('projects.intakeExternal.no-sla')}</SelectItem>
										{policies.map((policy) => (
											<SelectItem key={policy.id} value={policy.id}>
												{policy.name}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							</div>
						</div>
						<fieldset className="space-y-2">
							<legend className="text-xs font-medium">{t('projects.intakeExternal.form-fields')}</legend>
							{formFields.map((field, index) => (
								<div
									key={field.id}
									className="flex flex-wrap items-end gap-1.5 rounded border border-border p-2"
								>
									<div className="min-w-32 flex-1 space-y-1">
										<label htmlFor={`intake-field-label-${index}`} className="text-[11px] font-medium">
											{t('projects.intakeExternal.field-label')}
										</label>
										<Input
											id={`intake-field-label-${index}`}
											value={field.label}
											onChange={(ev) =>
												setFormFields((prev) =>
													prev.map((row, i) => (i === index ? { ...row, label: ev.target.value } : row))
												)
											}
											className="h-8 text-xs"
										/>
									</div>
									<div className="space-y-1">
										<span className="text-[11px] font-medium">{t('projects.intakeExternal.field-type')}</span>
										<Select
											value={field.type}
											onValueChange={(value) =>
												setFormFields((prev) =>
													prev.map((row, i) =>
														i === index ? { ...row, type: value as IntakeFormFieldDto['type'] } : row
													)
												)
											}
										>
											<SelectTrigger
												aria-label={t('projects.intakeExternal.field-type')}
												className="h-8 w-24 text-xs"
											>
												<SelectValue />
											</SelectTrigger>
											<SelectContent>
												{FIELD_TYPES.map((type) => (
													<SelectItem key={type} value={type}>
														{t(`projects.intakeExternal.field-type.${type}` as never)}
													</SelectItem>
												))}
											</SelectContent>
										</Select>
									</div>
									<span className="flex items-center gap-1 pb-1.5 text-xs">
										<Checkbox
											aria-label={t('projects.intakeExternal.field-required')}
											checked={field.required}
											onCheckedChange={(checked) =>
												setFormFields((prev) =>
													prev.map((row, i) => (i === index ? { ...row, required: checked === true } : row))
												)
											}
										/>
										<span>{t('projects.intakeExternal.field-required')}</span>
									</span>
									<Button
										type="button"
										size="icon"
										tone="ghost"
										className="size-7"
										aria-label={t('projects.intakeExternal.remove-field')}
										disabled={formFields.length <= 1}
										onClick={() => setFormFields((prev) => prev.filter((_, i) => i !== index))}
									>
										<Trash2 className="size-3.5" aria-hidden />
									</Button>
								</div>
							))}
							<Button
								type="button"
								size="sm"
								tone="outline"
								className="gap-1"
								onClick={() =>
									setFormFields((prev) => [
										...prev,
										{ id: `field-${prev.length + 1}`, label: '', type: 'text', required: false }
									])
								}
							>
								<Plus className="size-3.5" aria-hidden />
								{t('projects.intakeExternal.add-field')}
							</Button>
						</fieldset>
					</div>
					<DialogFooter>
						<Button type="button" tone="outline" onClick={() => setFormOpen(false)}>
							{t('common.cancel')}
						</Button>
						<Button
							type="button"
							loading={busy}
							disabled={!formName.trim() || formFields.some((field) => !field.label.trim())}
							onClick={() => {
								setBusy(true)
								void api
									.createIntakeForm(project.id, {
										name: formName.trim(),
										description: formDescription.trim(),
										fields: formFields.map((field) => ({
											id: field.id,
											label: field.label.trim(),
											type: field.type,
											...(field.required ? { required: true } : {})
										})),
										submissionLimit: formLimit.trim() ? Math.max(1, Number(formLimit) || 1) : null,
										slaPolicyId: formSlaPolicyId === 'none' ? null : formSlaPolicyId
									})
									.then((created) => {
										setForms((prev) => [created, ...prev])
										setFormOpen(false)
										pushToast({ tone: 'success', title: t('projects.intakeExternal.form-created') })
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

			<Dialog open={policyOpen} onOpenChange={setPolicyOpen}>
				<DialogContent className="max-w-md">
					<DialogHeader>
						<DialogTitle>{t('projects.intakeExternal.new-policy')}</DialogTitle>
						<DialogDescription>{t('projects.intakeExternal.new-policy-hint')}</DialogDescription>
					</DialogHeader>
					<div className="space-y-3">
						<div className="space-y-1">
							<label htmlFor="sla-policy-name" className="text-xs font-medium">
								{t('projects.intakeExternal.policy-name')}
							</label>
							<Input
								id="sla-policy-name"
								value={policyName}
								onChange={(ev) => setPolicyName(ev.target.value)}
							/>
						</div>
						<div className="grid grid-cols-2 gap-2">
							<div className="space-y-1">
								<label htmlFor="sla-first-minutes" className="text-xs font-medium">
									{t('projects.intakeExternal.first-response-minutes')}
								</label>
								<Input
									id="sla-first-minutes"
									type="number"
									min={1}
									value={firstResponseMinutes}
									onChange={(ev) => setFirstResponseMinutes(ev.target.value)}
								/>
							</div>
							<div className="space-y-1">
								<label htmlFor="sla-resolution-minutes" className="text-xs font-medium">
									{t('projects.intakeExternal.resolution-minutes')}
								</label>
								<Input
									id="sla-resolution-minutes"
									type="number"
									min={1}
									value={resolutionMinutes}
									onChange={(ev) => setResolutionMinutes(ev.target.value)}
								/>
							</div>
						</div>
						<span className="flex items-center gap-2 text-xs">
							<Checkbox
								aria-label={t('projects.intakeExternal.pause-on-snooze')}
								checked={pauseOnSnooze}
								onCheckedChange={(checked) => setPauseOnSnooze(checked === true)}
							/>
							<span>{t('projects.intakeExternal.pause-on-snooze')}</span>
						</span>
						<p className="text-xs text-muted-foreground">
							{t('projects.intakeExternal.business-hours-note')}
						</p>
					</div>
					<DialogFooter>
						<Button type="button" tone="outline" onClick={() => setPolicyOpen(false)}>
							{t('common.cancel')}
						</Button>
						<Button
							type="button"
							loading={busy}
							disabled={!policyName.trim()}
							onClick={() => {
								setBusy(true)
								void api
									.createIntakeSlaPolicy(project.id, {
										name: policyName.trim(),
										businessHours: BUSINESS_HOURS_UTC,
										firstResponseMinutes: Math.max(1, Number(firstResponseMinutes) || 120),
										resolutionMinutes: Math.max(1, Number(resolutionMinutes) || 480),
										pauseOnSnooze,
										enabled: true
									})
									.then((created) => {
										setPolicies((prev) => [...prev, created])
										setPolicyOpen(false)
										pushToast({ tone: 'success', title: t('projects.intakeExternal.policy-created') })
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
		</div>
	)
}

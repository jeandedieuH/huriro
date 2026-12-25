import type {
	ProjectPropertyDto,
	TaskDto,
	TaskTypeConversionPreviewDto,
	TaskWorklogDto,
	UpdateTaskWorklogBody
} from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import { Clock, Play, Square } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { ColorSwatch } from '@/components/ui/color-picker'
import { DateTimePicker } from '@/components/ui/date-time-picker'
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
import type { TaskApiBridge, WorkspaceMemberSummary } from '@/lib/sync-bootstrap'
import { useOptionalWorkspace } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'

export interface PropertyFieldsProps {
	readonly properties: readonly ProjectPropertyDto[]
	readonly values: Record<string, unknown>
	readonly members: readonly WorkspaceMemberSummary[]
	readonly onChange: (next: Record<string, unknown>, opts: { readonly commit: boolean }) => void
	readonly idPrefix: string
	readonly disabled?: boolean
}

function formatMinutes(value: number): string {
	return t('tasks.advanced.duration-minutes', { minutes: value })
}

export function PropertyFields({
	properties,
	values,
	members,
	onChange,
	idPrefix,
	disabled = false
}: PropertyFieldsProps) {
	const setValue = (propertyId: string, value: unknown, commit: boolean) => {
		onChange({ ...values, [propertyId]: value }, { commit })
	}
	const visibleProperties = properties.filter(
		(property) => property.archivedAt === null || values[property.id] !== undefined
	)
	if (visibleProperties.length === 0) return null
	return (
		<div className="space-y-2">
			{visibleProperties.map((property) => {
				const id = `${idPrefix}-${property.id}`
				const raw = values[property.id]
				const label = (
					<label htmlFor={id} className="text-xs font-medium text-muted-foreground">
						{property.name}
						{property.required ? (
							<span className="ml-0.5 text-destructive" aria-hidden>
								*
							</span>
						) : null}
					</label>
				)
				if (property.type === 'checkbox') {
					return (
						<div key={property.id} className="flex items-center gap-2">
							<Checkbox
								id={id}
								aria-label={property.name}
								checked={raw === true}
								disabled={disabled}
								onCheckedChange={(checked) => setValue(property.id, checked === true, true)}
							/>
							{label}
						</div>
					)
				}
				if (property.type === 'single_select') {
					const options = property.options.filter((option) => !option.retired || option.id === raw)
					return (
						<div key={property.id} className="space-y-1">
							{label}
							<Select
								value={typeof raw === 'string' && raw ? raw : 'none'}
								disabled={disabled}
								onValueChange={(value) => setValue(property.id, value === 'none' ? null : value, true)}
							>
								<SelectTrigger id={id} aria-label={property.name} className="h-8 text-xs">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="none">{t('tasks.advanced.none')}</SelectItem>
									{options.map((option) => (
										<SelectItem key={option.id} value={option.id}>
											{option.name}
											{option.retired ? ` (${t('tasks.advanced.retired')})` : ''}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
					)
				}
				if (property.type === 'multi_select') {
					const selected = Array.isArray(raw) ? (raw as string[]) : []
					return (
						<fieldset key={property.id} className="space-y-1">
							<legend className="text-xs font-medium text-muted-foreground">
								{property.name}
								{property.required ? (
									<span className="ml-0.5 text-destructive" aria-hidden>
										*
									</span>
								) : null}
							</legend>
							<div className="flex flex-wrap gap-2">
								{property.options
									.filter((option) => !option.retired || selected.includes(option.id))
									.map((option) => (
										<span key={option.id} className="flex items-center gap-1.5 text-xs">
											<Checkbox
												aria-label={option.name}
												checked={selected.includes(option.id)}
												disabled={disabled || (option.retired && !selected.includes(option.id))}
												onCheckedChange={(checked) =>
													setValue(
														property.id,
														checked === true
															? [...selected, option.id]
															: selected.filter((value) => value !== option.id),
														true
													)
												}
											/>
											<span>{option.name}</span>
										</span>
									))}
							</div>
						</fieldset>
					)
				}
				if (property.type === 'person') {
					return (
						<div key={property.id} className="space-y-1">
							{label}
							<Select
								value={typeof raw === 'string' && raw ? raw : 'none'}
								disabled={disabled}
								onValueChange={(value) => setValue(property.id, value === 'none' ? null : value, true)}
							>
								<SelectTrigger id={id} aria-label={property.name} className="h-8 text-xs">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="none">{t('tasks.advanced.none')}</SelectItem>
									{members.map((member) => (
										<SelectItem key={member.userId} value={member.userId}>
											{member.displayName || member.email}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
					)
				}
				if (property.type === 'currency') {
					const currencyValue =
						typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {}
					const amount = typeof currencyValue['amount'] === 'number' ? currencyValue['amount'] : ''
					const currency = typeof currencyValue['currency'] === 'string' ? currencyValue['currency'] : 'USD'
					const updateCurrency = (patch: Record<string, unknown>, commit: boolean) =>
						setValue(property.id, { amount: 0, currency, ...currencyValue, ...patch }, commit)
					return (
						<div key={property.id} className="grid grid-cols-[1fr_5rem] gap-1.5">
							<div className="space-y-1">
								{label}
								<Input
									id={id}
									type="number"
									step="any"
									value={amount === '' ? '' : String(amount)}
									disabled={disabled}
									onChange={(event) =>
										updateCurrency(
											{
												amount: event.target.value === '' ? 0 : Number(event.target.value)
											},
											false
										)
									}
									onBlur={() => onChange(values, { commit: true })}
									className="h-8 text-xs"
								/>
							</div>
							<div className="space-y-1">
								<span className="text-xs font-medium text-muted-foreground">
									{t('tasks.advanced.currency')}
								</span>
								<Input
									aria-label={t('tasks.advanced.currency')}
									value={currency}
									disabled={disabled}
									onChange={(event) =>
										updateCurrency({ currency: event.target.value.toUpperCase().slice(0, 3) }, false)
									}
									onBlur={() => onChange(values, { commit: true })}
									className="h-8 text-xs"
								/>
							</div>
						</div>
					)
				}
				return (
					<div key={property.id} className="space-y-1">
						{label}
						<Input
							id={id}
							type={
								property.type === 'number'
									? 'number'
									: property.type === 'date'
										? 'date'
										: property.type === 'url'
											? 'url'
											: 'text'
							}
							step={property.type === 'number' ? 'any' : undefined}
							value={
								raw === null || raw === undefined
									? ''
									: typeof raw === 'string' || typeof raw === 'number'
										? String(raw)
										: ''
							}
							disabled={disabled}
							onChange={(event) => {
								const value =
									event.target.value === ''
										? null
										: property.type === 'number'
											? Number(event.target.value)
											: event.target.value
								setValue(property.id, value, property.type === 'date')
							}}
							onBlur={() => {
								if (property.type !== 'date') onChange(values, { commit: true })
							}}
							className="h-8 text-xs"
						/>
					</div>
				)
			})}
		</div>
	)
}

export function TaskTypePropertiesSection({
	task,
	members,
	api
}: {
	readonly task: TaskDto
	readonly members: readonly WorkspaceMemberSummary[]
	readonly api: TaskApiBridge
}) {
	const engine = useSyncEngine()
	const pushToast = useUiStore((s) => s.pushToast)
	const allTypes = useCollectionItems(engine.collections.projectTaskTypes)
	const allProperties = useCollectionItems(engine.collections.projectProperties)
	const types = useMemo(
		() =>
			allTypes
				.filter(
					(row) => row.projectId === task.projectId && (row.archivedAt === null || row.id === task.typeId)
				)
				.sort((a, b) => a.position.localeCompare(b.position)),
		[allTypes, task.projectId, task.typeId]
	)
	const properties = useMemo(
		() =>
			allProperties
				.filter((row) => row.projectId === task.projectId)
				.sort((a, b) => a.position.localeCompare(b.position)),
		[allProperties, task.projectId]
	)
	const currentType =
		types.find((row) => row.id === task.typeId) ?? types.find((row) => row.isDefault) ?? types[0] ?? null
	const typeProperties = useMemo(
		() =>
			currentType
				? currentType.propertyIds
						.map((id) => properties.find((property) => property.id === id))
						.filter((property): property is ProjectPropertyDto => Boolean(property))
				: [],
		[currentType, properties]
	)
	const [draft, setDraft] = useState<Record<string, unknown>>(task.propertyValues ?? {})
	useEffect(() => {
		setDraft(task.propertyValues ?? {})
	}, [task.propertyValues])
	const [conversionTargetId, setConversionTargetId] = useState<string | null>(null)
	const [conversionPreview, setConversionPreview] = useState<TaskTypeConversionPreviewDto | null>(null)
	const [conversionValues, setConversionValues] = useState<Record<string, unknown>>({})
	const [conversionBusy, setConversionBusy] = useState(false)

	useEffect(() => {
		if (types.length > 0) return
		let cancelled = false
		void Promise.all([api.listProjectTaskTypes(task.projectId), api.listProjectProperties(task.projectId)])
			.then(([typeRows, propertyRows]) => {
				if (cancelled) return
				if (typeRows.length > 0) engine.collections.projectTaskTypesManaged.upsertMany(typeRows)
				if (propertyRows.length > 0) engine.collections.projectPropertiesManaged.upsertMany(propertyRows)
			})
			.catch(() => {})
		return () => {
			cancelled = true
		}
	}, [api, engine, task.projectId, types.length])

	const targetType = conversionTargetId ? (types.find((row) => row.id === conversionTargetId) ?? null) : null
	const targetProperties = useMemo(
		() =>
			targetType
				? targetType.propertyIds
						.map((id) => properties.find((property) => property.id === id))
						.filter((property): property is ProjectPropertyDto => Boolean(property))
				: [],
		[targetType, properties]
	)

	async function saveProperties(next: Record<string, unknown>) {
		const previous = task.propertyValues ?? {}
		const changed: Record<string, unknown> = {}
		for (const [propertyId, value] of Object.entries(next)) {
			if (JSON.stringify(previous[propertyId]) !== JSON.stringify(value)) {
				changed[propertyId] = value
			}
		}
		if (Object.keys(changed).length === 0) return
		try {
			const updated = await api.setTaskProperties(task.id, {
				values: changed,
				version: task.version
			})
			engine.collections.tasksManaged.upsertMany([updated])
			await engine.syncNow().catch(() => {})
		} catch (err) {
			setDraft(previous)
			pushToast({ tone: 'danger', title: err instanceof Error ? err.message : t('error.title') })
		}
	}

	function beginConversion(typeId: string) {
		setConversionTargetId(typeId)
		setConversionPreview(null)
		setConversionValues({})
		void api
			.previewTaskTypeConversion(task.id, { typeId })
			.then(setConversionPreview)
			.catch((err) => {
				setConversionTargetId(null)
				pushToast({ tone: 'danger', title: err instanceof Error ? err.message : t('error.title') })
			})
	}

	const missingIds = new Set(
		(conversionPreview?.missingRequiredFields ?? []).map((field) => field.propertyId)
	)
	const conversionReady =
		conversionPreview !== null &&
		[...missingIds].every((propertyId) => {
			const value = conversionValues[propertyId]
			if (value === null || value === undefined || value === '') return false
			if (Array.isArray(value) && value.length === 0) return false
			return true
		})

	return (
		<div className="space-y-2">
			{types.length > 0 ? (
				<div className="space-y-1">
					<span className="text-xs font-medium text-muted-foreground">{t('tasks.detail.type')}</span>
					<Select
						value={currentType?.id ?? 'none'}
						onValueChange={(value) => {
							if (value !== currentType?.id) beginConversion(value)
						}}
					>
						<SelectTrigger aria-label={t('tasks.detail.type')} className="h-8 text-xs">
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							{types.map((type) => (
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
			) : null}
			<PropertyFields
				properties={typeProperties}
				values={draft}
				members={members}
				idPrefix="detail-property"
				onChange={(next, opts) => {
					setDraft(next)
					if (opts.commit) void saveProperties(next)
				}}
			/>
			<Dialog
				open={conversionTargetId !== null}
				onOpenChange={(open) => {
					if (!open) {
						setConversionTargetId(null)
						setConversionPreview(null)
						setConversionValues({})
					}
				}}
			>
				<DialogContent className="max-w-lg">
					<DialogHeader>
						<DialogTitle>{t('tasks.advanced.convert-title')}</DialogTitle>
						<DialogDescription>
							{currentType?.name ?? t('tasks.advanced.default-type')} → {targetType?.name ?? ''}
						</DialogDescription>
					</DialogHeader>
					{!conversionPreview ? (
						<p className="text-xs text-muted-foreground">{t('tasks.advanced.loading-preview')}</p>
					) : (
						<div className="max-h-[60vh] space-y-3 overflow-y-auto pr-1 text-xs">
							{conversionPreview.incompatibleFields.length > 0 ? (
								<div className="space-y-1 rounded-md border border-warning/40 bg-warning/10 p-2">
									<p className="font-medium text-warning">{t('tasks.advanced.incompatible-title')}</p>
									<ul className="list-inside list-disc">
										{conversionPreview.incompatibleFields.map((field) => (
											<li key={field.propertyId}>
												{field.name}:{' '}
												{field.reason === 'not_on_type'
													? t('tasks.advanced.incompatible-not-on-type')
													: t('tasks.advanced.incompatible-invalid')}
											</li>
										))}
									</ul>
									<p className="text-muted-foreground">{t('tasks.advanced.incompatible-clear-note')}</p>
								</div>
							) : null}
							{conversionPreview.missingRequiredFields.length > 0 ? (
								<div className="space-y-1 rounded-md border border-warning/40 bg-warning/10 p-2">
									<p className="font-medium text-warning">
										{t('tasks.advanced.missing-required', {
											names: conversionPreview.missingRequiredFields.map((field) => field.name).join(', ')
										})}
									</p>
								</div>
							) : null}
							<PropertyFields
								properties={targetProperties}
								values={{ ...(task.propertyValues ?? {}), ...conversionValues }}
								members={members}
								idPrefix="convert-property"
								onChange={(next, opts) => {
									const patch: Record<string, unknown> = {}
									for (const property of targetProperties) {
										if (
											JSON.stringify(next[property.id]) !==
											JSON.stringify(
												conversionValues[property.id] !== undefined
													? conversionValues[property.id]
													: task.propertyValues?.[property.id]
											)
										) {
											patch[property.id] = next[property.id]
										}
									}
									setConversionValues((prev) => ({ ...prev, ...patch }))
									void opts
								}}
							/>
						</div>
					)}
					<DialogFooter>
						<Button
							type="button"
							tone="outline"
							onClick={() => {
								setConversionTargetId(null)
								setConversionPreview(null)
								setConversionValues({})
							}}
						>
							{t('common.cancel')}
						</Button>
						<Button
							type="button"
							loading={conversionBusy}
							disabled={!conversionPreview || !conversionReady}
							onClick={() => {
								if (!conversionPreview || !conversionTargetId) return
								setConversionBusy(true)
								void api
									.setTaskType(task.id, {
										typeId: conversionTargetId,
										clearIncompatible: true,
										...(Object.keys(conversionValues).length > 0 ? { propertyValues: conversionValues } : {}),
										version: task.version
									})
									.then(async (updated) => {
										engine.collections.tasksManaged.upsertMany([updated])
										await engine.syncNow().catch(() => {})
										setConversionTargetId(null)
										setConversionPreview(null)
										setConversionValues({})
										pushToast({ tone: 'success', title: t('tasks.advanced.converted') })
									})
									.catch((err) =>
										pushToast({
											tone: 'danger',
											title: err instanceof Error ? err.message : t('error.title')
										})
									)
									.finally(() => setConversionBusy(false))
							}}
						>
							{t('tasks.advanced.convert-confirm')}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</div>
	)
}

export function SecondaryAssigneesSection({
	task,
	members,
	api
}: {
	readonly task: TaskDto
	readonly members: readonly WorkspaceMemberSummary[]
	readonly api: TaskApiBridge
}) {
	const engine = useSyncEngine()
	const pushToast = useUiStore((s) => s.pushToast)
	const [busy, setBusy] = useState(false)
	const secondary = task.secondaryAssigneeIds ?? []
	const candidates = members.filter(
		(member) => !(task.assigneeType === 'user' && member.userId === task.assigneeId)
	)
	if (candidates.length === 0) return null

	async function toggle(userId: string) {
		if (busy) return
		const next = secondary.includes(userId) ? secondary.filter((id) => id !== userId) : [...secondary, userId]
		setBusy(true)
		try {
			const result = await api.setTaskAssignees(task.id, {
				secondaryUserIds: next,
				version: task.version
			})
			engine.collections.tasksManaged.upsertMany([result.task])
			await engine.syncNow().catch(() => {})
		} catch (err) {
			pushToast({ tone: 'danger', title: err instanceof Error ? err.message : t('error.title') })
		} finally {
			setBusy(false)
		}
	}

	return (
		<fieldset className="col-span-2 space-y-1">
			<legend className="text-xs font-medium text-muted-foreground">
				{t('tasks.detail.secondary-assignees')}
			</legend>
			<div className="flex flex-wrap gap-2">
				{candidates.map((member) => {
					const checked = secondary.includes(member.userId)
					return (
						<span key={member.userId} className="flex items-center gap-1.5 text-xs">
							<Checkbox
								aria-label={member.displayName || member.email}
								checked={checked}
								disabled={busy}
								onCheckedChange={() => void toggle(member.userId)}
							/>
							<span>{member.displayName || member.email}</span>
						</span>
					)
				})}
			</div>
		</fieldset>
	)
}

export function TaskWorklogsSection({ task, api }: { readonly task: TaskDto; readonly api: TaskApiBridge }) {
	const pushToast = useUiStore((s) => s.pushToast)
	const boot = useOptionalWorkspace()
	const [worklogs, setWorklogs] = useState<TaskWorklogDto[]>([])
	const [history, setHistory] = useState<readonly Record<string, unknown>[]>([])
	const [loading, setLoading] = useState(true)
	const [error, setError] = useState(false)
	const [busy, setBusy] = useState(false)
	const [timerBusy, setTimerBusy] = useState(false)
	const [manualStart, setManualStart] = useState('')
	const [manualEnd, setManualEnd] = useState('')
	const [manualNote, setManualNote] = useState('')
	const [editingId, setEditingId] = useState<string | null>(null)
	const [editDuration, setEditDuration] = useState('')
	const [editNote, setEditNote] = useState('')

	const load = useCallback(() => {
		setLoading(true)
		setError(false)
		void Promise.all([api.listTaskWorklogs(task.id), api.listTaskWorklogHistory(task.id)])
			.then(([rows, historyRows]) => {
				setWorklogs(rows)
				setHistory(historyRows)
			})
			.catch(() => setError(true))
			.finally(() => setLoading(false))
	}, [api, task.id])

	useEffect(() => {
		load()
	}, [load])

	const activeTimer = worklogs.find((entry) => entry.endedAt === null)

	function toIso(value: string): string {
		return new Date(value).toISOString()
	}

	async function startTimer() {
		if (timerBusy) return
		setTimerBusy(true)
		try {
			await api.startTaskTimer(task.id, {})
			load()
		} catch (err) {
			pushToast({ tone: 'danger', title: err instanceof Error ? err.message : t('error.title') })
		} finally {
			setTimerBusy(false)
		}
	}

	async function stopTimer() {
		if (timerBusy) return
		setTimerBusy(true)
		try {
			await api.stopTaskTimer(task.id, {})
			load()
		} catch (err) {
			pushToast({ tone: 'danger', title: err instanceof Error ? err.message : t('error.title') })
		} finally {
			setTimerBusy(false)
		}
	}

	async function addManual() {
		if (busy || !manualStart || !manualEnd) return
		setBusy(true)
		try {
			await api.createTaskWorklog(task.id, {
				startedAt: toIso(manualStart),
				endedAt: toIso(manualEnd),
				note: manualNote.trim()
			})
			setManualStart('')
			setManualEnd('')
			setManualNote('')
			load()
		} catch (err) {
			pushToast({ tone: 'danger', title: err instanceof Error ? err.message : t('error.title') })
		} finally {
			setBusy(false)
		}
	}

	async function saveCorrection(entry: TaskWorklogDto) {
		const duration = Number(editDuration)
		if (!Number.isFinite(duration) || duration < 1) return
		const body: UpdateTaskWorklogBody = {
			durationSeconds: Math.max(1, Math.round(duration)),
			note: editNote.trim(),
			version: entry.version
		}
		try {
			await api.updateTaskWorklog(entry.id, body)
			setEditingId(null)
			load()
		} catch (err) {
			pushToast({ tone: 'danger', title: err instanceof Error ? err.message : t('error.title') })
		}
	}

	async function remove(entry: TaskWorklogDto) {
		try {
			await api.deleteTaskWorklog(entry.id)
			load()
		} catch (err) {
			pushToast({ tone: 'danger', title: err instanceof Error ? err.message : t('error.title') })
		}
	}

	return (
		<div className="space-y-2">
			<h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
				<Clock className="size-3.5" aria-hidden />
				<span>
					{t('tasks.detail.worklogs')} ({worklogs.length})
				</span>
			</h3>
			{error ? (
				<div
					role="alert"
					className="flex items-center justify-between gap-2 rounded bg-destructive/10 px-2 py-1.5 text-xs text-destructive"
				>
					<span>{t('tasks.detail.worklogs-load-failed')}</span>
					<Button type="button" size="sm" tone="outline" className="h-6 px-2 text-xs" onClick={load}>
						{t('tasks.detail.retry')}
					</Button>
				</div>
			) : null}
			<div className="flex flex-wrap gap-1.5">
				{activeTimer ? (
					<Button
						type="button"
						size="sm"
						tone="outline"
						className="gap-1"
						loading={timerBusy}
						onClick={() => void stopTimer()}
					>
						<Square className="size-3" aria-hidden />
						{t('tasks.detail.stop-timer')}
					</Button>
				) : (
					<Button
						type="button"
						size="sm"
						tone="outline"
						className="gap-1"
						loading={timerBusy}
						onClick={() => void startTimer()}
					>
						<Play className="size-3" aria-hidden />
						{t('tasks.detail.start-timer')}
					</Button>
				)}
				{activeTimer && activeTimer.userId === boot?.currentUserId ? (
					<span className="self-center text-xs text-muted-foreground">{t('tasks.detail.timer-running')}</span>
				) : null}
			</div>
			{loading && worklogs.length === 0 ? (
				<p className="text-xs text-muted-foreground">{t('tasks.detail.worklogs-loading')}</p>
			) : worklogs.length === 0 ? (
				<p className="text-xs text-muted-foreground">{t('tasks.detail.no-worklogs')}</p>
			) : (
				<ul className="space-y-1.5">
					{worklogs.map((entry) => (
						<li key={entry.id} className="space-y-1 rounded border border-border px-2 py-1.5 text-xs">
							<div className="flex flex-wrap items-center justify-between gap-2">
								<span className="font-medium">
									{entry.endedAt === null
										? t('tasks.detail.worklog-running')
										: formatMinutes(Math.round((entry.durationSeconds ?? 0) / 60))}
								</span>
								<span className="text-muted-foreground">{new Date(entry.startedAt).toLocaleString()}</span>
							</div>
							<div className="flex flex-wrap items-center justify-between gap-2">
								<span className="text-muted-foreground">
									{entry.note || t('tasks.detail.worklog-no-note')}
									<Badge tone="outline" className="ml-1.5">
										{t(`tasks.detail.worklog-source.${entry.source}` as never)}
									</Badge>
								</span>
								<div className="flex gap-1">
									<Button
										type="button"
										size="sm"
										tone="ghost"
										className="h-6 px-1.5 text-[11px]"
										onClick={() => {
											if (editingId === entry.id) {
												setEditingId(null)
												return
											}
											setEditingId(entry.id)
											setEditDuration(String(entry.durationSeconds ?? 0))
											setEditNote(entry.note)
										}}
									>
										{t('tasks.detail.worklog-correct')}
									</Button>
									<Button
										type="button"
										size="sm"
										tone="ghost"
										className="h-6 px-1.5 text-[11px] text-destructive"
										onClick={() => void remove(entry)}
									>
										{t('tasks.detail.worklog-delete')}
									</Button>
								</div>
							</div>
							{editingId === entry.id ? (
								<div className="flex flex-wrap items-end gap-1.5 border-t border-border pt-1.5">
									<div className="space-y-1">
										<label htmlFor={`worklog-duration-${entry.id}`} className="text-[11px] font-medium">
											{t('tasks.detail.worklog-seconds')}
										</label>
										<Input
											id={`worklog-duration-${entry.id}`}
											type="number"
											min={1}
											value={editDuration}
											onChange={(event) => setEditDuration(event.target.value)}
											className="h-7 w-24 text-xs"
										/>
									</div>
									<div className="min-w-32 flex-1 space-y-1">
										<label htmlFor={`worklog-note-${entry.id}`} className="text-[11px] font-medium">
											{t('tasks.detail.worklog-note')}
										</label>
										<Input
											id={`worklog-note-${entry.id}`}
											value={editNote}
											onChange={(event) => setEditNote(event.target.value)}
											className="h-7 text-xs"
										/>
									</div>
									<Button type="button" size="sm" className="h-7" onClick={() => void saveCorrection(entry)}>
										{t('common.save')}
									</Button>
								</div>
							) : null}
						</li>
					))}
				</ul>
			)}
			<div className="space-y-1.5 rounded border border-border p-2">
				<p className="text-xs font-medium text-muted-foreground">{t('tasks.detail.add-worklog')}</p>
				<div className="grid grid-cols-2 gap-1.5">
					<div className="space-y-1">
						<label htmlFor="worklog-manual-start" className="text-[11px] font-medium">
							{t('tasks.detail.worklog-start')}
						</label>
						<DateTimePicker
							id="worklog-manual-start"
							value={manualStart}
							onChange={setManualStart}
							className="h-7"
						/>
					</div>
					<div className="space-y-1">
						<label htmlFor="worklog-manual-end" className="text-[11px] font-medium">
							{t('tasks.detail.worklog-end')}
						</label>
						<DateTimePicker
							id="worklog-manual-end"
							value={manualEnd}
							onChange={setManualEnd}
							className="h-7"
						/>
					</div>
				</div>
				<div className="flex items-end gap-1.5">
					<div className="min-w-0 flex-1 space-y-1">
						<label htmlFor="worklog-manual-note" className="text-[11px] font-medium">
							{t('tasks.detail.worklog-note')}
						</label>
						<Input
							id="worklog-manual-note"
							value={manualNote}
							onChange={(event) => setManualNote(event.target.value)}
							className="h-7 text-xs"
						/>
					</div>
					<Button
						type="button"
						size="sm"
						className="h-7"
						loading={busy}
						disabled={!manualStart || !manualEnd}
						onClick={() => void addManual()}
					>
						{t('tasks.detail.log-time')}
					</Button>
				</div>
			</div>
			{history.length > 0 ? (
				<details className="text-xs">
					<summary className="cursor-pointer text-muted-foreground">
						{t('tasks.detail.worklog-history', { count: history.length })}
					</summary>
					<ul className="mt-1 space-y-1">
						{history.slice(0, 20).map((row, index) => (
							<li
								key={String(row['id'] ?? index)}
								className="flex justify-between gap-2 text-muted-foreground"
							>
								<span>{String(row['action'] ?? '')}</span>
								<span>
									{typeof row['createdAt'] === 'string' ? new Date(row['createdAt']).toLocaleString() : ''}
								</span>
							</li>
						))}
					</ul>
				</details>
			) : null}
		</div>
	)
}

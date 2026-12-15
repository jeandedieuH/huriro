import type { CapacityAllocationDto, CapacityReportDto, ProjectDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { Plus, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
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
import { Skeleton } from '@/components/ui/skeleton'
import { useWorkspace } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'
import { useProjectAccessContext, useWorkspaceMembers } from './project-shared'

function isoDaysAgo(days: number): string {
	const date = new Date()
	date.setDate(date.getDate() - days)
	return date.toLocaleDateString('en-CA')
}

export function ProjectCapacityPage({ project }: { readonly project: ProjectDto }) {
	const { api } = useWorkspace()
	const access = useProjectAccessContext()
	const canManage = access?.canManage ?? true
	const pushToast = useUiStore((s) => s.pushToast)
	const { members } = useWorkspaceMembers(api)
	const [from, setFrom] = useState(isoDaysAgo(6))
	const [to, setTo] = useState(isoDaysAgo(0))
	const [report, setReport] = useState<CapacityReportDto | null>(null)
	const [loading, setLoading] = useState(true)
	const [error, setError] = useState(false)
	const [allocations, setAllocations] = useState<CapacityAllocationDto[]>([])
	const [allocationOpen, setAllocationOpen] = useState(false)
	const [allocUserId, setAllocUserId] = useState('')
	const [allocStart, setAllocStart] = useState(isoDaysAgo(0))
	const [allocEnd, setAllocEnd] = useState(isoDaysAgo(-6))
	const [allocPercent, setAllocPercent] = useState('50')
	const [allocNote, setAllocNote] = useState('')
	const [busy, setBusy] = useState(false)

	const loadReport = useCallback(() => {
		setLoading(true)
		setError(false)
		void api
			.getProjectCapacity(project.id, { from, to })
			.then((data) => setReport(data))
			.catch(() => setError(true))
			.finally(() => setLoading(false))
	}, [api, project.id, from, to])

	const loadAllocations = useCallback(() => {
		void api
			.listCapacityAllocations(project.id)
			.then(setAllocations)
			.catch(() => {})
	}, [api, project.id])

	useEffect(() => {
		loadReport()
	}, [loadReport])

	useEffect(() => {
		loadAllocations()
	}, [loadAllocations])

	useEffect(() => {
		if (!allocUserId && members[0]) setAllocUserId(members[0].userId)
	}, [allocUserId, members])

	const memberName = (userId: string) => {
		const member = members.find((m) => m.userId === userId)
		return member?.displayName || member?.email || userId.slice(0, 8)
	}

	async function createAllocation() {
		if (!allocUserId || busy) return
		setBusy(true)
		try {
			const created = await api.createCapacityAllocation(project.id, {
				userId: allocUserId,
				startDate: allocStart,
				endDate: allocEnd,
				allocationPercent: Math.max(0, Math.min(100, Number(allocPercent) || 0)),
				note: allocNote.trim()
			})
			setAllocations((prev) => [...prev, created])
			setAllocationOpen(false)
			setAllocNote('')
			loadReport()
			pushToast({ tone: 'success', title: t('projects.capacity.allocation-created') })
		} catch (err) {
			pushToast({ tone: 'danger', title: err instanceof Error ? err.message : t('error.title') })
		} finally {
			setBusy(false)
		}
	}

	return (
		<div className="space-y-5 p-6">
			<header className="flex flex-wrap items-start justify-between gap-3">
				<div>
					<h2 className="text-lg font-semibold">{t('projects.capacity.title')}</h2>
					<p className="text-xs text-muted-foreground">{t('projects.capacity.subtitle')}</p>
				</div>
				<div className="flex flex-wrap items-end gap-2">
					<div className="space-y-1">
						<label htmlFor="capacity-from" className="text-xs font-medium">
							{t('projects.capacity.from')}
						</label>
						<Input
							id="capacity-from"
							type="date"
							value={from}
							onChange={(ev) => setFrom(ev.target.value)}
							className="h-8 text-xs"
						/>
					</div>
					<div className="space-y-1">
						<label htmlFor="capacity-to" className="text-xs font-medium">
							{t('projects.capacity.to')}
						</label>
						<Input
							id="capacity-to"
							type="date"
							value={to}
							onChange={(ev) => setTo(ev.target.value)}
							className="h-8 text-xs"
						/>
					</div>
					<Button type="button" size="sm" tone="outline" onClick={loadReport}>
						{t('projects.capacity.refresh')}
					</Button>
				</div>
			</header>

			<p className="rounded-md border border-border bg-muted/30 p-2 text-xs text-muted-foreground">
				{t('projects.capacity.definitions')}
			</p>

			{loading && !report ? (
				<Skeleton className="h-40 w-full" />
			) : error || !report ? (
				<EmptyState
					title={t('projects.capacity.load-failed')}
					action={
						<Button type="button" size="sm" tone="outline" onClick={loadReport}>
							{t('error.retry')}
						</Button>
					}
				/>
			) : (
				<div className="overflow-x-auto rounded-lg border border-border">
					<table className="w-full text-left text-xs">
						<caption className="sr-only">{t('projects.capacity.table-caption')}</caption>
						<thead className="bg-muted/40 text-muted-foreground">
							<tr>
								<th scope="col" className="px-3 py-2 font-medium">
									{t('projects.capacity.col.user')}
								</th>
								<th scope="col" className="px-3 py-2 font-medium">
									{t('projects.capacity.col.available')}
								</th>
								<th scope="col" className="px-3 py-2 font-medium">
									{t('projects.capacity.col.leave')}
								</th>
								<th scope="col" className="px-3 py-2 font-medium">
									{t('projects.capacity.col.after-leave')}
								</th>
								<th scope="col" className="px-3 py-2 font-medium">
									{t('projects.capacity.col.allocated')}
								</th>
								<th scope="col" className="px-3 py-2 font-medium">
									{t('projects.capacity.col.logged')}
								</th>
								<th scope="col" className="px-3 py-2 font-medium">
									{t('projects.capacity.col.open-tasks')}
								</th>
								<th scope="col" className="px-3 py-2 font-medium">
									{t('projects.capacity.col.open-estimate')}
								</th>
							</tr>
						</thead>
						<tbody>
							{report.users.map((user) => (
								<tr key={user.userId} className="border-t border-border">
									<th scope="row" className="px-3 py-2 font-medium">
										{memberName(user.userId)}
									</th>
									<td className="px-3 py-2 tnum">{user.availableMinutes}</td>
									<td className="px-3 py-2 tnum">{user.leaveMinutes}</td>
									<td className="px-3 py-2 tnum">{user.availableAfterLeaveMinutes}</td>
									<td className="px-3 py-2 tnum">{user.allocatedMinutes}</td>
									<td className="px-3 py-2 tnum">{user.loggedMinutes}</td>
									<td className="px-3 py-2 tnum">{user.openTaskCount}</td>
									<td className="px-3 py-2 tnum">{user.openEstimate}</td>
								</tr>
							))}
						</tbody>
						<tfoot className="bg-muted/20 font-medium">
							<tr className="border-t border-border">
								<th scope="row" className="px-3 py-2">
									{t('projects.capacity.totals')}
								</th>
								<td className="px-3 py-2" />
								<td className="px-3 py-2" />
								<td className="px-3 py-2 tnum">{report.totals.availableAfterLeaveMinutes}</td>
								<td className="px-3 py-2 tnum">{report.totals.allocatedMinutes}</td>
								<td className="px-3 py-2 tnum">{report.totals.loggedMinutes}</td>
								<td className="px-3 py-2 tnum">{report.totals.openTaskCount}</td>
								<td className="px-3 py-2 tnum">{report.totals.openEstimate}</td>
							</tr>
						</tfoot>
					</table>
				</div>
			)}

			<section className="space-y-3 border-t border-border pt-5">
				<div className="flex flex-wrap items-start justify-between gap-2">
					<div>
						<h3 className="text-sm font-semibold">{t('projects.capacity.allocations-title')}</h3>
						<p className="text-xs text-muted-foreground">{t('projects.capacity.allocations-hint')}</p>
					</div>
					{canManage ? (
						<Button type="button" size="sm" className="gap-1.5" onClick={() => setAllocationOpen(true)}>
							<Plus className="size-3.5" aria-hidden />
							{t('projects.capacity.new-allocation')}
						</Button>
					) : null}
				</div>
				{allocations.length === 0 ? (
					<EmptyState
						title={t('projects.capacity.allocations-empty-title')}
						hint={t('projects.capacity.allocations-empty-hint')}
					/>
				) : (
					<ul className="space-y-2">
						{allocations.map((allocation) => (
							<li
								key={allocation.id}
								className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3"
							>
								<div className="min-w-0">
									<p className="text-sm font-medium">
										{memberName(allocation.userId)}{' '}
										<Badge tone="info">
											{t('projects.capacity.percent', { percent: allocation.allocationPercent })}
										</Badge>
									</p>
									<p className="text-xs text-muted-foreground">
										{allocation.startDate} – {allocation.endDate}
										{allocation.note ? ` · ${allocation.note}` : ''}
									</p>
								</div>
								{canManage ? (
									<Button
										type="button"
										size="sm"
										tone="ghost"
										aria-label={t('projects.capacity.delete-allocation', {
											name: memberName(allocation.userId)
										})}
										onClick={() => {
											void api
												.deleteCapacityAllocation(project.id, allocation.id)
												.then(() => {
													setAllocations((prev) => prev.filter((a) => a.id !== allocation.id))
													loadReport()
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
							</li>
						))}
					</ul>
				)}
			</section>

			<Dialog open={allocationOpen} onOpenChange={setAllocationOpen}>
				<DialogContent className="max-w-md">
					<DialogHeader>
						<DialogTitle>{t('projects.capacity.new-allocation')}</DialogTitle>
						<DialogDescription>{t('projects.capacity.new-allocation-hint')}</DialogDescription>
					</DialogHeader>
					<div className="space-y-3">
						<div className="space-y-1">
							<span className="text-xs font-medium">{t('projects.capacity.user')}</span>
							<Select value={allocUserId} onValueChange={setAllocUserId}>
								<SelectTrigger aria-label={t('projects.capacity.user')}>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{members.map((member) => (
										<SelectItem key={member.userId} value={member.userId}>
											{member.displayName || member.email}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
						<div className="grid grid-cols-2 gap-2">
							<div className="space-y-1">
								<label htmlFor="allocation-start" className="text-xs font-medium">
									{t('projects.capacity.from')}
								</label>
								<Input
									id="allocation-start"
									type="date"
									value={allocStart}
									onChange={(ev) => setAllocStart(ev.target.value)}
								/>
							</div>
							<div className="space-y-1">
								<label htmlFor="allocation-end" className="text-xs font-medium">
									{t('projects.capacity.to')}
								</label>
								<Input
									id="allocation-end"
									type="date"
									value={allocEnd}
									onChange={(ev) => setAllocEnd(ev.target.value)}
								/>
							</div>
						</div>
						<div className="space-y-1">
							<label htmlFor="allocation-percent" className="text-xs font-medium">
								{t('projects.capacity.allocation-percent')}
							</label>
							<Input
								id="allocation-percent"
								type="number"
								min={0}
								max={100}
								value={allocPercent}
								onChange={(ev) => setAllocPercent(ev.target.value)}
							/>
						</div>
						<div className="space-y-1">
							<label htmlFor="allocation-note" className="text-xs font-medium">
								{t('projects.capacity.note')}
							</label>
							<Input
								id="allocation-note"
								value={allocNote}
								onChange={(ev) => setAllocNote(ev.target.value)}
							/>
						</div>
					</div>
					<DialogFooter>
						<Button type="button" tone="outline" onClick={() => setAllocationOpen(false)}>
							{t('common.cancel')}
						</Button>
						<Button
							type="button"
							loading={busy}
							disabled={!allocUserId || !allocStart || !allocEnd}
							onClick={() => void createAllocation()}
						>
							{t('common.save')}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</div>
	)
}

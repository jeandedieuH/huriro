import type { ConvertBoardStickiesResponse } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import type { BoardElement } from '@huriro/whiteboard'
import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle
} from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { TaskApiBridge, WorkspaceMemberSummary } from '@/lib/sync-bootstrap'
import { useWorkspace } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'

const LAST_PROJECT_KEY = 'huriro.whiteboard.lastIssueProject'

export interface ConvertStickiesDialogProps {
	readonly open: boolean
	readonly onOpenChange: (open: boolean) => void
	readonly stickies: readonly BoardElement[]
	readonly api: TaskApiBridge
	readonly pageId: string
	readonly onConverted?: ((result: ConvertBoardStickiesResponse) => void) | undefined
}

/** Project/status picker for single or bulk sticky → issue conversion (W3 §5.3). */
export function ConvertStickiesDialog({
	open,
	onOpenChange,
	stickies,
	api,
	pageId,
	onConverted
}: ConvertStickiesDialogProps) {
	const engine = useSyncEngine()
	const { api: workspaceApi } = useWorkspace()
	const allProjects = useCollectionItems(engine.collections.projects)
	const allStatuses = useCollectionItems(engine.collections.projectStatuses)
	const pushToast = useUiStore((s) => s.pushToast)
	const activeProjectId = useUiStore((s) => s.activeProjectId)
	const projects = useMemo(() => allProjects.filter((p) => p.archivedAt === null), [allProjects])
	const [projectId, setProjectId] = useState('')
	const [statusId, setStatusId] = useState('')
	const [priority, setPriority] = useState('2')
	const [assigneeId, setAssigneeId] = useState('unassigned')
	const [members, setMembers] = useState<readonly WorkspaceMemberSummary[]>([])
	const [busy, setBusy] = useState(false)

	useEffect(() => {
		if (!open) return
		const remembered = typeof localStorage === 'undefined' ? null : localStorage.getItem(LAST_PROJECT_KEY)
		const initial = projects.find((p) => p.id === remembered)?.id ?? activeProjectId ?? projects[0]?.id ?? ''
		setProjectId(initial)
	}, [activeProjectId, open, projects])

	const statuses = useMemo(
		() => allStatuses.filter((s) => s.projectId === projectId),
		[allStatuses, projectId]
	)
	useEffect(() => {
		if (!open) return
		setStatusId(statuses.find((s) => s.isDefault)?.id ?? statuses[0]?.id ?? '')
	}, [open, statuses])

	useEffect(() => {
		if (!open) return
		let cancelled = false
		void workspaceApi
			.listMembers()
			.then((rows) => {
				if (!cancelled) setMembers(rows)
			})
			.catch(() => {
				if (!cancelled) setMembers([])
			})
		return () => {
			cancelled = true
		}
	}, [open, workspaceApi])

	async function submit() {
		if (!api.convertBoardStickies || !projectId || stickies.length === 0) return
		setBusy(true)
		try {
			const result = await api.convertBoardStickies(pageId, {
				elementIds: stickies.map((el) => el.id),
				projectId,
				...(statusId ? { statusId } : {}),
				priority: Number(priority),
				...(assigneeId !== 'unassigned' ? { assigneeId } : {})
			})
			if (typeof localStorage !== 'undefined') localStorage.setItem(LAST_PROJECT_KEY, projectId)
			pushToast({
				tone: 'success',
				title: t('whiteboard.convert.success', { count: result.converted.length }),
				actionLabel: t('whiteboard.convert.undo'),
				onAction: () => {
					void api.undoBoardStickyConversion?.(pageId, result.undoToken)
				}
			})
			onConverted?.(result)
			onOpenChange(false)
		} catch (err) {
			pushToast({
				tone: 'danger',
				title: t('whiteboard.convert.error'),
				description: err instanceof Error ? err.message : undefined
			})
		} finally {
			setBusy(false)
		}
	}

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-w-sm">
				<DialogHeader>
					<DialogTitle>{t('whiteboard.convert.title', { count: stickies.length })}</DialogTitle>
					<DialogDescription>{t('whiteboard.convert.description')}</DialogDescription>
				</DialogHeader>
				<div className="grid gap-3">
					<div className="space-y-1">
						<span className="text-xs font-medium">{t('tasks.create.project-label')}</span>
						<Select value={projectId} onValueChange={setProjectId}>
							<SelectTrigger aria-label={t('tasks.create.project-label')}>
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{projects.map((project) => (
									<SelectItem key={project.id} value={project.id}>
										{project.key} · {project.name}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>
					<div className="space-y-1">
						<span className="text-xs font-medium">{t('tasks.detail.status')}</span>
						<Select value={statusId} onValueChange={setStatusId}>
							<SelectTrigger aria-label={t('tasks.detail.status')}>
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
					</div>
					<div className="grid grid-cols-2 gap-2">
						<div className="space-y-1">
							<span className="text-xs font-medium">{t('tasks.detail.priority')}</span>
							<Select value={priority} onValueChange={setPriority}>
								<SelectTrigger aria-label={t('tasks.detail.priority')}>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{([0, 1, 2, 3, 4] as const).map((value) => (
										<SelectItem key={value} value={String(value)}>
											{t(`tasks.priority.${value}` as never)}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
						<div className="space-y-1">
							<span className="text-xs font-medium">{t('tasks.detail.assignee')}</span>
							<Select value={assigneeId} onValueChange={setAssigneeId}>
								<SelectTrigger aria-label={t('tasks.detail.assignee')}>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="unassigned">{t('tasks.detail.unassigned')}</SelectItem>
									{members.map((member) => (
										<SelectItem key={member.userId} value={member.userId}>
											{member.displayName || member.email}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
					</div>
				</div>
				<DialogFooter>
					<Button type="button" tone="outline" onClick={() => onOpenChange(false)}>
						{t('common.cancel')}
					</Button>
					<Button
						type="button"
						disabled={busy || !projectId || projects.length === 0}
						onClick={() => void submit()}
					>
						{t('whiteboard.convert.submit')}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	)
}

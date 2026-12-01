import type { AiAssistantToolTraceDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { Check, ChevronDown, ChevronRight, RotateCcw, ShieldAlert, Wrench, X } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

export interface AssistantActionCardsProps {
	readonly toolCalls: readonly AiAssistantToolTraceDto[]
	readonly onUndo: (undoId: string) => Promise<boolean>
	readonly onDecideApproval: (approvalId: string, decision: 'approve' | 'deny') => Promise<boolean>
}

export function AssistantActionCards({ toolCalls, onUndo, onDecideApproval }: AssistantActionCardsProps) {
	const [expanded, setExpanded] = useState(true)
	const [undoneIds, setUndoneIds] = useState<Record<string, boolean>>({})
	const [approvalDecisions, setApprovalDecisions] = useState<Record<string, 'approved' | 'denied'>>({})
	const [busyId, setBusyId] = useState<string | null>(null)

	if (toolCalls.length === 0) return null

	async function handleUndo(undoId: string) {
		setBusyId(undoId)
		const ok = await onUndo(undoId)
		setBusyId(null)
		if (ok) setUndoneIds((prev) => ({ ...prev, [undoId]: true }))
	}

	async function handleDecide(approvalId: string, decision: 'approve' | 'deny') {
		setBusyId(approvalId)
		const ok = await onDecideApproval(approvalId, decision)
		setBusyId(null)
		if (ok) {
			setApprovalDecisions((prev) => ({
				...prev,
				[approvalId]: decision === 'approve' ? 'approved' : 'denied'
			}))
		}
	}

	return (
		<div className="mt-2 rounded-lg border border-border bg-surface-2/50 p-2 text-xs">
			<button
				type="button"
				onClick={() => setExpanded((v) => !v)}
				className="flex w-full items-center justify-between gap-2 font-medium text-muted-foreground hover:text-foreground"
			>
				<span className="inline-flex items-center gap-1.5">
					<Wrench className="size-3.5" aria-hidden />
					<span>
						{t('ai.assistant.tools')} ({toolCalls.length})
					</span>
				</span>
				{expanded ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
			</button>

			{expanded ? (
				<div className="mt-2 space-y-2">
					{toolCalls.map((call, idx) => {
						const approvalState = call.approvalId ? approvalDecisions[call.approvalId] : undefined
						const isUndone = call.undoId ? Boolean(undoneIds[call.undoId]) : false
						return (
							<div
								key={`${call.tool}-${call.approvalId ?? call.undoId ?? idx}`}
								className="rounded-md border border-border/70 bg-background p-2 space-y-1.5"
							>
								<div className="flex flex-wrap items-center justify-between gap-1.5">
									<div className="flex items-center gap-1.5">
										<span className="font-mono font-semibold text-foreground">{call.tool}</span>
										<Badge tone="outline">{call.tier}</Badge>
									</div>
									<Badge
										tone={
											call.status === 'ok'
												? 'success'
												: call.status === 'approval_required'
													? 'warning'
													: 'danger'
										}
									>
										{call.status}
									</Badge>
								</div>
								<p className="text-[11px] text-muted-foreground whitespace-pre-wrap">{call.summary}</p>

								{call.undoId ? (
									<div className="flex items-center justify-end pt-1">
										<Button
											type="button"
											size="sm"
											tone="outline"
											disabled={isUndone || busyId === call.undoId}
											onClick={() => call.undoId && void handleUndo(call.undoId)}
										>
											<RotateCcw className="size-3" aria-hidden />
											<span>{isUndone ? t('ai.assistant.undone') : t('ai.assistant.undo')}</span>
										</Button>
									</div>
								) : null}

								{call.status === 'approval_required' && call.approvalId ? (
									<div className="flex flex-wrap items-center justify-between gap-2 rounded bg-amber-500/10 px-2 py-1.5">
										<span className="inline-flex items-center gap-1 text-[11px] font-medium text-foreground">
											<ShieldAlert className="size-3.5 text-amber-500" aria-hidden />
											<span>R2 Approval</span>
										</span>
										{approvalState ? (
											<Badge tone={approvalState === 'approved' ? 'success' : 'danger'}>
												{approvalState === 'approved' ? t('ai.assistant.approved') : t('ai.assistant.denied')}
											</Badge>
										) : (
											<div className="flex items-center gap-1.5">
												<Button
													type="button"
													size="sm"
													tone="default"
													disabled={busyId === call.approvalId}
													onClick={() => call.approvalId && void handleDecide(call.approvalId, 'approve')}
												>
													<Check className="size-3" aria-hidden />
													<span>{t('ai.assistant.approve')}</span>
												</Button>
												<Button
													type="button"
													size="sm"
													tone="outline"
													disabled={busyId === call.approvalId}
													onClick={() => call.approvalId && void handleDecide(call.approvalId, 'deny')}
												>
													<X className="size-3" aria-hidden />
													<span>{t('ai.assistant.deny')}</span>
												</Button>
											</div>
										)}
									</div>
								) : null}
							</div>
						)
					})}
				</div>
			) : null}
		</div>
	)
}

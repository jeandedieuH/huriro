import type { AiAssistantToolTraceDto, DecideApprovalResult } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { Check, ChevronDown, ChevronRight, RotateCcw, ShieldAlert, Wrench, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

export interface AssistantActionCardsProps {
	readonly toolCalls: readonly AiAssistantToolTraceDto[]
	readonly onUndo: (undoId: string) => Promise<{ readonly ok: boolean; readonly message?: string }>
	readonly onDecideApproval: (
		approvalId: string,
		decision: 'approve' | 'deny'
	) => Promise<DecideApprovalResult>
}

function statusTone(status: DecideApprovalResult['status']): 'success' | 'danger' | 'warning' | 'secondary' {
	if (status === 'executed' || status === 'approved') return 'success'
	if (status === 'failed' || status === 'denied') return 'danger'
	if (status === 'expired') return 'warning'
	if (status === 'executing') return 'warning'
	return 'secondary'
}

function approvalLabel(result: DecideApprovalResult): string {
	switch (result.status) {
		case 'executed':
		case 'approved':
			return t('ai.assistant.executed')
		case 'failed':
			return t('ai.assistant.failed')
		case 'denied':
			return t('ai.assistant.denied')
		case 'expired':
			return t('ai.assistant.expired')
		case 'executing':
			return t('ai.assistant.executing')
		default:
			return t('ai.assistant.pending')
	}
}

function executionResultSummary(result: DecideApprovalResult): string | null {
	if (result.executionResult === undefined || result.executionResult === null) return null
	if (typeof result.executionResult === 'string') return result.executionResult.slice(0, 200)
	if (typeof result.executionResult === 'object') {
		const record = result.executionResult as Record<string, unknown>
		const markdown = typeof record['markdown'] === 'string' ? record['markdown'] : null
		if (markdown) return markdown.trim().slice(0, 240)
		try {
			return JSON.stringify(result.executionResult).slice(0, 200)
		} catch {
			return null
		}
	}
	return String(result.executionResult).slice(0, 200)
}

function hasActionableToolCall(toolCalls: readonly AiAssistantToolTraceDto[]): boolean {
	return toolCalls.some(
		(call) =>
			call.status === 'approval_required' ||
			call.status === 'error' ||
			call.status === 'denied' ||
			Boolean(call.undoId)
	)
}

export function AssistantActionCards({ toolCalls, onUndo, onDecideApproval }: AssistantActionCardsProps) {
	const hasActionable = hasActionableToolCall(toolCalls)
	const [expanded, setExpanded] = useState(hasActionable)
	const [undoneIds, setUndoneIds] = useState<Record<string, boolean>>({})
	const [undoErrors, setUndoErrors] = useState<Record<string, string>>({})
	const [approvalResults, setApprovalResults] = useState<Record<string, DecideApprovalResult>>({})
	const [busyId, setBusyId] = useState<string | null>(null)

	useEffect(() => {
		if (hasActionable) setExpanded(true)
	}, [hasActionable])

	if (toolCalls.length === 0) return null

	async function handleUndo(undoId: string) {
		setBusyId(undoId)
		setUndoErrors((prev) => {
			const next = { ...prev }
			delete next[undoId]
			return next
		})
		const result = await onUndo(undoId)
		setBusyId(null)
		if (result.ok) setUndoneIds((prev) => ({ ...prev, [undoId]: true }))
		else {
			setUndoErrors((prev) => ({
				...prev,
				[undoId]: result.message ?? 'Undo failed — the item may have changed.'
			}))
		}
	}

	async function handleDecide(approvalId: string, decision: 'approve' | 'deny') {
		setBusyId(approvalId)
		const result = await onDecideApproval(approvalId, decision)
		setBusyId(null)
		setApprovalResults((prev) => ({ ...prev, [approvalId]: result }))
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
						const approvalResult = call.approvalId ? approvalResults[call.approvalId] : undefined
						const isApprovalBusy = Boolean(call.approvalId && busyId === call.approvalId)
						const isUndone = call.undoId ? Boolean(undoneIds[call.undoId]) : false
						const undoError = call.undoId ? undoErrors[call.undoId] : undefined
						const resultSummary = approvalResult ? executionResultSummary(approvalResult) : null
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
									<div className="space-y-1 pt-1">
										<div className="flex items-center justify-end">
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
										{undoError ? (
											<p role="alert" className="text-[11px] text-destructive">
												{undoError}
											</p>
										) : null}
									</div>
								) : null}

								{call.status === 'approval_required' && call.approvalId ? (
									<div className="space-y-1.5 rounded bg-amber-500/10 px-2 py-1.5">
										<div className="flex flex-wrap items-center justify-between gap-2">
											<span className="inline-flex items-center gap-1 text-[11px] font-medium text-foreground">
												<ShieldAlert className="size-3.5 text-amber-500" aria-hidden />
												<span>R2 Approval</span>
											</span>
											{approvalResult ? (
												<Badge tone={statusTone(approvalResult.status)}>
													{approvalLabel(approvalResult)}
													{approvalResult.status === 'failed' && resultSummary ? `: ${resultSummary}` : ''}
												</Badge>
											) : isApprovalBusy ? (
												<Badge tone="warning">{t('ai.assistant.executing')}</Badge>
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
										{approvalResult?.status === 'executed' && resultSummary ? (
											<p className="text-[11px] text-muted-foreground whitespace-pre-wrap">{resultSummary}</p>
										) : null}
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

import type { AgentInspectorResponse } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { Activity, Download, Pause, Play, RefreshCw, RotateCcw } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import type { TaskApiBridge } from '@/lib/api-bridge'
import {
	SettingsCard,
	SettingsCardBody,
	SettingsCardHeader,
	SettingsEmptyState,
	SettingsNotice,
	SettingsSkeleton
} from './settings-primitives'

export interface AgentRunInspectorProps {
	readonly api: TaskApiBridge
	readonly onPrincipalStatusChanged?: () => void
}

/**
 * Live Agent Run Inspector (§7.3): active principals with 1-click Pause/Resume
 * circuit breaker, live tool-call trace with inline Undo, and 24h AI telemetry.
 */
export function AgentRunInspector({ api, onPrincipalStatusChanged }: AgentRunInspectorProps) {
	const [data, setData] = useState<AgentInspectorResponse | null>(null)
	const [loading, setLoading] = useState(true)
	const [refreshing, setRefreshing] = useState(false)
	const [busyId, setBusyId] = useState<string | null>(null)
	const [error, setError] = useState<string | null>(null)

	const refresh = useCallback(async () => {
		setRefreshing(true)
		setError(null)
		try {
			const res = await api.getAgentInspector()
			setData(res)
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to load agent inspector')
		} finally {
			setLoading(false)
			setRefreshing(false)
		}
	}, [api])

	useEffect(() => {
		void refresh()
	}, [refresh])

	async function togglePause(agentId: string, currentStatus: string) {
		setBusyId(agentId)
		setError(null)
		try {
			if (currentStatus === 'active') await api.pauseAgent(agentId)
			else await api.resumeAgent(agentId)
			await refresh()
			onPrincipalStatusChanged?.()
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to update agent circuit breaker')
		} finally {
			setBusyId(null)
		}
	}

	async function handleUndo(undoId: string) {
		setBusyId(undoId)
		setError(null)
		try {
			await api.undoAgentAction(undoId)
			await refresh()
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to undo tool call')
		} finally {
			setBusyId(null)
		}
	}

	async function handleExport() {
		setRefreshing(true)
		setError(null)
		try {
			const audit = await api.getAgentAuditExport()
			const json = JSON.stringify(audit, null, 2)
			if (typeof Blob !== 'undefined' && typeof URL.createObjectURL === 'function') {
				const blob = new Blob([json], { type: 'application/json' })
				const url = URL.createObjectURL(blob)
				const link = document.createElement('a')
				link.href = url
				link.download = `huriro-agent-audit-${audit.generatedAt.slice(0, 10)}.json`
				link.click()
				URL.revokeObjectURL(url)
			}
		} catch (err) {
			setError(err instanceof Error ? err.message : t('settings.agents.inspector.export-failed'))
		} finally {
			setRefreshing(false)
		}
	}

	return (
		<SettingsCard labelledBy="agents-inspector-heading">
			<SettingsCardHeader
				headingId="agents-inspector-heading"
				icon={<Activity className="size-4" />}
				title={t('settings.agents.inspector.title')}
				description={t('settings.agents.inspector.desc')}
				action={
					<div className="flex items-center gap-1.5">
						<Button type="button" size="sm" tone="outline" onClick={() => void handleExport()}>
							<Download className="size-3.5" aria-hidden />
							<span>{t('settings.agents.inspector.export')}</span>
						</Button>
						<Button
							type="button"
							size="sm"
							tone="outline"
							disabled={refreshing}
							loading={refreshing}
							onClick={() => void refresh()}
						>
							<RefreshCw className="size-3.5" aria-hidden />
							<span>{t('settings.agents.inspector.refresh')}</span>
						</Button>
					</div>
				}
			/>
			<SettingsCardBody>
				{error ? <SettingsNotice tone="danger">{error}</SettingsNotice> : null}
				{loading || !data ? (
					<SettingsSkeleton rows={3} />
				) : (
					<div className="space-y-4">
						<div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
							<div className="rounded-lg border border-border bg-surface-2/40 p-3">
								<p className="text-[11px] text-muted-foreground">
									{t('settings.agents.inspector.calls-24h')}
								</p>
								<p className="mt-1 text-lg font-semibold tnum text-foreground">
									{data.telemetry.totalCalls24h}
								</p>
							</div>
							<div className="rounded-lg border border-border bg-surface-2/40 p-3">
								<p className="text-[11px] text-muted-foreground">
									{t('settings.agents.inspector.denied-24h')}
								</p>
								<p className="mt-1 text-lg font-semibold tnum text-foreground">
									{data.telemetry.deniedCalls24h}
								</p>
							</div>
							<div className="rounded-lg border border-border bg-surface-2/40 p-3">
								<p className="text-[11px] text-muted-foreground">
									{t('settings.agents.inspector.tokens-24h')}
								</p>
								<p className="mt-1 text-lg font-semibold tnum text-foreground">
									{data.telemetry.totalTokensIn24h + data.telemetry.totalTokensOut24h}
								</p>
							</div>
							<div className="rounded-lg border border-border bg-surface-2/40 p-3">
								<p className="text-[11px] text-muted-foreground">{t('settings.agents.inspector.latency')}</p>
								<p className="mt-1 text-lg font-semibold tnum text-foreground">
									{data.telemetry.avgLatencyMs} ms
								</p>
							</div>
						</div>

						{data.principals.filter((p) => p.status !== 'revoked').length > 0 ? (
							<div className="flex flex-wrap gap-2">
								{data.principals
									.filter((p) => p.status !== 'revoked')
									.map((p) => (
										<div
											key={p.id}
											className="flex items-center gap-2 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs"
										>
											<span className="font-medium text-foreground">
												{p.name} ({p.kind})
											</span>
											<Badge tone={p.status === 'active' ? 'success' : 'warning'}>{p.status}</Badge>
											<Button
												type="button"
												size="sm"
												tone="outline"
												disabled={busyId === p.id}
												onClick={() => void togglePause(p.id, p.status)}
											>
												{p.status === 'active' ? (
													<>
														<Pause className="size-3" aria-hidden />
														<span>{t('settings.agents.inspector.pause')}</span>
													</>
												) : (
													<>
														<Play className="size-3" aria-hidden />
														<span>{t('settings.agents.inspector.resume')}</span>
													</>
												)}
											</Button>
										</div>
									))}
							</div>
						) : null}

						{data.toolCalls.length === 0 ? (
							<SettingsEmptyState
								icon={<Activity className="size-4" />}
								message={t('settings.agents.inspector.empty')}
							/>
						) : (
							<ul className="space-y-2">
								{data.toolCalls.map((call) => (
									<li
										key={call.id}
										className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-2/40 px-3 py-2 text-xs"
									>
										<div className="flex flex-wrap items-center gap-2">
											<span className="font-semibold text-foreground">{call.agentName}</span>
											<span className="font-mono text-primary">{call.tool}</span>
											<Badge tone="outline">{call.effectiveTier}</Badge>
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
											<span className="tnum text-muted-foreground">{call.durationMs} ms</span>
										</div>
										<div className="flex items-center gap-2">
											{call.requestId ? (
												<span
													className="max-w-32 truncate font-mono text-[10px] text-muted-foreground"
													title={`${t('settings.agents.inspector.request-id')}: ${call.requestId}`}
												>
													{call.requestId}
												</span>
											) : null}
											{call.errorCode ? (
												<span className="font-mono text-[10px] text-destructive">{call.errorCode}</span>
											) : null}
											{call.undoId && !call.undoneAt ? (
												<Button
													type="button"
													size="sm"
													tone="outline"
													disabled={busyId === call.undoId}
													onClick={() => call.undoId && void handleUndo(call.undoId)}
												>
													<RotateCcw className="size-3" aria-hidden />
													<span>{t('ai.assistant.undo')}</span>
												</Button>
											) : null}
											<span className="text-[11px] text-muted-foreground tnum">
												{new Date(call.createdAt).toLocaleTimeString()}
											</span>
										</div>
									</li>
								))}
							</ul>
						)}

						<div className="space-y-2">
							<h3 className="text-xs font-semibold text-foreground">
								{t('settings.agents.inspector.ai-runs')}
							</h3>
							{data.aiRuns.length === 0 ? (
								<p className="text-xs text-muted-foreground">{t('settings.agents.inspector.no-ai-runs')}</p>
							) : (
								<ul className="space-y-1.5">
									{data.aiRuns.slice(0, 10).map((run) => (
										<li
											key={run.id}
											className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-2/40 px-3 py-2 text-xs"
										>
											<div className="flex flex-wrap items-center gap-2">
												<span className="font-mono text-primary">{run.runType}</span>
												<span className="text-foreground">{run.model ?? 'unknown model'}</span>
												{run.modelTier ? <Badge tone="outline">{run.modelTier}</Badge> : null}
												<Badge tone={run.outcome === 'ok' ? 'success' : 'secondary'}>{run.outcome}</Badge>
												{run.generationId ? (
													<span
														className="max-w-40 truncate font-mono text-[10px] text-muted-foreground"
														title={`${t('settings.agents.inspector.generation')}: ${run.generationId}`}
													>
														{run.generationId}
													</span>
												) : null}
											</div>
											<span className="text-[11px] text-muted-foreground tnum">
												{(run.tokensIn ?? 0) + (run.tokensOut ?? 0)} tok
											</span>
										</li>
									))}
								</ul>
							)}
						</div>
					</div>
				)}
			</SettingsCardBody>
		</SettingsCard>
	)
}

import type {
	AiCloudModelOption,
	AiCreditsSummaryDto,
	AiModelTier,
	AiProviderDto,
	AiProviderKind,
	TestAiProviderResponse
} from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { CheckCircle2, Cpu, PlugZap, Sparkles, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { WorkspaceMemberSummary } from '@/lib/api-bridge'
import { useWorkspace } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'
import {
	SettingsCard,
	SettingsCardBody,
	SettingsCardFooter,
	SettingsCardHeader,
	SettingsEmptyState,
	SettingsNotice,
	SettingsRow,
	SettingsSkeleton
} from './settings-primitives'

const PROVIDER_DEFAULTS: Record<
	AiProviderKind,
	{
		readonly label: string
		readonly baseUrl: string
		readonly chatHint: string
		readonly embedHint: string
		readonly requiresKey: boolean
		readonly supportsEmbed: boolean
	}
> = {
	openrouter: {
		label: 'OpenRouter',
		baseUrl: 'https://openrouter.ai/api/v1',
		chatHint: 'anthropic/claude-sonnet-4.5',
		embedHint: 'openai/text-embedding-3-small',
		requiresKey: true,
		supportsEmbed: true
	},
	gemini: {
		label: 'Google Gemini',
		baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
		chatHint: 'gemini-2.5-flash',
		embedHint: 'google/text-embedding-004',
		requiresKey: true,
		supportsEmbed: true
	},
	claude: {
		label: 'Claude (Anthropic)',
		baseUrl: 'https://api.anthropic.com/v1',
		chatHint: 'claude-sonnet-4-5-20250929',
		embedHint: '',
		requiresKey: true,
		supportsEmbed: false
	},
	openai: {
		label: 'OpenAI',
		baseUrl: 'https://api.openai.com/v1',
		chatHint: 'gpt-4o-mini',
		embedHint: 'openai/text-embedding-3-small',
		requiresKey: true,
		supportsEmbed: true
	},
	ollama: {
		label: 'Ollama (local / private)',
		baseUrl: 'http://localhost:11434/v1',
		chatHint: 'qwen2.5:3b',
		embedHint: 'nomic-embed-text',
		requiresKey: false,
		supportsEmbed: true
	},
	openai_compatible: {
		label: 'OpenAI-compatible',
		baseUrl: 'https://api.openai.com/v1',
		chatHint: 'gpt-4o-mini',
		embedHint: 'openai/text-embedding-3-small',
		requiresKey: true,
		supportsEmbed: true
	}
}

/**
 * AI settings (§11.3):
 * - Cloud (`byokAllowed === false`): Smart Credits meter (Vercel AI Gateway),
 *   default Fast/Balanced/Deep tier selector, and per-member monthly caps. Zero BYOK UI.
 * - Self-host (`byokAllowed === true`): 5-provider BYOK (OpenRouter, Gemini,
 *   Claude, OpenAI, Ollama + OpenAI-compatible) with separate Chat vs Embedding
 *   defaults, Claude FTS fallback note, and Test Connection check.
 */
export function AiSettingsPanel() {
	const { api, mode } = useWorkspace()
	const setSettingsSection = useUiStore((s) => s.setSettingsSection)

	const [byokAllowed, setByokAllowed] = useState(mode !== 'cloud')
	const [aiEnabled, setAiEnabled] = useState(false)
	const [tracePrompts, setTracePrompts] = useState(false)
	const [defaultModelTier, setDefaultModelTier] = useState<AiModelTier>('balanced')
	const [models, setModels] = useState<AiCloudModelOption[]>([])
	const [providers, setProviders] = useState<AiProviderDto[]>([])
	const [credits, setCredits] = useState<AiCreditsSummaryDto | null>(null)
	const [members, setMembers] = useState<WorkspaceMemberSummary[]>([])
	const [capDrafts, setCapDrafts] = useState<Record<string, string>>({})

	const [kind, setKind] = useState<AiProviderKind>('openrouter')
	const [name, setName] = useState('')
	const [baseUrl, setBaseUrl] = useState(PROVIDER_DEFAULTS.openrouter.baseUrl)
	const [apiKey, setApiKey] = useState('')
	const [chatModel, setChatModel] = useState('')
	const [embeddingModel, setEmbeddingModel] = useState('')
	const [isDefaultChat, setIsDefaultChat] = useState(true)
	const [isDefaultEmbedding, setIsDefaultEmbedding] = useState(true)
	const [testResult, setTestResult] = useState<TestAiProviderResponse | null>(null)

	const [loading, setLoading] = useState(true)
	const [denied, setDenied] = useState(false)
	const [busy, setBusy] = useState(false)
	const [testing, setTesting] = useState(false)
	const [error, setError] = useState<string | null>(null)

	const loadAll = useCallback(async () => {
		try {
			const res = await api.getAiSettings()
			setByokAllowed(res.byokAllowed)
			setAiEnabled(res.aiEnabled)
			setTracePrompts(res.aiTracePrompts)
			setDefaultModelTier(res.defaultModelTier)
			setModels(res.models)
			setProviders(res.providers)
			setCredits(res.credits ?? null)
			if (!res.byokAllowed) {
				const list = await api.listMembers().catch(() => [])
				setMembers(list)
			}
			setLoading(false)
		} catch {
			setDenied(true)
			setLoading(false)
		}
	}, [api])

	useEffect(() => {
		void loadAll()
	}, [loadAll])

	function handleKindChange(nextKind: AiProviderKind) {
		setKind(nextKind)
		const defaults = PROVIDER_DEFAULTS[nextKind]
		setBaseUrl(defaults.baseUrl)
		if (!defaults.supportsEmbed) {
			setEmbeddingModel('')
			setIsDefaultEmbedding(false)
		}
		setTestResult(null)
	}

	async function patchSettings(body: {
		aiEnabled?: boolean
		aiTracePrompts?: boolean
		defaultModelTier?: AiModelTier
	}) {
		setError(null)
		try {
			const res = await api.updateAiSettings(body)
			setAiEnabled(res.aiEnabled)
			setTracePrompts(res.aiTracePrompts)
			setDefaultModelTier(res.defaultModelTier)
			setModels(res.models)
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to update AI settings')
		}
	}

	async function handleSaveProvider(ev: React.FormEvent) {
		ev.preventDefault()
		if (!name.trim() || busy) return
		setBusy(true)
		setError(null)
		try {
			const defaults = PROVIDER_DEFAULTS[kind]
			const saved = await api.upsertAiProvider({
				kind,
				name: name.trim(),
				baseUrl: baseUrl.trim() || defaults.baseUrl,
				...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
				...(chatModel.trim() ? { chatModel: chatModel.trim() } : {}),
				...(defaults.supportsEmbed && embeddingModel.trim() ? { embeddingModel: embeddingModel.trim() } : {}),
				isDefaultChat,
				isDefaultEmbedding: defaults.supportsEmbed ? isDefaultEmbedding : false
			})
			await loadAll()
			if (saved) {
				setName('')
				setApiKey('')
				setChatModel('')
				setEmbeddingModel('')
				setTestResult(null)
			}
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to save provider')
		} finally {
			setBusy(false)
		}
	}

	async function handleTestConnection() {
		if (!api.testAiProvider || testing) return
		setTesting(true)
		setError(null)
		setTestResult(null)
		try {
			const defaults = PROVIDER_DEFAULTS[kind]
			const res = await api.testAiProvider({
				kind,
				baseUrl: baseUrl.trim() || defaults.baseUrl,
				...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
				...(chatModel.trim() ? { chatModel: chatModel.trim() } : {}),
				...(defaults.supportsEmbed && embeddingModel.trim() ? { embeddingModel: embeddingModel.trim() } : {})
			})
			setTestResult(res)
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Connection test failed')
		} finally {
			setTesting(false)
		}
	}

	async function handleDeleteProvider(id: string) {
		if (!api.deleteAiProvider || busy) return
		setBusy(true)
		setError(null)
		try {
			await api.deleteAiProvider(id)
			await loadAll()
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to delete provider')
		} finally {
			setBusy(false)
		}
	}

	async function handleSaveMemberCap(userId: string) {
		if (!api.upsertAiMemberCap) return
		const raw = Number.parseInt(capDrafts[userId] ?? '', 10)
		if (!Number.isFinite(raw) || raw < 0) return
		setBusy(true)
		setError(null)
		try {
			await api.upsertAiMemberCap(userId, { monthlyCreditCap: raw })
			await loadAll()
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to update member credit cap')
		} finally {
			setBusy(false)
		}
	}

	async function handleRemoveMemberCap(userId: string) {
		if (!api.deleteAiMemberCap) return
		setBusy(true)
		setError(null)
		try {
			await api.deleteAiMemberCap(userId)
			await loadAll()
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to remove member credit cap')
		} finally {
			setBusy(false)
		}
	}

	if (loading) {
		return <SettingsSkeleton rows={3} />
	}

	if (denied) {
		return (
			<SettingsCard labelledBy="ai-settings-heading">
				<SettingsCardHeader
					headingId="ai-settings-heading"
					icon={<Sparkles className="size-4" />}
					title={t('settings.ai.title')}
					description={t('settings.ai.desc')}
				/>
				<SettingsCardBody>
					<SettingsNotice tone="info" title={t('settings.common.permission-title')}>
						{t('settings.ai.denied')}
					</SettingsNotice>
				</SettingsCardBody>
			</SettingsCard>
		)
	}

	const kindMeta = PROVIDER_DEFAULTS[kind]

	return (
		<div className="space-y-5">
			<SettingsCard labelledBy="ai-settings-heading">
				<SettingsCardHeader
					headingId="ai-settings-heading"
					icon={<Sparkles className="size-4" />}
					title={t('settings.ai.title')}
					description={t('settings.ai.desc')}
					badge={
						<Badge tone={aiEnabled ? 'success' : 'secondary'}>
							{aiEnabled ? t('settings.ai.status-enabled') : t('settings.ai.status-disabled')}
						</Badge>
					}
				/>
				<SettingsCardBody className="divide-y divide-border/70">
					<SettingsRow label={t('settings.ai.enable')} htmlFor="ai-enabled">
						<Checkbox
							id="ai-enabled"
							checked={aiEnabled}
							onCheckedChange={(v) => void patchSettings({ aiEnabled: v === true })}
						/>
					</SettingsRow>
					<SettingsRow label={t('settings.ai.trace')} htmlFor="ai-trace">
						<Checkbox
							id="ai-trace"
							checked={tracePrompts}
							onCheckedChange={(v) => void patchSettings({ aiTracePrompts: v === true })}
						/>
					</SettingsRow>
					{!byokAllowed ? (
						<SettingsRow label={t('settings.ai.cloud.default-tier')} htmlFor="ai-default-tier">
							<Select
								value={defaultModelTier}
								onValueChange={(v) => void patchSettings({ defaultModelTier: v as AiModelTier })}
							>
								<SelectTrigger id="ai-default-tier" className="w-48">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{models.map((model) => (
										<SelectItem key={model.tier} value={model.tier}>
											{model.label}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</SettingsRow>
					) : null}
					{error ? <SettingsNotice tone="danger">{error}</SettingsNotice> : null}
				</SettingsCardBody>
			</SettingsCard>

			{!byokAllowed ? (
				<SettingsCard labelledBy="ai-cloud-credits-heading">
					<SettingsCardHeader
						headingId="ai-cloud-credits-heading"
						icon={<Sparkles className="size-4" />}
						title={t('settings.ai.cloud.credits-title')}
						description="Huriro Cloud routes AI requests through Vercel AI Gateway with atomic Smart Credit billing. Exact prompt cache hits and background workspace embeddings cost 0 credits."
						action={
							!credits?.limitsExempt ? (
								<Button type="button" size="sm" tone="outline" onClick={() => setSettingsSection('billing')}>
									Manage AI Add-On in Billing
								</Button>
							) : undefined
						}
					/>
					<SettingsCardBody className="space-y-4">
						{credits ? (
							<>
								<div className="grid gap-3 sm:grid-cols-3 text-xs">
									<div className="rounded-lg border border-border bg-surface-2/40 p-3">
										<p className="text-muted-foreground">Active AI tier</p>
										<p className="mt-1 text-sm font-semibold text-foreground uppercase">
											{credits.limitsExempt ? 'Unlimited' : `${credits.tier} (${credits.status})`}
										</p>
									</div>
									<div className="rounded-lg border border-border bg-surface-2/40 p-3">
										<p className="text-muted-foreground">Remaining Smart Credits</p>
										<p className="mt-1 text-sm font-semibold text-foreground tnum">
											{credits.limitsExempt ? 'Unlimited' : credits.remainingCredits.toLocaleString()}
										</p>
									</div>
									<div className="rounded-lg border border-border bg-surface-2/40 p-3">
										<p className="text-muted-foreground">Monthly pool used / Top-up</p>
										<p className="mt-1 text-sm font-semibold text-foreground tnum">
											{credits.limitsExempt
												? 'Unlimited'
												: `${credits.periodCreditsUsed.toLocaleString()} / ${credits.monthlyIncludedCredits.toLocaleString()} · +${credits.topupCreditsBalance.toLocaleString()} top-up`}
										</p>
									</div>
								</div>

								{!credits.limitsExempt && (credits.warn80Pct || credits.capped100Pct) ? (
									<SettingsNotice tone={credits.capped100Pct ? 'danger' : 'warning'}>
										{credits.capped100Pct
											? 'Monthly and top-up AI credit pool exhausted. Purchase a prepaid AI top-up pack or upgrade in Billing.'
											: 'Your workspace has consumed over 80% of its monthly included AI credits.'}
									</SettingsNotice>
								) : null}

								<div className="space-y-2 border-t border-border/70 pt-3">
									<h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
										{t('settings.ai.cloud.member-caps')}
									</h3>
									{members.length === 0 ? (
										<p className="text-xs text-muted-foreground">No workspace members loaded.</p>
									) : (
										<div className="divide-y divide-border rounded-lg border border-border">
											{members.map((m) => {
												const existingCap = credits.memberCaps.find((c) => c.userId === m.userId)
												const draftVal =
													capDrafts[m.userId] ?? (existingCap ? String(existingCap.monthlyCreditCap) : '')
												return (
													<div
														key={m.userId}
														className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
													>
														<div className="min-w-0">
															<p className="font-medium text-foreground">{m.displayName}</p>
															<p className="text-[11px] text-muted-foreground tnum">
																Used this period: {(existingCap?.periodCreditsUsed ?? 0).toLocaleString()}{' '}
																credits
																{existingCap
																	? ` · Cap: ${existingCap.monthlyCreditCap.toLocaleString()}`
																	: ' · Uncapped'}
															</p>
														</div>
														<div className="flex items-center gap-1.5">
															<Input
																type="number"
																min={0}
																aria-label={`Monthly credit cap for ${m.displayName}`}
																className="h-8 w-28 font-mono tnum"
																placeholder="Credits cap"
																value={draftVal}
																onChange={(e) =>
																	setCapDrafts((prev) => ({ ...prev, [m.userId]: e.target.value }))
																}
															/>
															<Button
																type="button"
																size="sm"
																tone="outline"
																disabled={busy || !draftVal.trim()}
																onClick={() => void handleSaveMemberCap(m.userId)}
															>
																Set cap
															</Button>
															{existingCap ? (
																<Button
																	type="button"
																	size="sm"
																	tone="ghost"
																	disabled={busy}
																	onClick={() => void handleRemoveMemberCap(m.userId)}
																>
																	Clear
																</Button>
															) : null}
														</div>
													</div>
												)
											})}
										</div>
									)}
								</div>
							</>
						) : (
							<SettingsNotice tone="info">
								Activate an AI Starter or AI Pro add-on in Workspace Billing to unlock Cloud AI Smart Credits.
							</SettingsNotice>
						)}
					</SettingsCardBody>
				</SettingsCard>
			) : (
				<SettingsCard labelledBy="ai-providers-heading">
					<SettingsCardHeader
						headingId="ai-providers-heading"
						icon={<Cpu className="size-4" />}
						title={t('settings.ai.provider.title')}
						badge={
							<Badge tone="secondary" className="tnum">
								{providers.length}
							</Badge>
						}
					/>
					<form onSubmit={(ev) => void handleSaveProvider(ev)}>
						<SettingsCardBody className="space-y-4">
							{providers.length === 0 ? (
								<SettingsEmptyState
									icon={<Cpu className="size-4" />}
									message={t('settings.ai.provider.empty')}
								/>
							) : (
								<div className="space-y-2.5">
									{providers.map((p) => (
										<div
											key={p.id}
											className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-2/40 px-4 py-3 text-xs"
										>
											<div className="flex flex-wrap items-center gap-2">
												<span className="text-sm font-semibold text-foreground">{p.name}</span>
												<Badge tone="secondary">{PROVIDER_DEFAULTS[p.kind]?.label ?? p.kind}</Badge>
												{p.isDefaultChat ? (
													<Badge tone="default">{t('settings.ai.provider.default-chat')}</Badge>
												) : null}
												{p.isDefaultEmbedding ? (
													<Badge tone="info">{t('settings.ai.provider.default-embed')}</Badge>
												) : null}
											</div>
											<div className="flex flex-wrap items-center gap-2 font-mono text-muted-foreground">
												<span>
													{p.chatModel ?? '—'} {p.embeddingModel ? `· ${p.embeddingModel}` : ''}
												</span>
												{p.hasApiKey ? (
													<Badge tone="success">{t('settings.ai.provider.configured')}</Badge>
												) : null}
												<Button
													type="button"
													size="sm"
													tone="ghost"
													aria-label={`Remove provider ${p.name}`}
													onClick={() => void handleDeleteProvider(p.id)}
												>
													<Trash2 className="size-3.5" aria-hidden />
												</Button>
											</div>
										</div>
									))}
								</div>
							)}

							<div className="space-y-3 border-t border-border/70 pt-4">
								<h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
									{t('settings.ai.provider.add-title')}
								</h3>
								<div className="grid gap-3 sm:grid-cols-2">
									<div className="space-y-1.5">
										<label htmlFor="ai-provider-kind" className="text-xs font-medium text-foreground">
											{t('settings.ai.provider.kind')}
										</label>
										<Select value={kind} onValueChange={(v) => handleKindChange(v as AiProviderKind)}>
											<SelectTrigger id="ai-provider-kind">
												<SelectValue />
											</SelectTrigger>
											<SelectContent>
												{(Object.keys(PROVIDER_DEFAULTS) as AiProviderKind[]).map((k) => (
													<SelectItem key={k} value={k}>
														{PROVIDER_DEFAULTS[k].label}
													</SelectItem>
												))}
											</SelectContent>
										</Select>
									</div>
									<div className="space-y-1.5">
										<label htmlFor="ai-provider-name" className="text-xs font-medium text-foreground">
											{t('settings.ai.provider.name')}
										</label>
										<Input
											id="ai-provider-name"
											value={name}
											onChange={(ev) => setName(ev.target.value)}
											placeholder={kindMeta.label}
											required
										/>
									</div>
									<div className="space-y-1.5">
										<label htmlFor="ai-provider-url" className="text-xs font-medium text-foreground">
											{t('settings.ai.provider.url')}
										</label>
										<Input
											id="ai-provider-url"
											value={baseUrl}
											onChange={(ev) => setBaseUrl(ev.target.value)}
											placeholder={kindMeta.baseUrl}
										/>
									</div>
									{kindMeta.requiresKey ? (
										<div className="space-y-1.5">
											<label htmlFor="ai-provider-key" className="text-xs font-medium text-foreground">
												{t('settings.ai.provider.key')}
											</label>
											<Input
												id="ai-provider-key"
												type="password"
												value={apiKey}
												onChange={(ev) => setApiKey(ev.target.value)}
												autoComplete="off"
											/>
											<p className="text-[11px] text-muted-foreground">
												{t('settings.ai.provider.key-hint')}
											</p>
										</div>
									) : null}
									<div className="space-y-1.5">
										<label htmlFor="ai-provider-chat" className="text-xs font-medium text-foreground">
											{t('settings.ai.provider.chat-model')}
										</label>
										<Input
											id="ai-provider-chat"
											value={chatModel}
											onChange={(ev) => setChatModel(ev.target.value)}
											placeholder={kindMeta.chatHint}
										/>
									</div>
									{kindMeta.supportsEmbed ? (
										<div className="space-y-1.5">
											<label htmlFor="ai-provider-embed" className="text-xs font-medium text-foreground">
												{t('settings.ai.provider.embedding-model')}
											</label>
											<Input
												id="ai-provider-embed"
												value={embeddingModel}
												onChange={(ev) => setEmbeddingModel(ev.target.value)}
												placeholder={kindMeta.embedHint}
											/>
										</div>
									) : (
										<div className="flex items-center rounded-lg border border-border bg-surface-2/40 px-3 py-2 text-[11px] text-muted-foreground">
											Claude is chat-only; semantic search falls back to PostgreSQL keyword/FTS unless another
											embedding provider is set as default.
										</div>
									)}
								</div>

								<div className="flex flex-wrap gap-4 pt-1 text-xs">
									<div className="inline-flex items-center gap-2">
										<Checkbox
											id="ai-byok-default-chat"
											checked={isDefaultChat}
											onCheckedChange={(v) => setIsDefaultChat(v === true)}
										/>
										<label htmlFor="ai-byok-default-chat">{t('settings.ai.provider.default-chat')}</label>
									</div>
									<div className="inline-flex items-center gap-2">
										<Checkbox
											id="ai-byok-default-embed"
											disabled={!kindMeta.supportsEmbed}
											checked={kindMeta.supportsEmbed && isDefaultEmbedding}
											onCheckedChange={(v) => setIsDefaultEmbedding(v === true)}
										/>
										<label htmlFor="ai-byok-default-embed">{t('settings.ai.provider.default-embed')}</label>
									</div>
								</div>

								{testResult ? (
									<SettingsNotice tone={testResult.ok ? 'success' : 'warning'}>
										<div className="flex items-center gap-2">
											<CheckCircle2 className="size-4 shrink-0" aria-hidden />
											<span>
												{testResult.message} (Chat: {testResult.chatOk ? 'OK' : 'Failed'}
												{testResult.embeddingOk !== null
													? `, Embedding: ${testResult.embeddingOk ? 'OK' : 'Failed'}`
													: ''}
												, {testResult.latencyMs}ms)
											</span>
										</div>
									</SettingsNotice>
								) : null}
							</div>
						</SettingsCardBody>

						<SettingsCardFooter className="justify-between gap-2">
							<Button
								size="sm"
								type="button"
								tone="outline"
								loading={testing}
								disabled={testing || busy}
								onClick={() => void handleTestConnection()}
							>
								<PlugZap className="mr-1.5 size-3.5" aria-hidden />
								{t('settings.ai.provider.test')}
							</Button>
							<Button size="sm" type="submit" loading={busy}>
								{t('settings.ai.provider.save')}
							</Button>
						</SettingsCardFooter>
					</form>
				</SettingsCard>
			)}
		</div>
	)
}

import type {
	MailAccountDto,
	MailInboxDto,
	MailOAuthProvider,
	MailOAuthProvidersDto
} from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { AlertCircle, Inbox, Link2, Mail, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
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
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
	CopyableSecretField,
	SettingsCard,
	SettingsCardBody,
	SettingsCardFooter,
	SettingsCardHeader,
	SettingsEmptyState,
	SettingsNotice,
	SettingsSkeleton
} from '@/features/settings/components/settings-primitives'
import { useWorkspace } from '@/lib/workspace'
import { MailWorkflowSettingsSection } from './mail-workflow-settings-section'

const PROVIDERS = ['inbound_parse', 'imap', 'jmap', 'gmail', 'graph'] as const

const OAUTH_ENV_META: Record<
	MailOAuthProvider,
	{ readonly label: string; readonly clientIdKey: string; readonly secretKey: string }
> = {
	gmail: {
		label: 'Gmail',
		clientIdKey: 'GMAIL_CLIENT_ID (or GOOGLE_CLIENT_ID)',
		secretKey: 'GMAIL_CLIENT_SECRET (or GOOGLE_CLIENT_SECRET)'
	},
	graph: {
		label: 'Microsoft 365',
		clientIdKey: 'MICROSOFT_CLIENT_ID',
		secretKey: 'MICROSOFT_CLIENT_SECRET'
	}
}

function isOAuthProvider(provider: string): provider is MailOAuthProvider {
	return provider === 'gmail' || provider === 'graph'
}

function isPollableProvider(provider: MailAccountDto['provider']): boolean {
	return provider === 'imap' || provider === 'gmail' || provider === 'graph'
}

function mailOAuthRedirectUri(): string {
	return `${window.location.origin}/settings`
}

function statusTone(status: MailAccountDto['status']): 'success' | 'warning' | 'danger' | 'secondary' {
	if (status === 'active') return 'success'
	if (status === 'pending_verification') return 'warning'
	if (status === 'error') return 'danger'
	return 'secondary'
}

export function MailSettingsPanel() {
	const { api, currentUserId } = useWorkspace()
	const [accounts, setAccounts] = useState<MailAccountDto[]>([])
	const [inboxes, setInboxes] = useState<MailInboxDto[]>([])
	const [oauthProviders, setOauthProviders] = useState<MailOAuthProvidersDto>({
		gmail: false,
		graph: false
	})
	const [loading, setLoading] = useState(true)
	const [busy, setBusy] = useState<string | null>(null)
	const [form, setForm] = useState<{
		provider: string
		address: string
		displayName: string
		imapHost: string
		imapPort: string
		imapUser: string
		imapPassword: string
		imapTls: boolean
		smtpHost: string
		smtpPort: string
		smtpUser: string
		smtpPassword: string
	}>({
		provider: 'inbound_parse',
		address: '',
		displayName: '',
		imapHost: '',
		imapPort: '993',
		imapUser: '',
		imapPassword: '',
		imapTls: true,
		smtpHost: '',
		smtpPort: '465',
		smtpUser: '',
		smtpPassword: ''
	})
	const [inboxName, setInboxName] = useState('')
	const [inboxVisibility, setInboxVisibility] = useState<'shared' | 'private'>('shared')
	const [notice, setNotice] = useState<string | null>(null)
	const [error, setError] = useState<string | null>(null)
	const [pendingDelete, setPendingDelete] = useState<{
		readonly kind: 'account' | 'inbox'
		readonly id: string
		readonly label: string
	} | null>(null)

	useEffect(() => {
		let cancelled = false
		void Promise.all([
			api.listMailAccounts(),
			api.listMailInboxes(),
			api.getMailOAuthProviders().catch(() => ({ gmail: false, graph: false }))
		])
			.then(([a, i, p]) => {
				if (!cancelled) {
					setAccounts(a)
					setInboxes(i)
					setOauthProviders(p)
					setLoading(false)
				}
			})
			.catch((err) => {
				if (!cancelled) {
					setError(err instanceof Error ? err.message : t('mail.error.load'))
					setLoading(false)
				}
			})
		return () => {
			cancelled = true
		}
	}, [api])

	const startOAuthFlow = async (
		provider: MailOAuthProvider,
		opts?: { readonly accountId?: string; readonly displayName?: string }
	) => {
		const redirectUri = mailOAuthRedirectUri()
		if (!oauthProviders[provider]) {
			const meta = OAUTH_ENV_META[provider]
			setNotice(null)
			setError(
				t('mail.settings.oauth-not-configured', {
					provider: meta.label,
					clientIdKey: meta.clientIdKey,
					secretKey: meta.secretKey,
					redirectUri
				})
			)
			return
		}
		const busyKey = opts?.accountId ? `oauth-${opts.accountId}` : 'create-account'
		setBusy(busyKey)
		setError(null)
		setNotice(null)
		try {
			const res = await api.startMailOAuth(provider, {
				redirectUri,
				...(opts?.accountId ? { accountId: opts.accountId } : {}),
				...(opts?.displayName ? { displayName: opts.displayName } : {})
			})
			window.location.assign(res.authorizationUrl)
		} catch (err) {
			setError(err instanceof Error ? err.message : t('mail.settings.oauth-failed'))
			setBusy(null)
		}
	}

	const createAccount = async (ev: React.FormEvent) => {
		ev.preventDefault()
		if (busy) return
		if (isOAuthProvider(form.provider)) {
			await startOAuthFlow(form.provider, {
				...(form.displayName.trim() ? { displayName: form.displayName.trim() } : {})
			})
			return
		}
		if (form.address.trim().length < 3) return
		const isImap = form.provider === 'imap'
		if (isImap && (!form.imapHost.trim() || !form.imapUser.trim() || !form.imapPassword)) {
			setError('IMAP host, username, and password are required.')
			return
		}
		setBusy('create-account')
		setError(null)
		try {
			const imapPort = Number.parseInt(form.imapPort, 10)
			const smtpPort = Number.parseInt(form.smtpPort, 10)
			const account = await api.createMailAccount({
				provider: form.provider as MailAccountDto['provider'],
				address: form.address.trim(),
				...(form.displayName.trim() ? { displayName: form.displayName.trim() } : {}),
				...(isImap
					? {
							config: {
								imapHost: form.imapHost.trim(),
								...(Number.isInteger(imapPort) && imapPort >= 1 && imapPort <= 65535 ? { imapPort } : {}),
								imapTls: form.imapTls,
								imapUser: form.imapUser.trim(),
								imapPassword: form.imapPassword,
								...(form.smtpHost.trim() ? { smtpHost: form.smtpHost.trim() } : {}),
								...(form.smtpHost.trim() && Number.isInteger(smtpPort) && smtpPort >= 1 && smtpPort <= 65535
									? { smtpPort }
									: {}),
								...(form.smtpUser.trim() ? { smtpUser: form.smtpUser.trim() } : {}),
								...(form.smtpPassword ? { smtpPassword: form.smtpPassword } : {})
							}
						}
					: {})
			})
			setAccounts((prev) => [...prev, account])
			setForm((f) => ({
				...f,
				address: '',
				displayName: '',
				imapHost: '',
				imapPort: '993',
				imapUser: '',
				imapPassword: '',
				imapTls: true,
				smtpHost: '',
				smtpPort: '465',
				smtpUser: '',
				smtpPassword: ''
			}))
			setNotice(t('mail.settings.account-created'))
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to create mail account')
		} finally {
			setBusy(null)
		}
	}

	const handleSyncAccount = async (accountId: string) => {
		setBusy(`sync-${accountId}`)
		setError(null)
		setNotice(null)
		try {
			const res = await api.syncMailAccount(accountId)
			setNotice(res.alreadyQueued ? t('mail.settings.sync-already-queued') : t('mail.settings.sync-queued'))
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to queue mailbox sync')
		} finally {
			setBusy(null)
		}
	}

	const confirmDelete = async () => {
		if (!pendingDelete || busy !== null) return
		const target = pendingDelete
		const busyKey = `delete-${target.kind}-${target.id}`
		setBusy(busyKey)
		setError(null)
		setNotice(null)
		try {
			if (target.kind === 'account') {
				await api.deleteMailAccount(target.id)
				setAccounts((prev) => prev.filter((account) => account.id !== target.id))
				setNotice(t('mail.settings.account-deleted'))
			} else {
				await api.deleteMailInbox(target.id)
				setInboxes((prev) => prev.filter((inbox) => inbox.id !== target.id))
				setNotice(t('mail.settings.inbox-deleted'))
			}
			setPendingDelete(null)
		} catch (err) {
			setPendingDelete(null)
			setError(err instanceof Error ? err.message : t('mail.settings.delete-failed'))
		} finally {
			setBusy(null)
		}
	}

	const createInbox = async (ev: React.FormEvent) => {
		ev.preventDefault()
		if (busy || inboxName.trim().length === 0) return
		setBusy('create-inbox')
		setError(null)
		try {
			const inbox = await api.createMailInbox({
				name: inboxName.trim(),
				visibility: inboxVisibility
			})
			setInboxes((prev) => [...prev, inbox])
			setInboxName('')
			setInboxVisibility('shared')
			setNotice(t('mail.settings.inbox-created'))
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to create shared inbox')
		} finally {
			setBusy(null)
		}
	}

	if (loading) {
		return <SettingsSkeleton rows={3} />
	}

	const selectedOAuthProvider = isOAuthProvider(form.provider) ? form.provider : null
	const redirectUri = typeof window !== 'undefined' ? mailOAuthRedirectUri() : '/settings'

	return (
		<div className="space-y-5">
			{notice ? (
				<SettingsNotice tone="success" onDismiss={() => setNotice(null)}>
					{notice}
				</SettingsNotice>
			) : null}

			{error ? (
				<SettingsNotice tone="danger" onDismiss={() => setError(null)}>
					{error}
				</SettingsNotice>
			) : null}

			<SettingsCard labelledBy="mail-settings-heading">
				<SettingsCardHeader
					headingId="mail-settings-heading"
					icon={<Mail className="size-4" />}
					title={t('mail.settings.title')}
					description={t('settings.mail.desc')}
					badge={
						<Badge tone="secondary" className="tnum">
							{accounts.length}
						</Badge>
					}
				/>
				<SettingsCardBody>
					{accounts.length === 0 ? (
						<SettingsEmptyState icon={<Mail className="size-4" />} message={t('mail.settings.empty')} />
					) : (
						<ul className="space-y-3">
							{accounts.map((account) => {
								const oauthProvider = isOAuthProvider(account.provider) ? account.provider : null
								const canSync =
									isPollableProvider(account.provider) &&
									account.status !== 'pending_verification' &&
									account.status !== 'disconnected' &&
									!account.needsReconnect
								return (
									<li
										key={account.id}
										className="space-y-3 rounded-lg border border-border bg-surface-2/40 p-4 text-xs"
									>
										<div className="flex flex-wrap items-center justify-between gap-2">
											<div className="min-w-0">
												<div className="flex flex-wrap items-center gap-2">
													<span className="text-sm font-semibold text-foreground">
														{account.displayName ?? account.address}
													</span>
													<Badge tone={statusTone(account.status)}>{account.status}</Badge>
													<Badge tone="outline" className="font-mono">
														{account.provider}
													</Badge>
												</div>
												<p className="mt-0.5 font-mono text-muted-foreground">{account.address}</p>
											</div>
											<div className="flex flex-wrap gap-1.5">
												{oauthProvider ? (
													<Button
														size="sm"
														tone={
															account.needsReconnect ||
															account.status === 'pending_verification' ||
															account.status === 'error'
																? 'default'
																: 'outline'
														}
														type="button"
														loading={busy === `oauth-${account.id}`}
														disabled={busy !== null}
														onClick={() => void startOAuthFlow(oauthProvider, { accountId: account.id })}
													>
														<Link2 className="size-3.5" aria-hidden />
														<span>
															{account.status === 'pending_verification'
																? t('mail.settings.connect-oauth')
																: t('mail.settings.reconnect-oauth')}
														</span>
													</Button>
												) : null}
												{isPollableProvider(account.provider) ? (
													<Button
														size="sm"
														tone="outline"
														type="button"
														loading={busy === `sync-${account.id}`}
														disabled={busy !== null || !canSync}
														onClick={() => void handleSyncAccount(account.id)}
													>
														<RefreshCw className="size-3.5" aria-hidden />
														<span>{t('mail.settings.sync-now')}</span>
													</Button>
												) : null}
												{account.provider === 'inbound_parse' ? (
													<Button
														size="sm"
														tone="outline"
														type="button"
														disabled={busy === `verify-${account.id}`}
														onClick={() => {
															setBusy(`verify-${account.id}`)
															setError(null)
															setNotice(null)
															void api
																.verifyMailAccountDomain(account.id)
																.then((res) => {
																	setAccounts((prev) =>
																		prev.map((a) =>
																			a.id === account.id
																				? { ...a, status: res.verified ? 'active' : a.status }
																				: a
																		)
																	)
																	if (res.verified) {
																		setNotice(t('mail.settings.domain-verified'))
																	} else {
																		setError(
																			t('mail.settings.domain-missing', {
																				records: res.missingRecords.join('; ')
																			})
																		)
																	}
																})
																.catch((err) => {
																	setError(err instanceof Error ? err.message : 'Domain verification failed')
																})
																.finally(() => setBusy(null))
														}}
													>
														<ShieldCheck className="size-3.5" aria-hidden />
														<span>{t('mail.settings.verify-domain')}</span>
													</Button>
												) : null}
												{account.createdBy === currentUserId ? (
													<Button
														size="sm"
														tone="outline"
														type="button"
														disabled={busy !== null}
														aria-label={t('mail.settings.delete-account-aria', {
															account: account.address
														})}
														onClick={() =>
															setPendingDelete({
																kind: 'account',
																id: account.id,
																label: account.displayName ?? account.address
															})
														}
													>
														<Trash2 className="size-3.5" aria-hidden />
														<span>{t('common.delete')}</span>
													</Button>
												) : null}
											</div>
										</div>

										{account.statusDetail ? (
											<div
												role="status"
												className={
													account.status === 'error'
														? 'flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-destructive'
														: 'flex items-start gap-2 rounded-md border border-border bg-background px-3 py-2 text-muted-foreground'
												}
											>
												<AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
												<span>{account.statusDetail}</span>
											</div>
										) : null}

										{account.inboundUrl ? (
											<div className="space-y-1">
												<p className="font-medium text-muted-foreground">{t('mail.settings.inbound-url')}</p>
												<CopyableSecretField
													value={account.inboundUrl}
													label={t('mail.settings.inbound-url')}
												/>
											</div>
										) : null}

										{account.domainRecords && account.domainRecords.length > 0 ? (
											<div className="space-y-1.5">
												<p className="font-medium text-muted-foreground">
													{t('mail.settings.domain-records')}
												</p>
												<div className="overflow-x-auto rounded-md border border-border bg-background">
													<table className="w-full border-collapse text-left text-xs">
														<thead>
															<tr className="border-b border-border bg-surface-2/60">
																<th scope="col" className="px-2.5 py-1.5 font-medium text-muted-foreground">
																	{t('settings.mail.dns-type')}
																</th>
																<th scope="col" className="px-2.5 py-1.5 font-medium text-muted-foreground">
																	{t('settings.mail.dns-host')}
																</th>
																<th scope="col" className="px-2.5 py-1.5 font-medium text-muted-foreground">
																	{t('settings.mail.dns-value')}
																</th>
															</tr>
														</thead>
														<tbody className="divide-y divide-border/70 font-mono">
															{account.domainRecords.map((r) => (
																<tr key={`${r['kind']}-${r['host']}`}>
																	<td className="px-2.5 py-1.5 text-foreground">{String(r['kind'])}</td>
																	<td className="px-2.5 py-1.5 text-muted-foreground">{String(r['host'])}</td>
																	<td className="px-2.5 py-1.5 break-all text-foreground">
																		{String(r['value'])}
																	</td>
																</tr>
															))}
														</tbody>
													</table>
												</div>
											</div>
										) : null}
									</li>
								)
							})}
						</ul>
					)}

					<form
						onSubmit={(ev) => void createAccount(ev)}
						className="space-y-3 border-t border-border/70 pt-4"
					>
						<h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
							{t('mail.settings.add-account')}
						</h3>
						<div
							className={selectedOAuthProvider ? 'grid gap-3 sm:grid-cols-2' : 'grid gap-3 sm:grid-cols-3'}
						>
							<div className="space-y-1.5">
								<label htmlFor="mail-account-provider" className="text-xs font-medium text-foreground">
									{t('mail.settings.provider')}
								</label>
								<Select value={form.provider} onValueChange={(v) => setForm((f) => ({ ...f, provider: v }))}>
									<SelectTrigger id="mail-account-provider" aria-label={t('mail.settings.provider')}>
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										{PROVIDERS.map((p) => (
											<SelectItem key={p} value={p}>
												{p}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							</div>
							{!selectedOAuthProvider ? (
								<div className="space-y-1.5">
									<label htmlFor="mail-account-address" className="text-xs font-medium text-foreground">
										{t('mail.settings.address')}
									</label>
									<Input
										id="mail-account-address"
										placeholder="support@company.com"
										value={form.address}
										onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
									/>
								</div>
							) : null}
							<div className="space-y-1.5">
								<label htmlFor="mail-account-display" className="text-xs font-medium text-foreground">
									{t('mail.settings.display-name')}
								</label>
								<Input
									id="mail-account-display"
									placeholder="Support"
									value={form.displayName}
									onChange={(e) => setForm((f) => ({ ...f, displayName: e.target.value }))}
								/>
							</div>
						</div>

						{selectedOAuthProvider ? (
							<div className="rounded-md border border-border bg-surface-2/50 px-3 py-2 text-xs text-muted-foreground">
								{oauthProviders[selectedOAuthProvider]
									? t('mail.settings.oauth-hint', {
											provider: OAUTH_ENV_META[selectedOAuthProvider].label,
											redirectUri
										})
									: t('mail.settings.oauth-not-configured', {
											provider: OAUTH_ENV_META[selectedOAuthProvider].label,
											clientIdKey: OAUTH_ENV_META[selectedOAuthProvider].clientIdKey,
											secretKey: OAUTH_ENV_META[selectedOAuthProvider].secretKey,
											redirectUri
										})}
							</div>
						) : null}

						{form.provider === 'imap' ? (
							<div className="space-y-3 rounded-lg border border-border bg-surface-2/40 p-3">
								<div className="grid gap-3 sm:grid-cols-3">
									<div className="space-y-1.5 sm:col-span-2">
										<label htmlFor="mail-imap-host" className="text-xs font-medium text-foreground">
											{t('mail.settings.imap-host')}
										</label>
										<Input
											id="mail-imap-host"
											placeholder="imap.example.com"
											value={form.imapHost}
											onChange={(e) => setForm((f) => ({ ...f, imapHost: e.target.value }))}
										/>
									</div>
									<div className="space-y-1.5">
										<label htmlFor="mail-imap-port" className="text-xs font-medium text-foreground">
											{t('mail.settings.imap-port')}
										</label>
										<Input
											id="mail-imap-port"
											type="number"
											min={1}
											max={65535}
											value={form.imapPort}
											onChange={(e) => setForm((f) => ({ ...f, imapPort: e.target.value }))}
										/>
									</div>
								</div>
								<div className="grid gap-3 sm:grid-cols-2">
									<div className="space-y-1.5">
										<label htmlFor="mail-imap-user" className="text-xs font-medium text-foreground">
											{t('mail.settings.imap-user')}
										</label>
										<Input
											id="mail-imap-user"
											value={form.imapUser}
											onChange={(e) => setForm((f) => ({ ...f, imapUser: e.target.value }))}
										/>
									</div>
									<div className="space-y-1.5">
										<label htmlFor="mail-imap-password" className="text-xs font-medium text-foreground">
											{t('mail.settings.imap-password')}
										</label>
										<Input
											id="mail-imap-password"
											type="password"
											autoComplete="new-password"
											value={form.imapPassword}
											onChange={(e) => setForm((f) => ({ ...f, imapPassword: e.target.value }))}
										/>
									</div>
								</div>
								<div className="flex items-center gap-2">
									<Checkbox
										id="mail-imap-tls"
										checked={form.imapTls}
										onCheckedChange={(checked) => setForm((f) => ({ ...f, imapTls: checked === true }))}
									/>
									<label htmlFor="mail-imap-tls" className="cursor-pointer text-xs text-foreground">
										{t('mail.settings.imap-tls')}
									</label>
								</div>
								<div className="grid gap-3 border-t border-border/60 pt-3 sm:grid-cols-3">
									<div className="space-y-1.5 sm:col-span-2">
										<label htmlFor="mail-smtp-host" className="text-xs font-medium text-foreground">
											{t('mail.settings.smtp-host')}
										</label>
										<Input
											id="mail-smtp-host"
											placeholder="smtp.example.com"
											value={form.smtpHost}
											onChange={(e) => setForm((f) => ({ ...f, smtpHost: e.target.value }))}
										/>
									</div>
									<div className="space-y-1.5">
										<label htmlFor="mail-smtp-port" className="text-xs font-medium text-foreground">
											{t('mail.settings.smtp-port')}
										</label>
										<Input
											id="mail-smtp-port"
											type="number"
											min={1}
											max={65535}
											value={form.smtpPort}
											onChange={(e) => setForm((f) => ({ ...f, smtpPort: e.target.value }))}
										/>
									</div>
									<div className="space-y-1.5">
										<label htmlFor="mail-smtp-user" className="text-xs font-medium text-foreground">
											{t('mail.settings.smtp-user')}
										</label>
										<Input
											id="mail-smtp-user"
											value={form.smtpUser}
											onChange={(e) => setForm((f) => ({ ...f, smtpUser: e.target.value }))}
										/>
									</div>
									<div className="space-y-1.5 sm:col-span-2">
										<label htmlFor="mail-smtp-password" className="text-xs font-medium text-foreground">
											{t('mail.settings.smtp-password')}
										</label>
										<Input
											id="mail-smtp-password"
											type="password"
											autoComplete="new-password"
											value={form.smtpPassword}
											onChange={(e) => setForm((f) => ({ ...f, smtpPassword: e.target.value }))}
										/>
									</div>
								</div>
							</div>
						) : null}

						<div className="flex justify-end">
							<Button
								size="sm"
								type="submit"
								loading={busy === 'create-account'}
								disabled={
									busy !== null ||
									(!selectedOAuthProvider && form.address.trim().length < 3) ||
									(form.provider === 'imap' &&
										(!form.imapHost.trim() || !form.imapUser.trim() || !form.imapPassword))
								}
							>
								{selectedOAuthProvider ? <Link2 className="size-3.5" aria-hidden /> : null}
								<span>
									{selectedOAuthProvider === 'gmail'
										? t('mail.settings.connect-gmail')
										: selectedOAuthProvider === 'graph'
											? t('mail.settings.connect-graph')
											: t('mail.settings.add-account')}
								</span>
							</Button>
						</div>
					</form>
				</SettingsCardBody>
			</SettingsCard>

			<SettingsCard labelledBy="mail-inboxes-heading">
				<SettingsCardHeader
					headingId="mail-inboxes-heading"
					icon={<Inbox className="size-4" />}
					title={t('settings.mail.inboxes-title')}
					badge={
						<Badge tone="secondary" className="tnum">
							{inboxes.length}
						</Badge>
					}
				/>
				<form onSubmit={(ev) => void createInbox(ev)}>
					<SettingsCardBody>
						{inboxes.length === 0 ? (
							<SettingsEmptyState
								icon={<Inbox className="size-4" />}
								message={t('settings.mail.inboxes-empty')}
							/>
						) : (
							<ul className="flex flex-wrap gap-2">
								{inboxes.map((inbox) => (
									<li key={inbox.id} className="flex items-center gap-1">
										<Badge tone="outline" className="px-2.5 py-1 text-xs">
											{inbox.name}
										</Badge>
										{inbox.createdBy === currentUserId ? (
											<Button
												size="sm"
												tone="ghost"
												type="button"
												className="h-6 px-2"
												disabled={busy !== null}
												aria-label={t('mail.settings.delete-inbox-aria', { name: inbox.name })}
												onClick={() => setPendingDelete({ kind: 'inbox', id: inbox.id, label: inbox.name })}
											>
												<Trash2 className="size-3" aria-hidden />
											</Button>
										) : null}
									</li>
								))}
							</ul>
						)}

						<div className="grid gap-3 pt-1 sm:grid-cols-2">
							<div className="space-y-1.5">
								<label htmlFor="mail-inbox-name" className="text-xs font-medium text-foreground">
									{t('settings.mail.inbox-name-label')}
								</label>
								<Input
									id="mail-inbox-name"
									placeholder={t('mail.settings.inboxes')}
									value={inboxName}
									onChange={(e) => setInboxName(e.target.value)}
								/>
							</div>
							<div className="space-y-1.5">
								<label htmlFor="mail-inbox-visibility" className="text-xs font-medium text-foreground">
									{t('mail.inbox.visibility')}
								</label>
								<Select
									value={inboxVisibility}
									onValueChange={(value) => setInboxVisibility(value as 'shared' | 'private')}
								>
									<SelectTrigger id="mail-inbox-visibility" aria-label={t('mail.inbox.visibility')}>
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="shared">{t('mail.inbox.visibility.shared')}</SelectItem>
										<SelectItem value="private">{t('mail.inbox.visibility.private')}</SelectItem>
									</SelectContent>
								</Select>
							</div>
						</div>
					</SettingsCardBody>
					<SettingsCardFooter className="justify-end">
						<Button
							size="sm"
							tone="outline"
							type="submit"
							loading={busy === 'create-inbox'}
							disabled={busy === 'create-inbox' || inboxName.trim().length === 0}
						>
							{t('mail.settings.add-inbox')}
						</Button>
					</SettingsCardFooter>
				</form>
			</SettingsCard>

			<MailWorkflowSettingsSection inboxes={inboxes} onNotice={setNotice} onError={setError} />

			<Dialog
				open={pendingDelete !== null}
				onOpenChange={(open) => {
					if (!open && !busy?.startsWith('delete-')) setPendingDelete(null)
				}}
			>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>
							{pendingDelete?.kind === 'inbox'
								? t('mail.settings.delete-inbox-title', { name: pendingDelete.label })
								: t('mail.settings.delete-account-title')}
						</DialogTitle>
						<DialogDescription>
							{pendingDelete?.kind === 'inbox'
								? t('mail.settings.delete-inbox-description')
								: t('mail.settings.delete-account-description', {
										account: pendingDelete?.label ?? ''
									})}
						</DialogDescription>
					</DialogHeader>
					<DialogFooter>
						<Button
							tone="outline"
							type="button"
							disabled={busy !== null}
							onClick={() => setPendingDelete(null)}
						>
							{t('common.cancel')}
						</Button>
						<Button
							tone="destructive"
							type="button"
							loading={pendingDelete !== null && busy === `delete-${pendingDelete.kind}-${pendingDelete.id}`}
							disabled={busy !== null}
							onClick={() => void confirmDelete()}
						>
							{t('common.delete')}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</div>
	)
}

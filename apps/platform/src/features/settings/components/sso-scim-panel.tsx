import type { ScimTokenDto, SsoProviderDto, SsoProviderKind } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { KeyRound, ShieldCheck, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useWorkspace } from '@/lib/workspace'
import {
	CopyableSecretField,
	SettingsCard,
	SettingsCardBody,
	SettingsCardHeader,
	SettingsEmptyState,
	SettingsNotice,
	SettingsSkeleton
} from './settings-primitives'

/**
 * Enterprise SSO (SAML 2.0 / OIDC) & SCIM 2.0 provisioning settings (§8.5).
 */
export function SsoScimSettingsPanel() {
	const { api, workspaceId } = useWorkspace()

	const [providers, setProviders] = useState<SsoProviderDto[]>([])
	const [tokens, setTokens] = useState<ScimTokenDto[]>([])
	const [loading, setLoading] = useState(true)
	const [error, setError] = useState<string | null>(null)
	const [savingProvider, setSavingProvider] = useState(false)
	const [creatingToken, setCreatingToken] = useState(false)
	const [revealedSecret, setRevealedSecret] = useState<string | null>(null)

	// SSO form state
	const [kind, setKind] = useState<SsoProviderKind>('oidc')
	const [name, setName] = useState('')
	const [domainsInput, setDomainsInput] = useState('')
	const [enforced, setEnforced] = useState(false)
	const [issuerUrl, setIssuerUrl] = useState('')
	const [clientId, setClientId] = useState('')
	const [clientSecret, setClientSecret] = useState('')
	const [samlSsoUrl, setSamlSsoUrl] = useState('')
	const [samlEntityId, setSamlEntityId] = useState('')
	const [samlCertPem, setSamlCertPem] = useState('')

	// SCIM token form state
	const [tokenName, setTokenName] = useState('')

	useEffect(() => {
		let cancelled = false
		Promise.all([api.listSsoProviders(), api.listScimTokens()])
			.then(([ssoRows, scimRows]) => {
				if (cancelled) return
				setProviders(ssoRows)
				setTokens(scimRows)
				setLoading(false)
			})
			.catch((err) => {
				if (cancelled) return
				setError(err instanceof Error ? err.message : 'Failed to load SSO/SCIM configuration')
				setLoading(false)
			})
		return () => {
			cancelled = true
		}
	}, [api])

	async function handleSaveProvider(ev: React.FormEvent) {
		ev.preventDefault()
		if (savingProvider) return
		setSavingProvider(true)
		setError(null)
		try {
			const verifiedDomains = domainsInput
				.split(',')
				.map((s) => s.trim().toLowerCase())
				.filter(Boolean)
			const saved = await api.upsertSsoProvider({
				kind,
				name: name.trim(),
				enabled: true,
				enforced,
				verifiedDomains,
				...(kind === 'oidc'
					? {
							issuerUrl: issuerUrl.trim(),
							clientId: clientId.trim() || null,
							...(clientSecret.trim() ? { clientSecret: clientSecret.trim() } : {})
						}
					: {
							samlSsoUrl: samlSsoUrl.trim(),
							samlEntityId: samlEntityId.trim() || null,
							samlCertPem: samlCertPem.trim()
						})
			})
			setProviders((prev) => [...prev.filter((p) => p.id !== saved.id), saved])
			setName('')
			setDomainsInput('')
			setIssuerUrl('')
			setClientId('')
			setClientSecret('')
			setSamlSsoUrl('')
			setSamlEntityId('')
			setSamlCertPem('')
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to save SSO provider')
		} finally {
			setSavingProvider(false)
		}
	}

	async function handleDeleteProvider(id: string) {
		setError(null)
		try {
			await api.deleteSsoProvider(id)
			setProviders((prev) => prev.filter((p) => p.id !== id))
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to delete SSO provider')
		}
	}

	async function handleCreateToken(ev: React.FormEvent) {
		ev.preventDefault()
		if (creatingToken || !tokenName.trim()) return
		setCreatingToken(true)
		setError(null)
		try {
			const res = await api.createScimToken({ name: tokenName.trim() })
			setTokens((prev) => [res.token, ...prev])
			setRevealedSecret(res.secret)
			setTokenName('')
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to create SCIM token')
		} finally {
			setCreatingToken(false)
		}
	}

	async function handleRevokeToken(id: string) {
		setError(null)
		try {
			const updated = await api.revokeScimToken(id)
			setTokens((prev) => prev.map((tk) => (tk.id === id ? updated : tk)))
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to revoke SCIM token')
		}
	}

	if (loading) return <SettingsSkeleton rows={4} />

	const scimBaseUrl =
		typeof window !== 'undefined'
			? `${window.location.origin}/api/v1/scim/v2/${workspaceId}`
			: `/api/v1/scim/v2/${workspaceId}`

	return (
		<div className="space-y-5">
			{error ? <SettingsNotice tone="danger">{error}</SettingsNotice> : null}

			<SettingsCard labelledBy="settings-sso-heading">
				<SettingsCardHeader
					headingId="settings-sso-heading"
					icon={<ShieldCheck className="size-4" />}
					title={t('settings.sso.title')}
					description={t('settings.sso.desc')}
					badge={<Badge tone="secondary">{providers.length}</Badge>}
				/>
				<SettingsCardBody className="space-y-4">
					{providers.length === 0 ? (
						<SettingsEmptyState icon={<ShieldCheck className="size-4" />} message={t('settings.sso.empty')} />
					) : (
						<ul className="space-y-2">
							{providers.map((p) => (
								<li
									key={p.id}
									className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-2/40 px-3.5 py-2.5 text-xs"
								>
									<div className="space-y-1">
										<div className="flex flex-wrap items-center gap-2">
											<span className="text-sm font-semibold text-foreground">{p.name}</span>
											<Badge tone="outline">{p.kind.toUpperCase()}</Badge>
											{p.enforced ? <Badge tone="warning">{t('settings.sso.enforced')}</Badge> : null}
										</div>
										<div className="flex flex-wrap gap-1 text-muted-foreground">
											{p.verifiedDomains.map((d) => (
												<Badge key={d} tone="secondary" className="font-mono text-[11px]">
													{d}
												</Badge>
											))}
										</div>
									</div>
									<Button
										type="button"
										size="sm"
										tone="outline"
										aria-label={t('common.delete')}
										onClick={() => void handleDeleteProvider(p.id)}
									>
										<Trash2 className="size-3.5" aria-hidden />
									</Button>
								</li>
							))}
						</ul>
					)}

					<form
						onSubmit={(e) => void handleSaveProvider(e)}
						className="space-y-3 border-t border-border pt-4"
					>
						<div className="grid gap-3 sm:grid-cols-3">
							<div className="space-y-1">
								<label htmlFor="sso-kind" className="text-xs font-medium text-foreground">
									Protocol
								</label>
								<Select value={kind} onValueChange={(v) => setKind(v as SsoProviderKind)}>
									<SelectTrigger id="sso-kind">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="oidc">OIDC</SelectItem>
										<SelectItem value="saml">SAML 2.0</SelectItem>
									</SelectContent>
								</Select>
							</div>
							<div className="space-y-1">
								<label htmlFor="sso-name" className="text-xs font-medium text-foreground">
									Provider name
								</label>
								<Input
									id="sso-name"
									value={name}
									onChange={(e) => setName(e.target.value)}
									placeholder="Okta Workforce"
									required
								/>
							</div>
							<div className="space-y-1">
								<label htmlFor="sso-domains" className="text-xs font-medium text-foreground">
									Verified domains (comma-separated)
								</label>
								<Input
									id="sso-domains"
									value={domainsInput}
									onChange={(e) => setDomainsInput(e.target.value)}
									placeholder="acme.com, acme.io"
								/>
							</div>
						</div>

						{kind === 'oidc' ? (
							<div className="grid gap-3 sm:grid-cols-3">
								<Input
									aria-label="Issuer URL"
									placeholder="https://idp.acme.com/oauth2/default"
									value={issuerUrl}
									onChange={(e) => setIssuerUrl(e.target.value)}
									required
								/>
								<Input
									aria-label="Client ID"
									placeholder="Client ID"
									value={clientId}
									onChange={(e) => setClientId(e.target.value)}
								/>
								<Input
									aria-label="Client secret"
									type="password"
									placeholder="Client secret"
									value={clientSecret}
									onChange={(e) => setClientSecret(e.target.value)}
								/>
							</div>
						) : (
							<div className="space-y-2.5">
								<div className="grid gap-3 sm:grid-cols-2">
									<Input
										aria-label="SAML SSO URL"
										placeholder="https://idp.acme.com/app/saml/sso"
										value={samlSsoUrl}
										onChange={(e) => setSamlSsoUrl(e.target.value)}
										required
									/>
									<Input
										aria-label="SAML Entity ID"
										placeholder="https://idp.acme.com/entity"
										value={samlEntityId}
										onChange={(e) => setSamlEntityId(e.target.value)}
									/>
								</div>
								<Textarea
									aria-label="SAML X.509 Certificate PEM"
									placeholder="-----BEGIN CERTIFICATE-----"
									rows={3}
									value={samlCertPem}
									onChange={(e) => setSamlCertPem(e.target.value)}
									required
								/>
							</div>
						)}

						<div className="flex flex-wrap items-center justify-between gap-2">
							<div className="inline-flex items-center gap-2 text-xs text-foreground">
								<Checkbox
									id="sso-enforced"
									checked={enforced}
									onCheckedChange={(c) => setEnforced(Boolean(c))}
								/>
								<label htmlFor="sso-enforced">{t('settings.sso.enforced')}</label>
							</div>
							<Button type="submit" size="sm" disabled={savingProvider} loading={savingProvider}>
								{t('settings.sso.add')}
							</Button>
						</div>
					</form>
				</SettingsCardBody>
			</SettingsCard>

			<SettingsCard labelledBy="settings-scim-heading">
				<SettingsCardHeader
					headingId="settings-scim-heading"
					icon={<KeyRound className="size-4" />}
					title={t('settings.scim.title')}
					description={t('settings.scim.desc')}
					badge={<Badge tone="secondary">{tokens.length}</Badge>}
				/>
				<SettingsCardBody className="space-y-4">
					<div className="space-y-1">
						<p className="text-xs font-medium text-foreground">{t('settings.scim.endpoint')}</p>
						<CopyableSecretField value={scimBaseUrl} />
					</div>

					{revealedSecret ? (
						<SettingsNotice
							tone="success"
							title="SCIM bearer token created (shown once)"
							onDismiss={() => setRevealedSecret(null)}
						>
							<CopyableSecretField value={revealedSecret} />
						</SettingsNotice>
					) : null}

					<form onSubmit={(e) => void handleCreateToken(e)} className="flex flex-wrap items-end gap-2">
						<div className="min-w-[200px] flex-1 space-y-1">
							<label htmlFor="scim-token-name" className="text-xs font-medium text-foreground">
								Token label
							</label>
							<Input
								id="scim-token-name"
								value={tokenName}
								onChange={(e) => setTokenName(e.target.value)}
								placeholder="Okta SCIM Production"
							/>
						</div>
						<Button type="submit" size="sm" disabled={creatingToken} loading={creatingToken}>
							{t('settings.scim.create-token')}
						</Button>
					</form>

					{tokens.length === 0 ? (
						<SettingsEmptyState icon={<KeyRound className="size-4" />} message={t('settings.scim.empty')} />
					) : (
						<ul className="space-y-2">
							{tokens.map((tk) => (
								<li
									key={tk.id}
									className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-2/40 px-3.5 py-2 text-xs"
								>
									<div className="flex flex-wrap items-center gap-2">
										<span className="font-semibold text-foreground">{tk.name}</span>
										<Badge tone="outline" className="font-mono">
											scim_{tk.prefix}_…
										</Badge>
										<Badge tone={tk.revokedAt ? 'danger' : 'success'}>
											{tk.revokedAt ? 'revoked' : 'active'}
										</Badge>
									</div>
									{!tk.revokedAt ? (
										<Button
											type="button"
											size="sm"
											tone="outline"
											onClick={() => void handleRevokeToken(tk.id)}
										>
											{t('settings.scim.revoke')}
										</Button>
									) : null}
								</li>
							))}
						</ul>
					)}
				</SettingsCardBody>
			</SettingsCard>
		</div>
	)
}

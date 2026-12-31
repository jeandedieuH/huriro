import type {
	ChatNotificationLevel,
	EmailDigestFrequency,
	EmailPipelineStatusDto,
	NotificationPreferencesDto,
	WebPushSubscriptionDto
} from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { Bell, Globe, Mail, Send, Smartphone, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { isDesktopApp, showDesktopNotificationViaBridge } from '@/lib/desktop-bridge'
import {
	type BrowserNotificationPermission,
	getBrowserNotificationPermission,
	getCurrentBrowserPushEndpoint,
	isWebPushSupported,
	subscribeCurrentBrowserToWebPush,
	unsubscribeCurrentBrowserFromWebPush
} from '@/lib/web-push'
import { useWorkspace } from '@/lib/workspace'
import {
	selectDesktopNotificationsEnabled,
	useDesktopNotificationsStore
} from '@/stores/desktop-notifications-store'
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

function parseAlertKeywords(raw: string): string[] {
	const seen = new Set<string>()
	const out: string[] = []
	for (const part of raw.split(',')) {
		const cleaned = part.trim()
		if (!cleaned) continue
		const key = cleaned.toLowerCase()
		if (seen.has(key)) continue
		seen.add(key)
		out.push(cleaned.slice(0, 80))
		if (out.length >= 50) break
	}
	return out
}

export function NotificationsSettingsPanel() {
	const { api, workspaceId } = useWorkspace()
	const pushToast = useUiStore((s) => s.pushToast)
	const desktopApp = isDesktopApp()
	const webPushSupported = isWebPushSupported()
	// ADR-0037: per-device desktop-notification opt-in — independent of the
	// server-side prefs form (local only, never POSTed).
	const desktopEnabled = useDesktopNotificationsStore(selectDesktopNotificationsEnabled)
	const setDesktopEnabled = useDesktopNotificationsStore((s) => s.setEnabled)
	const [sendingTestDesktop, setSendingTestDesktop] = useState(false)

	const [prefs, setPrefs] = useState<NotificationPreferencesDto | null>(null)
	const [savedPrefs, setSavedPrefs] = useState<NotificationPreferencesDto | null>(null)
	const [keywordsInput, setKeywordsInput] = useState('')
	const [subs, setSubs] = useState<WebPushSubscriptionDto[]>([])
	const [vapidPublicKey, setVapidPublicKey] = useState<string | null>(null)
	const [browserEndpoint, setBrowserEndpoint] = useState<string | null>(null)
	const [browserPermission, setBrowserPermission] = useState<BrowserNotificationPermission>('default')
	const [togglingBrowserPush, setTogglingBrowserPush] = useState(false)
	const [sendingTestPush, setSendingTestPush] = useState(false)
	const [pushTestNotice, setPushTestNotice] = useState<{
		readonly tone: 'success' | 'danger' | 'warning'
		readonly message: string
	} | null>(null)
	const [emailStatus, setEmailStatus] = useState<EmailPipelineStatusDto | null>(null)
	const [testRecipient, setTestRecipient] = useState('')
	const [sendingTest, setSendingTest] = useState(false)
	const [testNotice, setTestNotice] = useState<{
		readonly tone: 'success' | 'danger'
		readonly message: string
	} | null>(null)
	const [loading, setLoading] = useState(true)
	const [saving, setSaving] = useState(false)
	const [error, setError] = useState<string | null>(null)

	const loadPreferences = useCallback(() => {
		setLoading(true)
		setError(null)
		setBrowserPermission(getBrowserNotificationPermission())
		void Promise.all([
			api.getNotificationPreferences(),
			api.listWebPushSubscriptions(),
			api.getVapidPublicKey(),
			api.getEmailStatus().catch(() => null),
			getCurrentBrowserPushEndpoint().catch(() => null)
		])
			.then(([p, list, key, mailStatus, currentEp]) => {
				setPrefs(p)
				setSavedPrefs(p)
				setKeywordsInput((p.alertKeywords ?? []).join(', '))
				setSubs(list)
				setVapidPublicKey(key)
				setEmailStatus(mailStatus)
				setBrowserEndpoint(currentEp)
				setLoading(false)
			})
			.catch((err) => {
				setError(err instanceof Error ? err.message : 'Failed to load preferences')
				setLoading(false)
			})
	}, [api])

	useEffect(() => {
		loadPreferences()
	}, [loadPreferences])

	async function handleSave(ev: React.FormEvent) {
		ev.preventDefault()
		if (!prefs || saving) return
		setSaving(true)
		setError(null)
		try {
			const nextKeywords = parseAlertKeywords(keywordsInput)
			const updated = await api.updateNotificationPreferences({
				chatLevel: prefs.chatLevel,
				emailDigestFrequency: prefs.emailDigestFrequency,
				emailInstantEnabled: prefs.emailInstantEnabled,
				quietHoursStart: prefs.quietHoursStart || null,
				quietHoursEnd: prefs.quietHoursEnd || null,
				timezone: prefs.timezone.trim() || 'UTC',
				webPushEnabled: prefs.webPushEnabled,
				mobilePushEnabled: prefs.mobilePushEnabled,
				alertKeywords: nextKeywords
			})
			setPrefs(updated)
			setSavedPrefs(updated)
			setKeywordsInput((updated.alertKeywords ?? []).join(', '))
			pushToast({ tone: 'success', title: t('settings.notifications.saved') })
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to save preferences')
		} finally {
			setSaving(false)
		}
	}

	async function handleEnableBrowserPush() {
		if (!vapidPublicKey || togglingBrowserPush) return
		setTogglingBrowserPush(true)
		setPushTestNotice(null)
		try {
			const result = await subscribeCurrentBrowserToWebPush(api, vapidPublicKey, workspaceId)
			setBrowserPermission(getBrowserNotificationPermission())
			if (result.status === 'subscribed') {
				setBrowserEndpoint(result.subscription.endpoint)
				setSubs((prev) => [result.subscription, ...prev.filter((s) => s.id !== result.subscription.id)])
				if (prefs && !prefs.webPushEnabled) {
					const updated = await api.updateNotificationPreferences({ webPushEnabled: true })
					setPrefs(updated)
					setSavedPrefs(updated)
				}
				pushToast({ tone: 'success', title: t('settings.notifications.push-browser-enabled') })
			} else if (result.status === 'denied') {
				setPushTestNotice({
					tone: 'warning',
					message: t('settings.notifications.push-browser-denied-hint')
				})
			} else if (result.status === 'unsupported') {
				setPushTestNotice({
					tone: 'warning',
					message: t('settings.notifications.desktop.unsupported')
				})
			} else {
				setPushTestNotice({ tone: 'danger', message: result.reason })
			}
		} finally {
			setTogglingBrowserPush(false)
		}
	}

	async function handleDisableBrowserPush() {
		if (togglingBrowserPush) return
		setTogglingBrowserPush(true)
		setPushTestNotice(null)
		try {
			await unsubscribeCurrentBrowserFromWebPush(api, workspaceId)
			setSubs((prev) => (browserEndpoint ? prev.filter((s) => s.endpoint !== browserEndpoint) : prev))
			setBrowserEndpoint(null)
			pushToast({ tone: 'success', title: t('settings.notifications.push-browser-disabled') })
		} finally {
			setTogglingBrowserPush(false)
		}
	}

	async function handleSendTestDesktopNotification() {
		if (!desktopApp || sendingTestDesktop) return
		setSendingTestDesktop(true)
		try {
			const delivered = await showDesktopNotificationViaBridge({
				title: 'Huriro',
				body: t('settings.notifications.desktop.test-sent'),
				routePath: '/settings?section=notifications',
				category: 'general'
			})
			pushToast({
				tone: delivered ? 'success' : 'warning',
				title: delivered
					? t('settings.notifications.desktop.test-sent')
					: t('settings.notifications.desktop.test-failed')
			})
		} finally {
			setSendingTestDesktop(false)
		}
	}

	async function handleSendTestPush() {
		if (sendingTestPush) return
		setSendingTestPush(true)
		setPushTestNotice(null)
		try {
			const res = await api.sendTestWebPush()
			if (res.revoked > 0) {
				const list = await api.listWebPushSubscriptions().catch(() => subs)
				setSubs(list)
			}
			const baseMsg = t('settings.notifications.push-test-sent', {
				sent: res.sent,
				attempted: res.attempted
			})
			const message =
				res.revoked > 0
					? `${baseMsg} ${t('settings.notifications.push-revoked-note', { count: res.revoked })}`
					: baseMsg
			setPushTestNotice({ tone: res.sent > 0 ? 'success' : 'warning', message })
		} catch (err) {
			setPushTestNotice({
				tone: 'danger',
				message: err instanceof Error ? err.message : t('settings.notifications.push-test-failed')
			})
		} finally {
			setSendingTestPush(false)
		}
	}

	async function handleSendTestEmail(ev: React.FormEvent) {
		ev.preventDefault()
		if (sendingTest) return
		setSendingTest(true)
		setTestNotice(null)
		try {
			const recipient = testRecipient.trim() || undefined
			const res = await api.sendTestEmail(recipient)
			const message = t('settings.notifications.email-test-sent', {
				recipient: res.to,
				provider: res.provider
			})
			setTestNotice({ tone: 'success', message })
			pushToast({ tone: 'success', title: message })
		} catch (err) {
			setTestNotice({
				tone: 'danger',
				message: err instanceof Error ? err.message : t('settings.notifications.email-test-failed')
			})
		} finally {
			setSendingTest(false)
		}
	}

	async function handleRevokeSub(id: string) {
		setError(null)
		try {
			const target = subs.find((s) => s.id === id)
			await api.deleteWebPushSubscription(id)
			setSubs((prev) => prev.filter((s) => s.id !== id))
			if (target && browserEndpoint && target.endpoint === browserEndpoint) {
				await unsubscribeCurrentBrowserFromWebPush(api, workspaceId).catch(() => {})
				setBrowserEndpoint(null)
			}
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to revoke push subscription')
		}
	}

	function handleUseLocalTimezone() {
		if (!prefs) return
		try {
			const localTz = Intl.DateTimeFormat().resolvedOptions().timeZone
			if (localTz) setPrefs({ ...prefs, timezone: localTz })
		} catch {
			// Fallback: leave current timezone unchanged if Intl lookup fails.
		}
	}

	if (loading) {
		return <SettingsSkeleton rows={4} />
	}

	if (!prefs) {
		return (
			<SettingsNotice
				tone="danger"
				action={
					<Button type="button" size="sm" tone="outline" onClick={loadPreferences}>
						{t('error.retry')}
					</Button>
				}
			>
				{error ?? 'Failed to load notification preferences'}
			</SettingsNotice>
		)
	}

	const savedKeywordsJoined = (savedPrefs?.alertKeywords ?? []).join(', ')
	const isDirty =
		savedPrefs !== null &&
		(prefs.chatLevel !== savedPrefs.chatLevel ||
			prefs.emailDigestFrequency !== savedPrefs.emailDigestFrequency ||
			prefs.emailInstantEnabled !== savedPrefs.emailInstantEnabled ||
			(prefs.quietHoursStart ?? '') !== (savedPrefs.quietHoursStart ?? '') ||
			(prefs.quietHoursEnd ?? '') !== (savedPrefs.quietHoursEnd ?? '') ||
			prefs.timezone !== savedPrefs.timezone ||
			prefs.webPushEnabled !== savedPrefs.webPushEnabled ||
			prefs.mobilePushEnabled !== savedPrefs.mobilePushEnabled ||
			parseAlertKeywords(keywordsInput).join(', ') !== savedKeywordsJoined)

	const isCurrentBrowserRegistered =
		browserEndpoint !== null && subs.some((sub) => sub.endpoint === browserEndpoint)

	const permissionBadgeLabel =
		browserPermission === 'granted'
			? t('settings.notifications.push-browser-permission-granted')
			: browserPermission === 'denied'
				? t('settings.notifications.push-browser-permission-denied')
				: browserPermission === 'unsupported'
					? t('settings.notifications.push-browser-permission-unsupported')
					: t('settings.notifications.push-browser-permission-default')

	return (
		<div className="space-y-5">
			<SettingsCard labelledBy="notif-settings-heading">
				<SettingsCardHeader
					headingId="notif-settings-heading"
					icon={<Bell className="size-4" />}
					title={t('settings.notifications.title')}
					description={t('settings.notifications.desc')}
					badge={
						vapidPublicKey ? <Badge tone="success">{t('settings.notifications.vapid-ready')}</Badge> : null
					}
				/>

				<form onSubmit={(ev) => void handleSave(ev)}>
					<SettingsCardBody className="space-y-6">
						<div className="space-y-3">
							<h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
								{t('settings.notifications.section-delivery')}
							</h3>
							<div className="divide-y divide-border/70">
								<SettingsRow label={t('settings.notifications.chat-level')} htmlFor="notif-chat-level">
									<Select
										value={prefs.chatLevel}
										onValueChange={(v) => setPrefs({ ...prefs, chatLevel: v as ChatNotificationLevel })}
									>
										<SelectTrigger
											id="notif-chat-level"
											aria-label={t('settings.notifications.chat-level')}
											className="sm:w-56"
										>
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="all">{t('settings.notifications.level.all')}</SelectItem>
											<SelectItem value="mentions">{t('settings.notifications.level.mentions')}</SelectItem>
											<SelectItem value="none">{t('settings.notifications.level.none')}</SelectItem>
										</SelectContent>
									</Select>
								</SettingsRow>

								<SettingsRow label={t('settings.notifications.digest')} htmlFor="notif-digest-freq">
									<Select
										value={prefs.emailDigestFrequency}
										onValueChange={(v) =>
											setPrefs({ ...prefs, emailDigestFrequency: v as EmailDigestFrequency })
										}
									>
										<SelectTrigger
											id="notif-digest-freq"
											aria-label={t('settings.notifications.digest')}
											className="sm:w-56"
										>
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="off">{t('settings.notifications.digest.off')}</SelectItem>
											<SelectItem value="hourly">{t('settings.notifications.digest.hourly')}</SelectItem>
											<SelectItem value="daily">{t('settings.notifications.digest.daily')}</SelectItem>
										</SelectContent>
									</Select>
								</SettingsRow>
							</div>

							<div className="space-y-1.5">
								<label htmlFor="notif-alert-keywords" className="text-xs font-medium text-foreground">
									{t('settings.notifications.alert-keywords')}
								</label>
								<Input
									id="notif-alert-keywords"
									placeholder={t('settings.notifications.alert-keywords-placeholder')}
									value={keywordsInput}
									onChange={(ev) => setKeywordsInput(ev.target.value)}
								/>
								<p className="text-[11px] text-muted-foreground">
									{t('settings.notifications.alert-keywords-hint')}
								</p>
							</div>

							<label
								htmlFor="notif-email-instant"
								className="flex cursor-pointer items-start gap-3 rounded-lg border border-border bg-surface-2/40 px-3.5 py-2.5 text-xs transition-colors hover:bg-accent/50"
							>
								<Checkbox
									id="notif-email-instant"
									className="mt-0.5"
									checked={prefs.emailInstantEnabled}
									onCheckedChange={(checked) => setPrefs({ ...prefs, emailInstantEnabled: checked === true })}
								/>
								<span className="min-w-0 flex-1 space-y-0.5">
									<span className="block font-medium text-foreground">
										{t('settings.notifications.email-instant')}
									</span>
									<span className="block text-muted-foreground">
										{t('settings.notifications.email-instant-hint')}
									</span>
								</span>
							</label>
						</div>

						<div className="space-y-3 border-t border-border/70 pt-5">
							<h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
								{t('settings.notifications.section-quiet')}
							</h3>
							<div className="grid gap-3 sm:grid-cols-2">
								<div className="space-y-1.5">
									<label htmlFor="notif-quiet-start" className="text-xs font-medium text-foreground">
										{t('settings.notifications.quiet-start')}
									</label>
									<Input
										id="notif-quiet-start"
										placeholder="22:00"
										className="font-mono tnum"
										value={prefs.quietHoursStart ?? ''}
										onChange={(ev) => setPrefs({ ...prefs, quietHoursStart: ev.target.value || null })}
									/>
								</div>

								<div className="space-y-1.5">
									<label htmlFor="notif-quiet-end" className="text-xs font-medium text-foreground">
										{t('settings.notifications.quiet-end')}
									</label>
									<Input
										id="notif-quiet-end"
										placeholder="07:00"
										className="font-mono tnum"
										value={prefs.quietHoursEnd ?? ''}
										onChange={(ev) => setPrefs({ ...prefs, quietHoursEnd: ev.target.value || null })}
									/>
								</div>
							</div>

							<div className="space-y-1.5">
								<label htmlFor="notif-timezone" className="text-xs font-medium text-foreground">
									{t('settings.notifications.timezone')}
								</label>
								<div className="flex flex-wrap gap-2">
									<Input
										id="notif-timezone"
										className="min-w-0 flex-1"
										value={prefs.timezone}
										onChange={(ev) => setPrefs({ ...prefs, timezone: ev.target.value })}
									/>
									<Button type="button" size="sm" tone="outline" onClick={handleUseLocalTimezone}>
										<Globe className="size-3.5" aria-hidden />
										<span>{t('settings.notifications.detect-timezone')}</span>
									</Button>
								</div>
							</div>
						</div>

						<div className="space-y-3 border-t border-border/70 pt-5">
							<h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
								{t('settings.notifications.section-push')}
							</h3>
							<div className="grid gap-2.5 sm:grid-cols-2">
								<label
									htmlFor="notif-web-push"
									className="flex cursor-pointer items-center gap-3 rounded-lg border border-border bg-surface-2/40 px-3.5 py-2.5 text-xs font-medium text-foreground transition-colors hover:bg-accent/50"
								>
									<Checkbox
										id="notif-web-push"
										checked={prefs.webPushEnabled}
										onCheckedChange={(checked) => setPrefs({ ...prefs, webPushEnabled: checked === true })}
									/>
									<span>{t('settings.notifications.web-push')}</span>
								</label>

								<label
									htmlFor="notif-mobile-push"
									className="flex cursor-pointer items-center gap-3 rounded-lg border border-border bg-surface-2/40 px-3.5 py-2.5 text-xs font-medium text-foreground transition-colors hover:bg-accent/50"
								>
									<Checkbox
										id="notif-mobile-push"
										checked={prefs.mobilePushEnabled}
										onCheckedChange={(checked) => setPrefs({ ...prefs, mobilePushEnabled: checked === true })}
									/>
									<span>{t('settings.notifications.mobile-push')}</span>
								</label>
							</div>

							{/* ADR-0037: per-device opt-in. Inside Electron Desktop native OS
								notifications run via IPC — never call browser Notification.requestPermission(). */}
							<div className="mt-2.5">
								<div className="flex flex-wrap items-center gap-2">
									<label
										htmlFor="notif-desktop"
										className="flex flex-1 cursor-pointer items-center gap-3 rounded-lg border border-border bg-surface-2/40 px-3.5 py-2.5 text-xs font-medium text-foreground transition-colors hover:bg-accent/50"
									>
										<Checkbox
											id="notif-desktop"
											checked={desktopEnabled}
											onCheckedChange={(checked) => {
												if (checked !== true) {
													setDesktopEnabled(false)
													return
												}
												if (desktopApp) {
													setDesktopEnabled(true)
													return
												}
												if (typeof Notification === 'undefined') {
													pushToast({
														tone: 'warning',
														title: t('settings.notifications.desktop.unsupported')
													})
													return
												}
												void Notification.requestPermission().then((perm) => {
													setBrowserPermission(perm)
													if (perm === 'granted') {
														setDesktopEnabled(true)
													} else {
														pushToast({ tone: 'warning', title: t('settings.notifications.desktop.denied') })
													}
												})
											}}
										/>
										<span>
											{desktopEnabled
												? t('settings.notifications.desktop.enabled')
												: t('settings.notifications.desktop.enable')}
										</span>
									</label>
									{desktopApp ? (
										<Button
											type="button"
											size="sm"
											tone="outline"
											loading={sendingTestDesktop}
											disabled={!desktopEnabled}
											onClick={() => void handleSendTestDesktopNotification()}
										>
											<Send className="size-3.5" aria-hidden />
											<span>{t('settings.notifications.desktop.test-send')}</span>
										</Button>
									) : null}
								</div>
								<p className="mt-1.5 px-1 text-[11px] text-muted-foreground">
									{t('settings.notifications.desktop.desc')}
								</p>
							</div>
						</div>

						{error ? <SettingsNotice tone="danger">{error}</SettingsNotice> : null}
					</SettingsCardBody>

					<SettingsCardFooter>
						<div>{isDirty ? <Badge tone="warning">{t('settings.common.unsaved')}</Badge> : null}</div>
						<Button size="sm" type="submit" loading={saving}>
							{t('settings.notifications.save')}
						</Button>
					</SettingsCardFooter>
				</form>
			</SettingsCard>

			<SettingsCard labelledBy="notif-email-delivery-heading">
				<SettingsCardHeader
					headingId="notif-email-delivery-heading"
					icon={<Mail className="size-4" />}
					title={t('settings.notifications.email-delivery-title')}
					description={t('settings.notifications.email-delivery-desc')}
					badge={
						emailStatus ? (
							<Badge tone={emailStatus.configured ? 'success' : 'warning'}>
								{emailStatus.configured
									? t('settings.notifications.email-status-configured')
									: t('settings.notifications.email-status-unconfigured')}
							</Badge>
						) : null
					}
				/>
				<SettingsCardBody>
					<div className="grid gap-3 sm:grid-cols-2">
						<div className="rounded-lg border border-border bg-surface-2/40 px-3.5 py-2.5">
							<p className="text-[11px] font-medium text-muted-foreground">
								{t('settings.notifications.email-provider')}
							</p>
							<p className="mt-1 font-mono text-xs font-semibold uppercase text-foreground">
								{emailStatus?.provider ?? 'noop'}
							</p>
						</div>
						<div className="rounded-lg border border-border bg-surface-2/40 px-3.5 py-2.5">
							<p className="text-[11px] font-medium text-muted-foreground">
								{t('settings.notifications.email-from')}
							</p>
							<p className="mt-1 truncate font-mono text-xs font-semibold text-foreground">
								{emailStatus?.from ?? 'noreply@huriro.local'}
							</p>
						</div>
					</div>

					{emailStatus && !emailStatus.configured ? (
						<SettingsNotice tone="warning">
							{t('settings.notifications.email-unconfigured-hint')}
						</SettingsNotice>
					) : null}

					<form onSubmit={(ev) => void handleSendTestEmail(ev)} className="space-y-2">
						<label htmlFor="notif-email-test-to" className="block text-xs font-medium text-foreground">
							{t('settings.notifications.email-test-recipient')}
						</label>
						<div className="flex flex-wrap gap-2">
							<Input
								id="notif-email-test-to"
								type="email"
								value={testRecipient}
								onChange={(ev) => setTestRecipient(ev.target.value)}
								placeholder={t('settings.notifications.email-test-placeholder')}
								disabled={!emailStatus?.configured || sendingTest}
								className="min-w-0 flex-1"
							/>
							<Button
								type="submit"
								size="sm"
								tone="outline"
								loading={sendingTest}
								disabled={!emailStatus?.configured}
							>
								<Mail className="size-3.5" aria-hidden />
								<span>
									{sendingTest
										? t('settings.notifications.email-test-sending')
										: t('settings.notifications.email-test-send')}
								</span>
							</Button>
						</div>
					</form>

					{testNotice ? <SettingsNotice tone={testNotice.tone}>{testNotice.message}</SettingsNotice> : null}
				</SettingsCardBody>
			</SettingsCard>

			<SettingsCard labelledBy="notif-push-devices-heading">
				<SettingsCardHeader
					headingId="notif-push-devices-heading"
					icon={<Smartphone className="size-4" />}
					title={t('settings.notifications.push-devices', { count: subs.length })}
					badge={
						<div className="flex items-center gap-1.5">
							{!desktopApp ? (
								<Badge
									tone={
										browserPermission === 'granted'
											? 'success'
											: browserPermission === 'denied'
												? 'warning'
												: 'secondary'
									}
								>
									{permissionBadgeLabel}
								</Badge>
							) : null}
							{vapidPublicKey ? <Badge tone="secondary">VAPID</Badge> : null}
						</div>
					}
				/>
				<SettingsCardBody className="space-y-3">
					{!desktopApp ? (
						<div className="flex flex-wrap items-center gap-2">
							{isCurrentBrowserRegistered ? (
								<Button
									type="button"
									size="sm"
									tone="outline"
									loading={togglingBrowserPush}
									onClick={() => void handleDisableBrowserPush()}
								>
									{t('settings.notifications.push-browser-disable')}
								</Button>
							) : (
								<Button
									type="button"
									size="sm"
									tone="outline"
									loading={togglingBrowserPush}
									disabled={!vapidPublicKey || !webPushSupported || browserPermission === 'denied'}
									onClick={() => void handleEnableBrowserPush()}
								>
									<Bell className="size-3.5" aria-hidden />
									<span>
										{togglingBrowserPush
											? t('settings.notifications.push-browser-enabling')
											: t('settings.notifications.push-browser-enable')}
									</span>
								</Button>
							)}
							{vapidPublicKey && subs.length > 0 ? (
								<Button
									type="button"
									size="sm"
									tone="outline"
									loading={sendingTestPush}
									onClick={() => void handleSendTestPush()}
								>
									<Send className="size-3.5" aria-hidden />
									<span>
										{sendingTestPush
											? t('settings.notifications.push-test-sending')
											: t('settings.notifications.push-test-send')}
									</span>
								</Button>
							) : null}
						</div>
					) : null}

					{!desktopApp && !vapidPublicKey ? (
						<SettingsNotice tone="warning">
							{t('settings.notifications.push-browser-vapid-missing')}
						</SettingsNotice>
					) : null}
					{!desktopApp && browserPermission === 'denied' ? (
						<SettingsNotice tone="warning">
							{t('settings.notifications.push-browser-denied-hint')}
						</SettingsNotice>
					) : null}
					{pushTestNotice ? (
						<SettingsNotice tone={pushTestNotice.tone}>{pushTestNotice.message}</SettingsNotice>
					) : null}

					{subs.length === 0 ? (
						<SettingsEmptyState
							icon={<Smartphone className="size-4" />}
							message={t('settings.notifications.push-empty')}
						/>
					) : (
						<div className="space-y-2">
							{subs.map((sub) => {
								const isThisBrowser = browserEndpoint !== null && sub.endpoint === browserEndpoint
								return (
									<div
										key={sub.id}
										className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface-2/40 px-3.5 py-2.5 text-xs"
									>
										<div className="flex min-w-0 flex-1 items-center gap-2">
											<span className="truncate font-mono text-foreground">{sub.endpoint}</span>
											{isThisBrowser ? (
												<Badge tone="info">{t('settings.notifications.push-browser-this')}</Badge>
											) : null}
										</div>
										<Button
											size="icon"
											tone="ghost"
											type="button"
											aria-label={t('settings.notifications.push-revoke')}
											onClick={() => void handleRevokeSub(sub.id)}
										>
											<Trash2 className="size-3.5 text-destructive" aria-hidden />
										</Button>
									</div>
								)
							})}
						</div>
					)}
				</SettingsCardBody>
			</SettingsCard>
		</div>
	)
}

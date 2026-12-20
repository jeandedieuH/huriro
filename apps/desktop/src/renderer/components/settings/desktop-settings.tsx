/**
 * Dedicated local Desktop Settings window (desktop-app-v2-plan.md §4.3).
 * Lazy-loaded via `React.lazy` in `app.tsx` to keep initial renderer JS compact.
 */
import {
	APP_LOCK_TIMEOUT_OPTIONS,
	type DesktopAppLockState,
	type DesktopCaptureQueueSummary,
	type DesktopDiagnosticsExportResult,
	type DesktopPartitionStorageInfo,
	type DesktopPolicyState,
	type DesktopPreferences,
	type DesktopPreferencesPatch,
	type DesktopProxyMode,
	type DesktopProxyState,
	type DesktopUpdateChannel
} from '@huriro/contracts/desktop'
import { type KeyboardEvent, useCallback, useEffect, useState } from 'react'
import { Checkbox } from '../ui/checkbox'
import { Select } from '../ui/select'

type SettingsTab = 'shortcuts' | 'window' | 'system' | 'storage' | 'security'

const TABS: ReadonlyArray<{ readonly id: SettingsTab; readonly label: string }> = [
	{ id: 'shortcuts', label: 'Shortcuts' },
	{ id: 'window', label: 'Window & Tray' },
	{ id: 'system', label: 'System & Updates' },
	{ id: 'security', label: 'Security & Enterprise' },
	{ id: 'storage', label: 'Storage & Partitions' }
]

function formatBytes(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
	if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
	return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

function keyEventToAccelerator(event: KeyboardEvent<HTMLInputElement>): string | null {
	const modifiers: string[] = []
	if (event.metaKey || event.ctrlKey) modifiers.push('CommandOrControl')
	if (event.altKey) modifiers.push('Alt')
	if (event.shiftKey) modifiers.push('Shift')
	if (modifiers.length === 0) return null

	const key = event.key
	if (['Control', 'Meta', 'Alt', 'Shift'].includes(key)) return null
	const normalizedKey =
		key === ' ' ? 'Space' : key.length === 1 ? key.toUpperCase() : key.replace(/^Arrow/, '')
	return [...modifiers, normalizedKey].join('+')
}

export function DesktopSettings() {
	const [activeTab, setActiveTab] = useState<SettingsTab>('shortcuts')
	const [prefs, setPrefs] = useState<DesktopPreferences | null>(null)
	const [languages, setLanguages] = useState<readonly string[]>([])
	const [storage, setStorage] = useState<readonly DesktopPartitionStorageInfo[]>([])
	const [queue, setQueue] = useState<DesktopCaptureQueueSummary | null>(null)
	const [confirmResetId, setConfirmResetId] = useState<string | null>(null)
	const [diagResult, setDiagResult] = useState<DesktopDiagnosticsExportResult | null>(null)
	const [exporting, setExporting] = useState(false)
	const [restartNeeded, setRestartNeeded] = useState(false)
	const [errorMsg, setErrorMsg] = useState<string | null>(null)
	const [statusMsg, setStatusMsg] = useState<string | null>(null)
	const [recordingField, setRecordingField] = useState<'quickCapture' | 'globalMute' | 'appLock' | null>(null)
	const [policyState, setPolicyState] = useState<DesktopPolicyState | null>(null)
	const [proxyState, setProxyState] = useState<DesktopProxyState | null>(null)
	const [proxyMode, setProxyMode] = useState<DesktopProxyMode>('system')
	const [proxyRules, setProxyRules] = useState('')
	const [proxyPacUrl, setProxyPacUrl] = useState('')
	const [proxyBypass, setProxyBypass] = useState('')
	const [proxyAuthHost, setProxyAuthHost] = useState('')
	const [proxyAuthUser, setProxyAuthUser] = useState('')
	const [proxyAuthPass, setProxyAuthPass] = useState('')
	const [appLockState, setAppLockState] = useState<DesktopAppLockState | null>(null)
	const [newPassphrase, setNewPassphrase] = useState('')

	const bridge = typeof window !== 'undefined' ? window.huriroShell : undefined

	const refreshStorage = useCallback(async () => {
		if (!bridge) return
		const list = await bridge.getPartitionStorageUsage()
		setStorage(list)
	}, [bridge])

	useEffect(() => {
		if (!bridge) return
		let active = true
		void bridge.getPreferences().then((p) => {
			if (active) setPrefs(p)
		})
		void bridge.getAvailableSpellcheckLanguages().then((langs) => {
			if (active) setLanguages(langs)
		})
		void bridge.getCaptureQueueSummary().then((summary) => {
			if (active) setQueue(summary)
		})
		void bridge.getPolicyState().then((policy) => {
			if (active) setPolicyState(policy)
		})
		void bridge.getProxyConfig().then((proxy) => {
			if (!active) return
			setProxyState(proxy)
			setProxyMode(proxy.config.mode)
			setProxyRules(proxy.config.proxyRules ?? '')
			setProxyPacUrl(proxy.config.proxyPacUrl ?? '')
			setProxyBypass(proxy.config.proxyBypassRules ?? '')
		})
		void bridge.getAppLockState().then((lock) => {
			if (active) setAppLockState(lock)
		})
		void refreshStorage()
		const unsubQueue = bridge.onCaptureQueueChanged((summary) => setQueue(summary))
		const unsubLock = bridge.onAppLockState((lock) => setAppLockState(lock))
		return () => {
			active = false
			unsubQueue()
			unsubLock()
		}
	}, [bridge, refreshStorage])

	async function savePatch(patch: DesktopPreferencesPatch) {
		if (!bridge) return
		setErrorMsg(null)
		try {
			const next = await bridge.updatePreferences(patch)
			setPrefs(next)
			if (patch.hardwareAcceleration !== undefined) {
				setRestartNeeded(true)
			}
		} catch (err) {
			setErrorMsg(err instanceof Error ? err.message : 'Failed to save setting')
		}
	}

	async function handleExportDiagnostics() {
		if (!bridge || exporting) return
		setExporting(true)
		setDiagResult(null)
		try {
			const result = await bridge.exportDiagnostics()
			setDiagResult(result)
		} finally {
			setExporting(false)
		}
	}

	if (!bridge || !prefs) {
		return (
			<main className="flex h-screen w-screen items-center justify-center bg-background text-sm text-muted-foreground">
				Loading Desktop Settings…
			</main>
		)
	}

	return (
		<div className="flex h-screen w-screen overflow-hidden bg-background text-foreground">
			<aside className="flex w-48 shrink-0 flex-col gap-1 border-r border-border bg-card p-3">
				<h1 className="px-2 pb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
					Desktop Settings
				</h1>
				{TABS.map((tab) => (
					<button
						key={tab.id}
						type="button"
						onClick={() => setActiveTab(tab.id)}
						className={`rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors ${
							activeTab === tab.id
								? 'bg-primary text-primary-foreground'
								: 'text-muted-foreground hover:bg-accent hover:text-foreground'
						}`}
					>
						{tab.label}
					</button>
				))}
			</aside>

			<main className="relative flex-1 overflow-y-auto p-6">
				{errorMsg ? (
					<div className="mb-4 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
						{errorMsg}
					</div>
				) : null}

				{activeTab === 'shortcuts' ? (
					<section className="space-y-5">
						<header>
							<h2 className="text-base font-semibold">Keyboard Shortcuts</h2>
							<p className="text-xs text-muted-foreground">
								Remap global accelerators and inspect OS registration status.
							</p>
						</header>

						<div className="space-y-3 rounded-xl border border-border bg-card p-4">
							<div className="flex items-center justify-between">
								<div>
									<p className="text-sm font-medium">Quick Capture</p>
									<p className="text-xs text-muted-foreground">Open the global task & note launcher.</p>
								</div>
								<Checkbox
									aria-label="Enable Quick Capture shortcut"
									checked={prefs.quickCaptureEnabled}
									onChange={(e) => void savePatch({ quickCaptureEnabled: e.target.checked })}
								/>
							</div>
							<div className="flex items-center gap-2">
								<input
									type="text"
									readOnly
									value={recordingField === 'quickCapture' ? 'Press shortcut…' : prefs.quickCaptureShortcut}
									onFocus={() => setRecordingField('quickCapture')}
									onBlur={() => setRecordingField(null)}
									onKeyDown={(event) => {
										event.preventDefault()
										const acc = keyEventToAccelerator(event)
										if (acc) {
											setRecordingField(null)
											void savePatch({ quickCaptureShortcut: acc })
										}
									}}
									aria-label="Quick Capture shortcut"
									className="w-64 rounded-lg border border-input bg-background px-3 py-1.5 font-mono text-xs"
								/>
								<span
									className={`text-xs font-medium ${
										prefs.quickCaptureRegistered ? 'text-emerald-600' : 'text-amber-600'
									}`}
								>
									{prefs.quickCaptureRegistered ? 'Active' : (prefs.quickCaptureError ?? 'Not registered')}
								</span>
							</div>
						</div>

						<div className="space-y-3 rounded-xl border border-border bg-card p-4">
							<div className="flex items-center justify-between">
								<div>
									<p className="text-sm font-medium">Global Call Mute / Push-to-Talk</p>
									<p className="text-xs text-muted-foreground">
										Active only while a meeting or huddle is running.
									</p>
								</div>
								<Checkbox
									aria-label="Enable global mute shortcut"
									checked={prefs.globalMuteEnabled ?? true}
									onChange={(e) => void savePatch({ globalMuteEnabled: e.target.checked })}
								/>
							</div>
							<div className="flex flex-wrap items-center gap-2">
								<input
									type="text"
									readOnly
									value={
										recordingField === 'globalMute'
											? 'Press shortcut…'
											: (prefs.globalMuteShortcut ?? 'CommandOrControl+Shift+M')
									}
									onFocus={() => setRecordingField('globalMute')}
									onBlur={() => setRecordingField(null)}
									onKeyDown={(event) => {
										event.preventDefault()
										const acc = keyEventToAccelerator(event)
										if (acc) {
											setRecordingField(null)
											void savePatch({ globalMuteShortcut: acc })
										}
									}}
									aria-label="Global mute shortcut"
									className="w-64 rounded-lg border border-input bg-background px-3 py-1.5 font-mono text-xs"
								/>
								<Select
									ariaLabel="Global mute mode"
									value={prefs.globalMuteMode ?? 'toggle'}
									onValueChange={(nextValue) =>
										void savePatch({ globalMuteMode: nextValue as 'toggle' | 'push-to-talk' })
									}
									options={[
										{ value: 'toggle', label: 'Toggle Mute' },
										{ value: 'push-to-talk', label: 'Push-to-Talk' }
									]}
								/>
							</div>
							{prefs.globalMuteError ? (
								<p className="text-xs text-amber-600">{prefs.globalMuteError}</p>
							) : null}
						</div>

						<div className="rounded-xl border border-border bg-card p-4 text-xs text-muted-foreground">
							<p className="font-medium text-foreground">Built-in Shortcuts</p>
							<p className="mt-1">Switch Servers: Cmd/Ctrl + Shift + 1..9 · Switch Tabs: Cmd/Ctrl + 1..9</p>
							<p className="mt-0.5">New Tab: Cmd/Ctrl + T · Reopen Closed Tab: Cmd/Ctrl + Shift + T</p>
						</div>
					</section>
				) : null}

				{activeTab === 'window' ? (
					<section className="space-y-4">
						<header>
							<h2 className="text-base font-semibold">Window, Tray & Hibernation</h2>
							<p className="text-xs text-muted-foreground">
								Control background behavior, memory limits, and OS idle presence sync.
							</p>
						</header>

						<div className="space-y-3 rounded-xl border border-border bg-card p-4 text-sm">
							<label
								htmlFor="pref-close-to-tray"
								className="flex cursor-pointer items-center justify-between gap-3"
							>
								<span>Close window to system tray</span>
								<Checkbox
									id="pref-close-to-tray"
									checked={prefs.closeToTray}
									onChange={(e) => void savePatch({ closeToTray: e.target.checked })}
								/>
							</label>
							<label
								htmlFor="pref-launch-at-login"
								className="flex cursor-pointer items-center justify-between gap-3"
							>
								<span>Launch at login</span>
								<Checkbox
									id="pref-launch-at-login"
									checked={prefs.launchAtLogin}
									onChange={(e) => void savePatch({ launchAtLogin: e.target.checked })}
								/>
							</label>
							<label
								htmlFor="pref-show-server-rail"
								className="flex cursor-pointer items-center justify-between gap-3"
							>
								<span>Show multi-server rail</span>
								<Checkbox
									id="pref-show-server-rail"
									checked={prefs.showServerRail ?? true}
									onChange={(e) => void savePatch({ showServerRail: e.target.checked })}
								/>
							</label>
							<label
								htmlFor="pref-call-pip"
								className="flex cursor-pointer items-center justify-between gap-3"
							>
								<span>Floating call PiP mini-bar</span>
								<Checkbox
									id="pref-call-pip"
									checked={prefs.callPipEnabled ?? true}
									onChange={(e) => void savePatch({ callPipEnabled: e.target.checked })}
								/>
							</label>
							<label
								htmlFor="pref-exempt-pinned"
								className="flex cursor-pointer items-center justify-between gap-3"
							>
								<span>Exempt pinned tabs from hibernation</span>
								<Checkbox
									id="pref-exempt-pinned"
									checked={prefs.exemptPinnedFromHibernation ?? true}
									onChange={(e) => void savePatch({ exemptPinnedFromHibernation: e.target.checked })}
								/>
							</label>
							<label
								htmlFor="pref-idle-sync"
								className="flex cursor-pointer items-center justify-between gap-3"
							>
								<span>Sync OS idle status to availability (Away / Active)</span>
								<Checkbox
									id="pref-idle-sync"
									checked={prefs.idleSyncEnabled ?? true}
									onChange={(e) => void savePatch({ idleSyncEnabled: e.target.checked })}
								/>
							</label>
						</div>

						<div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-card p-4 text-xs">
							<label className="flex flex-col gap-1">
								<span className="text-muted-foreground">Tab hibernation (min)</span>
								<input
									type="number"
									min={5}
									max={240}
									value={prefs.tabHibernateMinutes ?? 30}
									onChange={(e) => void savePatch({ tabHibernateMinutes: Number(e.target.value) || 30 })}
									className="rounded-lg border border-input bg-background px-2 py-1.5 text-sm"
								/>
							</label>
							<label className="flex flex-col gap-1">
								<span className="text-muted-foreground">Server hibernation (min)</span>
								<input
									type="number"
									min={5}
									max={480}
									value={prefs.serverHibernateMinutes ?? 60}
									onChange={(e) => void savePatch({ serverHibernateMinutes: Number(e.target.value) || 60 })}
									className="rounded-lg border border-input bg-background px-2 py-1.5 text-sm"
								/>
							</label>
							<label className="flex flex-col gap-1">
								<span className="text-muted-foreground">Max warm views</span>
								<input
									type="number"
									min={2}
									max={20}
									value={prefs.maxWarmViews ?? 6}
									onChange={(e) => void savePatch({ maxWarmViews: Number(e.target.value) || 6 })}
									className="rounded-lg border border-input bg-background px-2 py-1.5 text-sm"
								/>
							</label>
							<label className="flex flex-col gap-1">
								<span className="text-muted-foreground">Idle threshold (seconds)</span>
								<input
									type="number"
									min={60}
									max={3600}
									value={prefs.idleThresholdSeconds ?? 300}
									onChange={(e) => void savePatch({ idleThresholdSeconds: Number(e.target.value) || 300 })}
									className="rounded-lg border border-input bg-background px-2 py-1.5 text-sm"
								/>
							</label>
						</div>
					</section>
				) : null}

				{activeTab === 'system' ? (
					<section className="space-y-4">
						<header>
							<h2 className="text-base font-semibold">System, Updates & Diagnostics</h2>
							<p className="text-xs text-muted-foreground">
								Manage spellcheck dictionaries, GPU acceleration, release channel, and redacted local logs.
							</p>
						</header>

						<div className="space-y-3 rounded-xl border border-border bg-card p-4 text-sm">
							<label
								htmlFor="pref-hardware-acceleration"
								className="flex cursor-pointer items-center justify-between gap-4"
							>
								<div>
									<p className="font-medium">Hardware Acceleration</p>
									<p className="text-xs text-muted-foreground">
										Disable if you encounter GPU flickering on Linux or Windows.
									</p>
								</div>
								<Checkbox
									id="pref-hardware-acceleration"
									checked={prefs.hardwareAcceleration ?? true}
									onChange={(e) => void savePatch({ hardwareAcceleration: e.target.checked })}
								/>
							</label>
							{restartNeeded ? (
								<p className="text-xs font-medium text-amber-600">
									Restart Huriro Desktop to apply hardware acceleration changes.
								</p>
							) : null}

							<div className="flex items-center justify-between border-t border-border pt-3">
								<div className="flex items-center gap-2">
									<span>Update channel</span>
									{policyState?.lockedKeys.includes('updateChannel') ? (
										<span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-400">
											Managed
										</span>
									) : null}
								</div>
								<Select
									ariaLabel="Update channel"
									disabled={policyState?.lockedKeys.includes('updateChannel')}
									value={prefs.updateChannel}
									onValueChange={(nextValue) =>
										void savePatch({ updateChannel: nextValue as DesktopUpdateChannel })
									}
									options={[
										{ value: 'stable', label: 'Stable' },
										{ value: 'beta', label: 'Beta' }
									]}
								/>
							</div>
							{policyState?.lockedKeys.includes('disableAutoUpdate') ? (
								<p className="text-xs text-muted-foreground">
									Automatic updates are disabled by your organization.
								</p>
							) : null}
							<label
								htmlFor="pref-include-crash-dumps"
								className="flex cursor-pointer items-center justify-between gap-4 border-t border-border pt-3"
							>
								<div>
									<p className="font-medium">Include local crash minidumps</p>
									<p className="text-xs text-muted-foreground">
										Crash dumps stay strictly on this device unless you export diagnostics.
									</p>
								</div>
								<Checkbox
									id="pref-include-crash-dumps"
									checked={prefs.includeCrashDumpsInDiagnostics ?? true}
									onChange={(e) => void savePatch({ includeCrashDumpsInDiagnostics: e.target.checked })}
								/>
							</label>
						</div>

						<div className="space-y-2 rounded-xl border border-border bg-card p-4">
							<p className="text-sm font-medium">Spellcheck Languages</p>
							<p className="text-xs text-muted-foreground">
								Leave unchecked to follow your workspace locale automatically.
							</p>
							<div className="flex max-h-36 flex-wrap gap-2 overflow-y-auto pt-1">
								{languages.map((lang) => {
									const selected = (prefs.spellcheckLanguages ?? []).includes(lang)
									return (
										<button
											key={lang}
											type="button"
											onClick={() => {
												const current = prefs.spellcheckLanguages ?? []
												const next = selected
													? current.filter((item) => item !== lang)
													: [...current, lang].slice(0, 10)
												void savePatch({ spellcheckLanguages: next })
											}}
											className={`rounded-md border px-2 py-1 text-xs transition-colors ${
												selected
													? 'border-primary bg-primary text-primary-foreground'
													: 'border-border bg-background text-muted-foreground hover:text-foreground'
											}`}
										>
											{lang}
										</button>
									)
								})}
							</div>
						</div>

						<div className="space-y-2 rounded-xl border border-border bg-card p-4">
							<div className="flex items-center justify-between gap-4">
								<div>
									<p className="text-sm font-medium">Redacted Diagnostics Export</p>
									<p className="text-xs text-muted-foreground">
										Creates a local .zip stripping cookies, auth tokens, query strings, passwords, and emails.
										Nothing is uploaded automatically.
									</p>
								</div>
								<button
									type="button"
									disabled={exporting}
									onClick={() => void handleExportDiagnostics()}
									className="shrink-0 rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
								>
									{exporting ? 'Exporting…' : 'Export .zip'}
								</button>
							</div>
							{diagResult?.exported ? (
								<p className="text-xs text-emerald-600">
									Exported {diagResult.entryCount} files ({formatBytes(diagResult.sizeBytes ?? 0)}) to{' '}
									{diagResult.filePath}
								</p>
							) : diagResult?.error ? (
								<p className="text-xs text-destructive">{diagResult.error}</p>
							) : null}
						</div>
					</section>
				) : null}

				{activeTab === 'security' ? (
					<section className="space-y-4">
						<header>
							<h2 className="text-base font-semibold">Security & Enterprise</h2>
							<p className="text-xs text-muted-foreground">
								Manage MDM policy locks, App Lock, corporate proxy routing, and custom TLS certificates.
							</p>
						</header>

						{statusMsg ? (
							<div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-400">
								{statusMsg}
							</div>
						) : null}

						{policyState && policyState.source !== 'none' ? (
							<div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
								<p className="font-medium text-amber-800 dark:text-amber-300">
									Managed by your organization ({policyState.source})
								</p>
								<p className="mt-0.5 text-muted-foreground">
									Locked settings: {policyState.lockedKeys.join(', ') || 'none'}
								</p>
							</div>
						) : null}

						<div className="space-y-3 rounded-xl border border-border bg-card p-4 text-sm">
							<div className="flex items-center justify-between">
								<div className="flex items-center gap-2">
									<p className="font-medium">Biometric / Passphrase App Lock</p>
									{appLockState?.enforcedByPolicy ? (
										<span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-400">
											Managed
										</span>
									) : null}
								</div>
								<Checkbox
									aria-label="Enable App Lock"
									disabled={appLockState?.enforcedByPolicy}
									checked={appLockState?.enabled ?? prefs.appLockEnabled ?? false}
									onChange={(e) => void savePatch({ appLockEnabled: e.target.checked })}
								/>
							</div>

							<div className="flex flex-wrap items-center gap-3 text-xs">
								<div className="flex items-center gap-2">
									<label htmlFor="app-lock-timeout" className="text-muted-foreground">
										Idle timeout
									</label>
									<Select
										id="app-lock-timeout"
										ariaLabel="App Lock timeout"
										value={String(prefs.appLockTimeoutMinutes ?? 5)}
										onValueChange={(nextValue) =>
											void savePatch({ appLockTimeoutMinutes: Number(nextValue) })
										}
										className="min-w-28"
										options={APP_LOCK_TIMEOUT_OPTIONS.map((minutes) => ({
											value: String(minutes),
											label: `${minutes} min`,
											disabled:
												policyState?.policy.enforceAppLockMinutes !== undefined &&
												minutes > policyState.policy.enforceAppLockMinutes
										}))}
									/>
								</div>

								<input
									type="text"
									readOnly
									value={
										recordingField === 'appLock'
											? 'Press shortcut…'
											: (prefs.appLockShortcut ?? 'CommandOrControl+Shift+L')
									}
									onFocus={() => setRecordingField('appLock')}
									onBlur={() => setRecordingField(null)}
									onKeyDown={(event) => {
										event.preventDefault()
										const acc = keyEventToAccelerator(event)
										if (acc) {
											setRecordingField(null)
											void savePatch({ appLockShortcut: acc })
										}
									}}
									aria-label="App Lock shortcut"
									className="w-52 rounded-lg border border-input bg-background px-2.5 py-1 font-mono text-xs"
								/>

								<button
									type="button"
									onClick={() => {
										setErrorMsg(null)
										void bridge.lockApp().then((next) => {
											if (next.error) setErrorMsg(next.error)
										})
									}}
									className="rounded-lg border border-border px-2.5 py-1 font-medium hover:bg-accent"
								>
									Lock Now
								</button>
							</div>

							<div className="flex flex-wrap items-center gap-2 border-t border-border pt-3 text-xs">
								<input
									type="password"
									value={newPassphrase}
									onChange={(e) => setNewPassphrase(e.target.value)}
									placeholder={
										appLockState?.hasPassphrase
											? 'Update local passphrase…'
											: 'Set local passphrase (min 4 chars)…'
									}
									className="w-60 rounded-lg border border-input bg-background px-2.5 py-1.5"
								/>
								<button
									type="button"
									disabled={newPassphrase.trim().length < 4}
									onClick={async () => {
										setErrorMsg(null)
										try {
											const next = await bridge.setAppLockPassphrase({ passphrase: newPassphrase })
											setAppLockState(next)
											setNewPassphrase('')
											setStatusMsg('Local App Lock passphrase saved.')
										} catch (err) {
											setErrorMsg(err instanceof Error ? err.message : 'Failed to save passphrase')
										}
									}}
									className="rounded-lg bg-primary px-2.5 py-1.5 font-medium text-primary-foreground disabled:opacity-50"
								>
									Save Passphrase
								</button>
								{appLockState?.hasPassphrase ? (
									<button
										type="button"
										onClick={async () => {
											const next = await bridge.setAppLockPassphrase({ passphrase: null })
											setAppLockState(next)
											setStatusMsg('Local App Lock passphrase cleared.')
										}}
										className="rounded-lg border border-border px-2.5 py-1.5 hover:bg-accent"
									>
										Clear
									</button>
								) : null}
							</div>
						</div>

						<div className="space-y-3 rounded-xl border border-border bg-card p-4 text-xs">
							<div className="flex items-center justify-between">
								<div className="flex items-center gap-2">
									<p className="text-sm font-medium">Corporate Proxy</p>
									{proxyState?.lockedByPolicy ? (
										<span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-400">
											Managed
										</span>
									) : null}
								</div>
								<Select
									ariaLabel="Proxy mode"
									disabled={proxyState?.lockedByPolicy}
									value={proxyMode}
									onValueChange={(nextValue) => setProxyMode(nextValue as DesktopProxyMode)}
									options={[
										{ value: 'system', label: 'System default' },
										{ value: 'direct', label: 'Direct (no proxy)' },
										{ value: 'fixed', label: 'Fixed servers' },
										{ value: 'pac', label: 'PAC script URL' }
									]}
								/>
							</div>

							{proxyMode === 'fixed' ? (
								<div className="grid gap-2 sm:grid-cols-2">
									<input
										type="text"
										disabled={proxyState?.lockedByPolicy}
										value={proxyRules}
										onChange={(e) => setProxyRules(e.target.value)}
										placeholder="http=proxy.corp:8080;https=proxy.corp:8080"
										className="rounded-lg border border-input bg-background px-2.5 py-1.5 disabled:opacity-60"
									/>
									<input
										type="text"
										disabled={proxyState?.lockedByPolicy}
										value={proxyBypass}
										onChange={(e) => setProxyBypass(e.target.value)}
										placeholder="Bypass: localhost,127.0.0.1"
										className="rounded-lg border border-input bg-background px-2.5 py-1.5 disabled:opacity-60"
									/>
								</div>
							) : null}

							{proxyMode === 'pac' ? (
								<input
									type="url"
									disabled={proxyState?.lockedByPolicy}
									value={proxyPacUrl}
									onChange={(e) => setProxyPacUrl(e.target.value)}
									placeholder="https://proxy.corp/wpad.dat"
									className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5 disabled:opacity-60"
								/>
							) : null}

							{!proxyState?.lockedByPolicy ? (
								<button
									type="button"
									onClick={async () => {
										setErrorMsg(null)
										setStatusMsg(null)
										try {
											const next = await bridge.setProxyConfig({
												mode: proxyMode,
												...(proxyMode === 'fixed' && proxyRules.trim()
													? { proxyRules: proxyRules.trim() }
													: {}),
												...(proxyMode === 'fixed' && proxyBypass.trim()
													? { proxyBypassRules: proxyBypass.trim() }
													: {}),
												...(proxyMode === 'pac' && proxyPacUrl.trim()
													? { proxyPacUrl: proxyPacUrl.trim() }
													: {})
											})
											setProxyState(next)
											setStatusMsg('Proxy configuration applied.')
										} catch (err) {
											setErrorMsg(err instanceof Error ? err.message : 'Failed to save proxy settings')
										}
									}}
									className="rounded-lg bg-primary px-3 py-1.5 font-medium text-primary-foreground"
								>
									Apply Proxy
								</button>
							) : null}

							<div className="space-y-2 border-t border-border pt-3">
								<p className="font-medium text-foreground">Proxy Credentials (encrypted locally)</p>
								<div className="grid gap-2 sm:grid-cols-3">
									<input
										type="text"
										value={proxyAuthHost}
										onChange={(e) => setProxyAuthHost(e.target.value)}
										placeholder="proxy.corp:8080"
										className="rounded-lg border border-input bg-background px-2.5 py-1.5"
									/>
									<input
										type="text"
										value={proxyAuthUser}
										onChange={(e) => setProxyAuthUser(e.target.value)}
										placeholder="Username"
										className="rounded-lg border border-input bg-background px-2.5 py-1.5"
									/>
									<input
										type="password"
										value={proxyAuthPass}
										onChange={(e) => setProxyAuthPass(e.target.value)}
										placeholder="Password"
										className="rounded-lg border border-input bg-background px-2.5 py-1.5"
									/>
								</div>
								<div className="flex flex-wrap items-center gap-2">
									<button
										type="button"
										disabled={!proxyAuthHost.trim() || !proxyAuthUser.trim() || !proxyAuthPass}
										onClick={async () => {
											const next = await bridge.setProxyCredentials({
												host: proxyAuthHost.trim(),
												username: proxyAuthUser.trim(),
												password: proxyAuthPass
											})
											setProxyState(next)
											setProxyAuthPass('')
											setStatusMsg(`Saved encrypted proxy credentials for ${proxyAuthHost.trim()}.`)
										}}
										className="rounded-lg border border-border px-2.5 py-1 font-medium hover:bg-accent disabled:opacity-50"
									>
										Save Credentials
									</button>
									{proxyState && proxyState.storedCredentialHosts.length > 0 ? (
										<button
											type="button"
											onClick={async () => {
												const next = await bridge.clearProxyCredentials()
												setProxyState(next)
												setStatusMsg('Cleared stored proxy credentials.')
											}}
											className="rounded-lg border border-border px-2.5 py-1 hover:bg-accent"
										>
											Clear All ({proxyState.storedCredentialHosts.length})
										</button>
									) : null}
								</div>
							</div>
						</div>

						<div className="space-y-3 rounded-xl border border-border bg-card p-4 text-xs">
							<div className="flex items-center justify-between">
								<div>
									<p className="text-sm font-medium">Custom CA & Client Certificates</p>
									<p className="text-muted-foreground">
										Custom CA pinning is strictly additive to your OS trust store.
									</p>
								</div>
								<button
									type="button"
									onClick={async () => {
										await bridge.clearRememberedClientCerts()
										setStatusMsg('Cleared remembered client certificates.')
									}}
									className="rounded-lg border border-border px-2.5 py-1 font-medium hover:bg-accent"
								>
									Clear Remembered mTLS
								</button>
							</div>
							<div className="space-y-2">
								{storage.map((entry) => (
									<div
										key={entry.serverId}
										className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2"
									>
										<div className="min-w-0">
											<p className="truncate font-medium text-foreground">{entry.label}</p>
											<p className="truncate text-muted-foreground">{entry.origin}</p>
										</div>
										<div className="flex items-center gap-2">
											<button
												type="button"
												onClick={async () => {
													const caPath = await bridge.pickCustomCaFile()
													if (!caPath) return
													setErrorMsg(null)
													const res = await bridge.setServerCustomCa({ serverId: entry.serverId, caPath })
													if (!res.ok) {
														setErrorMsg(res.error ?? 'Failed to pin custom CA')
													} else {
														setStatusMsg(`Pinned CA (${res.fingerprint?.slice(0, 12)}…) for ${entry.label}.`)
													}
												}}
												className="rounded-lg border border-border px-2.5 py-1 font-medium hover:bg-accent"
											>
												Pin CA…
											</button>
											<button
												type="button"
												onClick={async () => {
													await bridge.setServerCustomCa({ serverId: entry.serverId, caPath: null })
													setStatusMsg(`Cleared custom CA for ${entry.label}.`)
												}}
												className="rounded-lg border border-border px-2.5 py-1 text-muted-foreground hover:bg-accent hover:text-foreground"
											>
												Clear CA
											</button>
										</div>
									</div>
								))}
							</div>
						</div>
					</section>
				) : null}

				{activeTab === 'storage' ? (
					<section className="space-y-4">
						<header className="flex items-center justify-between">
							<div>
								<h2 className="text-base font-semibold">Storage & Partitions</h2>
								<p className="text-xs text-muted-foreground">
									Inspect isolated server disk usage and clear caches or sessions safely.
								</p>
							</div>
							<button
								type="button"
								onClick={() => void refreshStorage()}
								className="rounded-lg border border-border px-2.5 py-1 text-xs font-medium hover:bg-accent"
							>
								Refresh
							</button>
						</header>

						{queue && queue.totalPending > 0 ? (
							<div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
								<p className="font-medium">
									{queue.totalPending} offline Quick Capture draft(s) pending sync
								</p>
							</div>
						) : null}

						<div className="space-y-2.5">
							{storage.map((entry) => (
								<div
									key={entry.serverId}
									className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4"
								>
									<div>
										<p className="text-sm font-medium">{entry.label}</p>
										<p className="text-xs text-muted-foreground">{entry.origin}</p>
										<p className="mt-1 text-xs text-muted-foreground">
											Cache: {formatBytes(entry.cacheBytes)} · Storage: {formatBytes(entry.storageBytes)} ·
											Total: {formatBytes(entry.totalBytes)}
										</p>
									</div>
									<div className="flex items-center gap-2">
										<button
											type="button"
											onClick={async () => {
												await bridge.clearPartitionCache(entry.serverId)
												await refreshStorage()
											}}
											className="rounded-lg border border-border px-2.5 py-1 text-xs font-medium hover:bg-accent"
										>
											Clear Cache
										</button>
										{confirmResetId === entry.serverId ? (
											<button
												type="button"
												onClick={async () => {
													await bridge.resetPartitionStorage(entry.serverId)
													setConfirmResetId(null)
													await refreshStorage()
												}}
												className="rounded-lg bg-destructive px-2.5 py-1 text-xs font-medium text-destructive-foreground"
											>
												Confirm Reset
											</button>
										) : (
											<button
												type="button"
												onClick={() => setConfirmResetId(entry.serverId)}
												className="rounded-lg border border-destructive/40 px-2.5 py-1 text-xs font-medium text-destructive hover:bg-destructive/10"
											>
												Reset Partition
											</button>
										)}
									</div>
								</div>
							))}
						</div>
					</section>
				) : null}
			</main>
		</div>
	)
}

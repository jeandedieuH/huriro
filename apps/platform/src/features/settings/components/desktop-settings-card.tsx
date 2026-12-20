/**
 * Desktop-only settings card (Launch at Login, Close to Tray, remappable
 * Global Quick Capture shortcut, Switch Server). Rendered only when running
 * inside Huriro Desktop (`isDesktopApp()`).
 */
import type {
	DesktopGlobalMuteMode,
	DesktopMediaAccessStatus,
	DesktopMediaPermissionKind,
	DesktopMediaPermissionsState,
	DesktopPreferences,
	DesktopPreferencesPatch
} from '@huriro/contracts/desktop'
import {
	DEFAULT_GLOBAL_MUTE_SHORTCUT,
	DEFAULT_IDLE_THRESHOLD_SECONDS,
	DEFAULT_QUICK_CAPTURE_SHORTCUT
} from '@huriro/contracts/desktop'
import { Monitor } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { getDesktopBridge } from '@/lib/desktop-bridge'
import { SettingsCard, SettingsCardBody, SettingsCardHeader, SettingsRow } from './settings-primitives'

const MEDIA_PERMISSION_LABELS: ReadonlyArray<{
	readonly kind: DesktopMediaPermissionKind
	readonly label: string
}> = [
	{ kind: 'camera', label: 'Camera' },
	{ kind: 'microphone', label: 'Microphone' },
	{ kind: 'screen', label: 'Screen recording' }
]

function mediaStatusTone(status: DesktopMediaAccessStatus): 'success' | 'warning' | 'secondary' {
	if (status === 'granted') return 'success'
	if (status === 'denied' || status === 'restricted') return 'warning'
	return 'secondary'
}

export function DesktopSettingsCard() {
	const bridge = getDesktopBridge()
	const [prefs, setPrefs] = useState<DesktopPreferences | null>(null)
	const [mediaPermissions, setMediaPermissions] = useState<DesktopMediaPermissionsState | null>(null)
	const [passkeyAvailable, setPasskeyAvailable] = useState<boolean | null>(null)
	const [shortcutDraft, setShortcutDraft] = useState(DEFAULT_QUICK_CAPTURE_SHORTCUT)
	const [muteShortcutDraft, setMuteShortcutDraft] = useState(DEFAULT_GLOBAL_MUTE_SHORTCUT)
	const [saving, setSaving] = useState(false)
	const [shortcutError, setShortcutError] = useState<string | null>(null)
	const [muteShortcutError, setMuteShortcutError] = useState<string | null>(null)

	useEffect(() => {
		if (!bridge) return
		let active = true
		void bridge
			.getPreferences()
			.then((loaded) => {
				if (!active) return
				setPrefs(loaded)
				setShortcutDraft(loaded.quickCaptureShortcut)
				setMuteShortcutDraft(loaded.globalMuteShortcut ?? DEFAULT_GLOBAL_MUTE_SHORTCUT)
			})
			.catch(() => {})
		void bridge
			.getMediaPermissions()
			.then((perms) => {
				if (active) setMediaPermissions(perms)
			})
			.catch(() => {})
		if (
			typeof PublicKeyCredential !== 'undefined' &&
			typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function'
		) {
			void PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
				.then((available) => {
					if (active) setPasskeyAvailable(available)
				})
				.catch(() => {
					if (active) setPasskeyAvailable(false)
				})
		} else {
			setPasskeyAvailable(false)
		}
		return () => {
			active = false
		}
	}, [bridge])

	if (!bridge || !prefs) return null

	async function update(patch: DesktopPreferencesPatch) {
		if (!bridge || saving) return
		setSaving(true)
		setShortcutError(null)
		setMuteShortcutError(null)
		try {
			const next = await bridge.updatePreferences(patch)
			setPrefs(next)
			setShortcutDraft(next.quickCaptureShortcut)
			setMuteShortcutDraft(next.globalMuteShortcut ?? DEFAULT_GLOBAL_MUTE_SHORTCUT)
		} catch (err) {
			const message = err instanceof Error ? err.message : 'Invalid shortcut accelerator'
			if (patch.globalMuteShortcut !== undefined) {
				setMuteShortcutError(message)
			} else {
				setShortcutError(message)
			}
		} finally {
			setSaving(false)
		}
	}

	return (
		<SettingsCard labelledBy="appearance-desktop-heading">
			<SettingsCardHeader
				headingId="appearance-desktop-heading"
				icon={<Monitor className="size-4" />}
				title="Desktop App"
				description="Control startup, tray behavior, global Quick Capture, and server connections."
			/>
			<SettingsCardBody className="divide-y divide-border/70">
				<SettingsRow label="Launch at login" htmlFor="desktop-launch-at-login">
					<Checkbox
						id="desktop-launch-at-login"
						checked={prefs.launchAtLogin}
						disabled={saving}
						onCheckedChange={(checked) => void update({ launchAtLogin: checked === true })}
					/>
				</SettingsRow>

				<SettingsRow
					label="Close window to tray"
					description="Keep Huriro running in the system tray for notifications and active calls."
					htmlFor="desktop-close-to-tray"
				>
					<Checkbox
						id="desktop-close-to-tray"
						checked={prefs.closeToTray}
						disabled={saving}
						onCheckedChange={(checked) => void update({ closeToTray: checked === true })}
					/>
				</SettingsRow>

				<SettingsRow label="Enable global Quick Capture" htmlFor="desktop-quick-capture-enabled">
					<Checkbox
						id="desktop-quick-capture-enabled"
						checked={prefs.quickCaptureEnabled}
						disabled={saving}
						onCheckedChange={(checked) => void update({ quickCaptureEnabled: checked === true })}
					/>
				</SettingsRow>

				<div className="space-y-2 py-3">
					<div className="flex flex-wrap items-center gap-2">
						<label htmlFor="desktop-quick-capture-shortcut" className="text-sm font-medium text-foreground">
							Quick Capture shortcut
						</label>
						<Input
							id="desktop-quick-capture-shortcut"
							value={shortcutDraft}
							onChange={(event) => setShortcutDraft(event.target.value)}
							disabled={saving || !prefs.quickCaptureEnabled}
							className="max-w-xs font-mono text-xs"
							placeholder={DEFAULT_QUICK_CAPTURE_SHORTCUT}
						/>
						<Button
							type="button"
							size="sm"
							tone="outline"
							disabled={saving || !prefs.quickCaptureEnabled}
							onClick={() => void update({ quickCaptureShortcut: shortcutDraft.trim() })}
						>
							Save
						</Button>
						<Button
							type="button"
							size="sm"
							tone="ghost"
							disabled={saving || !prefs.quickCaptureEnabled}
							onClick={() => {
								setShortcutDraft(DEFAULT_QUICK_CAPTURE_SHORTCUT)
								void update({ quickCaptureShortcut: DEFAULT_QUICK_CAPTURE_SHORTCUT })
							}}
						>
							Reset
						</Button>
					</div>
					{shortcutError ? <p className="text-xs text-destructive">{shortcutError}</p> : null}
					{!shortcutError && prefs.quickCaptureEnabled && !prefs.quickCaptureRegistered ? (
						<p className="text-xs text-amber-600 dark:text-amber-400">
							{prefs.quickCaptureError ?? 'Global shortcut could not be registered in your OS environment.'}
						</p>
					) : null}
				</div>

				<SettingsRow
					label="Floating call mini-bar (PiP)"
					description="Show an always-on-top mini-call bar when you switch tabs or leave Huriro during an active call."
					htmlFor="desktop-call-pip-enabled"
				>
					<Checkbox
						id="desktop-call-pip-enabled"
						checked={prefs.callPipEnabled ?? true}
						disabled={saving}
						onCheckedChange={(checked) => void update({ callPipEnabled: checked === true })}
					/>
				</SettingsRow>

				<SettingsRow
					label="Call-scoped global mute shortcut"
					description="Registered only while you are in an active meeting or huddle."
					htmlFor="desktop-global-mute-enabled"
				>
					<Checkbox
						id="desktop-global-mute-enabled"
						checked={prefs.globalMuteEnabled ?? true}
						disabled={saving}
						onCheckedChange={(checked) => void update({ globalMuteEnabled: checked === true })}
					/>
				</SettingsRow>

				<div className="space-y-2 py-3">
					<div className="flex flex-wrap items-center gap-2">
						<label htmlFor="desktop-global-mute-shortcut" className="text-sm font-medium text-foreground">
							Global mute shortcut
						</label>
						<Input
							id="desktop-global-mute-shortcut"
							value={muteShortcutDraft}
							onChange={(event) => setMuteShortcutDraft(event.target.value)}
							disabled={saving || !(prefs.globalMuteEnabled ?? true)}
							className="max-w-xs font-mono text-xs"
							placeholder={DEFAULT_GLOBAL_MUTE_SHORTCUT}
						/>
						<select
							aria-label="Global mute mode"
							value={prefs.globalMuteMode ?? 'toggle'}
							disabled={saving || !(prefs.globalMuteEnabled ?? true)}
							onChange={(event) =>
								void update({ globalMuteMode: event.target.value as DesktopGlobalMuteMode })
							}
							className="h-9 rounded-md border border-input bg-background px-2 text-xs text-foreground"
						>
							<option value="toggle">Toggle Mute</option>
							<option value="push-to-talk">Push-to-Talk</option>
						</select>
						<Button
							type="button"
							size="sm"
							tone="outline"
							disabled={saving || !(prefs.globalMuteEnabled ?? true)}
							onClick={() => void update({ globalMuteShortcut: muteShortcutDraft.trim() })}
						>
							Save
						</Button>
						<Button
							type="button"
							size="sm"
							tone="ghost"
							disabled={saving || !(prefs.globalMuteEnabled ?? true)}
							onClick={() => {
								setMuteShortcutDraft(DEFAULT_GLOBAL_MUTE_SHORTCUT)
								void update({ globalMuteShortcut: DEFAULT_GLOBAL_MUTE_SHORTCUT })
							}}
						>
							Reset
						</Button>
					</div>
					{muteShortcutError ? <p className="text-xs text-destructive">{muteShortcutError}</p> : null}
					{!muteShortcutError && (prefs.globalMuteEnabled ?? true) && prefs.globalMuteError ? (
						<p className="text-xs text-amber-600 dark:text-amber-400">{prefs.globalMuteError}</p>
					) : null}
				</div>

				<SettingsRow
					label="OS idle availability sync"
					description="Automatically mark you Away when your computer is idle or locked."
					htmlFor="desktop-idle-sync-enabled"
				>
					<div className="flex items-center gap-2">
						<select
							aria-label="Idle timeout"
							value={String(prefs.idleThresholdSeconds ?? DEFAULT_IDLE_THRESHOLD_SECONDS)}
							disabled={saving || !(prefs.idleSyncEnabled ?? true)}
							onChange={(event) => void update({ idleThresholdSeconds: Number(event.target.value) })}
							className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground"
						>
							<option value="60">1 min</option>
							<option value="300">5 min</option>
							<option value="600">10 min</option>
							<option value="900">15 min</option>
						</select>
						<Checkbox
							id="desktop-idle-sync-enabled"
							checked={prefs.idleSyncEnabled ?? true}
							disabled={saving}
							onCheckedChange={(checked) => void update({ idleSyncEnabled: checked === true })}
						/>
					</div>
				</SettingsRow>

				<SettingsRow label="Server connections">
					<Button type="button" size="sm" tone="outline" onClick={() => void bridge.openServerSwitcher()}>
						Switch Server
					</Button>
				</SettingsRow>

				{mediaPermissions ? (
					<div className="space-y-2 py-3">
						<div className="text-sm font-medium text-foreground">Media permissions</div>
						<div className="space-y-2">
							{MEDIA_PERMISSION_LABELS.map(({ kind, label }) => {
								const status = mediaPermissions[kind]
								const showOpenSettings =
									bridge.platform === 'darwin' && (status === 'denied' || status === 'restricted')
								return (
									<div key={kind} className="flex items-center justify-between gap-2 text-xs">
										<span className="text-muted-foreground">{label}</span>
										<div className="flex items-center gap-2">
											<Badge tone={mediaStatusTone(status)}>{status}</Badge>
											{showOpenSettings ? (
												<Button
													type="button"
													size="sm"
													tone="outline"
													onClick={() => void bridge.openMediaSettings(kind)}
												>
													Open Settings
												</Button>
											) : null}
										</div>
									</div>
								)
							})}
						</div>
					</div>
				) : null}

				{passkeyAvailable !== null ? (
					<SettingsRow
						label="Passkeys (platform authenticator)"
						description="Touch ID, Windows Hello, or system passkey support inside this desktop shell."
					>
						<Badge tone={passkeyAvailable ? 'success' : 'secondary'}>
							{passkeyAvailable ? 'Available' : 'Unavailable'}
						</Badge>
					</SettingsRow>
				) : null}
			</SettingsCardBody>
		</SettingsCard>
	)
}

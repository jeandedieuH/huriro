/**
 * Desktop-only settings card (Launch at Login, Close to Tray, remappable
 * Global Quick Capture shortcut, Switch Server). Rendered only when running
 * inside Huriro Desktop (`isDesktopApp()`).
 */
import type {
	DesktopMediaAccessStatus,
	DesktopMediaPermissionKind,
	DesktopMediaPermissionsState,
	DesktopPreferences,
	DesktopPreferencesPatch
} from '@huriro/contracts/desktop'
import { DEFAULT_QUICK_CAPTURE_SHORTCUT } from '@huriro/contracts/desktop'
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
	const [saving, setSaving] = useState(false)
	const [shortcutError, setShortcutError] = useState<string | null>(null)

	useEffect(() => {
		if (!bridge) return
		let active = true
		void bridge
			.getPreferences()
			.then((loaded) => {
				if (!active) return
				setPrefs(loaded)
				setShortcutDraft(loaded.quickCaptureShortcut)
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
		try {
			const next = await bridge.updatePreferences(patch)
			setPrefs(next)
			setShortcutDraft(next.quickCaptureShortcut)
		} catch (err) {
			setShortcutError(err instanceof Error ? err.message : 'Invalid shortcut accelerator')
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

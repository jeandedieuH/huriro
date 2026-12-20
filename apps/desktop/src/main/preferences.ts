/**
 * Desktop user preferences store (`userData/preferences.json`).
 *
 * Kept Electron-free (node `fs` only) so it can be unit-tested against a temp
 * directory. Uses atomic temp-file + rename writes matching `servers.ts`.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import {
	DEFAULT_APP_LOCK_SHORTCUT,
	DEFAULT_GLOBAL_MUTE_SHORTCUT,
	DEFAULT_IDLE_THRESHOLD_SECONDS,
	DEFAULT_QUICK_CAPTURE_SHORTCUT,
	type DesktopGlobalMuteMode,
	DesktopGlobalMuteModeSchema,
	type DesktopPreferencesPatch,
	type DesktopUpdateChannel,
	DesktopUpdateChannelSchema
} from '@huriro/contracts/desktop'
import { Type } from 'typebox'
import { Value } from 'typebox/value'

export interface StoredDesktopPreferences {
	readonly launchAtLogin: boolean
	readonly closeToTray: boolean
	readonly quickCaptureEnabled: boolean
	readonly quickCaptureShortcut: string
	readonly updateChannel: DesktopUpdateChannel
	readonly showServerRail: boolean
	readonly tabHibernateMinutes: number
	readonly serverHibernateMinutes: number
	readonly maxWarmViews: number
	readonly exemptPinnedFromHibernation: boolean
	readonly callPipEnabled: boolean
	readonly globalMuteEnabled: boolean
	readonly globalMuteShortcut: string
	readonly globalMuteMode: DesktopGlobalMuteMode
	readonly globalMuteAudioCue: boolean
	readonly idleSyncEnabled: boolean
	readonly idleThresholdSeconds: number
	readonly spellcheckLanguages: readonly string[]
	readonly hardwareAcceleration: boolean
	readonly showTabBar: boolean
	readonly appLockEnabled: boolean
	readonly appLockTimeoutMinutes: number
	readonly appLockShortcut: string
	readonly includeCrashDumpsInDiagnostics: boolean
}

const DEFAULT_PREFERENCES: StoredDesktopPreferences = {
	launchAtLogin: false,
	closeToTray: true,
	quickCaptureEnabled: true,
	quickCaptureShortcut: DEFAULT_QUICK_CAPTURE_SHORTCUT,
	updateChannel: 'stable',
	showServerRail: true,
	tabHibernateMinutes: 30,
	serverHibernateMinutes: 60,
	maxWarmViews: 6,
	exemptPinnedFromHibernation: true,
	callPipEnabled: true,
	globalMuteEnabled: true,
	globalMuteShortcut: DEFAULT_GLOBAL_MUTE_SHORTCUT,
	globalMuteMode: 'toggle',
	globalMuteAudioCue: false,
	idleSyncEnabled: true,
	idleThresholdSeconds: DEFAULT_IDLE_THRESHOLD_SECONDS,
	spellcheckLanguages: [],
	hardwareAcceleration: true,
	showTabBar: true,
	appLockEnabled: false,
	appLockTimeoutMinutes: 5,
	appLockShortcut: DEFAULT_APP_LOCK_SHORTCUT,
	includeCrashDumpsInDiagnostics: true
}

function clampInt(value: number, min: number, max: number, fallback: number): number {
	if (!Number.isFinite(value)) return fallback
	return Math.min(max, Math.max(min, Math.round(value)))
}

const PreferencesFileSchema = Type.Object({
	version: Type.Literal(1),
	launchAtLogin: Type.Boolean(),
	closeToTray: Type.Boolean(),
	quickCaptureEnabled: Type.Boolean(),
	quickCaptureShortcut: Type.String({ minLength: 1, maxLength: 64 }),
	// Optional on disk so existing v1 files migrate cleanly without resetting settings.
	updateChannel: Type.Optional(DesktopUpdateChannelSchema),
	showServerRail: Type.Optional(Type.Boolean()),
	tabHibernateMinutes: Type.Optional(Type.Number()),
	serverHibernateMinutes: Type.Optional(Type.Number()),
	maxWarmViews: Type.Optional(Type.Number()),
	exemptPinnedFromHibernation: Type.Optional(Type.Boolean()),
	callPipEnabled: Type.Optional(Type.Boolean()),
	globalMuteEnabled: Type.Optional(Type.Boolean()),
	globalMuteShortcut: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
	globalMuteMode: Type.Optional(DesktopGlobalMuteModeSchema),
	globalMuteAudioCue: Type.Optional(Type.Boolean()),
	idleSyncEnabled: Type.Optional(Type.Boolean()),
	idleThresholdSeconds: Type.Optional(Type.Number()),
	spellcheckLanguages: Type.Optional(
		Type.Array(Type.String({ minLength: 2, maxLength: 35 }), { maxItems: 10 })
	),
	hardwareAcceleration: Type.Optional(Type.Boolean()),
	showTabBar: Type.Optional(Type.Boolean()),
	appLockEnabled: Type.Optional(Type.Boolean()),
	appLockTimeoutMinutes: Type.Optional(Type.Number()),
	appLockShortcut: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
	includeCrashDumpsInDiagnostics: Type.Optional(Type.Boolean())
})

const MODIFIER_TOKENS = new Set([
	'commandorcontrol',
	'cmdorctrl',
	'command',
	'cmd',
	'control',
	'ctrl',
	'alt',
	'option',
	'altgr',
	'shift',
	'super',
	'meta'
])

const NAMED_KEY_RE =
	/^(?:space|tab|enter|return|escape|esc|backspace|delete|insert|home|end|pageup|pagedown|up|down|left|right|plus|f(?:[1-9]|1[0-9]|2[0-4])|[a-z0-9\-=[\]\\;',./`])$/i

/**
 * Validate an Electron global shortcut accelerator string.
 * Requires at least one modifier key so a single key can never hijack the OS.
 */
export function isValidDesktopAccelerator(value: string): boolean {
	const trimmed = value.trim()
	if (!trimmed || trimmed.length > 64) return false
	const parts = trimmed.split('+').map((p) => p.trim())
	if (parts.length < 2 || parts.some((p) => p.length === 0)) return false

	let modifierCount = 0
	let keyCount = 0
	for (const part of parts) {
		if (MODIFIER_TOKENS.has(part.toLowerCase())) {
			modifierCount += 1
		} else if (NAMED_KEY_RE.test(part)) {
			keyCount += 1
		} else {
			return false
		}
	}
	return modifierCount >= 1 && keyCount === 1
}

export interface PreferencesStore {
	get(): StoredDesktopPreferences
	update(patch: DesktopPreferencesPatch): StoredDesktopPreferences
}

export function createPreferencesStore(filePath: string): PreferencesStore {
	let current: StoredDesktopPreferences = load()

	function load(): StoredDesktopPreferences {
		try {
			const raw = readFileSync(filePath, 'utf8')
			const parsed: unknown = JSON.parse(raw)
			if (!Value.Check(PreferencesFileSchema, parsed)) return { ...DEFAULT_PREFERENCES }
			const shortcut = isValidDesktopAccelerator(parsed.quickCaptureShortcut)
				? parsed.quickCaptureShortcut.trim()
				: DEFAULT_QUICK_CAPTURE_SHORTCUT
			const muteShortcut =
				parsed.globalMuteShortcut && isValidDesktopAccelerator(parsed.globalMuteShortcut)
					? parsed.globalMuteShortcut.trim()
					: DEFAULT_GLOBAL_MUTE_SHORTCUT
			const lockShortcut =
				parsed.appLockShortcut && isValidDesktopAccelerator(parsed.appLockShortcut)
					? parsed.appLockShortcut.trim()
					: DEFAULT_APP_LOCK_SHORTCUT
			return {
				launchAtLogin: parsed.launchAtLogin,
				closeToTray: parsed.closeToTray,
				quickCaptureEnabled: parsed.quickCaptureEnabled,
				quickCaptureShortcut: shortcut,
				updateChannel: parsed.updateChannel ?? 'stable',
				showServerRail: parsed.showServerRail ?? DEFAULT_PREFERENCES.showServerRail,
				tabHibernateMinutes: clampInt(
					parsed.tabHibernateMinutes ?? DEFAULT_PREFERENCES.tabHibernateMinutes,
					5,
					240,
					DEFAULT_PREFERENCES.tabHibernateMinutes
				),
				serverHibernateMinutes: clampInt(
					parsed.serverHibernateMinutes ?? DEFAULT_PREFERENCES.serverHibernateMinutes,
					5,
					480,
					DEFAULT_PREFERENCES.serverHibernateMinutes
				),
				maxWarmViews: clampInt(
					parsed.maxWarmViews ?? DEFAULT_PREFERENCES.maxWarmViews,
					2,
					20,
					DEFAULT_PREFERENCES.maxWarmViews
				),
				exemptPinnedFromHibernation:
					parsed.exemptPinnedFromHibernation ?? DEFAULT_PREFERENCES.exemptPinnedFromHibernation,
				callPipEnabled: parsed.callPipEnabled ?? DEFAULT_PREFERENCES.callPipEnabled,
				globalMuteEnabled: parsed.globalMuteEnabled ?? DEFAULT_PREFERENCES.globalMuteEnabled,
				globalMuteShortcut: muteShortcut,
				globalMuteMode: parsed.globalMuteMode ?? DEFAULT_PREFERENCES.globalMuteMode,
				globalMuteAudioCue: parsed.globalMuteAudioCue ?? DEFAULT_PREFERENCES.globalMuteAudioCue,
				idleSyncEnabled: parsed.idleSyncEnabled ?? DEFAULT_PREFERENCES.idleSyncEnabled,
				idleThresholdSeconds: clampInt(
					parsed.idleThresholdSeconds ?? DEFAULT_PREFERENCES.idleThresholdSeconds,
					60,
					3600,
					DEFAULT_PREFERENCES.idleThresholdSeconds
				),
				spellcheckLanguages: Array.isArray(parsed.spellcheckLanguages)
					? [...new Set(parsed.spellcheckLanguages.slice(0, 10))]
					: [],
				hardwareAcceleration: parsed.hardwareAcceleration ?? DEFAULT_PREFERENCES.hardwareAcceleration,
				showTabBar: parsed.showTabBar ?? DEFAULT_PREFERENCES.showTabBar,
				appLockEnabled: parsed.appLockEnabled ?? DEFAULT_PREFERENCES.appLockEnabled,
				appLockTimeoutMinutes: clampInt(
					parsed.appLockTimeoutMinutes ?? DEFAULT_PREFERENCES.appLockTimeoutMinutes,
					1,
					60,
					DEFAULT_PREFERENCES.appLockTimeoutMinutes
				),
				appLockShortcut: lockShortcut,
				includeCrashDumpsInDiagnostics:
					parsed.includeCrashDumpsInDiagnostics ?? DEFAULT_PREFERENCES.includeCrashDumpsInDiagnostics
			}
		} catch {
			return { ...DEFAULT_PREFERENCES }
		}
	}

	function persist(next: StoredDesktopPreferences): void {
		mkdirSync(dirname(filePath), { recursive: true })
		const tmp = `${filePath}.tmp`
		writeFileSync(tmp, JSON.stringify({ version: 1, ...next }, null, 2), 'utf8')
		renameSync(tmp, filePath)
	}

	return {
		get: () => ({ ...current }),
		update(patch) {
			let nextShortcut = current.quickCaptureShortcut
			if (patch.quickCaptureShortcut !== undefined) {
				const trimmed = patch.quickCaptureShortcut.trim()
				if (!isValidDesktopAccelerator(trimmed)) {
					throw new Error('Invalid global shortcut accelerator')
				}
				nextShortcut = trimmed
			}
			let nextMuteShortcut = current.globalMuteShortcut
			if (patch.globalMuteShortcut !== undefined) {
				const trimmed = patch.globalMuteShortcut.trim()
				if (!isValidDesktopAccelerator(trimmed)) {
					throw new Error('Invalid global mute shortcut accelerator')
				}
				nextMuteShortcut = trimmed
			}
			let nextLockShortcut = current.appLockShortcut
			if (patch.appLockShortcut !== undefined) {
				const trimmed = patch.appLockShortcut.trim()
				if (!isValidDesktopAccelerator(trimmed)) {
					throw new Error('Invalid app lock shortcut accelerator')
				}
				nextLockShortcut = trimmed
			}
			const next: StoredDesktopPreferences = {
				launchAtLogin: patch.launchAtLogin ?? current.launchAtLogin,
				closeToTray: patch.closeToTray ?? current.closeToTray,
				quickCaptureEnabled: patch.quickCaptureEnabled ?? current.quickCaptureEnabled,
				quickCaptureShortcut: nextShortcut,
				updateChannel: patch.updateChannel ?? current.updateChannel,
				showServerRail: patch.showServerRail ?? current.showServerRail,
				tabHibernateMinutes: clampInt(
					patch.tabHibernateMinutes ?? current.tabHibernateMinutes,
					5,
					240,
					current.tabHibernateMinutes
				),
				serverHibernateMinutes: clampInt(
					patch.serverHibernateMinutes ?? current.serverHibernateMinutes,
					5,
					480,
					current.serverHibernateMinutes
				),
				maxWarmViews: clampInt(patch.maxWarmViews ?? current.maxWarmViews, 2, 20, current.maxWarmViews),
				exemptPinnedFromHibernation: patch.exemptPinnedFromHibernation ?? current.exemptPinnedFromHibernation,
				callPipEnabled: patch.callPipEnabled ?? current.callPipEnabled,
				globalMuteEnabled: patch.globalMuteEnabled ?? current.globalMuteEnabled,
				globalMuteShortcut: nextMuteShortcut,
				globalMuteMode: patch.globalMuteMode ?? current.globalMuteMode,
				globalMuteAudioCue: patch.globalMuteAudioCue ?? current.globalMuteAudioCue,
				idleSyncEnabled: patch.idleSyncEnabled ?? current.idleSyncEnabled,
				idleThresholdSeconds: clampInt(
					patch.idleThresholdSeconds ?? current.idleThresholdSeconds,
					60,
					3600,
					current.idleThresholdSeconds
				),
				spellcheckLanguages:
					patch.spellcheckLanguages !== undefined
						? [...new Set(patch.spellcheckLanguages.slice(0, 10))]
						: [...current.spellcheckLanguages],
				hardwareAcceleration: patch.hardwareAcceleration ?? current.hardwareAcceleration,
				showTabBar: patch.showTabBar ?? current.showTabBar,
				appLockEnabled: patch.appLockEnabled ?? current.appLockEnabled,
				appLockTimeoutMinutes: clampInt(
					patch.appLockTimeoutMinutes ?? current.appLockTimeoutMinutes,
					1,
					60,
					current.appLockTimeoutMinutes
				),
				appLockShortcut: nextLockShortcut,
				includeCrashDumpsInDiagnostics:
					patch.includeCrashDumpsInDiagnostics ?? current.includeCrashDumpsInDiagnostics
			}
			current = next
			persist(next)
			return { ...current }
		}
	}
}

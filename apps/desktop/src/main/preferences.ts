/**
 * Desktop user preferences store (`userData/preferences.json`).
 *
 * Kept Electron-free (node `fs` only) so it can be unit-tested against a temp
 * directory. Uses atomic temp-file + rename writes matching `servers.ts`.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import {
	DEFAULT_QUICK_CAPTURE_SHORTCUT,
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
}

const DEFAULT_PREFERENCES: StoredDesktopPreferences = {
	launchAtLogin: false,
	closeToTray: true,
	quickCaptureEnabled: true,
	quickCaptureShortcut: DEFAULT_QUICK_CAPTURE_SHORTCUT,
	updateChannel: 'stable'
}

const PreferencesFileSchema = Type.Object({
	version: Type.Literal(1),
	launchAtLogin: Type.Boolean(),
	closeToTray: Type.Boolean(),
	quickCaptureEnabled: Type.Boolean(),
	quickCaptureShortcut: Type.String({ minLength: 1, maxLength: 64 }),
	// Optional on disk so existing v1 files migrate cleanly without resetting settings.
	updateChannel: Type.Optional(DesktopUpdateChannelSchema)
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
			return {
				launchAtLogin: parsed.launchAtLogin,
				closeToTray: parsed.closeToTray,
				quickCaptureEnabled: parsed.quickCaptureEnabled,
				quickCaptureShortcut: shortcut,
				updateChannel: parsed.updateChannel ?? 'stable'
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
			const next: StoredDesktopPreferences = {
				launchAtLogin: patch.launchAtLogin ?? current.launchAtLogin,
				closeToTray: patch.closeToTray ?? current.closeToTray,
				quickCaptureEnabled: patch.quickCaptureEnabled ?? current.quickCaptureEnabled,
				quickCaptureShortcut: nextShortcut,
				updateChannel: patch.updateChannel ?? current.updateChannel
			}
			current = next
			persist(next)
			return { ...current }
		}
	}
}

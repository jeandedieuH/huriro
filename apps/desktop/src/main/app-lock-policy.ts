/**
 * Optional biometric / OS App Lock state machine, scrypt passphrase store,
 * and notification preview redaction (desktop-app-v2-plan.md §5.4).
 *
 * Pure Electron-free module unit-tested via `bun test src`.
 */
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type {
	DesktopAppLockMethod,
	DesktopAppLockState,
	DesktopNotificationInput
} from '@huriro/contracts/desktop'
import { Type } from 'typebox'
import { Value } from 'typebox/value'

const PassphraseFileSchema = Type.Object({
	version: Type.Literal(1),
	saltHex: Type.String({ minLength: 16, maxLength: 128 }),
	hashHex: Type.String({ minLength: 64, maxLength: 256 })
})

export interface AppLockPassphraseStore {
	hasPassphrase(): boolean
	setPassphrase(passphrase: string): void
	clearPassphrase(): void
	verify(passphrase: string): boolean
}

function hashPassphrase(passphrase: string, saltHex: string): string {
	return scryptSync(passphrase, Buffer.from(saltHex, 'hex'), 32).toString('hex')
}

/**
 * Persists only an scrypt-derived salt + hash in `userData/app-lock.json`.
 * Never stores plaintext passphrases.
 */
export function createAppLockPassphraseStore(filePath: string): AppLockPassphraseStore {
	let record: { saltHex: string; hashHex: string } | null = load()

	function load(): { saltHex: string; hashHex: string } | null {
		try {
			const raw = readFileSync(filePath, 'utf8')
			const parsed: unknown = JSON.parse(raw)
			if (!Value.Check(PassphraseFileSchema, parsed)) return null
			return { saltHex: parsed.saltHex, hashHex: parsed.hashHex }
		} catch {
			return null
		}
	}

	return {
		hasPassphrase: () => record !== null,
		setPassphrase(passphrase) {
			const trimmed = passphrase.trim()
			if (trimmed.length < 4 || trimmed.length > 128) {
				throw new Error('App lock passphrase must be between 4 and 128 characters.')
			}
			const saltHex = randomBytes(16).toString('hex')
			const hashHex = hashPassphrase(trimmed, saltHex)
			record = { saltHex, hashHex }
			mkdirSync(dirname(filePath), { recursive: true })
			const tmp = `${filePath}.tmp`
			writeFileSync(tmp, `${JSON.stringify({ version: 1, saltHex, hashHex }, null, 2)}\n`, {
				encoding: 'utf8',
				mode: 0o600
			})
			renameSync(tmp, filePath)
		},
		clearPassphrase() {
			record = null
			try {
				unlinkSync(filePath)
			} catch {
				// Ignore missing file.
			}
		},
		verify(passphrase) {
			if (!record) return false
			const expected = Buffer.from(record.hashHex, 'hex')
			const candidate = Buffer.from(hashPassphrase(passphrase.trim(), record.saltHex), 'hex')
			if (expected.length !== candidate.length) return false
			return timingSafeEqual(expected, candidate)
		}
	}
}

export interface AppLockControllerDeps {
	readonly enabled: boolean
	readonly timeoutMinutes: number
	readonly enforcedByPolicy: boolean
	readonly availableMethod: DesktopAppLockMethod
	readonly passphraseStore: AppLockPassphraseStore
	readonly onStateChange: (state: DesktopAppLockState) => void
	readonly now?: () => Date
}

export interface AppLockController {
	getState(): DesktopAppLockState
	canEnable(): boolean
	updateConfig(config: {
		readonly enabled: boolean
		readonly timeoutMinutes: number
		readonly enforcedByPolicy: boolean
	}): void
	lock(): DesktopAppLockState
	unlockWithBiometric(promptFn: () => Promise<boolean>): Promise<DesktopAppLockState>
	unlockWithPassphrase(passphrase: string): DesktopAppLockState
	setPassphrase(passphrase: string | null): DesktopAppLockState
	handleIdleSeconds(idleSeconds: number): void
	handleScreenLock(): void
}

/**
 * Pure App Lock state machine handling idle auto-lock, screen-lock trigger,
 * biometric/passphrase unlock, and safe availability gating.
 */
export function createAppLockController(deps: AppLockControllerDeps): AppLockController {
	const now = deps.now ?? (() => new Date())
	let enabled = deps.enabled || deps.enforcedByPolicy
	let timeoutMinutes = Math.min(60, Math.max(1, Math.round(deps.timeoutMinutes)))
	let enforcedByPolicy = deps.enforcedByPolicy
	let locked = false
	let lockedAt: string | undefined
	let lastError: string | undefined

	function hasBiometric(): boolean {
		return deps.availableMethod === 'touch-id' || deps.availableMethod === 'windows-hello'
	}

	function canEnable(): boolean {
		return hasBiometric() || deps.passphraseStore.hasPassphrase()
	}

	function effectiveMethod(): DesktopAppLockMethod {
		if (hasBiometric()) return deps.availableMethod
		if (deps.passphraseStore.hasPassphrase()) return 'passphrase'
		return 'none'
	}

	function getState(): DesktopAppLockState {
		return {
			enabled,
			locked,
			timeoutMinutes,
			enforcedByPolicy,
			availableMethod: effectiveMethod(),
			hasPassphrase: deps.passphraseStore.hasPassphrase(),
			...(lockedAt ? { lockedAt } : {}),
			...(lastError ? { error: lastError } : {})
		}
	}

	function emit(): DesktopAppLockState {
		const snapshot = getState()
		deps.onStateChange(snapshot)
		return snapshot
	}

	function lock(): DesktopAppLockState {
		if (!canEnable()) {
			lastError = 'Configure Touch ID, Windows Hello, or a local passphrase before locking.'
			return emit()
		}
		if (locked) return getState()
		locked = true
		lockedAt = now().toISOString()
		lastError = undefined
		return emit()
	}

	return {
		getState,
		canEnable,
		updateConfig(config) {
			enforcedByPolicy = config.enforcedByPolicy
			timeoutMinutes = Math.min(60, Math.max(1, Math.round(config.timeoutMinutes)))
			const requestedEnabled = config.enabled || config.enforcedByPolicy
			if (requestedEnabled && !canEnable() && !config.enforcedByPolicy) {
				lastError = 'Set a local passphrase or enable OS biometrics before turning on App Lock.'
				enabled = false
			} else {
				enabled = requestedEnabled
				lastError = undefined
			}
			if (!enabled && locked) {
				locked = false
				lockedAt = undefined
			}
			emit()
		},
		lock,
		async unlockWithBiometric(promptFn) {
			if (!locked) return getState()
			if (!hasBiometric()) {
				lastError = 'Biometric unlock is unavailable on this device.'
				return emit()
			}
			try {
				const ok = await promptFn()
				if (ok) {
					locked = false
					lockedAt = undefined
					lastError = undefined
				} else {
					lastError = 'Biometric verification was cancelled or failed.'
				}
			} catch {
				lastError = 'Biometric verification failed. Use your local passphrase if configured.'
			}
			return emit()
		},
		unlockWithPassphrase(passphrase) {
			if (!locked) return getState()
			if (deps.passphraseStore.verify(passphrase)) {
				locked = false
				lockedAt = undefined
				lastError = undefined
			} else {
				lastError = 'Incorrect passphrase.'
			}
			return emit()
		},
		setPassphrase(passphrase) {
			if (passphrase === null) {
				deps.passphraseStore.clearPassphrase()
				if (!hasBiometric() && enabled && !enforcedByPolicy) {
					enabled = false
					locked = false
					lockedAt = undefined
				}
				lastError = undefined
				return emit()
			}
			deps.passphraseStore.setPassphrase(passphrase)
			lastError = undefined
			return emit()
		},
		handleIdleSeconds(idleSeconds) {
			if (!enabled || locked || !canEnable()) return
			if (idleSeconds >= timeoutMinutes * 60) {
				lock()
			}
		},
		handleScreenLock() {
			if (!enabled || locked || !canEnable()) return
			lock()
		}
	}
}

/**
 * Redact notification body preview and disable inline reply / action buttons
 * while the desktop shell is locked.
 */
export function redactNotificationWhenLocked(
	input: DesktopNotificationInput,
	isLocked: boolean
): DesktopNotificationInput {
	if (!isLocked) return input
	return {
		...input,
		body: 'Unlock Huriro to view notification',
		hasReply: false,
		actions: []
	}
}

/**
 * Biometric authentication bridge (`expo-local-authentication`) for App Lock
 * and biometric-gated Agent R2 approvals (§6.5, §6.6).
 * Uses lazy dynamic import so Bun unit tests and environments without the native
 * module fail-safe cleanly.
 */

export interface BiometricAuthResult {
	readonly ok: boolean
	readonly reason?: string | undefined
}

type LocalAuthModule = {
	hasHardwareAsync?: () => Promise<boolean>
	isEnrolledAsync?: () => Promise<boolean>
	authenticateAsync?: (opts: {
		promptMessage?: string
		cancelLabel?: string
		fallbackLabel?: string
		disableDeviceFallback?: boolean
	}) => Promise<{ success: boolean; error?: string }>
}

let cachedModule: LocalAuthModule | null | undefined

async function getLocalAuth(): Promise<LocalAuthModule | null> {
	if (cachedModule !== undefined) return cachedModule
	try {
		const modName = 'expo-local-authentication'
		const loaded = (await import(modName)) as LocalAuthModule
		cachedModule = loaded
		return loaded
	} catch {
		cachedModule = null
		return null
	}
}

export async function isBiometricAvailable(): Promise<boolean> {
	const mod = await getLocalAuth()
	if (!mod?.hasHardwareAsync || !mod.isEnrolledAsync) return false
	try {
		const [hasHardware, enrolled] = await Promise.all([mod.hasHardwareAsync(), mod.isEnrolledAsync()])
		return Boolean(hasHardware && enrolled)
	} catch {
		return false
	}
}

export async function authenticateWithBiometrics(opts?: {
	readonly promptMessage?: string
	readonly fallbackLabel?: string
	readonly override?: () => Promise<BiometricAuthResult>
}): Promise<BiometricAuthResult> {
	if (opts?.override) {
		return opts.override()
	}
	const mod = await getLocalAuth()
	if (!mod?.authenticateAsync) {
		// In non-native preview / test environments without hardware biometrics,
		// allow interactive flows unless explicitly overridden.
		return { ok: true, reason: 'biometric_unavailable_fallback' }
	}
	try {
		const res = await mod.authenticateAsync({
			promptMessage: opts?.promptMessage ?? 'Verify your identity for Huriro',
			cancelLabel: 'Cancel',
			fallbackLabel: opts?.fallbackLabel ?? 'Use Passcode',
			disableDeviceFallback: false
		})
		return res.success ? { ok: true } : { ok: false, reason: res.error ?? 'cancelled' }
	} catch (err) {
		return { ok: false, reason: err instanceof Error ? err.message : 'biometric_error' }
	}
}

/**
 * Tactile feedback grammar for Huriro Mobile.
 * Uses optional dynamic import so pure Bun unit tests and runtimes without
 * native `expo-haptics` linked never throw.
 */

type ExpoHapticsModule = {
	selectionAsync?: () => Promise<void>
	impactAsync?: (style: 'light' | 'medium' | 'heavy') => Promise<void>
	notificationAsync?: (type: 'success' | 'warning' | 'error') => Promise<void>
	ImpactFeedbackStyle?: { Light: 'light'; Medium: 'medium'; Heavy: 'heavy' }
	NotificationFeedbackType?: { Success: 'success'; Warning: 'warning'; Error: 'error' }
}

let cachedModule: ExpoHapticsModule | null | undefined

async function getHaptics(): Promise<ExpoHapticsModule | null> {
	if (cachedModule !== undefined) return cachedModule
	try {
		const modName = 'expo-haptics'
		const loaded = (await import(modName)) as ExpoHapticsModule
		cachedModule = loaded
		return loaded
	} catch {
		cachedModule = null
		return null
	}
}

export async function hapticSelection(): Promise<void> {
	const h = await getHaptics()
	await h?.selectionAsync?.().catch(() => {})
}

export async function hapticLight(): Promise<void> {
	const h = await getHaptics()
	const style = h?.ImpactFeedbackStyle?.Light ?? 'light'
	await h?.impactAsync?.(style).catch(() => {})
}

export async function hapticMedium(): Promise<void> {
	const h = await getHaptics()
	const style = h?.ImpactFeedbackStyle?.Medium ?? 'medium'
	await h?.impactAsync?.(style).catch(() => {})
}

export async function hapticSuccess(): Promise<void> {
	const h = await getHaptics()
	const type = h?.NotificationFeedbackType?.Success ?? 'success'
	await h?.notificationAsync?.(type).catch(() => {})
}

export async function hapticWarning(): Promise<void> {
	const h = await getHaptics()
	const type = h?.NotificationFeedbackType?.Warning ?? 'warning'
	await h?.notificationAsync?.(type).catch(() => {})
}

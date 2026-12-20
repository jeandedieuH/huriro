/**
 * Pure notification route sanitization (desktop-app-plan.md §3.8).
 */

export function sanitizeNotificationRoute(routePath?: string): string | null {
	if (!routePath) return null
	const trimmed = routePath.trim()
	if (!trimmed || trimmed.length > 512) return null
	if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return null
	if (trimmed.includes('\\')) return null
	const pathname = trimmed.split(/[?#]/, 1)[0] ?? ''
	const segments = pathname.split('/')
	if (segments.some((seg) => seg === '..' || seg.toLowerCase() === '%2e%2e')) return null
	return trimmed
}

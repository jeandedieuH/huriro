import { API_BASE } from './http'

/**
 * Resolve a stored `avatarUrl` into a browser-safe `<img src>` URL.
 *
 * - Server-relative paths (`/api/v1/users/...`) are prefixed with `API_BASE`
 *   so cross-origin API setups work identically to same-origin proxies.
 * - External `https://` / `http://` URLs (e.g. Google/GitHub OAuth photos)
 *   and local preview `data:image/` or `blob:` URLs pass through unchanged.
 * - Anything else (e.g. `javascript:` or malformed strings) returns `null`.
 */
export function resolveAvatarUrl(avatarUrl: string | null | undefined): string | null {
	if (!avatarUrl) return null
	const trimmed = avatarUrl.trim()
	if (!trimmed) return null
	if (trimmed.startsWith('/')) {
		if (trimmed.startsWith('//')) return null
		return API_BASE ? `${API_BASE.replace(/\/+$/, '')}${trimmed}` : trimmed
	}
	if (/^https?:\/\//i.test(trimmed)) return trimmed
	if (/^blob:/i.test(trimmed)) return trimmed
	if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(trimmed)) return trimmed
	return null
}

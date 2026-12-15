import { parseHuriroDeepLink } from '../src/lib/deep-links'

/**
 * Cold-start deep links (§3.6): canonical web shapes (`/projects/:key/tasks/:ref`,
 * `/tasks?task=…`) do not match any mobile file route, so expo-router would drop
 * them. redirectSystemPath rewrites known Huriro links to their native href
 * (`/task/:ref?workspace=…` etc.) before routing; unknown/system paths pass through.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
	try {
		const target = parseHuriroDeepLink(path)
		if (target && target.href) return target.href
		return path
	} catch {
		// Never block app start on a malformed intent.
		return '/'
	}
}

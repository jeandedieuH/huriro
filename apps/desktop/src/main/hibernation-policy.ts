/**
 * Idle tab & background server hibernation policy (desktop-app-v2-plan.md §2.3).
 *
 * Pure, Electron-free controller enforcing the §18.2 `1.4×` RAM budget without
 * ever discarding active calls, dirty editors, downloads, visible panes, or
 * pinned tabs (when configured).
 */

export const DEFAULT_TAB_HIBERNATE_MS = 30 * 60_000
export const DEFAULT_SERVER_HIBERNATE_MS = 60 * 60_000
export const DEFAULT_MAX_WARM_VIEWS = 6
export const DEFAULT_EXEMPT_PINNED = true

export interface HibernationConfig {
	readonly tabHibernateMs: number
	readonly serverHibernateMs: number
	readonly maxWarmViews: number
	readonly exemptPinned: boolean
}

export const DEFAULT_HIBERNATION_CONFIG: HibernationConfig = {
	tabHibernateMs: DEFAULT_TAB_HIBERNATE_MS,
	serverHibernateMs: DEFAULT_SERVER_HIBERNATE_MS,
	maxWarmViews: DEFAULT_MAX_WARM_VIEWS,
	exemptPinned: DEFAULT_EXEMPT_PINNED
}

export interface HibernationViewSnapshot {
	readonly tabId: string
	readonly serverId: string
	readonly isActiveServer: boolean
	readonly isVisible: boolean
	readonly isPinned: boolean
	readonly isCallActive: boolean
	readonly isScreenSharing: boolean
	readonly isDirty: boolean
	readonly hasActiveDownload: boolean
	readonly lastActiveAtMs: number
}

/**
 * Returns `true` when a warm `WebContentsView` must never be hibernated.
 */
export function isHibernationExempt(view: HibernationViewSnapshot, config: HibernationConfig): boolean {
	if (view.isVisible) return true
	if (view.isCallActive) return true
	if (view.isScreenSharing) return true
	if (view.isDirty) return true
	if (view.hasActiveDownload) return true
	if (config.exemptPinned && view.isPinned) return true
	return false
}

/**
 * Selects the ordered list of warm `tabId`s to hibernate right now:
 *   1. Any non-exempt view exceeding its idle timeout (`tabHibernateMs` on the
 *      active server, `serverHibernateMs` on background servers).
 *   2. If the remaining warm count still exceeds `config.maxWarmViews`, evicts
 *      the least-recently-active non-exempt views until at or below the cap.
 */
export function selectViewsToHibernate(
	views: readonly HibernationViewSnapshot[],
	nowMs: number,
	config: HibernationConfig
): string[] {
	const toHibernate: string[] = []
	const selected = new Set<string>()
	const maxWarm = Math.max(1, Math.floor(config.maxWarmViews))

	for (const view of views) {
		if (isHibernationExempt(view, config)) continue
		const threshold = view.isActiveServer ? config.tabHibernateMs : config.serverHibernateMs
		const idleMs = Math.max(0, nowMs - view.lastActiveAtMs)
		if (idleMs >= threshold) {
			toHibernate.push(view.tabId)
			selected.add(view.tabId)
		}
	}

	const remainingCount = views.length - selected.size
	if (remainingCount <= maxWarm) {
		return toHibernate
	}

	const overCap = remainingCount - maxWarm
	const candidates = views
		.filter((view) => !selected.has(view.tabId) && !isHibernationExempt(view, config))
		.sort((a, b) => a.lastActiveAtMs - b.lastActiveAtMs)

	for (let i = 0; i < Math.min(overCap, candidates.length); i += 1) {
		const candidate = candidates[i]
		if (candidate) toHibernate.push(candidate.tabId)
	}

	return toHibernate
}

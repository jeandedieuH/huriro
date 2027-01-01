/**
 * Store ↔ router navigation bridge (§17.2 — Home + primary destinations).
 *
 * The router owns the URL; `ui-store.destination` is a read-only mirror for
 * non-React consumers (command palette, `G`-chords, tests). Callers keep using
 * `setDestination()` — it navigates here — while `__root` registers the live
 * navigate fn and syncs pathname → destination, so tests render components
 * without a RouterProvider (`navigate` is a no-op until registered).
 */
import type { AppDestination } from '@/stores/ui-store'

export const DESTINATION_PATHS = {
	home: '/',
	inbox: '/inbox',
	tasks: '/tasks',
	docs: '/docs',
	chat: '/chat',
	meetings: '/meetings',
	settings: '/settings'
} as const satisfies Record<AppDestination, string>

export const AUTH_PATHS = [
	'/sign-in',
	'/sign-up',
	'/setup',
	'/onboarding',
	'/forgot-password',
	'/reset-password',
	'/verify-email'
] as const
export type AuthPath = (typeof AUTH_PATHS)[number]

export function isAuthPathname(pathname: string): boolean {
	return AUTH_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`))
}

/** Public published doc SSR routes (`/p/:workspaceSlug/:publicSlug`) render without workspace bootstrap or auth gates. */
export function isPublicDocPathname(pathname: string): boolean {
	return pathname === '/p' || pathname.startsWith('/p/')
}

/** Public external guest meeting waiting-room routes (`/meet/:code`) render without workspace auth gates. */
export function isPublicMeetingPathname(pathname: string): boolean {
	return pathname === '/meet' || pathname.startsWith('/meet/')
}

/** Public intake form capability links (`/intake/:token`) render without workspace auth gates. */
export function isPublicIntakePathname(pathname: string): boolean {
	return pathname === '/intake' || pathname.startsWith('/intake/')
}

/** Public roadmap capability links (`/roadmap/:token`) render without workspace auth gates. */
export function isPublicRoadmapPathname(pathname: string): boolean {
	return pathname === '/roadmap' || pathname.startsWith('/roadmap/')
}

/** While signed in without a workspace, `/setup` stays reachable iff instance bootstrap is still pending, and `/verify-email` stays accessible. */
export function isAllowedOnboardingPath(pathname: string, needsSetup: boolean): boolean {
	return pathname === '/onboarding' || pathname === '/verify-email' || (needsSetup && pathname === '/setup')
}

/** Return true when `raw` is an `/onboarding?invite=<non-empty>` deep link. */
export function isOnboardingInviteUrl(raw: string): boolean {
	if (!raw.startsWith('/onboarding?')) return false
	const query = raw.slice('/onboarding?'.length)
	const invite = new URLSearchParams(query).get('invite')
	return Boolean(invite?.trim())
}

/**
 * Validate a post-auth redirect target so external URLs (`//evil.com`, `https://...`)
 * and auth-page loops are never followed. `/onboarding?invite=...` is preserved so
 * invitation links survive sign-in / sign-up bounces.
 */
export function sanitizeRedirectPath(raw: string | undefined): string {
	if (!raw) return '/'
	const trimmed = raw.trim()
	if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return '/'
	if (isOnboardingInviteUrl(trimmed)) return trimmed
	const pathname = trimmed.split('?')[0] ?? '/'
	if (isAuthPathname(pathname)) return '/'
	return trimmed
}

/**
 * Resolve where to send a user immediately after finishing onboarding or accepting
 * an invite. Post-onboarding redirects must never bounce back onto `/onboarding?invite=...`.
 */
export function resolvePostOnboardingRedirect(redirectTo: string | undefined): string {
	const target = sanitizeRedirectPath(redirectTo)
	if (isOnboardingInviteUrl(target)) return '/'
	return target
}

export function destinationFromPathname(pathname: string): AppDestination {
	const seg = pathname.split('/')[1]
	if (seg === 'inbox' || seg === 'mail') return 'inbox'
	if (seg === 'projects') return 'tasks'
	if (seg === 'tasks' || seg === 'docs' || seg === 'chat' || seg === 'meetings' || seg === 'settings')
		return seg
	return 'home'
}

// ---------- App path + project navigation bridges (T2) ----------

export type ProjectSection =
	| 'overview'
	| 'tasks'
	| 'views'
	| 'cycles'
	| 'modules'
	| 'pages'
	| 'milestones'
	| 'updates'
	| 'intake'
	| 'analytics'
	| 'templates'
	| 'releases'
	| 'capacity'
	| 'reports'
	| 'settings'

const PROJECT_SECTION_SEGMENT: Record<ProjectSection, string> = {
	overview: '',
	tasks: 'tasks',
	views: 'views',
	cycles: 'cycles',
	modules: 'modules',
	pages: 'pages',
	milestones: 'milestones',
	updates: 'updates',
	intake: 'intake',
	analytics: 'analytics',
	templates: 'templates',
	releases: 'releases',
	capacity: 'capacity',
	reports: 'reports',
	settings: 'settings'
}

/** Canonical project URL; `workspaceSlug` is included when keys can collide across workspaces. */
export function projectPath(
	key: string,
	section: ProjectSection = 'overview',
	workspaceSlug?: string | null
): string {
	const base = `/projects/${encodeURIComponent(key.toUpperCase())}`
	const seg = PROJECT_SECTION_SEGMENT[section]
	const path = seg ? `${base}/${seg}` : base
	return workspaceSlug ? `${path}?workspace=${encodeURIComponent(workspaceSlug)}` : path
}

type AppPathNavigateFn = (href: string) => void
type ProjectNavigateFn = (
	key: string,
	section?: ProjectSection,
	opts?: { readonly workspaceSlug?: string | null; readonly search?: Readonly<Record<string, string>> }
) => void
let appPathNavigateFn: AppPathNavigateFn | null = null
let projectNavigateFn: ProjectNavigateFn | null = null

export function registerAppPathNavigator(fn: AppPathNavigateFn | null) {
	appPathNavigateFn = fn
}

export function navigateToAppPath(href: string) {
	appPathNavigateFn?.(href)
}

export function registerProjectNavigator(fn: ProjectNavigateFn | null) {
	projectNavigateFn = fn
}

export function projectHref(
	key: string,
	section: ProjectSection = 'overview',
	opts?: { readonly workspaceSlug?: string | null; readonly search?: Readonly<Record<string, string>> }
): string {
	const base = projectPath(key, section, opts?.workspaceSlug)
	const extra = opts?.search
		? Object.entries(opts.search)
				.filter(([, v]) => v.length > 0)
				.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
				.join('&')
		: ''
	return extra ? `${base}${base.includes('?') ? '&' : '?'}${extra}` : base
}

export function navigateToProject(
	key: string,
	section: ProjectSection = 'overview',
	opts?: { readonly workspaceSlug?: string | null; readonly search?: Readonly<Record<string, string>> }
) {
	if (projectNavigateFn) {
		// Delegate to the registered router so SPA state stays intact.
		projectNavigateFn(key, section, opts)
		return
	}
	appPathNavigateFn?.(projectHref(key, section, opts))
}

type ChatViewMode = 'messages' | 'split' | 'canvas' | 'board'
type NavigateFn = (dest: AppDestination) => void
type DocNavigateFn = (slug: string, hash?: string) => void
type ChatNavigateFn = (channelId?: string, messageId?: string, view?: ChatViewMode) => void
type MailNavigateFn = (conversationId?: string) => void
type SettingsSectionNavigateFn = (section: string) => void
let navigateFn: NavigateFn | null = null
let docNavigateFn: DocNavigateFn | null = null
let chatNavigateFn: ChatNavigateFn | null = null
let mailNavigateFn: MailNavigateFn | null = null
let settingsSectionNavigateFn: SettingsSectionNavigateFn | null = null

export function registerAppNavigator(fn: NavigateFn | null) {
	navigateFn = fn
}

export function registerDocNavigator(fn: DocNavigateFn | null) {
	docNavigateFn = fn
}

export function registerChatNavigator(fn: ChatNavigateFn | null) {
	chatNavigateFn = fn
}

export function registerMailNavigator(fn: MailNavigateFn | null) {
	mailNavigateFn = fn
}

export function registerSettingsSectionNavigator(fn: SettingsSectionNavigateFn | null) {
	settingsSectionNavigateFn = fn
}

export function navigateToDestination(dest: AppDestination) {
	navigateFn?.(dest)
}

export function navigateToDoc(slug: string, hash?: string) {
	if (docNavigateFn) {
		docNavigateFn(slug, hash)
	} else {
		navigateFn?.('docs')
	}
}

export function navigateToChat(channelId?: string, messageId?: string, view?: ChatViewMode) {
	if (chatNavigateFn) {
		chatNavigateFn(channelId, messageId, view)
	} else {
		navigateFn?.('chat')
	}
}

export function navigateToMail(conversationId?: string) {
	if (mailNavigateFn) {
		mailNavigateFn(conversationId)
	} else {
		navigateFn?.('inbox')
	}
}

export function navigateToSettingsSection(section: string) {
	settingsSectionNavigateFn?.(section)
}

// ---------- Task deep links (§3.6) ----------

type TaskNavigateFn = (ref: string, workspaceHint?: string | null) => void
let taskNavigateFn: TaskNavigateFn | null = null

export function registerTaskNavigator(fn: TaskNavigateFn | null) {
	taskNavigateFn = fn
}

/**
 * Cross-app task navigation: search, notifications, chat, mail, whiteboard
 * cards and assistant citations all resolve through the registered router
 * implementation. Unregistered (tests, non-React callers) falls back to the
 * tasks destination — never a raw href navigation that loses SPA state.
 */
export function navigateToTask(ref: string, workspaceHint?: string | null) {
	if (taskNavigateFn) {
		taskNavigateFn(ref, workspaceHint)
	} else {
		navigateFn?.('tasks')
	}
}

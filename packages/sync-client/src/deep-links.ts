export type HuriroDeepLinkTarget =
	| { readonly kind: 'inbox'; readonly href: '/(tabs)/inbox' }
	| { readonly kind: 'task'; readonly id: string; readonly href: `/task/${string}` }
	| { readonly kind: 'tasks_trash'; readonly href: '/tasks-trash' }
	| {
			readonly kind: 'projects'
			readonly archived?: boolean
			readonly href: '/projects' | '/projects?archived=1'
	  }
	| {
			readonly kind: 'project'
			readonly key: string
			readonly section?: string
			readonly href: `/projects/${string}`
	  }
	| { readonly kind: 'chat'; readonly channelId: string; readonly href: `/chat/${string}` }
	| { readonly kind: 'doc'; readonly slug: string; readonly href: `/doc/${string}` }
	| { readonly kind: 'database'; readonly id: string; readonly href: `/databases/${string}` }
	| { readonly kind: 'mail'; readonly conversationId: string; readonly href: `/mail/${string}` }
	| { readonly kind: 'meetings'; readonly href: '/meetings' }
	| { readonly kind: 'meeting'; readonly id: string; readonly href: `/meetings/${string}` }
	| { readonly kind: 'invite'; readonly token: string; readonly href: '/(auth)/sign-in' }
	| { readonly kind: 'ai'; readonly href: '/(tabs)/inbox'; readonly prompt?: string }
	| { readonly kind: 'share'; readonly href: '/share-intake' }
	| { readonly kind: 'approval'; readonly id: string; readonly href: `/approval/${string}` }
	| {
			readonly kind: 'quick_action'
			readonly action: 'new_task' | 'search' | 'voice_note' | 'toggle_dnd'
			readonly href: string
	  }

export interface PushNotificationHintPayload {
	readonly notificationId?: unknown
	readonly workspaceId?: unknown
	readonly kind?: unknown
	readonly entityType?: unknown
	readonly entityId?: unknown
	readonly deepLink?: unknown
	readonly metadata?: Readonly<Record<string, unknown>> | undefined
}

function isValidSegment(segment: string): boolean {
	if (!segment || segment.length > 160) return false
	if (segment === '.' || segment === '..' || segment.includes('/') || segment.includes('\\')) return false
	return /^[a-zA-Z0-9._-]+$/.test(segment)
}

const PROJECT_SECTIONS = new Set([
	'tasks',
	'cycles',
	'modules',
	'pages',
	'views',
	'intake',
	'milestones',
	'updates',
	'analytics',
	'settings'
])

/**
 * Parses `huriro://...` and universal `https://...` deep links into safe typed
 * Huriro routes. Rejects untrusted schemes (`javascript:`, `file:`, etc.)
 * and path-traversal segments.
 */
export function parseHuriroDeepLink(rawUrl: string | null | undefined): HuriroDeepLinkTarget | null {
	if (!rawUrl || typeof rawUrl !== 'string') return null
	const trimmed = rawUrl.trim()
	if (!trimmed) return null

	let routePath = ''
	if (trimmed.startsWith('/')) {
		routePath = trimmed
	} else {
		let parsed: URL
		try {
			parsed = new URL(trimmed)
		} catch {
			return null
		}
		const scheme = parsed.protocol.toLowerCase()
		if (scheme === 'huriro:') {
			const hostPart = parsed.hostname ? `/${parsed.hostname}` : ''
			routePath = `${hostPart}${parsed.pathname}${parsed.search}`
		} else if (scheme === 'https:' || scheme === 'http:') {
			routePath = `${parsed.pathname}${parsed.search}`
		} else {
			return null
		}
	}

	const [pathOnly, queryString] = routePath.split('?')
	const query = new URLSearchParams(queryString ?? '')
	const parts = (pathOnly ?? '')
		.split('/')
		.map((p) => p.trim())
		.filter(Boolean)
	if (parts.length === 0) return null

	// The workspace hint rides into the native href so the detail screen can
	// refuse cross-workspace lookups before touching the replica or network.
	const wsSuffix = (() => {
		const ws = query.get('workspace')
		return ws ? `?workspace=${encodeURIComponent(ws)}` : ''
	})()

	// Canonical flat fallback `/tasks?task=<ref>` (§3.6).
	const flatTask = query.get('task')
	if (parts.length === 1 && parts[0] === 'tasks' && flatTask && isValidSegment(flatTask)) {
		return { kind: 'task', id: flatTask, href: `/task/${flatTask}${wsSuffix}` }
	}

	// Canonical readable form `/projects/:key/tasks/:ref` (§3.6).
	if (parts.length >= 4 && parts[0] === 'projects' && parts[2] === 'tasks') {
		const ref = parts[3]
		if (ref && isValidSegment(ref)) return { kind: 'task', id: ref, href: `/task/${ref}${wsSuffix}` }
		return null
	}
	// Legacy producer shape `/tasks/tasks/:ref` — the middle segment eats the
	// first `/tasks` match below, so it must be handled here.
	if (parts.length === 3 && parts[0] === 'tasks' && parts[1] === 'tasks') {
		const ref = parts[2]
		if (ref && isValidSegment(ref)) return { kind: 'task', id: ref, href: `/task/${ref}${wsSuffix}` }
		return null
	}

	const section = parts[0]
	if (parts.length === 1) {
		if (section === 'inbox') return { kind: 'inbox', href: '/(tabs)/inbox' }
		if (section === 'projects') return { kind: 'projects', href: '/projects' }
		if (section === 'chat' || section === 'channels') {
			const channel = query.get('channel')?.trim()
			if (channel && isValidSegment(channel)) {
				const msg = query.get('message')?.trim()
				const suffix = msg && isValidSegment(msg) ? `?messageId=${encodeURIComponent(msg)}` : ''
				return { kind: 'chat', channelId: channel, href: `/chat/${channel}${suffix}` }
			}
			return null
		}
		if (section === 'ai' || section === 'assistant') {
			const rawPrompt = query.get('prompt')?.trim() ?? ''
			const prompt = rawPrompt ? rawPrompt.slice(0, 2000) : ''
			return { kind: 'ai', href: '/(tabs)/inbox', ...(prompt ? { prompt } : {}) }
		}
		if (section === 'meetings') return { kind: 'meetings', href: '/meetings' }
		if (section === 'share') return { kind: 'share', href: '/share-intake' }
		return null
	}

	const targetId = parts[1]
	if (!section || !targetId || !isValidSegment(targetId)) return null

	if (section === 'projects') {
		if (targetId === 'archived') {
			return { kind: 'projects', archived: true, href: '/projects?archived=1' }
		}
		const key = targetId.toUpperCase()
		const sub = parts[2]
		if (sub === 'settings') {
			return { kind: 'project', key, section: sub, href: `/projects/${key}/settings` }
		}
		if (sub && PROJECT_SECTIONS.has(sub)) {
			return { kind: 'project', key, section: sub, href: `/projects/${key}?section=${sub}` }
		}
		return { kind: 'project', key, href: `/projects/${key}` }
	}
	if (section === 'tasks' && targetId === 'trash') {
		return { kind: 'tasks_trash', href: '/tasks-trash' }
	}
	if (section === 'tasks' || section === 'task') {
		return { kind: 'task', id: targetId, href: `/task/${targetId}` }
	}
	if (section === 'chat' || section === 'channels') {
		return { kind: 'chat', channelId: targetId, href: `/chat/${targetId}` }
	}
	if (section === 'docs' || section === 'doc') {
		return { kind: 'doc', slug: targetId, href: `/doc/${targetId}` }
	}
	if (section === 'databases' || section === 'database') {
		return { kind: 'database', id: targetId, href: `/databases/${targetId}` }
	}
	if (section === 'mail' || section === 'conversations') {
		return { kind: 'mail', conversationId: targetId, href: `/mail/${targetId}` }
	}
	if (section === 'meetings' || section === 'meeting' || section === 'meet') {
		return { kind: 'meeting', id: targetId, href: `/meetings/${targetId}` }
	}
	if (section === 'approvals' || section === 'approval') {
		return { kind: 'approval', id: targetId, href: `/approval/${targetId}${wsSuffix}` }
	}
	if (section === 'quick') {
		if (targetId === 'new_task') {
			return { kind: 'quick_action', action: 'new_task', href: '/(tabs)/tasks' }
		}
		if (targetId === 'search') {
			return { kind: 'quick_action', action: 'search', href: '/(tabs)/inbox' }
		}
		if (targetId === 'voice_note') {
			return { kind: 'quick_action', action: 'voice_note', href: '/(tabs)/chat?recordVoice=1' }
		}
		if (targetId === 'toggle_dnd') {
			return { kind: 'quick_action', action: 'toggle_dnd', href: '/settings/availability' }
		}
		return null
	}
	if (section === 'invite') {
		return { kind: 'invite', token: targetId, href: '/(auth)/sign-in' }
	}
	return null
}

/**
 * Resolves a push notification tap payload into a safe typed screen route.
 * Push notifications on Huriro intentionally carry hint identifiers only —
 * the client fetches details after verifying session + workspace context.
 */
export function resolvePushHintTarget(
	data: PushNotificationHintPayload | null | undefined
): HuriroDeepLinkTarget | null {
	if (!data || typeof data !== 'object') return null
	const meta = data.metadata && typeof data.metadata === 'object' ? data.metadata : undefined
	const directDeepLink =
		typeof data.deepLink === 'string'
			? data.deepLink
			: typeof meta?.['deepLink'] === 'string'
				? (meta['deepLink'] as string)
				: null
	if (directDeepLink) {
		const fromDeepLink = parseHuriroDeepLink(directDeepLink)
		if (fromDeepLink) return fromDeepLink
	}
	const entityType = typeof data.entityType === 'string' ? data.entityType : ''
	const entityId = typeof data.entityId === 'string' ? data.entityId : ''
	if (!entityId && entityType !== 'project' && entityType !== 'chat_saved_item') return null

	if (entityType === 'task') return parseHuriroDeepLink(`/tasks/${entityId}`)
	if (entityType === 'channel' || entityType === 'chat_channel') {
		return parseHuriroDeepLink(`/chat/${entityId}`)
	}
	if (entityType === 'chat_message') {
		const channelId =
			typeof meta?.['channelId'] === 'string' && meta['channelId'].trim()
				? (meta['channelId'] as string).trim()
				: entityId
		return parseHuriroDeepLink(`/chat/${channelId}`)
	}
	if (entityType === 'chat_saved_item') {
		const channelId =
			typeof meta?.['channelId'] === 'string' && meta['channelId'].trim()
				? (meta['channelId'] as string).trim()
				: null
		return channelId ? parseHuriroDeepLink(`/chat/${channelId}`) : { kind: 'inbox', href: '/(tabs)/inbox' }
	}
	if (entityType === 'doc_page') {
		const channelId =
			typeof meta?.['channelId'] === 'string' && meta['channelId'].trim()
				? (meta['channelId'] as string).trim()
				: null
		if (channelId) {
			return parseHuriroDeepLink(`/chat/${channelId}`)
		}
		const slug =
			typeof meta?.['slug'] === 'string' && meta['slug'].trim() ? (meta['slug'] as string).trim() : entityId
		return parseHuriroDeepLink(`/docs/${slug}`)
	}
	if (entityType === 'doc_database') return parseHuriroDeepLink(`/databases/${entityId}`)
	if (entityType === 'mail_conversation') return parseHuriroDeepLink(`/mail/${entityId}`)
	if (entityType === 'mail_draft') {
		const conversationId =
			typeof meta?.['conversationId'] === 'string' && meta['conversationId'].trim()
				? (meta['conversationId'] as string).trim()
				: entityId
		return parseHuriroDeepLink(`/mail/${conversationId}`)
	}
	if (entityType === 'meeting' || entityType === 'chat_huddle') {
		return parseHuriroDeepLink(`/meetings/${entityId}`)
	}
	if (entityType === 'meeting_guest_request') {
		const meetingId =
			typeof meta?.['meetingId'] === 'string' && meta['meetingId'].trim()
				? (meta['meetingId'] as string).trim()
				: entityId
		return parseHuriroDeepLink(`/meetings/${meetingId}`)
	}
	if (entityType === 'agent_approval') {
		return parseHuriroDeepLink(`/approvals/${entityId}`)
	}
	if (entityType === 'project') {
		const projectKey =
			typeof meta?.['projectKey'] === 'string' && meta['projectKey'].trim()
				? (meta['projectKey'] as string).trim()
				: null
		return projectKey
			? parseHuriroDeepLink(`/projects/${projectKey}`)
			: { kind: 'projects', href: '/projects' }
	}
	return null
}

// ---------- Task deep links (§3.6, Tasks & Projects v2) ----------

/**
 * Task deep-link parser: the mirror image of contracts' `taskWebHref`.
 * Accepts the canonical shapes — absolute or relative, custom-scheme included:
 *
 *   /projects/:key/tasks/:ref?workspace=…      (canonical key link)
 *   /tasks?task=:ref&workspace=…               (canonical flat fallback)
 *   /task/:ref, /tasks/:ref, /tasks/tasks/:ref (legacy producers)
 *
 * Malformed shapes parse to null — callers never guess.
 */
import type { TaskDeepLink } from '@huriro/contracts'
import { isTaskKey } from '@huriro/contracts/task-links'

const TASK_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const TASK_KEY_RE = /^[A-Z][A-Z0-9]{1,9}-\d+$/

function classifyTaskRef(ref: string): TaskDeepLink['kind'] | null {
	if (TASK_KEY_RE.test(ref)) return 'key'
	if (TASK_UUID_RE.test(ref)) return 'id'
	return null
}

export function parseTaskDeepLink(raw: string): TaskDeepLink | null {
	let url: URL
	try {
		url = new URL(raw, 'https://huriro.local')
	} catch {
		return null
	}
	// Custom schemes carry the first segment in the HOST (`huriro://tasks?…`),
	// not the path — fold it back in.
	const rawPath =
		url.protocol !== 'http:' &&
		url.protocol !== 'https:' &&
		url.hostname &&
		(url.pathname === '/' || url.pathname === '')
			? `/${url.hostname}`
			: url.pathname
	const path = rawPath.replace(/\/+$/, '') || '/'
	const segments = path.split('/').filter(Boolean)
	const workspaceId = url.searchParams.get('workspace')

	let ref: string | null = null
	let canonicalPath: TaskDeepLink['canonicalPath'] | null = null

	if (segments[0] === 'projects' && segments.length >= 4 && segments[2] === 'tasks') {
		const key = segments[1] ?? ''
		const candidate = decodeURIComponent(segments[3] ?? '')
		// Canonical key links must agree: the path project key is part of the ref.
		if (!TASK_KEY_RE.test(candidate) || !candidate.toUpperCase().startsWith(`${key.toUpperCase()}-`))
			return null
		ref = candidate
		canonicalPath = 'project'
	} else if (segments.length === 1 && segments[0] === 'tasks') {
		const candidate = url.searchParams.get('task')
		if (!candidate) return null
		ref = candidate
		canonicalPath = 'flat'
	} else if (
		(segments[0] === 'task' && segments.length === 2) ||
		(segments[0] === 'tasks' && segments.length === 2) ||
		(segments[0] === 'tasks' && segments[1] === 'tasks' && segments.length === 3)
	) {
		ref = decodeURIComponent(segments.at(-1) ?? '')
		canonicalPath = 'flat'
	} else {
		return null
	}

	if (!ref) return null
	const kind = classifyTaskRef(ref)
	if (kind === null) return null
	return {
		workspaceId: workspaceId && workspaceId.length > 0 ? workspaceId : null,
		ref,
		kind,
		canonicalPath
	}
}

/** Workspace-hint accessor for native push/switch decisions. */
export function deepLinkWorkspaceId(raw: string): string | null {
	return parseTaskDeepLink(raw)?.workspaceId ?? null
}

export { isTaskKey }

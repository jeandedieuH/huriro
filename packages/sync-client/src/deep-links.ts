export type HuriroDeepLinkTarget =
	| { readonly kind: 'inbox'; readonly href: '/(tabs)/inbox' }
	| { readonly kind: 'issue'; readonly id: string; readonly href: `/issue/${string}` }
	| { readonly kind: 'chat'; readonly channelId: string; readonly href: `/chat/${string}` }
	| { readonly kind: 'doc'; readonly slug: string; readonly href: `/doc/${string}` }
	| { readonly kind: 'database'; readonly id: string; readonly href: `/databases/${string}` }
	| { readonly kind: 'mail'; readonly conversationId: string; readonly href: `/mail/${string}` }
	| { readonly kind: 'meetings'; readonly href: '/meetings' }
	| { readonly kind: 'meeting'; readonly id: string; readonly href: `/meetings/${string}` }
	| { readonly kind: 'invite'; readonly token: string; readonly href: '/(auth)/sign-in' }
	| { readonly kind: 'ai'; readonly href: '/(tabs)/inbox' }
	| { readonly kind: 'share'; readonly href: '/share-intake' }
	| { readonly kind: 'approval'; readonly id: string; readonly href: '/(tabs)/inbox' }
	| {
			readonly kind: 'quick_action'
			readonly action: 'new_issue' | 'search' | 'voice_note' | 'toggle_dnd'
			readonly href: string
	  }

export interface PushNotificationHintPayload {
	readonly notificationId?: unknown
	readonly workspaceId?: unknown
	readonly entityType?: unknown
	readonly entityId?: unknown
	readonly deepLink?: unknown
}

function isValidSegment(segment: string): boolean {
	if (!segment || segment.length > 160) return false
	if (segment === '.' || segment === '..' || segment.includes('/') || segment.includes('\\')) return false
	return /^[a-zA-Z0-9._-]+$/.test(segment)
}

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
			routePath = `${hostPart}${parsed.pathname}`
		} else if (scheme === 'https:' || scheme === 'http:') {
			routePath = parsed.pathname
		} else {
			return null
		}
	}

	const parts = routePath
		.split('/')
		.map((p) => p.trim())
		.filter(Boolean)
	if (parts.length === 0) return null

	const section = parts[0]
	if (parts.length === 1) {
		if (section === 'inbox') return { kind: 'inbox', href: '/(tabs)/inbox' }
		if (section === 'ai') return { kind: 'ai', href: '/(tabs)/inbox' }
		if (section === 'meetings') return { kind: 'meetings', href: '/meetings' }
		if (section === 'share') return { kind: 'share', href: '/share-intake' }
		return null
	}

	const targetId = parts[1]
	if (!section || !targetId || !isValidSegment(targetId)) return null

	if (section === 'issues' || section === 'issue') {
		return { kind: 'issue', id: targetId, href: `/issue/${targetId}` }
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
		return { kind: 'approval', id: targetId, href: '/(tabs)/inbox' }
	}
	if (section === 'quick') {
		if (targetId === 'new_issue') {
			return { kind: 'quick_action', action: 'new_issue', href: '/(tabs)/tasks' }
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
	if (typeof data.deepLink === 'string') {
		const fromDeepLink = parseHuriroDeepLink(data.deepLink)
		if (fromDeepLink) return fromDeepLink
	}
	const entityType = typeof data.entityType === 'string' ? data.entityType : ''
	const entityId = typeof data.entityId === 'string' ? data.entityId : ''
	if (!entityId) return null

	if (entityType === 'issue') return parseHuriroDeepLink(`/issues/${entityId}`)
	if (entityType === 'chat_message' || entityType === 'chat_channel') {
		return parseHuriroDeepLink(`/chat/${entityId}`)
	}
	if (entityType === 'doc_page') return parseHuriroDeepLink(`/docs/${entityId}`)
	if (entityType === 'doc_database') return parseHuriroDeepLink(`/databases/${entityId}`)
	if (entityType === 'mail_conversation') return parseHuriroDeepLink(`/mail/${entityId}`)
	if (entityType === 'meeting' || entityType === 'chat_huddle') {
		return parseHuriroDeepLink(`/meetings/${entityId}`)
	}
	if (entityType === 'agent_approval') {
		return parseHuriroDeepLink(`/approvals/${entityId}`)
	}
	return null
}

/**
 * ADR-0037 Phase 4: arrival feedback for notifications. The notifications
 * collection is already replicated live — this hook diffs it and surfaces a
 * toast (with deep link) when a mention/assignment/DM arrives from someone
 * else. The initial hydrate is the baseline, never toasted; self-authored
 * events are skipped via actorId.
 */
import type { NotificationDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import { useEffect, useRef } from 'react'
import { getDesktopBridge, showDesktopNotificationViaBridge } from '@/lib/desktop-bridge'
import { navigateToChat, navigateToDestination, navigateToDoc, navigateToMail } from '@/lib/navigation'
import { useWorkspace } from '@/lib/workspace'
import { useDesktopNotificationsStore } from '@/stores/desktop-notifications-store'
import { useUiStore } from '@/stores/ui-store'

/** Kinds worth an immediate toast — everything else stays silent in the inbox. */
const TOASTED_KINDS = new Set([
	'task.assigned',
	'task.mentioned',
	'doc.mentioned',
	'chat.mentioned',
	'chat.dm',
	'mail.assigned',
	'mail.mentioned'
])

function deepLinkFor(n: NotificationDto, docSlug: string | undefined): (() => void) | undefined {
	const selectTask = useUiStore.getState().selectTask
	if (n.entityType === 'task') {
		return () => {
			navigateToDestination('tasks')
			selectTask(n.entityId, true)
		}
	}
	if (n.entityType === 'doc_page') {
		const deepLink = typeof n.metadata['deepLink'] === 'string' ? (n.metadata['deepLink'] as string) : null
		if (deepLink?.startsWith('/docs/')) {
			const rest = deepLink.slice('/docs/'.length)
			const [slug, hash] = rest.split('#', 2)
			return () => navigateToDoc(slug ?? '', hash)
		}
		const slug = typeof n.metadata['slug'] === 'string' ? (n.metadata['slug'] as string) : docSlug
		return slug ? () => navigateToDoc(slug) : () => navigateToDestination('docs')
	}
	if (n.entityType === 'mail_conversation') {
		return () => navigateToMail(n.entityId)
	}
	if (n.entityType === 'channel' || n.entityType === 'chat_channel') {
		return () => navigateToChat(n.entityId)
	}
	return undefined
}

function routePathFor(n: NotificationDto, docSlug: string | undefined): string {
	if (n.entityType === 'task') {
		return `/tasks?task=${encodeURIComponent(n.entityId)}`
	}
	if (n.entityType === 'doc_page') {
		const deepLink = typeof n.metadata['deepLink'] === 'string' ? (n.metadata['deepLink'] as string) : null
		if (deepLink?.startsWith('/docs/') && !deepLink.startsWith('//')) return deepLink
		const slug = typeof n.metadata['slug'] === 'string' ? (n.metadata['slug'] as string) : docSlug
		return slug ? `/docs/${encodeURIComponent(slug)}` : '/docs'
	}
	if (n.entityType === 'mail_conversation') {
		return `/mail?conversation=${encodeURIComponent(n.entityId)}`
	}
	if (n.entityType === 'channel' || n.entityType === 'chat_channel') {
		return `/chat?channel=${encodeURIComponent(n.entityId)}`
	}
	return '/inbox'
}

export function useNotificationArrivals(): void {
	const { currentUserId } = useWorkspace()
	const engine = useSyncEngine()
	const notifications = useCollectionItems(engine.collections.notifications)
	const seenIdsRef = useRef<Set<string> | null>(null)

	useEffect(() => {
		const unread = notifications.filter((n) => n.readAt === null && n.archivedAt === null)

		// First non-empty observation is the hydrate baseline — never toast it.
		if (seenIdsRef.current === null) {
			seenIdsRef.current = new Set(unread.map((n) => n.id))
			return
		}
		const seen = seenIdsRef.current
		const arrivals = unread.filter((n) => !seen.has(n.id))
		for (const n of unread) seen.add(n.id)

		for (const n of arrivals) {
			if (!TOASTED_KINDS.has(n.kind)) continue
			// Self-echo: my own action caused this (e.g. self-assign) — skip.
			if (n.actorId !== null && n.actorId === currentUserId) continue

			const docSlug = engine.collections.docPages.get(n.entityId)?.slug
			const onOpen = deepLinkFor(n, docSlug)
			const isDesktop = getDesktopBridge() !== null
			const isUnfocused = document.hidden || (typeof document.hasFocus === 'function' && !document.hasFocus())

			// Electron desktop: route through native OS Notification when hidden or unfocused.
			if (isDesktop && isUnfocused && useDesktopNotificationsStore.getState().enabled) {
				void showDesktopNotificationViaBridge({
					title: n.title,
					body: n.body,
					routePath: routePathFor(n, docSlug),
					urgent: n.kind === 'chat.dm' || n.kind.endsWith('.mentioned')
				})
				continue
			}

			// ADR-0037: tab hidden + user opted in → system notification instead
			// of an in-app toast nobody would see. tag = notification id so the
			// browser dedupes across tabs; the toast still fires when visible.
			if (document.hidden && useDesktopNotificationsStore.getState().enabled) {
				void showDesktopNotification(n, onOpen)
				continue
			}

			useUiStore.getState().pushToast({
				tone: 'default',
				title: n.title,
				description: n.body || undefined,
				...(onOpen ? { actionLabel: t('notifications.arrival.open'), onAction: onOpen } : {})
			})
		}
	}, [notifications, currentUserId, engine])
}

/**
 * Show a system notification for an arrival. Prefers the service-worker
 * registration (required on Android Chrome, better tab-dedupe behavior) and
 * falls back to the plain Notification constructor. Clicking focuses the tab
 * and runs the deep link.
 */
async function showDesktopNotification(n: NotificationDto, onOpen: (() => void) | undefined): Promise<void> {
	if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return
	const options: NotificationOptions = {
		body: n.body,
		tag: n.id,
		icon: '/favicon.svg'
	}
	try {
		const reg = await navigator.serviceWorker?.getRegistration()
		if (reg) {
			await reg.showNotification(n.title, options)
			return
		}
	} catch {
		// Fall through to the plain constructor.
	}
	try {
		const notification = new Notification(n.title, options)
		notification.onclick = () => {
			window.focus()
			onOpen?.()
			notification.close()
		}
	} catch {
		// Some platforms (iOS Safari) expose Notification but throw on construction.
	}
}

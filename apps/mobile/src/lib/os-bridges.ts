import {
	buildInboxApprovalsWidgetSnapshot,
	buildMyWorkWidgetSnapshot,
	type HuriroSyncEngine,
	type InboxApprovalsWidgetSnapshot,
	MOBILE_QUICK_ACTIONS,
	type MobileQuickActionId,
	type MyWorkWidgetSnapshot,
	type ReplicaStorage,
	resolveQuickAction,
	WIDGET_SNAPSHOT_KEYS
} from '@huriro/sync-client'

type ExpoQuickActionsModule = {
	setItems?: (
		items: ReadonlyArray<{
			id: string
			title: string
			subtitle?: string
			icon?: string
		}>
	) => Promise<void> | void
	addListener?: (cb: (action: { id?: string }) => void) => { remove?: () => void }
	initial?: { id?: string } | undefined
}

let cachedQuickActions: ExpoQuickActionsModule | null | undefined

async function getQuickActionsModule(): Promise<ExpoQuickActionsModule | null> {
	if (cachedQuickActions !== undefined) return cachedQuickActions
	try {
		const modName = 'expo-quick-actions'
		const loaded = (await import(modName)) as ExpoQuickActionsModule
		cachedQuickActions = loaded
		return loaded
	} catch {
		cachedQuickActions = null
		return null
	}
}

/**
 * Registers App Icon Quick Actions (`New Issue`, `Search`, `Record Voice Note`, `Toggle DND`)
 * and routes taps through `resolveQuickAction` (§6.5).
 */
export function registerAppQuickActions(onAction: (actionId: MobileQuickActionId) => void): () => void {
	let sub: { remove?: () => void } | undefined
	let disposed = false

	void getQuickActionsModule().then((mod) => {
		if (disposed || !mod) return
		try {
			void mod.setItems?.(
				MOBILE_QUICK_ACTIONS.map((item) => ({
					id: item.id,
					title: item.title,
					subtitle: item.subtitle,
					icon: item.icon
				}))
			)
			if (mod.initial?.id) {
				const resolved = resolveQuickAction(mod.initial.id)
				if (resolved) onAction(mod.initial.id as MobileQuickActionId)
			}
			sub = mod.addListener?.((action) => {
				if (!action.id) return
				const resolved = resolveQuickAction(action.id)
				if (resolved) onAction(action.id as MobileQuickActionId)
			})
		} catch {
			// Ignore when running outside native build (Expo Go / unit tests).
		}
	})

	return () => {
		disposed = true
		sub?.remove?.()
	}
}

export interface PublishedWidgetSnapshots {
	readonly myWork: MyWorkWidgetSnapshot
	readonly inboxApprovals: InboxApprovalsWidgetSnapshot
}

/**
 * Computes sanitized Home Screen widget snapshots (`My Work Today` and `Inbox & Approvals`)
 * from the local SQLite replica and persists them under `WIDGET_SNAPSHOT_KEYS` (§6.5).
 */
export async function publishWidgetSnapshots(args: {
	readonly engine: HuriroSyncEngine
	readonly storage: ReplicaStorage
	readonly workspaceName: string
	readonly pendingApprovalsCount?: number
}): Promise<PublishedWidgetSnapshots> {
	const issues = args.engine.collections.issues.toArray
	const notifications = args.engine.collections.notifications.toArray
	const nowIso = new Date().toISOString()

	const myWork = buildMyWorkWidgetSnapshot({
		issues,
		currentUserId: args.engine.currentUserId,
		workspaceName: args.workspaceName,
		nowIso
	})

	const inboxApprovals = buildInboxApprovalsWidgetSnapshot({
		notifications,
		pendingApprovalsCount: args.pendingApprovalsCount ?? 0,
		workspaceName: args.workspaceName,
		nowIso
	})

	await Promise.all([
		args.storage.set(WIDGET_SNAPSHOT_KEYS.myWork, JSON.stringify(myWork)),
		args.storage.set(WIDGET_SNAPSHOT_KEYS.inboxApprovals, JSON.stringify(inboxApprovals))
	])

	return { myWork, inboxApprovals }
}

export async function readWidgetSnapshots(storage: ReplicaStorage): Promise<{
	readonly myWork: MyWorkWidgetSnapshot | null
	readonly inboxApprovals: InboxApprovalsWidgetSnapshot | null
}> {
	const [rawMyWork, rawInbox] = await Promise.all([
		storage.get(WIDGET_SNAPSHOT_KEYS.myWork),
		storage.get(WIDGET_SNAPSHOT_KEYS.inboxApprovals)
	])
	let myWork: MyWorkWidgetSnapshot | null = null
	let inboxApprovals: InboxApprovalsWidgetSnapshot | null = null
	try {
		if (rawMyWork) myWork = JSON.parse(rawMyWork) as MyWorkWidgetSnapshot
	} catch {
		myWork = null
	}
	try {
		if (rawInbox) inboxApprovals = JSON.parse(rawInbox) as InboxApprovalsWidgetSnapshot
	} catch {
		inboxApprovals = null
	}
	return { myWork, inboxApprovals }
}

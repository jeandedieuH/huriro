/**
 * Thin feature-detection adapter for the Electron desktop bridge (ADR-0044,
 * desktop-app-plan.md §2.4).
 *
 * Imports ONLY from `@huriro/contracts/desktop` so `apps/platform` never
 * imports from `apps/desktop` (preserving `dependency-cruiser` app isolation).
 * Every helper degrades to a safe no-op on browsers and installed PWAs.
 */
import {
	type DesktopCallPipAction,
	type DesktopCallPipState,
	type DesktopDeepLink,
	type DesktopIdleState,
	type DesktopNotificationActionEvent,
	type DesktopNotificationInput,
	type DesktopNotificationReplyEvent,
	type DesktopQuickCaptureDraft,
	type DesktopTitleBarTheme,
	desktopDeepLinkToPath,
	type HuriroDesktopBridge
} from '@huriro/contracts/desktop'

declare global {
	interface Window {
		huriroDesktop?: HuriroDesktopBridge
	}
}

/** Returns the injected Electron bridge when running inside Huriro Desktop, else `null`. */
export function getDesktopBridge(): HuriroDesktopBridge | null {
	if (typeof window === 'undefined') return null
	return window.huriroDesktop ?? null
}

/** True when executing inside the Huriro Electron shell. */
export function isDesktopApp(): boolean {
	return getDesktopBridge() !== null
}

/** Forward light/dark theme changes to native window controls (no-op on web). */
export function syncDesktopTitleBarTheme(theme: DesktopTitleBarTheme): void {
	const bridge = getDesktopBridge()
	if (!bridge) return
	void bridge.setTitleBarTheme(theme).catch(() => {})
}

/** Update the OS dock/taskbar/tray unread badge count (no-op on web). */
export function setDesktopBadgeCount(count: number): void {
	const bridge = getDesktopBridge()
	if (!bridge) return
	void bridge.setBadgeCount(Math.max(0, Math.floor(count))).catch(() => {})
}

/** Show a native OS notification through Electron when running on desktop. */
export async function showDesktopNotificationViaBridge(input: DesktopNotificationInput): Promise<boolean> {
	const bridge = getDesktopBridge()
	if (!bridge) return false
	try {
		await bridge.showNotification(input)
		return true
	} catch {
		return false
	}
}

/** Sync Chromium spellcheck language with the active UI locale (no-op on web). */
export function syncDesktopSpellcheckLocale(locale: string): void {
	const bridge = getDesktopBridge()
	if (!bridge) return
	void bridge.setSpellcheckLocale(locale).catch(() => {})
}

/** Trigger native Electron printing when available (returns false on web). */
export function printDesktopPage(): boolean {
	const bridge = getDesktopBridge()
	if (!bridge) return false
	void bridge.printCurrentPage().catch(() => {})
	return true
}

/** Notify Electron when a call starts/ends to hold display sleep prevention (no-op on web). */
export function setDesktopCallActive(active: boolean): void {
	const bridge = getDesktopBridge()
	if (!bridge) return
	void bridge.setCallActive(active).catch(() => {})
}

/** Notify Electron when the current tab has unsaved/dirty edits so hibernation skips it (no-op on web). */
export function setDesktopDirtyState(dirty: boolean): void {
	const bridge = getDesktopBridge()
	if (!bridge) return
	void bridge.setDirtyState(dirty).catch(() => {})
}

/** Push the active call snapshot for the floating PiP mini-bar (no-op on web). */
export function updateDesktopCallPipState(state: DesktopCallPipState): void {
	const bridge = getDesktopBridge()
	if (!bridge) return
	void bridge.updateCallPipState(state).catch(() => {})
}

/** Subscribe to media actions emitted by the floating PiP bar or global mute shortcut. */
export function subscribeDesktopCallPipAction(handler: (action: DesktopCallPipAction) => void): () => void {
	const bridge = getDesktopBridge()
	if (!bridge) return () => {}
	return bridge.onCallPipAction(handler)
}

/** Subscribe to coarse OS idle-state transitions (`active | idle | locked`) on desktop. */
export function subscribeDesktopIdleState(handler: (state: DesktopIdleState) => void): () => void {
	const bridge = getDesktopBridge()
	if (!bridge) return () => {}
	return bridge.onIdleStateChange(handler)
}

/** Subscribe to inline quick-reply submissions from native OS notifications. */
export function subscribeDesktopNotificationReply(
	handler: (event: DesktopNotificationReplyEvent) => void
): () => void {
	const bridge = getDesktopBridge()
	if (!bridge) return () => {}
	return bridge.onNotificationReply(handler)
}

/** Subscribe to one-click notification actions (R2 approvals, waiting-room knocks). */
export function subscribeDesktopNotificationAction(
	handler: (event: DesktopNotificationActionEvent) => void
): () => void {
	const bridge = getDesktopBridge()
	if (!bridge) return () => {}
	return bridge.onNotificationAction(handler)
}

/** Subscribe to offline Quick Capture drafts flushed by the desktop main process on reconnect. */
export function subscribeDesktopCaptureQueueFlush(
	handler: (drafts: readonly DesktopQuickCaptureDraft[]) => void
): () => void {
	const bridge = getDesktopBridge()
	if (!bridge) return () => {}
	return bridge.onFlushCaptureQueue(handler)
}

/** Read pending offline Quick Capture drafts scoped to the current server (empty array on web). */
export async function listDesktopCaptureQueue(): Promise<readonly DesktopQuickCaptureDraft[]> {
	const bridge = getDesktopBridge()
	if (!bridge) return []
	try {
		return await bridge.listCaptureQueue()
	} catch {
		return []
	}
}

/** Acknowledge and remove a flushed Quick Capture draft from the encrypted local queue. */
export async function ackDesktopCaptureDraft(draftId: string): Promise<void> {
	const bridge = getDesktopBridge()
	if (!bridge) return
	try {
		await bridge.ackCaptureDraft({ draftId })
	} catch {
		// Safe no-op if already removed or offline.
	}
}

/** Resolve a validated desktop deep link to an in-app relative route path. */
export function resolveDesktopDeepLinkPath(link: DesktopDeepLink): string | null {
	return desktopDeepLinkToPath(link)
}

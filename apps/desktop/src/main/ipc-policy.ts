/**
 * Pure IPC sender authorization and TypeBox payload validation
 * (desktop-app-plan.md §4.4).
 *
 * Kept free of Electron runtime imports so unit tests run cleanly under
 * `bun test` without triggering Electron's binary download hook.
 */
import { DESKTOP_IPC_CHANNELS, DESKTOP_SHELL_IPC_CHANNELS } from '@huriro/contracts/desktop'
import type { TSchema } from 'typebox'
import { Value } from 'typebox/value'
import { isTrustedOriginUrl } from './navigation-policy'

const HOSTED_CHANNELS: ReadonlySet<string> = new Set(Object.values(DESKTOP_IPC_CHANNELS))
const SHELL_CHANNELS: ReadonlySet<string> = new Set(Object.values(DESKTOP_SHELL_IPC_CHANNELS))

function isExactLocalShellUrl(senderUrl: string, localShellUrl: string): boolean {
	try {
		const sender = new URL(senderUrl)
		const shell = new URL(localShellUrl)
		return (
			sender.protocol === shell.protocol && sender.host === shell.host && sender.pathname === shell.pathname
		)
	} catch {
		return false
	}
}

/**
 * Pure sender authorization check. Privileged shell channels are rejected from
 * hosted origins; hosted channels are rejected from third-party, malformed, or
 * mismatched origins.
 */
export function authorizeIpcSender(input: {
	readonly senderUrl: string | undefined
	readonly channel: string
	readonly localShellUrl: string
	readonly trustedOrigin: string | null
}): boolean {
	const { senderUrl, channel, localShellUrl, trustedOrigin } = input
	if (!senderUrl) return false

	if (SHELL_CHANNELS.has(channel)) {
		return isExactLocalShellUrl(senderUrl, localShellUrl)
	}
	if (HOSTED_CHANNELS.has(channel)) {
		return isTrustedOriginUrl(senderUrl, trustedOrigin)
	}
	return false
}

/** Runtime payload guard backed by TypeBox (`Value.Check`). */
export function assertValidPayload<T>(schema: TSchema, value: unknown, channel: string): T {
	if (!Value.Check(schema, value)) {
		throw new Error(`Invalid IPC payload for ${channel}`)
	}
	return value as T
}

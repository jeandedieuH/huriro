/**
 * Pure IPC sender authorization and TypeBox payload validation
 * (desktop-app-plan.md §4.4).
 *
 * Kept free of Electron runtime imports so unit tests run cleanly under
 * `bun test` without triggering Electron's binary download hook.
 */
import {
	DESKTOP_IPC_CHANNELS,
	DESKTOP_SHELL_IPC_CHANNELS,
	type DesktopServerProfile
} from '@huriro/contracts/desktop'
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
 * Resolve the registered `serverId` strictly from the verified sender URL origin.
 * Never trust a payload-supplied `serverId` for cross-server isolation.
 */
export function resolveSenderServerId(
	senderUrl: string | undefined,
	servers: readonly DesktopServerProfile[]
): string | null {
	if (!senderUrl) return null
	for (const server of servers) {
		if (isTrustedOriginUrl(senderUrl, server.origin)) {
			return server.id
		}
	}
	return null
}

/**
 * Pure sender authorization check. Privileged shell channels are rejected from
 * hosted origins; hosted channels are rejected from third-party, malformed, or
 * mismatched origins. Supports warm multi-server views via `trustedOrigins`.
 */
export function authorizeIpcSender(input: {
	readonly senderUrl: string | undefined
	readonly channel: string
	readonly localShellUrl: string
	readonly trustedOrigin?: string | null
	readonly trustedOrigins?: readonly string[]
}): boolean {
	const { senderUrl, channel, localShellUrl, trustedOrigin, trustedOrigins } = input
	if (!senderUrl) return false

	if (SHELL_CHANNELS.has(channel)) {
		return isExactLocalShellUrl(senderUrl, localShellUrl)
	}
	if (HOSTED_CHANNELS.has(channel)) {
		if (trustedOrigin && isTrustedOriginUrl(senderUrl, trustedOrigin)) return true
		if (trustedOrigins?.some((origin) => isTrustedOriginUrl(senderUrl, origin))) {
			return true
		}
		return false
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

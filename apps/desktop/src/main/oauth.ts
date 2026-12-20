/**
 * System-browser OAuth launcher & `huriro://auth/callback` coordinator
 * (desktop-app-plan.md §3.7).
 */
import { randomBytes } from 'node:crypto'
import type {
	DesktopAuthCallbackPayload,
	DesktopDeepLink,
	DesktopExternalAuthInput
} from '@huriro/contracts/desktop'
import { shell } from 'electron'
import { buildDesktopAuthStartUrl, createPendingAuthRegistry } from './oauth-policy'

export interface DesktopOAuthController {
	startExternalAuth(input: DesktopExternalAuthInput): Promise<void>
	handleAuthCallback(link: Extract<DesktopDeepLink, { kind: 'auth-callback' }>): Promise<boolean>
}

export function createDesktopOAuthController(deps: {
	readonly allowLocalHttp: boolean
	readonly getActiveServer: () => { readonly id: string; readonly origin: string } | null
	readonly onDispatchCallback: (serverId: string, payload: DesktopAuthCallbackPayload) => Promise<void>
}): DesktopOAuthController {
	const registry = createPendingAuthRegistry()

	return {
		async startExternalAuth(input) {
			const active = deps.getActiveServer()
			if (!active) {
				throw new Error('No active server configured for external sign-in')
			}
			const state = randomBytes(24).toString('base64url')
			const startUrl = buildDesktopAuthStartUrl({
				origin: active.origin,
				provider: input.provider,
				state,
				redirectPath: input.redirectPath,
				allowLocalHttp: deps.allowLocalHttp
			})
			if (!startUrl) {
				throw new Error('Active server origin is not permitted for external sign-in')
			}
			registry.register({
				state,
				serverId: active.id,
				origin: active.origin
			})
			await shell.openExternal(startUrl)
		},

		async handleAuthCallback(link) {
			const match = registry.consume(link.state)
			if (!match) return false
			await deps.onDispatchCallback(match.serverId, {
				code: link.code,
				state: link.state
			})
			return true
		}
	}
}

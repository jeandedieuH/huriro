import { createMobileEnv } from '@huriro/env/mobile'

const env = createMobileEnv({
	EXPO_PUBLIC_API_URL: process.env['EXPO_PUBLIC_API_URL'],
	EXPO_PUBLIC_WS_URL: process.env['EXPO_PUBLIC_WS_URL']
})

const CLOUD_DEFAULT_SERVER_URL = 'https://app.huriro.xyz'
const LOCAL_DEFAULT_SERVER_URL = 'http://localhost:3001'

function isProductionBundle(): boolean {
	if (typeof process !== 'undefined' && process.env['NODE_ENV'] === 'production') {
		return true
	}
	const maybeDev = (globalThis as { __DEV__?: unknown }).__DEV__
	return typeof maybeDev === 'boolean' && !maybeDev
}

export function defaultServerUrl(): string {
	if (env.EXPO_PUBLIC_API_URL) return env.EXPO_PUBLIC_API_URL
	return isProductionBundle() ? CLOUD_DEFAULT_SERVER_URL : LOCAL_DEFAULT_SERVER_URL
}

export function deriveWsUrl(serverUrl: string): string {
	if (env.EXPO_PUBLIC_WS_URL) return env.EXPO_PUBLIC_WS_URL
	try {
		const url = new URL(serverUrl)
		const proto = url.protocol === 'https:' ? 'wss:' : 'ws:'
		return `${proto}//${url.host}/ws`
	} catch {
		return 'ws://localhost:3005/ws'
	}
}

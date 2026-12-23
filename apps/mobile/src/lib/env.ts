import { createMobileEnv } from '@huriro/env/mobile'

const env = createMobileEnv({
	EXPO_PUBLIC_API_URL: process.env['EXPO_PUBLIC_API_URL'],
	EXPO_PUBLIC_WS_URL: process.env['EXPO_PUBLIC_WS_URL']
})

const CLOUD_DEFAULT_SERVER_URL = 'https://app.huriro.xyz'

/**
 * The deployed Cloud API is the default in every build, including development
 * builds. Local/self-hosted servers remain available through
 * `EXPO_PUBLIC_API_URL` or the in-app server switcher.
 */
export function defaultServerUrl(): string {
	return env.EXPO_PUBLIC_API_URL ?? CLOUD_DEFAULT_SERVER_URL
}

export function deriveWsUrl(serverUrl: string): string {
	if (env.EXPO_PUBLIC_WS_URL) return env.EXPO_PUBLIC_WS_URL
	try {
		const url = new URL(serverUrl)
		const proto = url.protocol === 'https:' ? 'wss:' : 'ws:'
		return `${proto}//${url.host}/ws`
	} catch {
		const cloud = new URL(CLOUD_DEFAULT_SERVER_URL)
		return `wss://${cloud.host}/ws`
	}
}

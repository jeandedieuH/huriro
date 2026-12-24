import type { AxiosResponse, InternalAxiosRequestConfig } from 'axios'
import { afterEach, describe, expect, it } from 'vitest'
import { api } from './http'
import { bootstrapWorkspace, createLiveApiBridge, parseFeatureFlagsResponse } from './sync-bootstrap'

const originalAdapter = api.defaults.adapter

afterEach(() => {
	if (originalAdapter !== undefined) api.defaults.adapter = originalAdapter
})

describe('parseFeatureFlagsResponse', () => {
	it('parses the server keyed flag map into booleans', () => {
		expect(
			parseFeatureFlagsResponse({
				whiteboards: { enabled: true, rollout: 100 },
				whiteboards_ai: { enabled: false, rollout: 0 }
			})
		).toEqual({
			whiteboards: true,
			whiteboards_ai: false
		})
	})

	it('parses flat boolean maps and legacy flags arrays', () => {
		expect(parseFeatureFlagsResponse({ whiteboards: true, other: false })).toEqual({
			whiteboards: true,
			other: false
		})
		expect(
			parseFeatureFlagsResponse({
				flags: [
					{ key: 'whiteboards', enabled: true },
					{ key: 'whiteboards_import', enabled: false }
				]
			})
		).toEqual({
			whiteboards: true,
			whiteboards_import: false
		})
	})

	it('returns an empty map for empty, null, or undefined inputs', () => {
		expect(parseFeatureFlagsResponse(null)).toEqual({})
		expect(parseFeatureFlagsResponse(undefined)).toEqual({})
		expect(parseFeatureFlagsResponse({})).toEqual({})
		expect(parseFeatureFlagsResponse('invalid')).toEqual({})
	})
})

describe('mail image proxy client', () => {
	it('fetches remote images with credentials, workspace header, and blob response type', async () => {
		const calls: InternalAxiosRequestConfig[] = []
		const imageBlob = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' })
		api.defaults.adapter = async (config): Promise<AxiosResponse> => {
			calls.push(config)
			return { status: 200, statusText: 'OK', headers: {}, config, data: imageBlob }
		}

		const bridge = createLiveApiBridge('11111111-1111-7111-8111-111111111111')
		const result = await bridge.fetchMailImage('https://cdn.example.com/logo.png?x=1&y=2')

		expect(result).toBe(imageBlob)
		const seen = calls[0]
		expect(seen).toBeDefined()
		expect(seen?.url).toBe('/api/v1/mail/image-proxy')
		expect(seen?.method).toBe('get')
		expect(seen?.params).toEqual({ url: 'https://cdn.example.com/logo.png?x=1&y=2' })
		expect(seen?.responseType).toBe('blob')
		expect(seen?.headers.get('x-workspace-id')).toBe('11111111-1111-7111-8111-111111111111')
		expect(seen?.headers.get('x-huriro-client')).toBe('huriro-web')
	})

	it('rejects when the image proxy returns an error status', async () => {
		api.defaults.adapter = async (config): Promise<AxiosResponse> => ({
			status: 502,
			statusText: 'Bad Gateway',
			headers: {},
			config,
			data: new Blob(['failed'], { type: 'application/problem+json' })
		})
		const bridge = createLiveApiBridge('11111111-1111-7111-8111-111111111111')
		await expect(bridge.fetchMailImage('https://cdn.example.com/broken.png')).rejects.toThrow(
			'Mail image proxy failed (502)'
		)
	})
})

describe('bootstrapWorkspace auth & onboarding gates', () => {
	it('returns OnboardingRequired with canCreateWorkspace=false when creation is restricted', async () => {
		api.defaults.adapter = async (config): Promise<AxiosResponse> => {
			if (config.url === '/api/v1/workspaces/current') {
				return {
					status: 200,
					statusText: 'OK',
					headers: {},
					config,
					data: { data: [], capabilities: { canCreateWorkspace: false } }
				}
			}
			if (config.url === '/api/auth/get-session') {
				return {
					status: 200,
					statusText: 'OK',
					headers: {},
					config,
					data: { user: { id: 'u-1', email: 'ada@huriro.xyz', name: 'Ada Lovelace' } }
				}
			}
			if (config.url === '/api/v1/setup/status') {
				return {
					status: 200,
					statusText: 'OK',
					headers: {},
					config,
					data: { configured: true, mode: 'selfhost' }
				}
			}
			return { status: 404, statusText: 'Not Found', headers: {}, config, data: {} }
		}

		const result = await bootstrapWorkspace()
		expect(result).toEqual({
			kind: 'onboarding',
			needsSetup: false,
			canCreateWorkspace: false,
			user: { id: 'u-1', email: 'ada@huriro.xyz', name: 'Ada Lovelace' }
		})
	})

	it('returns AuthRequired with authError on 403 account_suspended instead of offline preview', async () => {
		api.defaults.adapter = async (config): Promise<AxiosResponse> => ({
			status: 403,
			statusText: 'Forbidden',
			headers: {},
			config,
			data: { code: 'account_suspended', detail: 'Account has been suspended' }
		})

		const result = await bootstrapWorkspace()
		expect(result).toEqual({
			kind: 'auth',
			needsSetup: false,
			socialProviders: [],
			authError: 'Account has been suspended'
		})
	})
})

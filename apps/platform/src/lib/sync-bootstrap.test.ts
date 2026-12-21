import type { AxiosResponse } from 'axios'
import { afterEach, describe, expect, it } from 'vitest'
import { api } from './http'
import { bootstrapWorkspace, parseFeatureFlagsResponse } from './sync-bootstrap'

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

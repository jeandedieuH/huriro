import { describe, expect, test } from 'bun:test'
import { createMarketingEnv, marketingSchemas } from './index'

describe('createMarketingEnv', () => {
	test('applies production defaults when nothing is set', () => {
		const env = createMarketingEnv({})
		expect(env.VITE_SITE_URL).toBe('https://huriro.xyz')
		expect(env.VITE_PLATFORM_URL).toBe('https://app.huriro.xyz')
		expect(env.VITE_DOCS_URL).toBe('https://docs.huriro.xyz')
		expect(env.VITE_GET_URL).toBe('https://get.huriro.xyz')
		expect(env.VITE_REPO_URL).toBe('https://github.com/jeandedieuH/huriro')
		expect(env.VITE_CONTACT_EMAIL).toBe('support@huriro.xyz')
		expect(env.VITE_PRIVACY_EMAIL).toBe('support@prestigetech.dev')
	})

	test('OpenPanel vars are optional and empty strings collapse to undefined', () => {
		const env = createMarketingEnv({ VITE_OPENPANEL_CLIENT_ID: '' })
		expect(env.VITE_OPENPANEL_CLIENT_ID).toBeUndefined()
		expect(env.VITE_OPENPANEL_SCRIPT_URL).toBeUndefined()
		expect(env.VITE_OPENPANEL_API_URL).toBeUndefined()
	})

	test('rejects malformed urls and emails', () => {
		expect(() => createMarketingEnv({ VITE_SITE_URL: 'not a url' })).toThrow()
		expect(() => createMarketingEnv({ VITE_CONTACT_EMAIL: 'nope' })).toThrow()
		expect(() => createMarketingEnv({ VITE_PRIVACY_EMAIL: 'nope' })).toThrow()
	})

	test('every schema carries a description', () => {
		for (const [key, schema] of Object.entries(marketingSchemas)) {
			expect(schema.meta()?.description, key).toBeTruthy()
		}
	})
})

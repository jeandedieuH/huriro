import { describe, expect, test } from 'bun:test'
import { createDocsEnv, docsSchemas } from './index'

describe('createDocsEnv', () => {
	test('applies production defaults when nothing is set', () => {
		const env = createDocsEnv({})
		expect(env.VITE_SITE_URL).toBe('https://docs.huriro.app')
		expect(env.VITE_MARKETING_URL).toBe('https://huriro.app')
		expect(env.VITE_PLATFORM_URL).toBe('https://platform.huriro.app')
		expect(env.VITE_REPO_URL).toBe('https://github.com/jeandedieuH/huriro')
	})

	test('rejects malformed urls', () => {
		expect(() => createDocsEnv({ VITE_SITE_URL: 'not a url' })).toThrow()
	})

	test('every schema carries a description', () => {
		for (const [key, schema] of Object.entries(docsSchemas)) {
			expect(schema.meta()?.description, key).toBeTruthy()
		}
	})
})

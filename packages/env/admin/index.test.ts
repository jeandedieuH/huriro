import { describe, expect, test } from 'bun:test'
import { adminSchemas, createAdminEnv } from './index'

describe('createAdminEnv', () => {
	test('applies safe defaults when unset', () => {
		const env = createAdminEnv({})
		expect(env.VITE_API_URL).toBeUndefined()
		expect(env.VITE_ADMIN_ENV_LABEL).toBe('HURIRO CLOUD ADMIN')
	})

	test('treats empty strings as undefined and validates URL', () => {
		const env = createAdminEnv({ VITE_API_URL: '' })
		expect(env.VITE_API_URL).toBeUndefined()
		expect(() => createAdminEnv({ VITE_API_URL: 'not-a-url' })).toThrow()
	})

	test('every schema carries a description', () => {
		for (const [key, schema] of Object.entries(adminSchemas)) {
			expect(schema.meta()?.description, key).toBeTruthy()
		}
	})
})

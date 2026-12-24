import { describe, expect, test } from 'bun:test'
import { createRandomId } from './random-id'

const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

function fillWithAb(bytes: Uint8Array): Uint8Array {
	bytes.fill(0xab)
	return bytes
}

describe('createRandomId', () => {
	test('prefers crypto.randomUUID when available', () => {
		const id = createRandomId({
			crypto: {
				randomUUID: () => '11111111-1111-4111-8111-111111111111',
				getRandomValues: () => {
					throw new Error('getRandomValues should not be called')
				}
			}
		})
		expect(id).toBe('11111111-1111-4111-8111-111111111111')
	})

	test('falls back to crypto.getRandomValues when randomUUID is missing', () => {
		const id = createRandomId({ crypto: { getRandomValues: fillWithAb } })
		expect(id).toBe('abababab-abab-4bab-abab-abababababab')
		expect(id).toMatch(UUID_V4_RE)
	})

	test('falls back to getRandomValues when randomUUID throws', () => {
		const id = createRandomId({
			crypto: {
				randomUUID: () => {
					throw new TypeError('crypto.randomUUID is not a function')
				},
				getRandomValues: fillWithAb
			}
		})
		expect(id).toBe('abababab-abab-4bab-abab-abababababab')
	})

	test('generates a UUID v4 without any WebCrypto implementation', () => {
		expect(createRandomId({ crypto: undefined })).toMatch(UUID_V4_RE)
	})
})

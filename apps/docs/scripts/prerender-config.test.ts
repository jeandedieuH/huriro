// @vitest-environment node
import { describe, expect, test } from 'vitest'
import viteConfig from '../vite.config'

describe('prerender preview config', () => {
	test('binds the internal preview server to the IPv4 loopback', () => {
		// CI/container loopback resolution is unreliable for `localhost`; this
		// pins the address TanStack Start fetches during static prerendering.
		expect(viteConfig.preview?.host).toBe('127.0.0.1')
	})
})

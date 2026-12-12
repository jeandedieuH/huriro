import { describe, expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { getRandomValues } from '../lib/lib0-webcrypto-shim'

/**
 * Regression tests for the Metro `lib0/webcrypto` resolution failure:
 * yjs → lib0/random → lib0/webcrypto resolves through lib0's `react-native`
 * export condition to a file requiring the uninstallable `isomorphic-webcrypto`
 * package, which used to fail the entire Android/iOS bundle with a Metro 500.
 */

interface MetroResolution {
	type: string
	filePath?: string
}

interface MetroResolverContext {
	originModulePath: string
	resolveRequest: () => MetroResolution
}

interface MetroConfigLike {
	resolver: {
		resolveRequest?: (
			context: MetroResolverContext,
			moduleName: string,
			platform: string
		) => MetroResolution | null
	}
}

const UPSTREAM_SENTINEL: MetroResolution = { type: 'sourceFile', filePath: 'upstream-result' }

// Minimal context shape Metro (and the uniwind wrapper chained around ours) actually reads.
function createResolverContext(): MetroResolverContext {
	return {
		originModulePath: 'node_modules/.bun/lib0@0.2.120/node_modules/lib0/random.js',
		resolveRequest: () => UPSTREAM_SENTINEL
	}
}

async function loadMetroConfig(): Promise<MetroConfigLike> {
	// Non-literal specifier on purpose: metro.config.js is plain JS without declarations,
	// and TS only skips module resolution (typing the import as `any`) for non-literal specifiers.
	const metroConfigPath = '../../metro.config.js'
	const mod = (await import(metroConfigPath)) as {
		default: MetroConfigLike | Promise<MetroConfigLike>
	}
	const config = mod.default
	return typeof (config as Promise<MetroConfigLike>).then === 'function'
		? await config
		: (config as MetroConfigLike)
}

describe('metro lib0/webcrypto resolution redirect', () => {
	test('android and ios resolve lib0/webcrypto to the on-disk shim, web passes through', async () => {
		const config = await loadMetroConfig()
		const resolveRequest = config.resolver.resolveRequest
		expect(typeof resolveRequest).toBe('function')
		if (!resolveRequest) return

		for (const platform of ['android', 'ios']) {
			const resolution = resolveRequest(createResolverContext(), 'lib0/webcrypto', platform)
			expect(resolution?.type).toBe('sourceFile')
			expect(resolution?.filePath).toContain('lib0-webcrypto-shim.ts')
			// Metro hands this path straight to the transformer — a missing file would be a silent regression.
			expect(existsSync(resolution?.filePath ?? '')).toBe(true)
		}

		// Web must keep lib0's `browser` export condition (real WebCrypto) — the shim is native-only.
		const webResolution = resolveRequest(createResolverContext(), 'lib0/webcrypto', 'web')
		expect(webResolution).toBe(UPSTREAM_SENTINEL)
	})

	test('unrelated modules are delegated upstream untouched', async () => {
		const config = await loadMetroConfig()
		const resolveRequest = config.resolver.resolveRequest
		if (!resolveRequest) throw new Error('resolveRequest missing')

		const resolution = resolveRequest(createResolverContext(), 'yjs', 'android')
		// uniwind's wrapper post-processes resolutions, so only a pass-through shape is asserted.
		expect(resolution).toBe(UPSTREAM_SENTINEL)
	})
})

describe('lib0-webcrypto-shim runtime behavior', () => {
	function withCryptoReplaced<T>(cryptoImpl: unknown, run: () => T): T {
		const original = Object.getOwnPropertyDescriptor(globalThis, 'crypto')
		try {
			Object.defineProperty(globalThis, 'crypto', {
				value: cryptoImpl,
				configurable: true,
				writable: true
			})
			return run()
		} finally {
			if (original) {
				Object.defineProperty(globalThis, 'crypto', original)
			} else {
				delete (globalThis as Record<string, unknown>)['crypto']
			}
		}
	}

	test('delegates to the current globalThis.crypto.getRandomValues at call time', () => {
		// Swapping crypto AFTER module evaluation must still be honored — this is what
		// makes the shim immune to import ordering with the crypto polyfill.
		withCryptoReplaced(
			{
				getRandomValues: <T extends ArrayBufferView>(array: T): T => {
					new Uint8Array(array.buffer, array.byteOffset, array.byteLength).fill(7)
					return array
				}
			},
			() => {
				const buffer = new Uint32Array(4)
				const returned = getRandomValues(buffer)
				expect(returned).toBe(buffer)
				// Bytes are written in place through the same ArrayBuffer — four 0x07 bytes per u32 element.
				expect(Array.from(new Uint8Array(buffer.buffer))).toEqual(Array(16).fill(7))
			}
		)
	})

	test('throws a descriptive error when no crypto implementation is available', () => {
		withCryptoReplaced(undefined, () => {
			expect(() => getRandomValues(new Uint8Array(4))).toThrow(/crypto-polyfill/)
		})
	})
})

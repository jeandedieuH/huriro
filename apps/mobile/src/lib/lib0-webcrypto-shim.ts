/**
 * Metro resolution shim for `lib0/webcrypto` on React Native (see metro.config.js).
 *
 * `yjs` imports `lib0/random`, which imports `lib0/webcrypto`. lib0's package
 * `exports` map points the `react-native` condition at `dist/webcrypto.react-native.cjs`,
 * a file that hard-requires the abandoned `isomorphic-webcrypto` package — which is
 * not a declared lib0 dependency and relies on native modules (`react-native-securerandom`)
 * that do not exist in an Expo dev client. Metro therefore fails the whole bundle at
 * resolution time. metro.config.js redirects the bare `lib0/webcrypto` specifier here
 * for android/ios instead; web keeps lib0's `browser` condition (real WebCrypto).
 *
 * lib0 only ever consumes two named exports from this module:
 * - `getRandomValues` — used by `lib0/random` for Yjs clientIDs and randomness.
 *   We delegate to `globalThis.crypto.getRandomValues` **at call time** (never at
 *   module-eval time) so import ordering cannot bind a not-yet-installed implementation.
 * - `subtle` — only used by `lib0/crypto/*` (aes-gcm/ecdsa/rsa-oaep), which nothing in
 *   the mobile dependency graph imports. Passed through from the global if a future
 *   runtime provides it; `undefined` otherwise.
 *
 * The CSPRNG itself comes from `crypto-polyfill.ts` (OS entropy via `expo.uuidv4`,
 * no extra native dependency). Importing it here makes this shim self-sufficient even
 * if the importing module graph never touches `workspace-bootstrap.ts`.
 */
import './crypto-polyfill'

interface CryptoLike {
	getRandomValues?: (<T extends ArrayBufferView>(array: T) => T) | undefined
	subtle?: unknown
}

function cryptoGlobal(): CryptoLike | undefined {
	return (globalThis as { crypto?: CryptoLike }).crypto
}

export function getRandomValues<T extends ArrayBufferView>(array: T): T {
	const cryptoImpl = cryptoGlobal()
	if (typeof cryptoImpl?.getRandomValues !== 'function') {
		throw new Error(
			'lib0/webcrypto shim: globalThis.crypto.getRandomValues is unavailable — ' +
				'the mobile WebCrypto polyfill (src/lib/crypto-polyfill.ts) must be evaluated first'
		)
	}
	return cryptoImpl.getRandomValues(array)
}

export const subtle: CryptoLike['subtle'] = cryptoGlobal()?.subtle

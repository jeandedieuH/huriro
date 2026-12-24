/**
 * Generates a UUID v4 that works in every runtime embedding the editor.
 *
 * `crypto.randomUUID` is restricted to secure contexts, so DOM components in
 * mobile WebViews (non-HTTPS origins) can expose `crypto` without `randomUUID`.
 * Fall back to `crypto.getRandomValues`, then to a best-effort local ID.
 */
export interface RandomIdCryptoLike {
	randomUUID?: (() => string) | undefined
	getRandomValues?: ((array: Uint8Array) => Uint8Array) | undefined
}

export interface RandomIdGlobalLike {
	readonly crypto?: RandomIdCryptoLike | undefined
}

function formatUuidV4(bytes: Uint8Array): string {
	bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40
	bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80
	const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('')
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

function fillFallbackBytes(bytes: Uint8Array): Uint8Array {
	for (let i = 0; i < bytes.length; i += 1) {
		bytes[i] = Math.floor(Math.random() * 256)
	}
	return bytes
}

export function createRandomId(
	target: RandomIdGlobalLike = globalThis as unknown as RandomIdGlobalLike
): string {
	const crypto = target.crypto
	if (typeof crypto?.randomUUID === 'function') {
		try {
			return crypto.randomUUID()
		} catch {
			// Some hosts expose `randomUUID` but throw outside secure contexts.
		}
	}

	const bytes = new Uint8Array(16)
	if (typeof crypto?.getRandomValues === 'function') {
		try {
			crypto.getRandomValues(bytes)
			return formatUuidV4(bytes)
		} catch {
			// Fall through to the best-effort path.
		}
	}

	return formatUuidV4(fillFallbackBytes(bytes))
}

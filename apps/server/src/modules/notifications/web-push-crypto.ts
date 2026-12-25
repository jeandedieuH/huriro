/**
 * RFC 8291 Web Push message encryption (`aes128gcm`, RFC 8188 content encoding).
 *
 * Uses only `node:crypto` (zero external dependencies) so both Bun runtime and
 * unit tests verify real end-to-end cryptographic compatibility with browser
 * push services (Chrome/FCM, Firefox Autopush, Safari Web Push).
 */
import { createCipheriv, createDecipheriv, createECDH, hkdfSync, randomBytes } from 'node:crypto'

const P256_PUBLIC_KEY_BYTES = 65
const AUTH_SECRET_BYTES = 16
const SALT_BYTES = 16
const CEK_BYTES = 16
const NONCE_BYTES = 12
const AUTH_TAG_BYTES = 16
const RECORD_SIZE = 4096
const HEADER_BYTES = SALT_BYTES + 4 + 1 + P256_PUBLIC_KEY_BYTES
const WEBPUSH_INFO_PREFIX = Buffer.from('WebPush: info\0', 'ascii')
const AES128GCM_INFO = Buffer.from('Content-Encoding: aes128gcm\0', 'ascii')
const NONCE_INFO = Buffer.from('Content-Encoding: nonce\0', 'ascii')

/** Max plaintext bytes that fit in a single 4096-byte RFC 8291 `aes128gcm` record. */
export const MAX_WEB_PUSH_PLAINTEXT_BYTES = RECORD_SIZE - HEADER_BYTES - AUTH_TAG_BYTES - 1

function decodeBase64Flexible(input: string): Buffer | null {
	const trimmed = input.trim()
	if (!trimmed) return null
	if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(trimmed)) return null
	const normalized = trimmed.replace(/-/g, '+').replace(/_/g, '/')
	const buf = Buffer.from(normalized, 'base64')
	return buf.length > 0 ? buf : null
}

export type KeyValidationResult =
	| { readonly ok: true; readonly p256dhBytes: Buffer; readonly authBytes: Buffer }
	| { readonly ok: false; readonly reason: string }

/**
 * Validate a browser PushSubscription's `p256dh` (65-byte uncompressed P-256
 * point) and `auth` (16-byte secret) before persisting it.
 */
export function validateWebPushSubscriptionKeys(p256dh: string, auth: string): KeyValidationResult {
	const p256dhBytes = decodeBase64Flexible(p256dh)
	if (!p256dhBytes || p256dhBytes.length !== P256_PUBLIC_KEY_BYTES || p256dhBytes[0] !== 0x04) {
		return {
			ok: false,
			reason: 'Invalid Web Push p256dh key (expected 65-byte uncompressed P-256 public key)'
		}
	}
	const authBytes = decodeBase64Flexible(auth)
	if (!authBytes || authBytes.length !== AUTH_SECRET_BYTES) {
		return {
			ok: false,
			reason: 'Invalid Web Push auth secret (expected 16 bytes)'
		}
	}
	try {
		const check = createECDH('prime256v1')
		check.generateKeys()
		check.computeSecret(p256dhBytes)
	} catch {
		return {
			ok: false,
			reason: 'Invalid Web Push p256dh key (not a valid P-256 curve point)'
		}
	}
	return { ok: true, p256dhBytes, authBytes }
}

/**
 * Encrypt a plaintext payload per RFC 8291 (`aes128gcm`) using an ephemeral
 * P-256 sender keypair and the subscriber's `p256dh` / `auth` keys.
 */
export function encryptWebPushPayload(plaintext: Uint8Array | string, p256dh: string, auth: string): Buffer {
	const validated = validateWebPushSubscriptionKeys(p256dh, auth)
	if (!validated.ok) {
		throw new Error(validated.reason)
	}
	const plaintextBytes =
		typeof plaintext === 'string' ? Buffer.from(plaintext, 'utf8') : Buffer.from(plaintext)
	if (plaintextBytes.length > MAX_WEB_PUSH_PLAINTEXT_BYTES) {
		throw new Error(
			`Web Push plaintext exceeds ${MAX_WEB_PUSH_PLAINTEXT_BYTES} bytes (got ${plaintextBytes.length})`
		)
	}

	const asEcdh = createECDH('prime256v1')
	const asPublicBytes = asEcdh.generateKeys()
	const ecdhSecret = asEcdh.computeSecret(validated.p256dhBytes)
	const salt = randomBytes(SALT_BYTES)

	const keyInfo = Buffer.concat([WEBPUSH_INFO_PREFIX, validated.p256dhBytes, asPublicBytes])
	const ikm = Buffer.from(hkdfSync('sha256', ecdhSecret, validated.authBytes, keyInfo, 32))
	const cek = Buffer.from(hkdfSync('sha256', ikm, salt, AES128GCM_INFO, CEK_BYTES))
	const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, NONCE_INFO, NONCE_BYTES))

	// RFC 8188 last-record delimiter 0x02 with no trailing zero padding.
	const padded = Buffer.concat([plaintextBytes, Buffer.from([0x02])])
	const cipher = createCipheriv('aes-128-gcm', cek, nonce)
	const ciphertext = Buffer.concat([cipher.update(padded), cipher.final()])
	const authTag = cipher.getAuthTag()

	const header = Buffer.alloc(HEADER_BYTES)
	salt.copy(header, 0)
	header.writeUInt32BE(RECORD_SIZE, SALT_BYTES)
	header.writeUInt8(asPublicBytes.length, SALT_BYTES + 4)
	asPublicBytes.copy(header, SALT_BYTES + 5)

	return Buffer.concat([header, ciphertext, authTag])
}

/**
 * Decrypt an RFC 8291 (`aes128gcm`) payload — used by tests to verify real
 * end-to-end compatibility with the Web Push specification.
 */
export function decryptWebPushPayload(
	encrypted: Uint8Array,
	uaPrivateKey: Buffer,
	uaPublicKey: Buffer,
	authSecret: Buffer
): Buffer {
	const buf = Buffer.from(encrypted)
	if (buf.length < HEADER_BYTES + AUTH_TAG_BYTES + 1) {
		throw new Error('Encrypted Web Push payload is too short')
	}
	const salt = buf.subarray(0, SALT_BYTES)
	const idLen = buf.readUInt8(SALT_BYTES + 4)
	if (idLen !== P256_PUBLIC_KEY_BYTES) {
		throw new Error(`Unexpected sender key length: ${idLen}`)
	}
	const asPublicBytes = buf.subarray(SALT_BYTES + 5, HEADER_BYTES)
	const body = buf.subarray(HEADER_BYTES, buf.length - AUTH_TAG_BYTES)
	const authTag = buf.subarray(buf.length - AUTH_TAG_BYTES)

	const uaEcdh = createECDH('prime256v1')
	uaEcdh.setPrivateKey(uaPrivateKey)
	const ecdhSecret = uaEcdh.computeSecret(asPublicBytes)

	const keyInfo = Buffer.concat([WEBPUSH_INFO_PREFIX, uaPublicKey, asPublicBytes])
	const ikm = Buffer.from(hkdfSync('sha256', ecdhSecret, authSecret, keyInfo, 32))
	const cek = Buffer.from(hkdfSync('sha256', ikm, salt, AES128GCM_INFO, CEK_BYTES))
	const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, NONCE_INFO, NONCE_BYTES))

	const decipher = createDecipheriv('aes-128-gcm', cek, nonce)
	decipher.setAuthTag(authTag)
	const padded = Buffer.concat([decipher.update(body), decipher.final()])

	// Strip trailing zero padding and verify 0x02 delimiter.
	let idx = padded.length - 1
	while (idx >= 0 && padded[idx] === 0) idx--
	if (idx < 0 || padded[idx] !== 0x02) {
		throw new Error('Invalid RFC 8188 padding delimiter')
	}
	return padded.subarray(0, idx)
}

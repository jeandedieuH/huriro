/**
 * Additive custom CA pinning and mTLS client certificate preference store
 * (desktop-app-v2-plan.md §5.2).
 *
 * Strictly additive to the OS trust store: never disables TLS verification.
 * Pure Node (`node:crypto` + `node:fs`) so unit tests run cleanly without Electron.
 */
import { createHash, X509Certificate } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { DesktopClientCertOption } from '@huriro/contracts/desktop'
import { Type } from 'typebox'
import { Value } from 'typebox/value'

const PEM_CERT_BLOCK_RE = /-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g
const SHA256_HEX_RE = /^[A-F0-9]{64}$/

export interface ParsedCaCertificate {
	readonly cert: X509Certificate
	readonly fingerprint: string
	readonly subject: string
}

export interface LoadedCaBundle {
	readonly caPath: string
	readonly certs: readonly ParsedCaCertificate[]
	readonly bundleFingerprint: string
	readonly primarySubject: string
}

/** Strip colons/spaces and validate a 64-char uppercase SHA-256 hex fingerprint. */
export function normalizeFingerprint(raw: string): string {
	const cleaned = raw.replace(/[:\s-]/g, '').toUpperCase()
	if (!SHA256_HEX_RE.test(cleaned)) {
		throw new Error('Invalid SHA-256 certificate fingerprint')
	}
	return cleaned
}

/**
 * Parse every X.509 PEM certificate block in a CA bundle string.
 * Throws if zero valid certificates are present.
 */
export function parsePemCertificates(pemContent: string): ParsedCaCertificate[] {
	const matches = pemContent.match(PEM_CERT_BLOCK_RE)
	if (!matches || matches.length === 0) {
		throw new Error('No PEM certificate blocks found in file')
	}
	const parsed: ParsedCaCertificate[] = []
	for (const block of matches) {
		const cert = new X509Certificate(block)
		const fingerprint = normalizeFingerprint(cert.fingerprint256)
		parsed.push({
			cert,
			fingerprint,
			subject: cert.subject.replace(/\s+/g, ' ').trim().slice(0, 256)
		})
	}
	return parsed
}

/**
 * Compute a deterministic SHA-256 fingerprint for a CA bundle:
 * - Single cert: that certificate's normalized SHA-256 fingerprint.
 * - Multi-cert bundle: SHA-256 of sorted individual fingerprints joined by `|`.
 */
export function computeCaBundleFingerprint(certs: readonly ParsedCaCertificate[]): string {
	if (certs.length === 0) {
		throw new Error('Cannot compute fingerprint for an empty certificate bundle')
	}
	if (certs.length === 1) {
		return certs[0]?.fingerprint ?? ''
	}
	const canonical = certs
		.map((c) => c.fingerprint)
		.sort()
		.join('|')
	return createHash('sha256').update(canonical).digest('hex').toUpperCase()
}

/**
 * Read, validate, and optionally fingerprint-pin a custom CA PEM bundle from disk.
 */
export function loadCustomCaBundle(caPath: string, expectedFingerprint?: string): LoadedCaBundle {
	const raw = readFileSync(caPath, 'utf8')
	const certs = parsePemCertificates(raw)
	const bundleFingerprint = computeCaBundleFingerprint(certs)
	if (expectedFingerprint !== undefined) {
		const normalizedExpected = normalizeFingerprint(expectedFingerprint)
		const matchesSingle = certs.length === 1 && certs[0]?.fingerprint === normalizedExpected
		const matchesBundle = bundleFingerprint === normalizedExpected
		if (!matchesSingle && !matchesBundle) {
			throw new Error('Custom CA certificate fingerprint does not match the pinned value')
		}
	}
	return {
		caPath,
		certs,
		bundleFingerprint,
		primarySubject: certs[0]?.subject ?? 'Custom CA'
	}
}

export type AdditiveVerifyDecision =
	| { readonly decision: 'use-os-default'; readonly code: -3 }
	| { readonly decision: 'allow-pinned-ca'; readonly code: 0 }
	| { readonly decision: 'reject'; readonly code: -2 }

/**
 * Strictly additive certificate verification matching Electron's
 * `session.setCertificateVerifyProc` callback codes:
 *   - `-3`: Defer to Chromium/OS default verification (when OS already trusts the cert)
 *   - `0`: Accept because leaf is valid, matches hostname, and chains to/matches a pinned CA
 *   - `-2`: Reject (invalid date, hostname mismatch, or untrusted issuer)
 */
export function verifyCertificateAdditive(input: {
	readonly hostname: string
	readonly pemData: string
	readonly chromiumErrorCode: number
	readonly pinnedCaCerts: readonly X509Certificate[]
	readonly now?: Date
}): AdditiveVerifyDecision {
	// Never interfere with certificates the OS trust store already verifies cleanly.
	if (input.chromiumErrorCode === 0) {
		return { decision: 'use-os-default', code: -3 }
	}
	if (input.pinnedCaCerts.length === 0) {
		return { decision: 'reject', code: -2 }
	}

	let leaf: X509Certificate
	try {
		leaf = new X509Certificate(input.pemData)
	} catch {
		return { decision: 'reject', code: -2 }
	}

	const nowMs = (input.now ?? new Date()).getTime()
	const validFromMs = Date.parse(leaf.validFrom)
	const validToMs = Date.parse(leaf.validTo)
	if (!Number.isFinite(validFromMs) || !Number.isFinite(validToMs)) {
		return { decision: 'reject', code: -2 }
	}
	if (nowMs < validFromMs || nowMs > validToMs) {
		return { decision: 'reject', code: -2 }
	}

	if (!leaf.checkHost(input.hostname)) {
		return { decision: 'reject', code: -2 }
	}

	const leafFingerprint = leaf.fingerprint256
	const trusted = input.pinnedCaCerts.some((ca) => {
		if (ca.fingerprint256 === leafFingerprint) return true
		const caFromMs = Date.parse(ca.validFrom)
		const caToMs = Date.parse(ca.validTo)
		if (Number.isFinite(caFromMs) && Number.isFinite(caToMs) && (nowMs < caFromMs || nowMs > caToMs)) {
			return false
		}
		try {
			return leaf.verify(ca.publicKey)
		} catch {
			return false
		}
	})

	return trusted ? { decision: 'allow-pinned-ca', code: 0 } : { decision: 'reject', code: -2 }
}

const ClientCertPrefsFileSchema = Type.Object({
	version: Type.Literal(1),
	byOrigin: Type.Record(Type.String(), Type.String({ minLength: 1, maxLength: 128 }))
})

export interface ClientCertPreferenceStore {
	get(origin: string): string | null
	set(origin: string, fingerprint: string): void
	clear(origin?: string): void
	list(): Readonly<Record<string, string>>
}

/**
 * Atomic JSON store persisting remembered mTLS client certificate thumbprints
 * per server origin (`userData/client-certs.json`).
 */
export function createClientCertPreferenceStore(filePath: string): ClientCertPreferenceStore {
	let byOrigin: Record<string, string> = load()

	function load(): Record<string, string> {
		try {
			const raw = readFileSync(filePath, 'utf8')
			const parsed: unknown = JSON.parse(raw)
			if (!Value.Check(ClientCertPrefsFileSchema, parsed)) return {}
			return { ...parsed.byOrigin }
		} catch {
			return {}
		}
	}

	function persist(): void {
		mkdirSync(dirname(filePath), { recursive: true })
		const tmp = `${filePath}.tmp`
		writeFileSync(tmp, `${JSON.stringify({ version: 1, byOrigin }, null, 2)}\n`, {
			encoding: 'utf8',
			mode: 0o600
		})
		renameSync(tmp, filePath)
	}

	return {
		get(origin) {
			return byOrigin[origin.toLowerCase()] ?? null
		},
		set(origin, fingerprint) {
			const normalizedOrigin = origin.toLowerCase()
			byOrigin = { ...byOrigin, [normalizedOrigin]: fingerprint.trim() }
			persist()
		},
		clear(origin) {
			if (origin) {
				const key = origin.toLowerCase()
				if (!(key in byOrigin)) return
				const next = { ...byOrigin }
				delete next[key]
				byOrigin = next
			} else {
				byOrigin = {}
			}
			persist()
		},
		list: () => ({ ...byOrigin })
	}
}

export interface RawClientCertLike {
	readonly fingerprint: string
	readonly subjectName?: string
	readonly issuerName?: string
	readonly serialNumber?: string
	readonly validStart?: number
	readonly validExpiry?: number
}

export function normalizeClientCertOptions(
	rawCerts: readonly RawClientCertLike[]
): DesktopClientCertOption[] {
	return rawCerts
		.filter((cert) => cert.fingerprint && cert.fingerprint.trim().length > 0)
		.map((cert) => ({
			fingerprint: cert.fingerprint.trim().slice(0, 128),
			subjectName: (cert.subjectName || 'Unknown Subject').slice(0, 256),
			issuerName: (cert.issuerName || 'Unknown Issuer').slice(0, 256),
			serialNumber: (cert.serialNumber || '').slice(0, 128),
			validStart: Number.isFinite(cert.validStart) ? (cert.validStart as number) : 0,
			validExpiry: Number.isFinite(cert.validExpiry) ? (cert.validExpiry as number) : 0
		}))
}

import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { generateKeyPairSync, type KeyObject, sign, X509Certificate } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
	createClientCertPreferenceStore,
	loadCustomCaBundle,
	normalizeClientCertOptions,
	normalizeFingerprint,
	parsePemCertificates,
	verifyCertificateAdditive
} from './tls-policy'

// Minimal ASN.1 DER helpers to mint real X.509 v3 certificates purely in Node (no external openssl needed).
function derLen(length: number): Buffer {
	if (length < 128) return Buffer.from([length])
	const bytes: number[] = []
	let n = length
	while (n > 0) {
		bytes.unshift(n & 0xff)
		n >>= 8
	}
	return Buffer.from([0x80 | bytes.length, ...bytes])
}

function derTlv(tag: number, content: Buffer): Buffer {
	return Buffer.concat([Buffer.from([tag]), derLen(content.length), content])
}

function derSeq(...items: Buffer[]): Buffer {
	return derTlv(0x30, Buffer.concat(items))
}

function derSet(...items: Buffer[]): Buffer {
	return derTlv(0x31, Buffer.concat(items))
}

function derOid(bytes: readonly number[]): Buffer {
	return derTlv(0x06, Buffer.from(bytes))
}

function derInt(numBytes: readonly number[]): Buffer {
	return derTlv(0x02, Buffer.from(numBytes))
}

function derUtf8(text: string): Buffer {
	return derTlv(0x0c, Buffer.from(text, 'utf8'))
}

function derIa5(text: string): Buffer {
	return derTlv(0x16, Buffer.from(text, 'ascii'))
}

function derGenTime(date: Date): Buffer {
	const pad = (n: number) => String(n).padStart(2, '0')
	const str = `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
	return derTlv(0x18, Buffer.from(str, 'ascii'))
}

function derNameCn(cn: string): Buffer {
	return derSeq(derSet(derSeq(derOid([0x55, 0x04, 0x03]), derUtf8(cn))))
}

function derToPem(der: Buffer): string {
	const b64 =
		der
			.toString('base64')
			.match(/.{1,64}/g)
			?.join('\n') ?? ''
	return `-----BEGIN CERTIFICATE-----\n${b64}\n-----END CERTIFICATE-----\n`
}

function mintCertificate(input: {
	readonly subjectCn: string
	readonly issuerCn: string
	readonly subjectPublicKey: KeyObject
	readonly issuerPrivateKey: KeyObject
	readonly dnsNames?: readonly string[]
	readonly notBefore?: Date
	readonly notAfter?: Date
	readonly serial?: number
}): string {
	const sha256WithRsaOid = derSeq(
		derOid([0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x0b]),
		Buffer.from([0x05, 0x00])
	)
	const spkiDer = input.subjectPublicKey.export({ format: 'der', type: 'spki' })
	const notBefore = input.notBefore ?? new Date(Date.now() - 3600_000)
	const notAfter = input.notAfter ?? new Date(Date.now() + 86_400_000 * 30)

	const extList: Buffer[] = []
	if (input.dnsNames && input.dnsNames.length > 0) {
		const sanSeq = derSeq(...input.dnsNames.map((dns) => derTlv(0x82, Buffer.from(dns, 'ascii'))))
		extList.push(derSeq(derOid([0x55, 0x1d, 0x11]), derTlv(0x04, sanSeq)))
	}
	const extensions = extList.length > 0 ? [derTlv(0xa3, derSeq(...extList))] : []

	const tbs = derSeq(
		derTlv(0xa0, derInt([0x02])), // v3
		derInt([input.serial ?? 1]),
		sha256WithRsaOid,
		derNameCn(input.issuerCn),
		derSeq(derGenTime(notBefore), derGenTime(notAfter)),
		derNameCn(input.subjectCn),
		spkiDer,
		...extensions
	)
	const sig = sign('sha256', tbs, input.issuerPrivateKey)
	const sigBitString = derTlv(0x03, Buffer.concat([Buffer.from([0x00]), sig]))
	void derIa5
	return derToPem(derSeq(tbs, sha256WithRsaOid, sigBitString))
}

let dir: string
let caPem: string
let leafPem: string
let rogueLeafPem: string
let expiredLeafPem: string
let caCert: X509Certificate

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'huriro-tls-'))
	const caKeys = generateKeyPairSync('rsa', { modulusLength: 2048 })
	const leafKeys = generateKeyPairSync('rsa', { modulusLength: 2048 })
	const rogueKeys = generateKeyPairSync('rsa', { modulusLength: 2048 })

	caPem = mintCertificate({
		subjectCn: 'Huriro Corp Root CA',
		issuerCn: 'Huriro Corp Root CA',
		subjectPublicKey: caKeys.publicKey,
		issuerPrivateKey: caKeys.privateKey,
		serial: 1
	})
	caCert = new X509Certificate(caPem)

	leafPem = mintCertificate({
		subjectCn: 'huriro.corp.internal',
		issuerCn: 'Huriro Corp Root CA',
		subjectPublicKey: leafKeys.publicKey,
		issuerPrivateKey: caKeys.privateKey,
		dnsNames: ['huriro.corp.internal'],
		serial: 2
	})
	rogueLeafPem = mintCertificate({
		subjectCn: 'huriro.corp.internal',
		issuerCn: 'Rogue CA',
		subjectPublicKey: rogueKeys.publicKey,
		issuerPrivateKey: rogueKeys.privateKey,
		dnsNames: ['huriro.corp.internal'],
		serial: 3
	})
	expiredLeafPem = mintCertificate({
		subjectCn: 'huriro.corp.internal',
		issuerCn: 'Huriro Corp Root CA',
		subjectPublicKey: leafKeys.publicKey,
		issuerPrivateKey: caKeys.privateKey,
		dnsNames: ['huriro.corp.internal'],
		notBefore: new Date(Date.now() - 86_400_000 * 10),
		notAfter: new Date(Date.now() - 86_400_000),
		serial: 4
	})
})

afterEach(() => {
	rmSync(dir, { recursive: true, force: true })
})

describe('custom CA parsing & additive TLS verification', () => {
	it('parses PEM bundles, verifies fingerprint pinning, and rejects mismatches', () => {
		const caPath = join(dir, 'corp-ca.pem')
		writeFileSync(caPath, caPem, 'utf8')
		const parsed = parsePemCertificates(caPem)
		expect(parsed).toHaveLength(1)

		const expectedFp = normalizeFingerprint(caCert.fingerprint256)
		const loaded = loadCustomCaBundle(caPath, expectedFp)
		expect(loaded.bundleFingerprint).toBe(expectedFp)

		expect(() => loadCustomCaBundle(caPath, 'A'.repeat(64))).toThrow(/fingerprint/i)
		expect(() => parsePemCertificates('not a cert')).toThrow(/No PEM/i)
	})

	it('defers when OS trusts, accepts valid pinned CA chain, and rejects rogue/wrong-host/expired certs', () => {
		// OS already trusts the cert -> defer (-3)
		expect(
			verifyCertificateAdditive({
				hostname: 'huriro.corp.internal',
				pemData: rogueLeafPem,
				chromiumErrorCode: 0,
				pinnedCaCerts: [caCert]
			})
		).toEqual({ decision: 'use-os-default', code: -3 })

		// Valid leaf signed by pinned CA with matching hostname -> accept (0)
		expect(
			verifyCertificateAdditive({
				hostname: 'huriro.corp.internal',
				pemData: leafPem,
				chromiumErrorCode: -202,
				pinnedCaCerts: [caCert]
			})
		).toEqual({ decision: 'allow-pinned-ca', code: 0 })

		// Hostname mismatch -> reject (-2)
		expect(
			verifyCertificateAdditive({
				hostname: 'other.corp.internal',
				pemData: leafPem,
				chromiumErrorCode: -202,
				pinnedCaCerts: [caCert]
			})
		).toEqual({ decision: 'reject', code: -2 })

		// Untrusted rogue issuer -> reject (-2)
		expect(
			verifyCertificateAdditive({
				hostname: 'huriro.corp.internal',
				pemData: rogueLeafPem,
				chromiumErrorCode: -202,
				pinnedCaCerts: [caCert]
			})
		).toEqual({ decision: 'reject', code: -2 })

		// Expired leaf signed by pinned CA -> reject (-2)
		expect(
			verifyCertificateAdditive({
				hostname: 'huriro.corp.internal',
				pemData: expiredLeafPem,
				chromiumErrorCode: -202,
				pinnedCaCerts: [caCert]
			})
		).toEqual({ decision: 'reject', code: -2 })
	})
})

describe('createClientCertPreferenceStore & normalizeClientCertOptions', () => {
	it('persists remembered mTLS thumbprints per origin and normalizes cert options', () => {
		const storePath = join(dir, 'client-certs.json')
		const store = createClientCertPreferenceStore(storePath)
		store.set('https://MTLS.CORP.EXAMPLE', 'fp-123')
		expect(store.get('https://mtls.corp.example')).toBe('fp-123')

		const reloaded = createClientCertPreferenceStore(storePath)
		expect(reloaded.list()).toEqual({ 'https://mtls.corp.example': 'fp-123' })
		reloaded.clear('https://mtls.corp.example')
		expect(reloaded.get('https://mtls.corp.example')).toBeNull()

		const normalized = normalizeClientCertOptions([
			{ fingerprint: 'abc', subjectName: 'Alice', issuerName: 'Corp CA', serialNumber: '01' },
			{ fingerprint: '   ' }
		])
		expect(normalized).toHaveLength(1)
		expect(normalized[0]?.subjectName).toBe('Alice')
	})
})

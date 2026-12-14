import { describe, expect, test } from 'bun:test'
import { createSign, generateKeyPairSync } from 'node:crypto'
import {
	generateScimToken,
	hashScimToken,
	parseAndVerifySamlResponseXml,
	parseScimBearer,
	signSsoState,
	verifyScimTokenHash,
	verifySsoState
} from './index'

function derLen(len: number): Buffer {
	if (len < 128) return Buffer.from([len])
	const bytes: number[] = []
	let n = len
	while (n > 0) {
		bytes.unshift(n & 0xff)
		n >>= 8
	}
	return Buffer.from([0x80 | bytes.length, ...bytes])
}

function derTag(tag: number, content: Buffer): Buffer {
	return Buffer.concat([Buffer.from([tag]), derLen(content.length), content])
}

function derSeq(...items: Buffer[]): Buffer {
	return derTag(0x30, Buffer.concat(items))
}

function derSet(...items: Buffer[]): Buffer {
	return derTag(0x31, Buffer.concat(items))
}

function derOid(bytes: number[]): Buffer {
	return derTag(0x06, Buffer.from(bytes))
}

function derBitString(content: Buffer): Buffer {
	return derTag(0x03, Buffer.concat([Buffer.from([0x00]), content]))
}

function derUtf8(text: string): Buffer {
	return derTag(0x0c, Buffer.from(text, 'utf8'))
}

function derUtcTime(d: Date): Buffer {
	const pad = (n: number) => String(n).padStart(2, '0')
	const s =
		String(d.getUTCFullYear()).slice(-2) +
		pad(d.getUTCMonth() + 1) +
		pad(d.getUTCDate()) +
		pad(d.getUTCHours()) +
		pad(d.getUTCMinutes()) +
		pad(d.getUTCSeconds()) +
		'Z'
	return derTag(0x17, Buffer.from(s, 'ascii'))
}

/** Generate an ephemeral self-signed X.509 PEM certificate + private key for SAML tests. */
function generateSelfSignedCert(): { certPem: string; privateKeyPem: string } {
	const { publicKey, privateKey } = generateKeyPairSync('rsa', {
		modulusLength: 2048,
		publicKeyEncoding: { type: 'spki', format: 'der' },
		privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
	})
	const sha256WithRsaAlg = derSeq(
		derOid([0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x0b]),
		derTag(0x05, Buffer.alloc(0))
	)
	const cnName = derSeq(derSet(derSeq(derOid([0x55, 0x04, 0x03]), derUtf8('idp.example.com'))))
	const validity = derSeq(
		derUtcTime(new Date(Date.now() - 60_000)),
		derUtcTime(new Date(Date.now() + 86_400_000))
	)
	const tbs = derSeq(
		derTag(0xa0, derTag(0x02, Buffer.from([0x02]))), // v3
		derTag(0x02, Buffer.from([0x01])), // serial
		sha256WithRsaAlg,
		cnName,
		validity,
		cnName,
		publicKey as Buffer
	)
	const signer = createSign('RSA-SHA256')
	signer.update(tbs)
	const sig = signer.sign(privateKey)
	const certDer = derSeq(tbs, sha256WithRsaAlg, derBitString(sig))
	const b64 =
		certDer
			.toString('base64')
			.match(/.{1,64}/g)
			?.join('\n') ?? ''
	return {
		certPem: `-----BEGIN CERTIFICATE-----\n${b64}\n-----END CERTIFICATE-----`,
		privateKeyPem: privateKey
	}
}

describe('Enterprise SSO & SCIM 2.0 (§8.5)', () => {
	test('SCIM token mints scim_<8>_<43> and verifies constant-time hash', () => {
		const minted = generateScimToken()
		expect(minted.full.startsWith('scim_')).toBe(true)
		expect(minted.prefix.length).toBe(8)
		expect(hashScimToken(minted.full)).toBe(minted.secretHash)
		expect(verifyScimTokenHash(minted.full, minted.secretHash)).toBe(true)
		expect(verifyScimTokenHash(`${minted.full}x`, minted.secretHash)).toBe(false)

		const parsed = parseScimBearer(
			new Request('http://localhost', { headers: { authorization: `Bearer ${minted.full}` } })
		)
		expect(parsed).toEqual({ prefix: minted.prefix, full: minted.full })
	})

	test('SSO HMAC state round-trips, rejects tampering and expiry', () => {
		const secret = 'test-root-secret-at-least-thirty-two-chars-long'
		const token = signSsoState(secret, {
			workspaceId: '00000000-0000-7000-8000-000000000001',
			providerId: '00000000-0000-7000-8000-000000000002',
			nonce: 'abc',
			codeVerifier: 'xyz',
			exp: Math.floor(Date.now() / 1000) + 300
		})
		const verified = verifySsoState(secret, token)
		expect(verified?.workspaceId).toBe('00000000-0000-7000-8000-000000000001')
		expect(verifySsoState(secret, `${token}tamper`)).toBeNull()

		const expired = signSsoState(secret, {
			workspaceId: '00000000-0000-7000-8000-000000000001',
			providerId: '00000000-0000-7000-8000-000000000002',
			nonce: 'abc',
			codeVerifier: 'xyz',
			exp: Math.floor(Date.now() / 1000) - 10
		})
		expect(verifySsoState(secret, expired)).toBeNull()
	})

	test('SAML XML parser rejects XXE declarations and verifies valid RSA-SHA256 signatures', () => {
		const { certPem, privateKeyPem } = generateSelfSignedCert()

		const xxeXml = `<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><samlp:Response><Assertion/></samlp:Response>`
		expect(() => parseAndVerifySamlResponseXml(xxeXml, certPem)).toThrow()

		const signedInfo = `<ds:SignedInfo xmlns:ds="http://www.w3.org/2000/09/xmldsig#"><ds:SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#rsa-sha256"/><ds:Reference URI="#_1"><ds:DigestValue>abc</ds:DigestValue></ds:Reference></ds:SignedInfo>`
		const signer = createSign('RSA-SHA256')
		signer.update(signedInfo, 'utf8')
		const sigB64 = signer.sign(privateKeyPem).toString('base64')

		const future = new Date(Date.now() + 300_000).toISOString()
		const validXml = `<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol"><saml:Issuer>https://idp.example.com</saml:Issuer><saml:Assertion ID="_1"><saml:Subject><saml:NameID>alice@acme.com</saml:NameID></saml:Subject><saml:Conditions NotOnOrAfter="${future}"><saml:AudienceRestriction><saml:Audience>https://huriro.example.com</saml:Audience></saml:AudienceRestriction></saml:Conditions><saml:AttributeStatement><saml:Attribute Name="displayName"><saml:AttributeValue>Alice Example</saml:AttributeValue></saml:Attribute></saml:AttributeStatement><ds:Signature>${signedInfo}<ds:SignatureValue>${sigB64}</ds:SignatureValue></ds:Signature></saml:Assertion></samlp:Response>`

		const parsed = parseAndVerifySamlResponseXml(validXml, certPem, {
			expectedAudience: 'https://huriro.example.com'
		})
		expect(parsed.email).toBe('alice@acme.com')
		expect(parsed.displayName).toBe('Alice Example')

		// Tampered audience fails
		expect(() =>
			parseAndVerifySamlResponseXml(validXml, certPem, {
				expectedAudience: 'https://other.example.com'
			})
		).toThrow()

		// Tampered signature fails
		const badSigXml = validXml.replace(sigB64, Buffer.from('bad-sig').toString('base64'))
		expect(() => parseAndVerifySamlResponseXml(badSigXml, certPem)).toThrow()
	})
})

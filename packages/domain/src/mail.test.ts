import { describe, expect, it } from 'bun:test'
import {
	computeReplyRecipients,
	dedupeMailAddresses,
	extractExternalParticipantEmails,
	isPlausibleEmail,
	normalizeEmail,
	normalizeMailSubject,
	normalizeRfcMessageId,
	parseEmailAddressInput,
	resolveInboundReplyTarget,
	rfcMessageIdVariants,
	splitRecipientInput,
	threadingKeyMatches
} from './mail'

describe('normalizeMailSubject', () => {
	it('strips reply/forward prefixes', () => {
		expect(normalizeMailSubject('Re: Hello')).toBe('hello')
		expect(normalizeMailSubject('Fwd: Hello')).toBe('hello')
		expect(normalizeMailSubject('Re: Fwd: Re: Hello')).toBe('hello')
		expect(normalizeMailSubject('RE:  Hello  World')).toBe('hello world')
	})
	it('strips non-prefix bracket tags but keeps content', () => {
		expect(normalizeMailSubject('[List-Tag] Hello')).toBe('hello')
	})
	it('handles empty/null', () => {
		expect(normalizeMailSubject('')).toBe('')
		expect(normalizeMailSubject(null)).toBe('')
		expect(normalizeMailSubject(undefined)).toBe('')
	})
	it('equates different prefixes on same subject', () => {
		expect(normalizeMailSubject('Re: Billing question')).toBe(normalizeMailSubject('Fwd: billing question'))
	})
})

describe('threadingKeyMatches', () => {
	it('matches equal normalized subjects only', () => {
		expect(threadingKeyMatches({ normalizedSubject: 'hi' }, { normalizedSubject: 'hi' })).toBe(true)
		expect(threadingKeyMatches({ normalizedSubject: 'hi' }, { normalizedSubject: 'bye' })).toBe(false)
		expect(threadingKeyMatches({ normalizedSubject: '' }, { normalizedSubject: '' })).toBe(false)
	})
})

describe('email helpers', () => {
	it('normalizeEmail lowercases and trims', () => {
		expect(normalizeEmail('  Alice@Example.COM ')).toBe('alice@example.com')
	})
	it('isPlausibleEmail validates basics', () => {
		expect(isPlausibleEmail('a@b.co')).toBe(true)
		expect(isPlausibleEmail('not-an-email')).toBe(false)
		expect(isPlausibleEmail('a@b')).toBe(false)
	})
})

describe('RFC Message-Id helpers', () => {
	it('normalizes bare and bracketed message IDs', () => {
		expect(normalizeRfcMessageId('abc@example.com')).toBe('<abc@example.com>')
		expect(normalizeRfcMessageId(' <abc@example.com> ')).toBe('<abc@example.com>')
		expect(normalizeRfcMessageId('<<abc@example.com>>')).toBe('<abc@example.com>')
		expect(normalizeRfcMessageId('')).toBeNull()
		expect(normalizeRfcMessageId('bad id@example.com')).toBeNull()
		expect(normalizeRfcMessageId('<>')).toBeNull()
	})
	it('emits both canonical and bare variants for lookup', () => {
		expect(rfcMessageIdVariants('<abc@host>')).toEqual(['<abc@host>', 'abc@host'])
		expect(rfcMessageIdVariants('abc@host')).toEqual(['<abc@host>', 'abc@host'])
		expect(rfcMessageIdVariants(null)).toEqual([])
	})
})

describe('recipient parsing & deduping', () => {
	it('splits quoted names with commas, semicolons, and bare whitespace-separated emails', () => {
		expect(splitRecipientInput('"Doe, Jane" <jane@example.com>, bob@example.com; carol@example.com')).toEqual(
			['"Doe, Jane" <jane@example.com>', 'bob@example.com', 'carol@example.com']
		)
		expect(splitRecipientInput('one@example.com two@example.com')).toEqual([
			'one@example.com',
			'two@example.com'
		])
	})

	it('parses Name <email>, bare <email>, and plain addresses without corrupting angle brackets', () => {
		expect(parseEmailAddressInput('Jane Doe <JANE@example.com>')).toEqual({
			email: 'jane@example.com',
			name: 'Jane Doe'
		})
		expect(parseEmailAddressInput('"Doe, Jane" <jane@example.com>')).toEqual({
			email: 'jane@example.com',
			name: 'Doe, Jane'
		})
		expect(parseEmailAddressInput('<jane@example.com>')).toEqual({
			email: 'jane@example.com',
			name: null
		})
		expect(parseEmailAddressInput('bob@example.com')).toEqual({
			email: 'bob@example.com',
			name: null
		})
		expect(parseEmailAddressInput('broken <bob@example.com')).toBeNull()
		expect(parseEmailAddressInput('not-an-email')).toBeNull()
	})

	it('dedupes case-insensitively and drops invalid emails', () => {
		expect(
			dedupeMailAddresses([
				{ email: 'Alice@Example.com', name: 'Alice' },
				{ email: 'alice@example.com', name: 'Duplicate' },
				{ email: 'invalid' }
			])
		).toEqual([{ email: 'alice@example.com', name: 'Alice' }])
	})
})

describe('resolveInboundReplyTarget', () => {
	const own = new Set(['Support@Acme.com', 'sales@acme.com'])

	it('treats external From as inbound customer address', () => {
		expect(
			resolveInboundReplyTarget({
				from: { email: 'jane@customer.example', name: 'Jane' },
				to: [{ email: 'support@acme.com' }],
				ownAddresses: own
			})
		).toEqual({
			direction: 'inbound',
			customerAddress: { email: 'jane@customer.example', name: 'Jane' }
		})
	})

	it('prefers Reply-To over From when sender is a relay or contact form', () => {
		expect(
			resolveInboundReplyTarget({
				from: { email: 'noreply@form.example', name: 'Contact Form' },
				replyTo: [{ email: 'RealUser@Client.example', name: 'Real User' }],
				to: [{ email: 'support@acme.com' }],
				ownAddresses: own
			})
		).toEqual({
			direction: 'inbound',
			customerAddress: { email: 'realuser@client.example', name: 'Real User' }
		})
	})

	it('classifies self-sent mail as outbound and picks first external To/Cc', () => {
		expect(
			resolveInboundReplyTarget({
				from: { email: 'support@acme.com', name: 'Support' },
				to: [{ email: 'sales@acme.com' }, { email: 'jane@customer.example', name: 'Jane' }],
				ownAddresses: own
			})
		).toEqual({
			direction: 'outbound',
			customerAddress: { email: 'jane@customer.example', name: 'Jane' }
		})
	})

	it('handles self-to-self without returning own address as customer', () => {
		expect(
			resolveInboundReplyTarget({
				from: { email: 'support@acme.com' },
				to: [{ email: 'support@acme.com' }],
				ownAddresses: own
			})
		).toEqual({
			direction: 'outbound',
			customerAddress: null
		})
	})

	it('extracts external participant emails excluding own addresses', () => {
		const ext = extractExternalParticipantEmails({
			from: { email: 'noreply@form.example' },
			replyTo: [{ email: 'real@client.example' }],
			to: [{ email: 'support@acme.com' }, { email: 'cc1@client.example' }],
			cc: [{ email: 'sales@acme.com' }, { email: 'partner@other.example' }],
			ownAddresses: own
		})
		expect([...ext].sort()).toEqual([
			'cc1@client.example',
			'noreply@form.example',
			'partner@other.example',
			'real@client.example'
		])
	})
})

describe('computeReplyRecipients', () => {
	const own = new Set(['support@acme.com', 'alias@acme.com'])

	it('replies to Reply-To on latest inbound and excludes own addresses in Reply All', () => {
		const resReply = computeReplyRecipients({
			mode: 'reply',
			conversationCustomerEmail: 'old@customer.example',
			ownAddresses: own,
			messages: [
				{
					direction: 'inbound',
					fromAddr: { email: 'noreply@form.example', name: 'Form' },
					replyToAddrs: [{ email: 'real@client.example', name: 'Real Client' }],
					toAddrs: [{ email: 'support@acme.com' }, { email: 'colleague@client.example' }],
					ccAddrs: [{ email: 'alias@acme.com' }, { email: 'manager@client.example' }]
				}
			]
		})
		expect(resReply).toEqual({
			to: [{ email: 'real@client.example', name: 'Real Client' }],
			cc: []
		})

		const resAll = computeReplyRecipients({
			mode: 'reply_all',
			conversationCustomerEmail: 'old@customer.example',
			ownAddresses: own,
			messages: [
				{
					direction: 'inbound',
					fromAddr: { email: 'noreply@form.example', name: 'Form' },
					replyToAddrs: [{ email: 'real@client.example', name: 'Real Client' }],
					toAddrs: [{ email: 'support@acme.com' }, { email: 'colleague@client.example' }],
					ccAddrs: [
						{ email: 'alias@acme.com' },
						{ email: 'manager@client.example' },
						{ email: 'real@client.example' }
					]
				}
			]
		})
		expect(resAll.to).toEqual([{ email: 'real@client.example', name: 'Real Client' }])
		expect(resAll.cc.map((c) => c.email)).toEqual([
			'noreply@form.example',
			'colleague@client.example',
			'manager@client.example'
		])
	})

	it('uses external recipient on outbound-only threads and never picks own address', () => {
		const res = computeReplyRecipients({
			mode: 'reply_all',
			conversationCustomerEmail: 'support@acme.com',
			ownAddresses: own,
			messages: [
				{
					direction: 'outbound',
					fromAddr: { email: 'support@acme.com' },
					toAddrs: [{ email: 'buyer@client.example', name: 'Buyer' }],
					ccAddrs: [{ email: 'ops@client.example' }, { email: 'alias@acme.com' }]
				}
			]
		})
		expect(res.to).toEqual([{ email: 'buyer@client.example', name: 'Buyer' }])
		expect(res.cc).toEqual([{ email: 'ops@client.example', name: null }])
	})

	it('replies to latest external sender in multi-party thread', () => {
		const res = computeReplyRecipients({
			mode: 'reply',
			conversationCustomerEmail: 'original@client.example',
			ownAddresses: own,
			messages: [
				{
					direction: 'inbound',
					fromAddr: { email: 'original@client.example' },
					toAddrs: [{ email: 'support@acme.com' }],
					ccAddrs: []
				},
				{
					direction: 'inbound',
					fromAddr: { email: 'escalated@client.example', name: 'Escalation Lead' },
					toAddrs: [{ email: 'support@acme.com' }],
					ccAddrs: [{ email: 'original@client.example' }]
				}
			]
		})
		expect(res.to).toEqual([{ email: 'escalated@client.example', name: 'Escalation Lead' }])
	})
})

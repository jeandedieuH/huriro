import { describe, expect, test } from 'bun:test'
import { createHmac } from 'node:crypto'
import { buildMeetingIcsInvite } from './ics'
import { createGetStreamVideoProvider, verifyStreamWebhookSignature } from './stream-provider'
import { hashPasscode, hashSecretToken, verifyPasscodeHash } from './waiting-room'
import { extractWorkspaceIdFromCallCid } from './webhooks'

describe('GetStream Video Provider', () => {
	const provider = createGetStreamVideoProvider()
	const creds = {
		provider: 'getstream' as const,
		apiKey: 'stream-key-123',
		apiSecret: 'stream-secret-456-super-secret'
	}

	test('builds workspace-scoped callCid and short-lived call_cids JWT', () => {
		const wsId = '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e0f'
		const meetingId = '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e99'
		const ids = provider.buildCallIdentifier(wsId, meetingId, 'video')
		expect(ids.callType).toBe('huriro_video')
		expect(ids.callCid).toBe(
			'huriro_video:ws_018f7c9e7b2a7c3d8e4f5a6b7c8d9e0f_018f7c9e7b2a7c3d8e4f5a6b7c8d9e99'
		)
		expect(extractWorkspaceIdFromCallCid(ids.callCid)).toBe(wsId)

		const token = provider.mintToken({
			credentials: creds,
			userId: 'user-1',
			callCid: ids.callCid,
			role: 'host',
			ttlSeconds: 600
		})
		const parts = token.split('.')
		expect(parts).toHaveLength(3)
		const payload = JSON.parse(Buffer.from(parts[1]!, 'base64url').toString('utf8')) as {
			user_id: string
			call_cids: string[]
			role: string
		}
		expect(payload.user_id).toBe('user-1')
		expect(payload.call_cids).toEqual([ids.callCid])
		expect(payload.role).toBe('host')
	})

	test('verifies Stream webhook HMAC-SHA256 signature', () => {
		const secret = 'whsec_stream_test_123'
		const body = JSON.stringify({ type: 'call.session_ended', call_cid: 'huriro_voice:ws_abc' })
		const validSig = createHmac('sha256', secret).update(body, 'utf8').digest('hex')
		expect(verifyStreamWebhookSignature(secret, body, validSig)).toBe(true)
		expect(verifyStreamWebhookSignature(secret, body, '0'.repeat(64))).toBe(false)
		expect(verifyStreamWebhookSignature(secret, body, null)).toBe(false)
	})

	test('ensureCall forwards dynamic maxDurationSeconds to GetStream settings_override.limits', async () => {
		const calls: { url: string; body: Record<string, unknown> }[] = []
		const mockedProvider = createGetStreamVideoProvider({
			apiBaseUrl: 'https://video.stream-io.test',
			resolver: async () => [{ address: '93.184.216.34', family: 4 as const }],
			fetchImpl: (async (input: string | URL | Request, init?: RequestInit) => {
				const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
				const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {}
				calls.push({ url, body })
				return new Response(JSON.stringify({ call: { cid: 'huriro_voice:ws_test' } }), {
					status: 201,
					headers: { 'content-type': 'application/json' }
				})
			}) as unknown as typeof fetch
		})

		await mockedProvider.ensureCall({
			credentials: creds,
			workspaceId: '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e0f',
			meetingId: '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e88',
			tier: 'voice',
			createdByUserId: 'user-1',
			maxParticipants: 25,
			maxDurationSeconds: 1800
		})

		expect(calls).toHaveLength(1)
		expect(calls[0]?.url).toContain('https://video.stream-io.test/video/call/huriro_voice/')
		const settingsOverride = (
			calls[0]?.body['data'] as { settings_override?: { limits?: Record<string, unknown> } } | undefined
		)?.settings_override
		expect(settingsOverride?.limits?.['max_participants']).toBe(25)
		expect(settingsOverride?.limits?.['max_duration_seconds']).toBe(1800)
	})
})

describe('Waiting room passcodes, tokens & .ics', () => {
	test('hashes and verifies meeting passcodes and knock tokens', () => {
		const hash = hashPasscode('2468')
		expect(verifyPasscodeHash('2468', hash)).toBe(true)
		expect(verifyPasscodeHash('9999', hash)).toBe(false)
		expect(hashSecretToken('abc')).not.toBe('abc')
	})

	test('generates valid RFC 5545 .ics invitation', () => {
		const ics = buildMeetingIcsInvite({
			meetingId: 'm-1',
			title: 'Sprint Review, Q4',
			description: 'Review deliverables',
			startsAtIso: '2026-12-02T14:00:00.000Z',
			endsAtIso: '2026-12-02T14:45:00.000Z',
			joinUrl: 'https://huriro.xyz/meet/abc123',
			organizerEmail: 'ops@huriro.xyz',
			attendeeEmails: ['guest@example.com']
		})
		expect(ics).toContain('BEGIN:VCALENDAR')
		expect(ics).toContain('SUMMARY:Sprint Review\\, Q4')
		expect(ics).toContain('DTSTART:20261202T140000Z')
		expect(ics).toContain('ATTENDEE;RSVP=TRUE:mailto:guest@example.com')
		expect(ics).toContain('END:VCALENDAR')
	})
})

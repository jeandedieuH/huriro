import { describe, expect, test } from 'bun:test'
import { createHmac } from 'node:crypto'
import type { Queryable } from '@huriro/db'
import { buildMeetingIcsInvite } from './ics'
import { createGetStreamVideoProvider, verifyStreamWebhookSignature } from './stream-provider'
import {
	hashPasscode,
	hashSecretToken,
	listIsolatedMeetingChat,
	postIsolatedMeetingChat,
	verifyPasscodeHash
} from './waiting-room'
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
		expect(ids.callId).toBe('018f7c9e7b2a7c3d8e4f5a6b7c8d9e0f018f7c9e7b2a7c3d8e4f5a6b7c8d9e99')
		expect(ids.callId).toHaveLength(64)
		expect(ids.callCid).toBe('huriro_video:018f7c9e7b2a7c3d8e4f5a6b7c8d9e0f018f7c9e7b2a7c3d8e4f5a6b7c8d9e99')
		expect(extractWorkspaceIdFromCallCid(ids.callCid)).toBe(wsId)
		// Pre-fix rows used a 68-character `ws_<workspace>_<meeting>` shape; keep
		// parsing them so old webhook/event payloads remain diagnosable.
		expect(
			extractWorkspaceIdFromCallCid(
				'huriro_video:ws_018f7c9e7b2a7c3d8e4f5a6b7c8d9e0f_018f7c9e7b2a7c3d8e4f5a6b7c8d9e99'
			)
		).toBe(wsId)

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
				const [, type, id] = new URL(url).pathname.match(/\/video\/call\/([^/]+)\/([^/]+)$/) ?? []
				return new Response(JSON.stringify({ call: { cid: `${type}:${id}` } }), {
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
		const createdByData = (calls[0]?.body['data'] ?? {}) as { created_by?: { id?: string } }
		expect(createdByData.created_by?.id).toBe('user-1')
	})

	test('ensureCall fails closed with sanitized 503 when provisioning rejects, is non-2xx, or returns a mismatched cid', async () => {
		const input = {
			credentials: creds,
			workspaceId: '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e0f',
			meetingId: '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e88',
			tier: 'voice' as const,
			createdByUserId: 'user-1'
		}
		const makeProvider = (fetchImpl: typeof fetch) =>
			createGetStreamVideoProvider({
				apiBaseUrl: 'https://video.stream-io.test',
				resolver: async () => [{ address: '93.184.216.34', family: 4 as const }],
				fetchImpl
			})

		for (const fetchImpl of [
			(async () => {
				throw new Error('secret upstream detail')
			}) as unknown as typeof fetch,
			(async () => new Response('secret upstream detail', { status: 500 })) as unknown as typeof fetch,
			(async () => Response.json({ call: { cid: 'huriro_voice:wrong' } })) as unknown as typeof fetch,
			(async () => new Response('{not-json', { status: 200 })) as unknown as typeof fetch
		]) {
			await expect(makeProvider(fetchImpl).ensureCall(input)).rejects.toMatchObject({
				status: 503,
				code: 'internal',
				message:
					'Could not connect to the calling service. Check Stream credentials and the configured Huriro call types, then retry.'
			})
		}

		const success = makeProvider((async (inputValue: string | URL | Request) => {
			const url =
				typeof inputValue === 'string'
					? inputValue
					: inputValue instanceof URL
						? inputValue.toString()
						: inputValue.url
			const [, type, id] = new URL(url).pathname.match(/\/video\/call\/([^/]+)\/([^/]+)$/) ?? []
			return Response.json({ call: { cid: `${type}:${id}` } })
		}) as unknown as typeof fetch)
		await expect(success.ensureCall(input)).resolves.toMatchObject({ callType: 'huriro_voice' })
	})

	test('ensureCall marks upstream 4xx configuration failures as non-retryable without leaking provider details', async () => {
		const input = {
			credentials: creds,
			workspaceId: '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e0f',
			meetingId: '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e88',
			tier: 'voice' as const,
			createdByUserId: 'user-1'
		}
		const makeProvider = (fetchImpl: typeof fetch) =>
			createGetStreamVideoProvider({
				apiBaseUrl: 'https://video.stream-io.test',
				resolver: async () => [{ address: '93.184.216.34', family: 4 as const }],
				fetchImpl
			})

		const badRequest = makeProvider((async () =>
			Response.json(
				{
					code: 16,
					message: 'secret upstream detail: call id exceeds 64 characters',
					StatusCode: 400,
					unrecoverable: true
				},
				{ status: 400 }
			)) as unknown as typeof fetch)
		await expect(badRequest.ensureCall(input)).rejects.toMatchObject({
			status: 503,
			code: 'internal',
			message:
				'Calling is not configured correctly for this workspace. Ask an administrator to check the Stream credentials and Huriro call types.',
			ext: { retryable: false }
		})

		const serverError = makeProvider((async () =>
			Response.json(
				{ code: 0, message: 'secret upstream detail: temporary failure', StatusCode: 500 },
				{ status: 500 }
			)) as unknown as typeof fetch)
		await expect(serverError.ensureCall(input)).rejects.toMatchObject({
			status: 503,
			code: 'internal',
			message:
				'Could not connect to the calling service. Check Stream credentials and the configured Huriro call types, then retry.',
			ext: { retryable: true }
		})
	})

	test('mintToken maps Huriro meeting roles to GetStream built-in call roles', () => {
		const callCid = 'huriro_video:018f7c9e7b2a7c3d8e4f5a6b7c8d9e0f018f7c9e7b2a7c3d8e4f5a6b7c8d9e99'
		const expectedRoles: Array<
			['host' | 'cohost' | 'participant' | 'guest', 'host' | 'moderator' | 'call_member']
		> = [
			['host', 'host'],
			['cohost', 'moderator'],
			['participant', 'call_member'],
			['guest', 'call_member']
		]
		for (const [huriroRole, streamRole] of expectedRoles) {
			const token = provider.mintToken({
				credentials: creds,
				userId: `user-${huriroRole}`,
				callCid,
				role: huriroRole,
				ttlSeconds: 300
			})
			const part = token.split('.')[1] ?? ''
			const payload = JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as {
				role: string
			}
			expect(payload.role).toBe(streamRole)
		}
	})

	test('ensureCall auto-provisions missing huriro_video and huriro_voice call types then retries', async () => {
		for (const tier of ['video', 'voice'] as const) {
			const callType = tier === 'voice' ? 'huriro_voice' : 'huriro_video'
			const requests: Array<{ method: string; path: string; body: Record<string, unknown> }> = []
			let createdCallType = false
			const mockedProvider = createGetStreamVideoProvider({
				apiBaseUrl: 'https://video.stream-io.test',
				resolver: async () => [{ address: '93.184.216.34', family: 4 as const }],
				fetchImpl: (async (inputValue: string | URL | Request, init?: RequestInit) => {
					const url = new URL(
						typeof inputValue === 'string'
							? inputValue
							: inputValue instanceof URL
								? inputValue.toString()
								: inputValue.url
					)
					const body =
						typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {}
					requests.push({ method: init?.method ?? 'GET', path: url.pathname, body })

					if (url.pathname === '/api/v2/video/calltypes') {
						createdCallType = true
						return Response.json({ call_type: { name: callType } }, { status: 201 })
					}

					const [, type, id] = url.pathname.match(/\/video\/call\/([^/]+)\/([^/]+)$/) ?? []
					if (!createdCallType) {
						return Response.json(
							{
								code: 16,
								message: `GetOrCreateCall failed with error: "${callType}: call type does not exist, available call types are: [agent, audio_call, audio_room, default, development, livestream]"`
							},
							{ status: 404 }
						)
					}
					return Response.json({ call: { cid: `${type}:${id}` } }, { status: 201 })
				}) as unknown as typeof fetch
			})

			const res = await mockedProvider.ensureCall({
				credentials: creds,
				workspaceId: '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e0f',
				meetingId: '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e88',
				tier,
				createdByUserId: 'user-1'
			})
			expect(res.callType).toBe(callType)
			expect(requests.map((r) => `${r.method} ${r.path}`)).toEqual([
				`POST /video/call/${callType}/018f7c9e7b2a7c3d8e4f5a6b7c8d9e0f018f7c9e7b2a7c3d8e4f5a6b7c8d9e88`,
				'POST /api/v2/video/calltypes',
				`POST /video/call/${callType}/018f7c9e7b2a7c3d8e4f5a6b7c8d9e0f018f7c9e7b2a7c3d8e4f5a6b7c8d9e88`
			])

			const createBody = (requests[1]?.body ?? {}) as {
				name: string
				settings: {
					audio: { default_device: string }
					video: { enabled: boolean; target_resolution?: { width: number; height: number } }
					screensharing: { enabled: boolean; target_resolution?: { width: number; height: number } }
				}
				grants: Record<string, string[]>
			}
			expect(createBody.name).toBe(callType)
			expect(createBody.settings.audio.default_device).toBe('speaker')
			expect(createBody.grants['user']).toEqual([])
			if (tier === 'video') {
				expect(createBody.settings.video.enabled).toBe(true)
				expect(createBody.settings.video.target_resolution).toEqual({ width: 1280, height: 720 })
				expect(createBody.settings.screensharing.enabled).toBe(true)
				expect(createBody.settings.screensharing.target_resolution).toEqual({ width: 1920, height: 1080 })
				for (const role of ['call_member', 'moderator', 'host', 'admin']) {
					expect(createBody.grants[role]).toContain('send-video')
					expect(createBody.grants[role]).toContain('screenshare')
				}
			} else {
				expect(createBody.settings.video.enabled).toBe(false)
				expect(createBody.settings.screensharing.enabled).toBe(false)
				for (const perms of Object.values(createBody.grants)) {
					expect(perms).not.toContain('send-video')
					expect(perms).not.toContain('screenshare')
				}
			}
		}
	})

	test('ensureCall treats already-exists call type responses idempotently and deduplicates concurrent provisioning', async () => {
		for (const conflictResponse of [
			() => Response.json({ code: 4, message: 'conflict' }, { status: 409 }),
			() => Response.json({ code: 4, message: 'call type huriro_video already exists' }, { status: 400 })
		]) {
			let createCallTypeHits = 0
			const callAttempts = new Map<string, number>()
			const mockedProvider = createGetStreamVideoProvider({
				apiBaseUrl: 'https://video.stream-io.test',
				resolver: async () => [{ address: '93.184.216.34', family: 4 as const }],
				fetchImpl: (async (inputValue: string | URL | Request) => {
					const url = new URL(
						typeof inputValue === 'string'
							? inputValue
							: inputValue instanceof URL
								? inputValue.toString()
								: inputValue.url
					)
					if (url.pathname === '/api/v2/video/calltypes') {
						createCallTypeHits += 1
						await new Promise((resolve) => setTimeout(resolve, 25))
						return conflictResponse()
					}
					const count = (callAttempts.get(url.pathname) ?? 0) + 1
					callAttempts.set(url.pathname, count)
					if (count === 1) {
						return Response.json(
							{ code: 16, message: 'huriro_video: call type does not exist' },
							{ status: 404 }
						)
					}
					const [, type, id] = url.pathname.match(/\/video\/call\/([^/]+)\/([^/]+)$/) ?? []
					return Response.json({ call: { cid: `${type}:${id}` } }, { status: 201 })
				}) as unknown as typeof fetch
			})

			const results = await Promise.all([
				mockedProvider.ensureCall({
					credentials: creds,
					workspaceId: '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e0f',
					meetingId: '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e81',
					tier: 'video',
					createdByUserId: 'user-1'
				}),
				mockedProvider.ensureCall({
					credentials: creds,
					workspaceId: '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e0f',
					meetingId: '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e82',
					tier: 'video',
					createdByUserId: 'user-2'
				})
			])
			expect(results.map((r) => r.callType)).toEqual(['huriro_video', 'huriro_video'])
			expect(createCallTypeHits).toBe(1)
		}
	})

	test('ensureCall fails closed when call type provisioning is rejected and skips provisioning on unrelated 4xx errors', async () => {
		const input = {
			credentials: creds,
			workspaceId: '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e0f',
			meetingId: '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e88',
			tier: 'video' as const,
			createdByUserId: 'user-1'
		}

		for (const createStatus of [403, 400] as const) {
			const paths: string[] = []
			const mockedProvider = createGetStreamVideoProvider({
				apiBaseUrl: 'https://video.stream-io.test',
				resolver: async () => [{ address: '93.184.216.34', family: 4 as const }],
				fetchImpl: (async (inputValue: string | URL | Request) => {
					const url = new URL(
						typeof inputValue === 'string'
							? inputValue
							: inputValue instanceof URL
								? inputValue.toString()
								: inputValue.url
					)
					paths.push(url.pathname)
					if (url.pathname === '/api/v2/video/calltypes') {
						return Response.json(
							{ code: 17, message: 'secret provisioning failure' },
							{ status: createStatus }
						)
					}
					return Response.json(
						{ code: 16, message: 'huriro_video: call type does not exist' },
						{ status: 404 }
					)
				}) as unknown as typeof fetch
			})

			await expect(mockedProvider.ensureCall(input)).rejects.toMatchObject({
				status: 503,
				code: 'internal',
				message:
					'Calling is not configured correctly for this workspace. Ask an administrator to check the Stream credentials and Huriro call types.',
				ext: { retryable: false }
			})
			expect(paths).toContain('/api/v2/video/calltypes')
		}

		const unrelatedPaths: string[] = []
		const unrelatedProvider = createGetStreamVideoProvider({
			apiBaseUrl: 'https://video.stream-io.test',
			resolver: async () => [{ address: '93.184.216.34', family: 4 as const }],
			fetchImpl: (async (inputValue: string | URL | Request) => {
				const url = new URL(
					typeof inputValue === 'string'
						? inputValue
						: inputValue instanceof URL
							? inputValue.toString()
							: inputValue.url
				)
				unrelatedPaths.push(url.pathname)
				return Response.json({ code: 16, message: 'invalid api key' }, { status: 404 })
			}) as unknown as typeof fetch
		})
		await expect(unrelatedProvider.ensureCall(input)).rejects.toMatchObject({
			status: 503,
			code: 'internal',
			ext: { retryable: false }
		})
		expect(unrelatedPaths).not.toContain('/api/v2/video/calltypes')
	})

	test('endCall and host controls fail closed with sanitized 503 on non-2xx or transport failure', async () => {
		const makeProvider = (fetchImpl: typeof fetch) =>
			createGetStreamVideoProvider({
				apiBaseUrl: 'https://video.stream-io.test',
				resolver: async () => [{ address: '93.184.216.34', family: 4 as const }],
				fetchImpl
			})
		const args = {
			credentials: creds,
			callType: 'huriro_video' as const,
			callId: 'call-1'
		}
		for (const fetchImpl of [
			(async () => new Response('secret upstream detail', { status: 500 })) as unknown as typeof fetch,
			(async () => {
				throw new Error('secret upstream detail')
			}) as unknown as typeof fetch
		]) {
			const mocked = makeProvider(fetchImpl)
			for (const action of [
				() => mocked.endCall(args),
				() => mocked.applyControl({ ...args, action: 'mute_all' as const }),
				() => mocked.applyControl({ ...args, action: 'kick' as const, targetUserId: 'user-2' })
			]) {
				await expect(action()).rejects.toMatchObject({
					status: 503,
					code: 'internal',
					message: 'The calling service could not complete this action. Please retry.'
				})
			}
		}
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

describe('Meeting chat attachments & hydration', () => {
	const WS_ID = '01950000-0000-7000-8000-000000005101'
	const MEETING_ID = '01950000-0000-7000-8000-000000005102'
	const USER_ID = '01950000-0000-7000-8000-000000005103'
	const FILE_ID = '01950000-0000-7000-8000-000000005104'
	const MSG_ID = '01950000-0000-7000-8000-000000005105'
	const CHANNEL_MSG_ID = '01950000-0000-7000-8000-000000005106'

	function createChatTx(opts: { readonly fileScanStatus?: 'clean' | 'infected' | 'missing' } = {}) {
		const insertedAttachmentFileIds: string[] = []
		const txFn = async (strings: TemplateStringsArray, ...values: unknown[]): Promise<unknown[]> => {
			const q = strings.join(' ? ').replace(/\s+/g, ' ').trim()
			if (q.includes('FROM files') && q.includes('WHERE workspace_id')) {
				if (opts.fileScanStatus === 'missing') return []
				return [
					{
						id: FILE_ID,
						filename: 'architecture.png',
						contentType: 'image/png',
						byteSize: 4096,
						scanStatus: opts.fileScanStatus ?? 'clean'
					}
				]
			}
			if (q.includes('INSERT INTO meeting_chat_messages')) {
				return [
					{
						id: MSG_ID,
						meetingId: MEETING_ID,
						senderUserId: USER_ID,
						channelMessageId: CHANNEL_MSG_ID,
						senderName: 'Ada Lovelace',
						bodyText: String(values[5] ?? ''),
						createdAt: '2026-12-31T12:00:00.000Z'
					}
				]
			}
			if (q.includes('INSERT INTO meeting_chat_message_attachments')) {
				insertedAttachmentFileIds.push(String(values[2] ?? ''))
				return []
			}
			if (q.includes('FROM meeting_chat_messages')) {
				return [
					{
						id: MSG_ID,
						meetingId: MEETING_ID,
						senderUserId: USER_ID,
						channelMessageId: CHANNEL_MSG_ID,
						senderName: 'Ada Lovelace',
						bodyText: 'See attached',
						createdAt: '2026-12-31T12:00:00.000Z'
					}
				]
			}
			if (q.includes('FROM meeting_chat_message_attachments')) {
				return [
					{
						meetingChatMessageId: MSG_ID,
						fileId: FILE_ID,
						filename: 'architecture.png',
						contentType: 'image/png',
						byteSize: 4096,
						scanStatus: 'clean'
					}
				]
			}
			return []
		}
		return {
			tx: Object.assign(txFn, { json: (v: unknown) => v }) as unknown as Queryable,
			insertedAttachmentFileIds
		}
	}

	test('rejects blank messages without attachments', async () => {
		const { tx } = createChatTx()
		await expect(
			postIsolatedMeetingChat(tx, {
				workspaceId: WS_ID,
				meetingId: MEETING_ID,
				senderName: 'Ada',
				bodyText: '   '
			})
		).rejects.toMatchObject({ status: 422, code: 'validation_failed' })
	})

	test('allows attachment-only messages, stores attachment join rows, and hydrates downloadUrl', async () => {
		const { tx, insertedAttachmentFileIds } = createChatTx()
		const msg = await postIsolatedMeetingChat(tx, {
			workspaceId: WS_ID,
			meetingId: MEETING_ID,
			senderUserId: USER_ID,
			channelMessageId: CHANNEL_MSG_ID,
			senderName: 'Ada Lovelace',
			bodyText: '',
			attachmentFileIds: [FILE_ID]
		})
		expect(insertedAttachmentFileIds).toEqual([FILE_ID])
		expect(msg.channelMessageId).toBe(CHANNEL_MSG_ID)
		expect(msg.attachments).toEqual([
			{
				fileId: FILE_ID,
				filename: 'architecture.png',
				contentType: 'image/png',
				byteSize: 4096,
				scanStatus: 'clean',
				downloadUrl: `/api/v1/files/${FILE_ID}/download?workspaceId=${WS_ID}`
			}
		])
	})

	test('rejects missing or infected attachment files', async () => {
		await expect(
			postIsolatedMeetingChat(createChatTx({ fileScanStatus: 'missing' }).tx, {
				workspaceId: WS_ID,
				meetingId: MEETING_ID,
				senderName: 'Ada',
				bodyText: 'File',
				attachmentFileIds: [FILE_ID]
			})
		).rejects.toMatchObject({ status: 404, code: 'not_found' })

		await expect(
			postIsolatedMeetingChat(createChatTx({ fileScanStatus: 'infected' }).tx, {
				workspaceId: WS_ID,
				meetingId: MEETING_ID,
				senderName: 'Ada',
				bodyText: 'File',
				attachmentFileIds: [FILE_ID]
			})
		).rejects.toMatchObject({ status: 403, code: 'file_infected' })
	})

	test('lists meeting chat messages with hydrated attachments', async () => {
		const { tx } = createChatTx()
		const msgs = await listIsolatedMeetingChat(tx, WS_ID, MEETING_ID)
		expect(msgs).toHaveLength(1)
		expect(msgs[0]?.attachments).toHaveLength(1)
		expect(msgs[0]?.attachments?.[0]?.filename).toBe('architecture.png')
	})
})

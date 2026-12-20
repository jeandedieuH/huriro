/**
 * GetStream Video provider adapter (ADR-0039).
 *
 * Uses HS256 JWTs signed with the GetStream API secret (`user_id` + `call_cids`
 * scope) and Stream Video REST endpoints routed through `safeEgressFetch`.
 */
import { createHmac } from 'node:crypto'
import { resolveMediaTierEntitlement } from '@huriro/domain'
import { type DnsResolver, safeEgressFetch } from '../../api/egress'
import { HttpError } from '../../api/error'
import { log, scrubSecrets } from '../../api/observability'
import type {
	EnsureMediaCallInput,
	EnsureMediaCallResult,
	MediaControlInput,
	MediaProviderCredentials,
	MeetingsMediaProvider,
	MintMediaTokenInput
} from './provider'

export interface GetStreamProviderOptions {
	readonly apiBaseUrl?: string | undefined
	readonly fetchImpl?: typeof fetch | undefined
	readonly resolver?: DnsResolver | undefined
}

function base64url(input: Buffer | string): string {
	return Buffer.from(input).toString('base64url')
}

export function signStreamJwt(args: {
	readonly apiSecret: string
	readonly payload: Record<string, unknown>
}): string {
	const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
	const body = base64url(JSON.stringify(args.payload))
	const unsigned = `${header}.${body}`
	const signature = createHmac('sha256', args.apiSecret).update(unsigned).digest('base64url')
	return `${unsigned}.${signature}`
}

export function verifyStreamWebhookSignature(
	webhookSecret: string,
	rawBody: string,
	signatureHeader: string | null | undefined
): boolean {
	if (!webhookSecret || !signatureHeader) return false
	const provided = signatureHeader.trim().toLowerCase()
	if (!/^[0-9a-f]{64}$/.test(provided)) return false
	const expected = createHmac('sha256', webhookSecret).update(rawBody, 'utf8').digest('hex')
	return expected === provided
}

interface ParsedStreamApiError {
	readonly streamCode: number | undefined
	readonly message: string | undefined
	readonly unrecoverable: boolean | undefined
}

function sanitizeUpstreamMessage(value: unknown): string | undefined {
	if (typeof value !== 'string') return undefined
	const compacted = scrubSecrets(value).replace(/\s+/g, ' ').trim()
	if (!compacted) return undefined
	return compacted.slice(0, 300)
}

function parseStreamApiError(bodyBytes: Uint8Array): ParsedStreamApiError {
	if (bodyBytes.byteLength === 0) {
		return { streamCode: undefined, message: undefined, unrecoverable: undefined }
	}
	try {
		const parsed = JSON.parse(new TextDecoder().decode(bodyBytes)) as {
			code?: unknown
			message?: unknown
			unrecoverable?: unknown
		}
		return {
			streamCode: typeof parsed.code === 'number' ? parsed.code : undefined,
			message: sanitizeUpstreamMessage(parsed.message),
			unrecoverable: typeof parsed.unrecoverable === 'boolean' ? parsed.unrecoverable : undefined
		}
	} catch {
		return { streamCode: undefined, message: undefined, unrecoverable: undefined }
	}
}

/** Internal upstream failure metadata; only sanitized fields are logged, never returned to clients. */
class StreamApiError extends Error {
	readonly status: number
	readonly streamCode: number | undefined
	readonly upstreamMessage: string | undefined
	readonly upstreamUnrecoverable: boolean | undefined

	constructor(
		status: number,
		streamCode: number | undefined,
		upstreamMessage: string | undefined,
		upstreamUnrecoverable: boolean | undefined
	) {
		super('GetStream Video API returned non-2xx')
		this.name = 'StreamApiError'
		this.status = status
		this.streamCode = streamCode
		this.upstreamMessage = upstreamMessage
		this.upstreamUnrecoverable = upstreamUnrecoverable
	}

	get retryable(): boolean {
		if (this.upstreamUnrecoverable === true) return false
		return this.status === 408 || this.status === 409 || this.status === 429 || this.status >= 500
	}
}

type HuriroCallType = 'huriro_voice' | 'huriro_video'

// Deduplicate concurrent call-type creation per Stream API base + key + type.
const sharedCallTypeProvisions = new Map<string, Promise<void>>()

function isMissingCallTypeError(err: StreamApiError): boolean {
	return err.status === 404 && /call type does not exist/i.test(err.upstreamMessage ?? '')
}

function isCallTypeAlreadyExistsError(err: StreamApiError): boolean {
	return err.status === 409 || (err.status === 400 && /already exists/i.test(err.upstreamMessage ?? ''))
}

/**
 * Maps Huriro meeting roles to GetStream built-in call roles so JWTs never
 * reference uncreated custom roles when `user` grants are restricted.
 */
function mapStreamCallRole(role: MintMediaTokenInput['role']): 'host' | 'moderator' | 'call_member' {
	switch (role) {
		case 'host':
			return 'host'
		case 'cohost':
			return 'moderator'
		case 'participant':
		case 'guest':
			return 'call_member'
	}
}

function buildCallTypeDefinition(callType: HuriroCallType): Record<string, unknown> {
	const caps = resolveMediaTierEntitlement(callType === 'huriro_voice' ? 'voice' : 'video')
	const memberPermissions = [
		'read-call',
		'join-call',
		'send-audio',
		'create-call-reaction',
		'send-event',
		...(caps.allowCamera ? ['send-video'] : []),
		...(caps.allowScreenShare ? ['screenshare'] : [])
	]
	const moderatorPermissions = [...memberPermissions, 'mute-users', 'remove-call-member']
	const hostPermissions = [...moderatorPermissions, 'end-call', 'update-call']

	return {
		name: callType,
		settings: {
			audio: {
				mic_default_on: true,
				speaker_default_on: true,
				default_device: 'speaker',
				access_request_enabled: false
			},
			video: {
				enabled: caps.allowCamera,
				camera_default_on: false,
				access_request_enabled: false,
				...(caps.maxCameraHeight > 0
					? { target_resolution: { width: 1280, height: caps.maxCameraHeight } }
					: {})
			},
			screensharing: {
				enabled: caps.allowScreenShare,
				access_request_enabled: false,
				...(caps.maxScreenShareHeight > 0
					? { target_resolution: { width: 1920, height: caps.maxScreenShareHeight } }
					: {})
			}
		},
		// Deny the default `user` role so only scoped call tokens / members can join.
		grants: {
			user: [],
			call_member: memberPermissions,
			moderator: moderatorPermissions,
			host: hostPermissions,
			admin: hostPermissions
		}
	}
}

export function createGetStreamVideoProvider(opts: GetStreamProviderOptions = {}): MeetingsMediaProvider {
	const apiBase = (opts.apiBaseUrl ?? 'https://video.stream-io-api.com').replace(/\/$/, '')
	const callTypeProvisions = opts.fetchImpl ? new Map<string, Promise<void>>() : sharedCallTypeProvisions

	function serverToken(creds: MediaProviderCredentials): string {
		const now = Math.floor(Date.now() / 1000)
		return signStreamJwt({
			apiSecret: creds.apiSecret,
			payload: {
				server: true,
				iat: now - 5,
				exp: now + 300
			}
		})
	}

	async function callStreamApi(
		creds: MediaProviderCredentials,
		path: string,
		init: { method: 'GET' | 'POST' | 'PATCH'; body?: unknown }
	): Promise<Record<string, unknown> | null> {
		const url = `${apiBase}${path}?api_key=${encodeURIComponent(creds.apiKey)}`
		const res = await safeEgressFetch(url, {
			method: init.method,
			headers: {
				authorization: serverToken(creds),
				'stream-auth-type': 'jwt',
				'content-type': 'application/json'
			},
			...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
			timeoutMs: 6_000,
			maxBytes: 262_144,
			...(opts.fetchImpl ? { fetcher: opts.fetchImpl } : {}),
			...(opts.resolver ? { resolver: opts.resolver } : {})
		})
		if (res.status < 200 || res.status >= 300) {
			const upstream = parseStreamApiError(res.bodyBytes)
			log.warn(
				{
					status: res.status,
					path,
					streamErrorCode: upstream.streamCode,
					streamErrorMessage: upstream.message,
					streamUnrecoverable: upstream.unrecoverable
				},
				'GetStream Video API returned non-2xx'
			)
			throw new StreamApiError(res.status, upstream.streamCode, upstream.message, upstream.unrecoverable)
		}
		if (res.bodyBytes.byteLength === 0) return {}
		return JSON.parse(new TextDecoder().decode(res.bodyBytes)) as Record<string, unknown>
	}

	async function ensureCallType(creds: MediaProviderCredentials, callType: HuriroCallType): Promise<void> {
		const key = `${apiBase}|${creds.apiKey}|${callType}`
		const inflight = callTypeProvisions.get(key)
		if (inflight) {
			await inflight
			return
		}
		const provision = (async () => {
			try {
				await callStreamApi(creds, '/api/v2/video/calltypes', {
					method: 'POST',
					body: buildCallTypeDefinition(callType)
				})
				log.info({ callType }, 'Provisioned missing GetStream call type')
			} catch (err) {
				if (err instanceof StreamApiError && isCallTypeAlreadyExistsError(err)) {
					log.info({ callType }, 'GetStream call type already exists')
					return
				}
				throw err
			}
		})()
		callTypeProvisions.set(key, provision)
		try {
			await provision
		} finally {
			callTypeProvisions.delete(key)
		}
	}

	async function requireStreamAction(
		creds: MediaProviderCredentials,
		path: string,
		body: unknown
	): Promise<void> {
		let retryable = true
		try {
			await callStreamApi(creds, path, { method: 'POST', body })
			return
		} catch (err) {
			// Upstream response bodies stay in sanitized server logs; clients only
			// receive whether the same request is worth retrying.
			if (err instanceof StreamApiError) retryable = err.retryable
		}
		log.warn({ path, retryable }, 'GetStream Video action failed')
		throw new HttpError(
			503,
			'internal',
			retryable
				? 'The calling service could not complete this action. Please retry.'
				: 'The calling service is not configured correctly for this workspace. Ask an administrator to check the Stream configuration.',
			undefined,
			{ retryable }
		)
	}

	return {
		kind: 'getstream',

		buildCallIdentifier(workspaceId, meetingId, tier) {
			const callType = tier === 'voice' ? 'huriro_voice' : 'huriro_video'
			// Stream caps call IDs at 64 characters. Concatenating the two UUIDs
			// without dashes exactly fills that budget while preserving both halves
			// for uniqueness and workspace extraction (ADR-0039 erratum).
			const workspaceHex = workspaceId.replaceAll('-', '').toLowerCase()
			const meetingHex = meetingId.replaceAll('-', '').toLowerCase()
			if (!/^[0-9a-f]{32}$/.test(workspaceHex) || !/^[0-9a-f]{32}$/.test(meetingHex)) {
				throw new Error('Cannot build a Stream call identifier from non-UUID workspace or meeting ids')
			}
			const callId = `${workspaceHex}${meetingHex}`
			return {
				callType,
				callId,
				callCid: `${callType}:${callId}`
			}
		},

		async ensureCall(input: EnsureMediaCallInput): Promise<EnsureMediaCallResult> {
			const id = this.buildCallIdentifier(input.workspaceId, input.meetingId, input.tier)
			const caps = resolveMediaTierEntitlement(input.tier)

			const settingsOverride: Record<string, unknown> = {
				audio: {
					mic_default_on: true,
					speaker_default_on: true,
					default_device: 'speaker'
				},
				video: {
					enabled: caps.allowCamera,
					camera_default_on: false,
					...(caps.maxCameraHeight > 0
						? { target_resolution: { width: 1280, height: caps.maxCameraHeight } }
						: {})
				},
				screensharing: {
					enabled: caps.allowScreenShare,
					...(caps.maxScreenShareHeight > 0
						? { target_resolution: { width: 1920, height: caps.maxScreenShareHeight } }
						: {})
				},
				limits: {
					...(input.maxParticipants ? { max_participants: input.maxParticipants } : {}),
					...(input.maxDurationSeconds ? { max_duration_seconds: input.maxDurationSeconds } : {})
				}
			}

			let result: Record<string, unknown> | null
			let streamError: StreamApiError | null = null
			const requestBody = {
				data: {
					created_by: { id: input.createdByUserId },
					custom: {
						workspace_id: input.workspaceId,
						meeting_id: input.meetingId,
						tier: input.tier
					},
					settings_override: settingsOverride
				}
			}
			const callPath = `/video/call/${id.callType}/${id.callId}`
			try {
				result = await callStreamApi(input.credentials, callPath, {
					method: 'POST',
					body: requestBody
				})
			} catch (err) {
				if (err instanceof StreamApiError && isMissingCallTypeError(err)) {
					try {
						await ensureCallType(input.credentials, id.callType)
						result = await callStreamApi(input.credentials, callPath, {
							method: 'POST',
							body: requestBody
						})
					} catch (retryErr) {
						if (retryErr instanceof StreamApiError) streamError = retryErr
						result = null
					}
				} else {
					if (err instanceof StreamApiError) streamError = err
					result = null
				}
			}
			const call = result?.['call']
			if (!call || typeof call !== 'object' || !('cid' in call) || call.cid !== id.callCid) {
				const retryable = streamError?.retryable ?? true
				log.warn(
					{
						callType: id.callType,
						retryable,
						upstreamStatus: streamError?.status,
						streamErrorCode: streamError?.streamCode,
						streamErrorMessage: streamError?.upstreamMessage,
						streamUnrecoverable: streamError?.upstreamUnrecoverable
					},
					'Stream call provisioning failed'
				)
				throw new HttpError(
					503,
					'internal',
					retryable
						? 'Could not connect to the calling service. Check Stream credentials and the configured Huriro call types, then retry.'
						: 'Calling is not configured correctly for this workspace. Ask an administrator to check the Stream credentials and Huriro call types.',
					undefined,
					{ retryable }
				)
			}
			return id
		},

		mintToken(input: MintMediaTokenInput): string {
			const now = Math.floor(Date.now() / 1000)
			const ttl = input.ttlSeconds ?? 900
			return signStreamJwt({
				apiSecret: input.credentials.apiSecret,
				payload: {
					user_id: input.userId,
					call_cids: [input.callCid],
					role: mapStreamCallRole(input.role),
					iat: now - 5,
					exp: now + ttl
				}
			})
		},

		async endCall(args) {
			await requireStreamAction(
				args.credentials,
				`/video/call/${args.callType}/${args.callId}/mark_ended`,
				{}
			)
		},

		async applyControl(input: MediaControlInput) {
			if (input.action === 'mute_all') {
				await requireStreamAction(
					input.credentials,
					`/video/call/${input.callType}/${input.callId}/mute_users`,
					{ all_users: true, audio: true }
				)
			} else if (input.action === 'kick' && input.targetUserId) {
				await requireStreamAction(input.credentials, `/video/call/${input.callType}/${input.callId}/kick`, {
					user_id: input.targetUserId
				})
			}
		},

		async queryActiveParticipantCount(args) {
			try {
				const data = await callStreamApi(args.credentials, `/video/call/${args.callType}/${args.callId}`, {
					method: 'GET'
				})
				const call = data?.['call'] as Record<string, unknown> | undefined
				const session = call?.['session'] as Record<string, unknown> | undefined
				const participants = session?.['participants']
				return Array.isArray(participants) ? participants.length : null
			} catch {
				return null
			}
		},

		capabilitiesForTier(tier) {
			return resolveMediaTierEntitlement(tier)
		}
	}
}

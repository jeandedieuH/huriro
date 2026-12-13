/**
 * GetStream Video provider adapter (ADR-0039).
 *
 * Uses HS256 JWTs signed with the GetStream API secret (`user_id` + `call_cids`
 * scope) and Stream Video REST endpoints routed through `safeEgressFetch`.
 */
import { createHmac } from 'node:crypto'
import { resolveMediaTierEntitlement } from '@huriro/domain'
import { type DnsResolver, safeEgressFetch } from '../../api/egress'
import { log } from '../../api/observability'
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

export function createGetStreamVideoProvider(opts: GetStreamProviderOptions = {}): MeetingsMediaProvider {
	const apiBase = (opts.apiBaseUrl ?? 'https://video.stream-io-api.com').replace(/\/$/, '')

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
			const detail = new TextDecoder().decode(res.bodyBytes).slice(0, 300)
			log.warn({ status: res.status, path, detail }, 'GetStream Video API returned non-2xx')
			return null
		}
		if (res.bodyBytes.byteLength === 0) return {}
		return JSON.parse(new TextDecoder().decode(res.bodyBytes)) as Record<string, unknown>
	}

	return {
		kind: 'getstream',

		buildCallIdentifier(workspaceId, meetingId, tier) {
			const callType = tier === 'voice' ? 'huriro_voice' : 'huriro_video'
			const callId = `ws_${workspaceId.replaceAll('-', '')}_${meetingId.replaceAll('-', '')}`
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

			// Best-effort sync to GetStream edge; if offline/unit-test without live Stream API,
			// local call identifier & scoped JWT still allow deterministic execution.
			try {
				await callStreamApi(input.credentials, `/video/call/${id.callType}/${id.callId}`, {
					method: 'POST',
					body: {
						data: {
							created_by_id: input.createdByUserId,
							custom: {
								workspace_id: input.workspaceId,
								meeting_id: input.meetingId,
								tier: input.tier
							},
							settings_override: settingsOverride
						}
					}
				})
			} catch (err) {
				log.warn({ err, callCid: id.callCid }, 'GetStream ensureCall skipped (unreachable or test env)')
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
					role: input.role,
					iat: now - 5,
					exp: now + ttl
				}
			})
		},

		async endCall(args) {
			try {
				await callStreamApi(args.credentials, `/video/call/${args.callType}/${args.callId}/mark_ended`, {
					method: 'POST',
					body: {}
				})
			} catch (err) {
				log.warn({ err, callId: args.callId }, 'GetStream endCall skipped')
			}
		},

		async applyControl(input: MediaControlInput) {
			try {
				if (input.action === 'mute_all') {
					await callStreamApi(input.credentials, `/video/call/${input.callType}/${input.callId}/mute_users`, {
						method: 'POST',
						body: { all_users: true, audio: true }
					})
				} else if (input.action === 'kick' && input.targetUserId) {
					await callStreamApi(input.credentials, `/video/call/${input.callType}/${input.callId}/kick`, {
						method: 'POST',
						body: { user_id: input.targetUserId }
					})
				}
			} catch (err) {
				log.warn({ err, action: input.action, callId: input.callId }, 'GetStream applyControl skipped')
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

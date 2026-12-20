/**
 * Decoupled REST client for the V2-P6 companion launcher spike.
 *
 * Strictly zero Electron, webview, Yjs, or WebRTC dependencies. Talks only to
 * Huriro's documented `/api/auth/*` (RFC 8628 device flow) and
 * `/api/v1/agent/tools/*` REST endpoints using bearer tokens or `hrk_` keys.
 */
import { randomUUID } from 'node:crypto'

export const COMPANION_CLIENT_ID = 'huriro-cli'
export const DEVICE_GRANT_TYPE = 'urn:ietf:params:oauth:grant-type:device_code'

export interface CompanionClientOptions {
	readonly serverUrl: string
	readonly workspaceId: string
	readonly fetchImpl?: typeof fetch
	readonly sleepImpl?: (ms: number) => Promise<void>
	readonly idGenerator?: () => string
}

export interface CompanionDeviceStart {
	readonly deviceCode: string
	readonly userCode: string
	readonly verificationUri?: string | undefined
	readonly verificationUriComplete?: string | undefined
	readonly interval: number
	readonly expiresIn: number
}

export interface CompanionTokens {
	readonly accessToken: string
	readonly refreshToken?: string | undefined
	readonly expiresIn?: number | undefined
	readonly scope?: string | undefined
}

export interface CompanionToolResponse<T = unknown> {
	readonly status: 'executed' | 'approval_required' | 'needs_confirmation'
	readonly data?: T
	readonly markdown?: string | undefined
	readonly approvalId?: string | undefined
	readonly approveUrl?: string | undefined
}

export interface CompanionError {
	readonly status: number
	readonly code: string
	readonly message: string
}

export type CompanionResult<T> =
	| { readonly ok: true; readonly value: T }
	| { readonly ok: false; readonly error: CompanionError }

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])

/** Scrub bearer/API keys so secrets never leak into logs or returned errors. */
export function redactSecrets(input: string): string {
	return input
		.replace(/hrk_[A-Za-z0-9_-]+/g, 'hrk_[REDACTED]')
		.replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
		.replace(
			/("?(?:access_token|refresh_token|device_code|authorization)"?\s*[:=]\s*"?)[^"\s,&]+/gi,
			'$1[REDACTED]'
		)
}

/**
 * Normalize and validate a Huriro server origin.
 * Allows HTTPS everywhere and plain HTTP only on loopback hosts for local dev.
 */
export function normalizeServerOrigin(raw: string): string {
	const trimmed = raw.trim()
	if (!trimmed) throw new Error('Server URL must not be empty')
	let parsed: URL
	try {
		parsed = new URL(trimmed)
	} catch {
		throw new Error(`Invalid server URL: ${redactSecrets(trimmed)}`)
	}
	if (parsed.username || parsed.password) {
		throw new Error('Server URL must not embed credentials')
	}
	const isHttps = parsed.protocol === 'https:'
	const isLoopbackHttp = parsed.protocol === 'http:' && LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())
	if (!isHttps && !isLoopbackHttp) {
		throw new Error('Server URL must use https:// (http:// is allowed only for loopback hosts)')
	}
	return parsed.origin
}

function defaultSleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms))
}

function mapProblemError(
	status: number,
	body: Record<string, unknown>,
	rawFallback?: string
): CompanionError {
	const codeRaw = body['code'] ?? body['error']
	const code =
		typeof codeRaw === 'string' && codeRaw.length > 0
			? codeRaw
			: status === 401
				? 'unauthorized'
				: status === 403
					? 'forbidden'
					: 'request_failed'
	const detailRaw = body['detail'] ?? body['message'] ?? body['title'] ?? rawFallback
	const message = redactSecrets(typeof detailRaw === 'string' && detailRaw.length > 0 ? detailRaw : code)
	return { status, code, message }
}

export interface CompanionClient {
	readonly origin: string
	readonly workspaceId: string
	startDeviceFlow(scope: string): Promise<CompanionResult<CompanionDeviceStart>>
	pollDeviceTokens(
		deviceCode: string,
		timing: { readonly interval: number; readonly expiresIn: number; readonly maxAttempts?: number }
	): Promise<CompanionResult<CompanionTokens>>
	captureTask(
		token: string,
		input: { readonly title: string; readonly description?: string; readonly projectId?: string }
	): Promise<CompanionResult<CompanionToolResponse>>
	captureNote(
		token: string,
		input: { readonly title: string; readonly markdown?: string }
	): Promise<CompanionResult<CompanionToolResponse>>
	searchUnified(
		token: string,
		input: { readonly query: string; readonly limit?: number }
	): Promise<CompanionResult<CompanionToolResponse>>
	getApprovalStatus(token: string, approvalId: string): Promise<CompanionResult<CompanionToolResponse>>
}

/** Create a pure-TS REST client targeting Huriro's OpenAPI 3.1 agent & auth endpoints. */
export function createCompanionClient(options: CompanionClientOptions): CompanionClient {
	const origin = normalizeServerOrigin(options.serverUrl)
	const workspaceId = options.workspaceId.trim()
	if (!workspaceId) throw new Error('workspaceId must not be empty')

	const fetchImpl = options.fetchImpl ?? fetch
	const sleepImpl = options.sleepImpl ?? defaultSleep
	const idGenerator = options.idGenerator ?? randomUUID

	async function postAuthForm(
		path: string,
		form: Record<string, string>
	): Promise<{ ok: boolean; status: number; json: Record<string, unknown> }> {
		const res = await fetchImpl(`${origin}/api/auth${path}`, {
			method: 'POST',
			headers: { 'content-type': 'application/x-www-form-urlencoded' },
			body: new URLSearchParams(form).toString()
		})
		const json = (await res.json().catch(() => ({}))) as Record<string, unknown>
		return { ok: res.ok, status: res.status, json }
	}

	async function invokeTool<T = unknown>(
		token: string,
		toolName: string,
		body: Record<string, unknown>,
		isWrite: boolean
	): Promise<CompanionResult<CompanionToolResponse<T>>> {
		const headers: Record<string, string> = {
			'content-type': 'application/json',
			authorization: `Bearer ${token}`,
			'x-workspace-id': workspaceId
		}
		if (isWrite) headers['idempotency-key'] = idGenerator()

		try {
			const res = await fetchImpl(`${origin}/api/v1/agent/tools/${toolName}`, {
				method: 'POST',
				headers,
				body: JSON.stringify(body)
			})
			const json = (await res.json().catch(() => ({}))) as Record<string, unknown>
			if (!res.ok) {
				return { ok: false, error: mapProblemError(res.status, json, res.statusText) }
			}
			const rawStatus = json['status']
			const status =
				rawStatus === 'approval_required' || rawStatus === 'needs_confirmation' ? rawStatus : 'executed'
			return {
				ok: true,
				value: {
					status,
					data: json['data'] as T,
					markdown: typeof json['markdown'] === 'string' ? json['markdown'] : undefined,
					approvalId: typeof json['approvalId'] === 'string' ? json['approvalId'] : undefined,
					approveUrl: typeof json['approveUrl'] === 'string' ? json['approveUrl'] : undefined
				}
			}
		} catch (err) {
			const rawMsg = err instanceof Error ? err.message : String(err)
			return { ok: false, error: { status: 0, code: 'network_error', message: redactSecrets(rawMsg) } }
		}
	}

	return {
		origin,
		workspaceId,

		async startDeviceFlow(scope: string): Promise<CompanionResult<CompanionDeviceStart>> {
			try {
				const res = await postAuthForm('/device/code', {
					client_id: COMPANION_CLIENT_ID,
					scope,
					resource: `${origin}/api/v1/agent`
				})
				if (!res.ok) return { ok: false, error: mapProblemError(res.status, res.json) }
				const deviceCode = res.json['device_code']
				const userCode = res.json['user_code']
				if (typeof deviceCode !== 'string' || typeof userCode !== 'string') {
					return {
						ok: false,
						error: {
							status: res.status,
							code: 'invalid_response',
							message: 'Missing device_code or user_code in device flow response'
						}
					}
				}
				return {
					ok: true,
					value: {
						deviceCode,
						userCode,
						verificationUri:
							typeof res.json['verification_uri'] === 'string' ? res.json['verification_uri'] : undefined,
						verificationUriComplete:
							typeof res.json['verification_uri_complete'] === 'string'
								? res.json['verification_uri_complete']
								: undefined,
						interval: typeof res.json['interval'] === 'number' ? res.json['interval'] : 5,
						expiresIn: typeof res.json['expires_in'] === 'number' ? res.json['expires_in'] : 600
					}
				}
			} catch (err) {
				const rawMsg = err instanceof Error ? err.message : String(err)
				return {
					ok: false,
					error: { status: 0, code: 'network_error', message: redactSecrets(rawMsg) }
				}
			}
		},

		async pollDeviceTokens(
			deviceCode: string,
			timing: { readonly interval: number; readonly expiresIn: number; readonly maxAttempts?: number }
		): Promise<CompanionResult<CompanionTokens>> {
			let interval = Math.max(0.01, timing.interval)
			const deadline = Date.now() + timing.expiresIn * 1000
			const maxAttempts = timing.maxAttempts ?? 200

			for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
				await sleepImpl(interval * 1000)
				try {
					const res = await postAuthForm('/oauth2/token', {
						grant_type: DEVICE_GRANT_TYPE,
						device_code: deviceCode,
						client_id: COMPANION_CLIENT_ID
					})
					if (res.ok && typeof res.json['access_token'] === 'string') {
						return {
							ok: true,
							value: {
								accessToken: res.json['access_token'],
								refreshToken:
									typeof res.json['refresh_token'] === 'string' ? res.json['refresh_token'] : undefined,
								expiresIn: typeof res.json['expires_in'] === 'number' ? res.json['expires_in'] : undefined,
								scope: typeof res.json['scope'] === 'string' ? res.json['scope'] : undefined
							}
						}
					}
					const errCode = res.json['error']
					if (res.status === 429 || errCode === 'slow_down') {
						interval += 5
						if (Date.now() > deadline) {
							return {
								ok: false,
								error: { status: 408, code: 'expired_token', message: 'Device code expired' }
							}
						}
						continue
					}
					if (errCode === 'authorization_pending') {
						if (Date.now() > deadline) {
							return {
								ok: false,
								error: { status: 408, code: 'expired_token', message: 'Device code expired' }
							}
						}
						continue
					}
					return { ok: false, error: mapProblemError(res.status, res.json) }
				} catch (err) {
					const rawMsg = err instanceof Error ? err.message : String(err)
					return {
						ok: false,
						error: { status: 0, code: 'network_error', message: redactSecrets(rawMsg) }
					}
				}
			}

			return {
				ok: false,
				error: { status: 408, code: 'timeout', message: 'Device authorization polling timed out' }
			}
		},

		captureTask(token, input) {
			const payload: Record<string, unknown> = { title: input.title }
			if (input.description !== undefined) payload['description'] = input.description
			if (input.projectId !== undefined) payload['projectId'] = input.projectId
			return invokeTool(token, 'tasks.create', payload, true)
		},

		captureNote(token, input) {
			const payload: Record<string, unknown> = { title: input.title }
			if (input.markdown !== undefined) payload['markdown'] = input.markdown
			return invokeTool(token, 'docs.create', payload, true)
		},

		searchUnified(token, input) {
			const payload: Record<string, unknown> = { query: input.query }
			if (input.limit !== undefined) payload['limit'] = input.limit
			return invokeTool(token, 'search.unified', payload, false)
		},

		getApprovalStatus(token, approvalId) {
			return invokeTool(token, 'approvals.status', { approvalId }, false)
		}
	}
}

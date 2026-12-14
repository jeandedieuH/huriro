/**
 * Mail provider OAuth 2.0 flow for Gmail & Microsoft Graph (§14.2).
 *
 * State tokens are HMAC-SHA256 signed with `rootSecret` under a dedicated
 * `'mail-oauth:'` domain prefix and bound to `(workspaceId, userId, provider)`
 * so callbacks cannot be replayed across tenants or users.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'
import type { MailOAuthProvider } from '@huriro/contracts'
import { type DnsResolver, safeEgressFetch } from '../../api/egress'
import { HttpError } from '../../api/error'

export const MAIL_OAUTH_STATE_PREFIX = 'm_oauth.'
const MAIL_OAUTH_HMAC_DOMAIN = 'mail-oauth:'
const MAIL_OAUTH_STATE_TTL_SECONDS = 600

export interface MailOAuthStatePayload {
	readonly workspaceId: string
	readonly userId: string
	readonly provider: MailOAuthProvider
	readonly redirectUri: string
	readonly accountId?: string | undefined
	readonly displayName?: string | undefined
	readonly defaultInboxId?: string | undefined
	readonly exp: number
}

export interface MailOAuthExchangeResult {
	readonly email: string
	readonly displayName: string | null
	readonly credentials: {
		readonly accessToken: string
		readonly refreshToken: string | null
		readonly expiresAt: number
	}
}

/** Validate that the OAuth redirectUri is http(s) and matches the configured public origin. */
export function validateMailOAuthRedirectUri(redirectUri: string, publicBaseUrl?: string): string {
	let parsed: URL
	try {
		parsed = new URL(redirectUri)
	} catch {
		throw new HttpError(400, 'validation_failed', 'Invalid mail OAuth redirect URI')
	}
	if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
		throw new HttpError(400, 'validation_failed', 'Mail OAuth redirect URI must use http or https')
	}
	if (publicBaseUrl) {
		let expectedOrigin: string
		try {
			expectedOrigin = new URL(publicBaseUrl).origin
		} catch {
			throw new HttpError(500, 'internal', 'Invalid publicBaseUrl configuration')
		}
		if (parsed.origin !== expectedOrigin) {
			throw new HttpError(400, 'validation_failed', 'Mail OAuth redirect URI origin mismatch')
		}
	}
	return parsed.toString()
}

/** Sign a short-lived HMAC-protected mail OAuth state token. */
export function signMailOAuthState(
	rootSecret: string,
	payload: Omit<MailOAuthStatePayload, 'exp'>,
	nowSeconds = Math.floor(Date.now() / 1000)
): string {
	const full: MailOAuthStatePayload = {
		...payload,
		exp: nowSeconds + MAIL_OAUTH_STATE_TTL_SECONDS
	}
	const encoded = Buffer.from(JSON.stringify(full), 'utf8').toString('base64url')
	const sig = createHmac('sha256', rootSecret)
		.update(`${MAIL_OAUTH_HMAC_DOMAIN}${encoded}`)
		.digest('base64url')
	return `${MAIL_OAUTH_STATE_PREFIX}${encoded}.${sig}`
}

/** Verify signature and expiration of a mail OAuth state token. */
export function verifyMailOAuthState(
	rootSecret: string,
	state: string,
	nowSeconds = Math.floor(Date.now() / 1000)
): MailOAuthStatePayload {
	if (!state.startsWith(MAIL_OAUTH_STATE_PREFIX)) {
		throw new HttpError(400, 'validation_failed', 'Invalid mail OAuth state')
	}
	const body = state.slice(MAIL_OAUTH_STATE_PREFIX.length)
	const parts = body.split('.')
	if (parts.length !== 2 || !parts[0] || !parts[1]) {
		throw new HttpError(400, 'validation_failed', 'Invalid mail OAuth state')
	}
	const [encoded, sig] = parts
	const expected = Buffer.from(
		createHmac('sha256', rootSecret).update(`${MAIL_OAUTH_HMAC_DOMAIN}${encoded}`).digest('base64url')
	)
	const provided = Buffer.from(sig)
	if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) {
		throw new HttpError(400, 'validation_failed', 'Invalid mail OAuth state signature')
	}
	let parsed: MailOAuthStatePayload
	try {
		parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as MailOAuthStatePayload
	} catch {
		throw new HttpError(400, 'validation_failed', 'Invalid mail OAuth state payload')
	}
	if (
		!parsed.workspaceId ||
		!parsed.userId ||
		(parsed.provider !== 'gmail' && parsed.provider !== 'graph') ||
		!parsed.redirectUri
	) {
		throw new HttpError(400, 'validation_failed', 'Malformed mail OAuth state payload')
	}
	if (!parsed.exp || parsed.exp < nowSeconds) {
		throw new HttpError(400, 'validation_failed', 'Mail OAuth state expired — please try connecting again')
	}
	return parsed
}

export function buildGmailAuthUrl(args: {
	readonly clientId: string
	readonly redirectUri: string
	readonly state: string
	readonly loginHint?: string | undefined
}): string {
	const params = new URLSearchParams({
		client_id: args.clientId,
		redirect_uri: args.redirectUri,
		response_type: 'code',
		access_type: 'offline',
		prompt: 'consent',
		include_granted_scopes: 'true',
		scope:
			'https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile',
		state: args.state,
		...(args.loginHint ? { login_hint: args.loginHint } : {})
	})
	return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`
}

export function buildGraphAuthUrl(args: {
	readonly clientId: string
	readonly redirectUri: string
	readonly state: string
	readonly loginHint?: string | undefined
}): string {
	const params = new URLSearchParams({
		client_id: args.clientId,
		redirect_uri: args.redirectUri,
		response_type: 'code',
		response_mode: 'query',
		prompt: 'select_account',
		scope: 'offline_access Mail.ReadWrite Mail.Send User.Read',
		state: args.state,
		...(args.loginHint ? { login_hint: args.loginHint } : {})
	})
	return `https://login.microsoftonline.com/common/oauth2/v2.0/authorize?${params.toString()}`
}

export async function exchangeGmailOAuthCode(args: {
	readonly clientId: string
	readonly clientSecret: string
	readonly code: string
	readonly redirectUri: string
	readonly fetchImpl?: typeof fetch | undefined
	readonly resolver?: DnsResolver | undefined
}): Promise<MailOAuthExchangeResult> {
	const tokenRes = await safeEgressFetch('https://oauth2.googleapis.com/token', {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams({
			client_id: args.clientId,
			client_secret: args.clientSecret,
			code: args.code,
			redirect_uri: args.redirectUri,
			grant_type: 'authorization_code'
		}).toString(),
		timeoutMs: 8_000,
		maxBytes: 65_536,
		...(args.fetchImpl ? { fetcher: args.fetchImpl } : {}),
		...(args.resolver ? { resolver: args.resolver } : {})
	})
	if (tokenRes.status < 200 || tokenRes.status >= 300) {
		throw new HttpError(502, 'mail_provider_unconfigured', 'Failed to exchange Gmail authorization code')
	}
	const tokenData = JSON.parse(new TextDecoder().decode(tokenRes.bodyBytes)) as {
		access_token?: string
		refresh_token?: string
		expires_in?: number
	}
	if (!tokenData.access_token) {
		throw new HttpError(502, 'mail_provider_unconfigured', 'Gmail token response missing access_token')
	}

	const userRes = await safeEgressFetch('https://www.googleapis.com/oauth2/v2/userinfo', {
		method: 'GET',
		headers: { authorization: `Bearer ${tokenData.access_token}` },
		timeoutMs: 6_000,
		maxBytes: 32_768,
		...(args.fetchImpl ? { fetcher: args.fetchImpl } : {}),
		...(args.resolver ? { resolver: args.resolver } : {})
	})
	const userData =
		userRes.status >= 200 && userRes.status < 300
			? (JSON.parse(new TextDecoder().decode(userRes.bodyBytes)) as { email?: string; name?: string })
			: {}

	let email = userData.email?.trim()
	if (!email) {
		const profileRes = await safeEgressFetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
			method: 'GET',
			headers: { authorization: `Bearer ${tokenData.access_token}` },
			timeoutMs: 6_000,
			maxBytes: 32_768,
			...(args.fetchImpl ? { fetcher: args.fetchImpl } : {}),
			...(args.resolver ? { resolver: args.resolver } : {})
		})
		if (profileRes.status >= 200 && profileRes.status < 300) {
			const profile = JSON.parse(new TextDecoder().decode(profileRes.bodyBytes)) as { emailAddress?: string }
			email = profile.emailAddress?.trim()
		}
	}
	if (!email) {
		throw new HttpError(502, 'mail_provider_unconfigured', 'Unable to determine Gmail account email address')
	}

	return {
		email,
		displayName: userData.name?.trim() || null,
		credentials: {
			accessToken: tokenData.access_token,
			refreshToken: tokenData.refresh_token ?? null,
			expiresAt: Date.now() + (tokenData.expires_in ?? 3600) * 1000
		}
	}
}

export async function exchangeGraphOAuthCode(args: {
	readonly clientId: string
	readonly clientSecret: string
	readonly code: string
	readonly redirectUri: string
	readonly fetchImpl?: typeof fetch | undefined
	readonly resolver?: DnsResolver | undefined
}): Promise<MailOAuthExchangeResult> {
	const tokenRes = await safeEgressFetch('https://login.microsoftonline.com/common/oauth2/v2.0/token', {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams({
			client_id: args.clientId,
			client_secret: args.clientSecret,
			code: args.code,
			redirect_uri: args.redirectUri,
			grant_type: 'authorization_code'
		}).toString(),
		timeoutMs: 8_000,
		maxBytes: 65_536,
		...(args.fetchImpl ? { fetcher: args.fetchImpl } : {}),
		...(args.resolver ? { resolver: args.resolver } : {})
	})
	if (tokenRes.status < 200 || tokenRes.status >= 300) {
		throw new HttpError(502, 'mail_provider_unconfigured', 'Failed to exchange Microsoft authorization code')
	}
	const tokenData = JSON.parse(new TextDecoder().decode(tokenRes.bodyBytes)) as {
		access_token?: string
		refresh_token?: string
		expires_in?: number
	}
	if (!tokenData.access_token) {
		throw new HttpError(502, 'mail_provider_unconfigured', 'Microsoft token response missing access_token')
	}

	const meRes = await safeEgressFetch('https://graph.microsoft.com/v1.0/me', {
		method: 'GET',
		headers: { authorization: `Bearer ${tokenData.access_token}` },
		timeoutMs: 6_000,
		maxBytes: 32_768,
		...(args.fetchImpl ? { fetcher: args.fetchImpl } : {}),
		...(args.resolver ? { resolver: args.resolver } : {})
	})
	const meData =
		meRes.status >= 200 && meRes.status < 300
			? (JSON.parse(new TextDecoder().decode(meRes.bodyBytes)) as {
					mail?: string
					userPrincipalName?: string
					displayName?: string
				})
			: {}
	const email = (meData.mail ?? meData.userPrincipalName)?.trim()
	if (!email) {
		throw new HttpError(
			502,
			'mail_provider_unconfigured',
			'Unable to determine Microsoft mailbox email address'
		)
	}

	return {
		email,
		displayName: meData.displayName?.trim() || null,
		credentials: {
			accessToken: tokenData.access_token,
			refreshToken: tokenData.refresh_token ?? null,
			expiresAt: Date.now() + (tokenData.expires_in ?? 3600) * 1000
		}
	}
}

/**
 * Microsoft Graph Calendar OAuth & REST adapter (ADR-0039).
 * All outbound requests go through `safeEgressFetch`.
 */
import { type DnsResolver, safeEgressFetch } from '../../api/egress'
import { HttpError } from '../../api/error'
import type { CalendarDeltaBatch, CalendarEventSyncItem, GoogleCalendarCredentials } from './calendar-google'

export function buildMicrosoftCalendarAuthUrl(args: {
	readonly clientId: string
	readonly redirectUri: string
	readonly state: string
}): string {
	const params = new URLSearchParams({
		client_id: args.clientId,
		redirect_uri: args.redirectUri,
		response_type: 'code',
		response_mode: 'query',
		scope: 'offline_access Calendars.ReadWrite User.Read',
		state: args.state
	})
	return `https://login.microsoftonline.com/common/oauth2/v2.0/authorize?${params.toString()}`
}

export async function exchangeMicrosoftCalendarCode(args: {
	readonly clientId: string
	readonly clientSecret: string
	readonly code: string
	readonly redirectUri: string
	readonly fetchImpl?: typeof fetch | undefined
	readonly resolver?: DnsResolver | undefined
}): Promise<{ readonly credentials: GoogleCalendarCredentials; readonly accountEmail: string }> {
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
		throw new HttpError(502, 'internal', 'Failed to exchange Microsoft Calendar authorization code')
	}
	const tokenData = JSON.parse(new TextDecoder().decode(tokenRes.bodyBytes)) as {
		access_token?: string
		refresh_token?: string
		expires_in?: number
	}
	if (!tokenData.access_token) {
		throw new HttpError(502, 'internal', 'Microsoft Calendar token response missing access_token')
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
				})
			: {}

	return {
		credentials: {
			accessToken: tokenData.access_token,
			refreshToken: tokenData.refresh_token ?? null,
			expiresAtMs: Date.now() + (tokenData.expires_in ?? 3600) * 1000
		},
		accountEmail: meData.mail ?? meData.userPrincipalName ?? 'outlook-user'
	}
}

export async function refreshMicrosoftCalendarToken(args: {
	readonly clientId: string
	readonly clientSecret: string
	readonly refreshToken: string
	readonly fetchImpl?: typeof fetch | undefined
	readonly resolver?: DnsResolver | undefined
}): Promise<GoogleCalendarCredentials> {
	const res = await safeEgressFetch('https://login.microsoftonline.com/common/oauth2/v2.0/token', {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams({
			client_id: args.clientId,
			client_secret: args.clientSecret,
			refresh_token: args.refreshToken,
			grant_type: 'refresh_token'
		}).toString(),
		timeoutMs: 8_000,
		maxBytes: 65_536,
		...(args.fetchImpl ? { fetcher: args.fetchImpl } : {}),
		...(args.resolver ? { resolver: args.resolver } : {})
	})
	if (res.status < 200 || res.status >= 300) {
		throw new HttpError(502, 'internal', 'Failed to refresh Microsoft Calendar access token')
	}
	const data = JSON.parse(new TextDecoder().decode(res.bodyBytes)) as {
		access_token?: string
		refresh_token?: string
		expires_in?: number
	}
	if (!data.access_token) throw new HttpError(502, 'internal', 'Missing refreshed Microsoft access_token')
	return {
		accessToken: data.access_token,
		refreshToken: data.refresh_token ?? args.refreshToken,
		expiresAtMs: Date.now() + (data.expires_in ?? 3600) * 1000
	}
}

export async function pushMicrosoftCalendarEvent(args: {
	readonly accessToken: string
	readonly externalEventId?: string | null | undefined
	readonly title: string
	readonly description: string
	readonly startsAtIso: string
	readonly endsAtIso: string
	readonly timezone: string
	readonly attendees: readonly string[]
	readonly canceled?: boolean | undefined
	readonly fetchImpl?: typeof fetch | undefined
	readonly resolver?: DnsResolver | undefined
}): Promise<{ readonly externalEventId: string; readonly etag: string | null }> {
	if (args.canceled && args.externalEventId) {
		await safeEgressFetch(
			`https://graph.microsoft.com/v1.0/me/events/${encodeURIComponent(args.externalEventId)}`,
			{
				method: 'DELETE',
				headers: { authorization: `Bearer ${args.accessToken}` },
				timeoutMs: 8_000,
				maxBytes: 16_384,
				...(args.fetchImpl ? { fetcher: args.fetchImpl } : {}),
				...(args.resolver ? { resolver: args.resolver } : {})
			}
		)
		return { externalEventId: args.externalEventId, etag: null }
	}

	const endpoint = args.externalEventId
		? `https://graph.microsoft.com/v1.0/me/events/${encodeURIComponent(args.externalEventId)}`
		: 'https://graph.microsoft.com/v1.0/me/events'
	const res = await safeEgressFetch(endpoint, {
		method: args.externalEventId ? 'PATCH' : 'POST',
		headers: {
			authorization: `Bearer ${args.accessToken}`,
			'content-type': 'application/json'
		},
		body: JSON.stringify({
			subject: args.title,
			body: { contentType: 'text', content: args.description },
			start: { dateTime: args.startsAtIso, timeZone: args.timezone || 'UTC' },
			end: { dateTime: args.endsAtIso, timeZone: args.timezone || 'UTC' },
			attendees: args.attendees.map((address) => ({ emailAddress: { address }, type: 'required' }))
		}),
		timeoutMs: 8_000,
		maxBytes: 131_072,
		...(args.fetchImpl ? { fetcher: args.fetchImpl } : {}),
		...(args.resolver ? { resolver: args.resolver } : {})
	})
	if (res.status < 200 || res.status >= 300) {
		throw new HttpError(502, 'internal', 'Failed to push event to Microsoft Calendar')
	}
	const body = JSON.parse(new TextDecoder().decode(res.bodyBytes)) as {
		id?: string
		'@odata.etag'?: string
	}
	return {
		externalEventId: body.id ?? args.externalEventId ?? '',
		etag: body['@odata.etag'] ?? null
	}
}

export async function pullMicrosoftCalendarDelta(args: {
	readonly accessToken: string
	readonly deltaLink?: string | null | undefined
	readonly fetchImpl?: typeof fetch | undefined
	readonly resolver?: DnsResolver | undefined
}): Promise<CalendarDeltaBatch> {
	const url =
		args.deltaLink ||
		`https://graph.microsoft.com/v1.0/me/calendarView/delta?startDateTime=${encodeURIComponent(
			new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
		)}&endDateTime=${encodeURIComponent(new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString())}`

	const res = await safeEgressFetch(url, {
		method: 'GET',
		headers: { authorization: `Bearer ${args.accessToken}` },
		timeoutMs: 8_000,
		maxBytes: 524_288,
		...(args.fetchImpl ? { fetcher: args.fetchImpl } : {}),
		...(args.resolver ? { resolver: args.resolver } : {})
	})
	if (res.status < 200 || res.status >= 300) {
		throw new HttpError(502, 'internal', 'Failed to pull Microsoft Graph Calendar delta')
	}
	const body = JSON.parse(new TextDecoder().decode(res.bodyBytes)) as {
		value?: Array<{
			id?: string
			'@odata.etag'?: string
			'@removed'?: unknown
			showAs?: string
			start?: { dateTime?: string }
			end?: { dateTime?: string }
		}>
		'@odata.deltaLink'?: string
	}

	const events: CalendarEventSyncItem[] = []
	for (const item of body.value ?? []) {
		if (!item.id) continue
		events.push({
			externalEventId: item.id,
			etag: item['@odata.etag'] ?? null,
			status: item['@removed'] ? 'cancelled' : 'confirmed',
			startsAt: item.start?.dateTime ? `${item.start.dateTime}Z` : null,
			endsAt: item.end?.dateTime ? `${item.end.dateTime}Z` : null,
			isBusy: item.showAs !== 'free'
		})
	}
	return {
		events,
		nextSyncCursor: body['@odata.deltaLink'] ?? args.deltaLink ?? null
	}
}

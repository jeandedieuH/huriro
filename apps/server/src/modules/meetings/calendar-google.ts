/**
 * Google Calendar OAuth & REST adapter (ADR-0039).
 * All outbound requests go through `safeEgressFetch`.
 */
import { type DnsResolver, safeEgressFetch } from '../../api/egress'
import { HttpError } from '../../api/error'

export interface GoogleCalendarCredentials {
	readonly accessToken: string
	readonly refreshToken: string | null
	readonly expiresAtMs: number
}

export interface CalendarEventSyncItem {
	readonly externalEventId: string
	readonly etag: string | null
	readonly status: 'confirmed' | 'cancelled'
	readonly startsAt: string | null
	readonly endsAt: string | null
	readonly isBusy: boolean
}

export interface CalendarDeltaBatch {
	readonly events: readonly CalendarEventSyncItem[]
	readonly nextSyncCursor: string | null
}

export function buildGoogleCalendarAuthUrl(args: {
	readonly clientId: string
	readonly redirectUri: string
	readonly state: string
}): string {
	const params = new URLSearchParams({
		client_id: args.clientId,
		redirect_uri: args.redirectUri,
		response_type: 'code',
		access_type: 'offline',
		prompt: 'consent',
		scope: 'https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/userinfo.email',
		state: args.state
	})
	return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`
}

export async function exchangeGoogleCalendarCode(args: {
	readonly clientId: string
	readonly clientSecret: string
	readonly code: string
	readonly redirectUri: string
	readonly fetchImpl?: typeof fetch | undefined
	readonly resolver?: DnsResolver | undefined
}): Promise<{ readonly credentials: GoogleCalendarCredentials; readonly accountEmail: string }> {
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
		throw new HttpError(502, 'internal', 'Failed to exchange Google Calendar authorization code')
	}
	const tokenData = JSON.parse(new TextDecoder().decode(tokenRes.bodyBytes)) as {
		access_token?: string
		refresh_token?: string
		expires_in?: number
	}
	if (!tokenData.access_token) {
		throw new HttpError(502, 'internal', 'Google Calendar token response missing access_token')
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
			? (JSON.parse(new TextDecoder().decode(userRes.bodyBytes)) as { email?: string })
			: {}

	return {
		credentials: {
			accessToken: tokenData.access_token,
			refreshToken: tokenData.refresh_token ?? null,
			expiresAtMs: Date.now() + (tokenData.expires_in ?? 3600) * 1000
		},
		accountEmail: userData.email ?? 'google-calendar-user'
	}
}

export async function refreshGoogleCalendarToken(args: {
	readonly clientId: string
	readonly clientSecret: string
	readonly refreshToken: string
	readonly fetchImpl?: typeof fetch | undefined
	readonly resolver?: DnsResolver | undefined
}): Promise<GoogleCalendarCredentials> {
	const res = await safeEgressFetch('https://oauth2.googleapis.com/token', {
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
		throw new HttpError(502, 'internal', 'Failed to refresh Google Calendar access token')
	}
	const data = JSON.parse(new TextDecoder().decode(res.bodyBytes)) as {
		access_token?: string
		expires_in?: number
	}
	if (!data.access_token) throw new HttpError(502, 'internal', 'Missing refreshed Google access_token')
	return {
		accessToken: data.access_token,
		refreshToken: args.refreshToken,
		expiresAtMs: Date.now() + (data.expires_in ?? 3600) * 1000
	}
}

export async function pushGoogleCalendarEvent(args: {
	readonly accessToken: string
	readonly calendarId: string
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
	const cal = encodeURIComponent(args.calendarId || 'primary')
	if (args.canceled && args.externalEventId) {
		await safeEgressFetch(
			`https://www.googleapis.com/calendar/v3/calendars/${cal}/events/${encodeURIComponent(args.externalEventId)}`,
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
		? `https://www.googleapis.com/calendar/v3/calendars/${cal}/events/${encodeURIComponent(args.externalEventId)}`
		: `https://www.googleapis.com/calendar/v3/calendars/${cal}/events`
	const res = await safeEgressFetch(endpoint, {
		method: args.externalEventId ? 'PATCH' : 'POST',
		headers: {
			authorization: `Bearer ${args.accessToken}`,
			'content-type': 'application/json'
		},
		body: JSON.stringify({
			summary: args.title,
			description: args.description,
			start: { dateTime: args.startsAtIso, timeZone: args.timezone || 'UTC' },
			end: { dateTime: args.endsAtIso, timeZone: args.timezone || 'UTC' },
			attendees: args.attendees.map((email) => ({ email }))
		}),
		timeoutMs: 8_000,
		maxBytes: 131_072,
		...(args.fetchImpl ? { fetcher: args.fetchImpl } : {}),
		...(args.resolver ? { resolver: args.resolver } : {})
	})
	if (res.status < 200 || res.status >= 300) {
		throw new HttpError(502, 'internal', 'Failed to push event to Google Calendar')
	}
	const body = JSON.parse(new TextDecoder().decode(res.bodyBytes)) as { id?: string; etag?: string }
	return { externalEventId: body.id ?? args.externalEventId ?? '', etag: body.etag ?? null }
}

export async function pullGoogleCalendarDelta(args: {
	readonly accessToken: string
	readonly calendarId: string
	readonly syncToken?: string | null | undefined
	readonly fetchImpl?: typeof fetch | undefined
	readonly resolver?: DnsResolver | undefined
}): Promise<CalendarDeltaBatch> {
	const cal = encodeURIComponent(args.calendarId || 'primary')
	const params = new URLSearchParams({ singleEvents: 'true', maxResults: '100' })
	if (args.syncToken) {
		params.set('syncToken', args.syncToken)
	} else {
		params.set('timeMin', new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString())
		params.set('timeMax', new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString())
	}

	const res = await safeEgressFetch(
		`https://www.googleapis.com/calendar/v3/calendars/${cal}/events?${params.toString()}`,
		{
			method: 'GET',
			headers: { authorization: `Bearer ${args.accessToken}` },
			timeoutMs: 8_000,
			maxBytes: 524_288,
			...(args.fetchImpl ? { fetcher: args.fetchImpl } : {}),
			...(args.resolver ? { resolver: args.resolver } : {})
		}
	)
	if (res.status === 410 && args.syncToken) {
		// Expired syncToken: fall back to a clean windowed sync.
		return pullGoogleCalendarDelta({ ...args, syncToken: null })
	}
	if (res.status < 200 || res.status >= 300) {
		throw new HttpError(502, 'internal', 'Failed to pull Google Calendar delta')
	}
	const body = JSON.parse(new TextDecoder().decode(res.bodyBytes)) as {
		items?: Array<{
			id?: string
			etag?: string
			status?: string
			transparency?: string
			start?: { dateTime?: string }
			end?: { dateTime?: string }
		}>
		nextSyncToken?: string
	}

	const events: CalendarEventSyncItem[] = []
	for (const item of body.items ?? []) {
		if (!item.id) continue
		events.push({
			externalEventId: item.id,
			etag: item.etag ?? null,
			status: item.status === 'cancelled' ? 'cancelled' : 'confirmed',
			startsAt: item.start?.dateTime ?? null,
			endsAt: item.end?.dateTime ?? null,
			isBusy: item.transparency !== 'transparent'
		})
	}
	return {
		events,
		nextSyncCursor: body.nextSyncToken ?? args.syncToken ?? null
	}
}

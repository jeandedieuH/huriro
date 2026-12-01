/**
 * Two-way Google Calendar & Microsoft Graph sync + busy-block availability bridge (ADR-0039).
 */
import { createHmac, timingSafeEqual } from 'node:crypto'
import type {
	CalendarConnectionDto,
	CalendarConnectStartResponseDto,
	CalendarProviderKind
} from '@huriro/contracts'
import { type Queryable, type Sql, withSystem, withWorkspace } from '@huriro/db'
import type { ActorContext } from '@huriro/domain'
import { decryptSecret, encryptSecret } from '../../api/crypto'
import { HttpError } from '../../api/error'
import { log } from '../../api/observability'
import type { MeetingsModuleConfig } from './byok'
import {
	buildGoogleCalendarAuthUrl,
	exchangeGoogleCalendarCode,
	type GoogleCalendarCredentials,
	pullGoogleCalendarDelta,
	pushGoogleCalendarEvent,
	refreshGoogleCalendarToken
} from './calendar-google'
import {
	buildMicrosoftCalendarAuthUrl,
	exchangeMicrosoftCalendarCode,
	pullMicrosoftCalendarDelta,
	pushMicrosoftCalendarEvent,
	refreshMicrosoftCalendarToken
} from './calendar-microsoft'
import { MEETINGS_EVENTS } from './events'
import { authorizeCalendarManage } from './policy'
import { emitMeetingAuditAndOutbox } from './repo'

interface CalendarConnectionRow {
	readonly id: string
	readonly workspaceId: string
	readonly userId: string
	readonly provider: CalendarProviderKind
	readonly accountEmail: string
	readonly calendarId: string
	readonly credentialsEnc: string
	readonly syncCursor: string | null
	readonly syncStatus: 'active' | 'error' | 'paused'
	readonly lastSyncedAt: string | null
	readonly lastError: string | null
}

function connAad(workspaceId: string, userId: string, provider: CalendarProviderKind): string {
	return `calendar-conn:${workspaceId}:${userId}:${provider}`
}

function signCalendarOAuthState(
	rootSecret: string,
	payload: {
		readonly workspaceId: string
		readonly userId: string
		readonly provider: CalendarProviderKind
		readonly redirectUri: string
		readonly exp: number
	}
): string {
	const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
	const sig = createHmac('sha256', rootSecret).update(encoded).digest('base64url')
	return `${encoded}.${sig}`
}

function verifyCalendarOAuthState(
	rootSecret: string,
	state: string
): {
	readonly workspaceId: string
	readonly userId: string
	readonly provider: CalendarProviderKind
	readonly redirectUri: string
} {
	const [encoded, sig] = state.split('.')
	if (!encoded || !sig) throw new HttpError(400, 'validation_failed', 'Invalid calendar OAuth state')
	const expected = Buffer.from(createHmac('sha256', rootSecret).update(encoded).digest('base64url'))
	const provided = Buffer.from(sig)
	if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) {
		throw new HttpError(400, 'validation_failed', 'Invalid calendar OAuth state signature')
	}
	const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
		workspaceId: string
		userId: string
		provider: CalendarProviderKind
		redirectUri: string
		exp: number
	}
	if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
		throw new HttpError(400, 'validation_failed', 'Calendar OAuth state expired')
	}
	return parsed
}

export function startCalendarOAuth(
	actor: ActorContext,
	args: {
		readonly provider: CalendarProviderKind
		readonly redirectUri: string
		readonly cfg: MeetingsModuleConfig
	}
): CalendarConnectStartResponseDto {
	authorizeCalendarManage(actor)
	const state = signCalendarOAuthState(args.cfg.rootSecret, {
		workspaceId: actor.workspaceId,
		userId: actor.userId,
		provider: args.provider,
		redirectUri: args.redirectUri,
		exp: Math.floor(Date.now() / 1000) + 600
	})
	if (args.provider === 'google') {
		if (!args.cfg.googleCalendarClientId || !args.cfg.googleCalendarClientSecret) {
			throw new HttpError(503, 'not_implemented', 'Google Calendar OAuth is not configured')
		}
		return {
			provider: 'google',
			authorizationUrl: buildGoogleCalendarAuthUrl({
				clientId: args.cfg.googleCalendarClientId,
				redirectUri: args.redirectUri,
				state
			})
		}
	}
	if (!args.cfg.microsoftCalendarClientId || !args.cfg.microsoftCalendarClientSecret) {
		throw new HttpError(503, 'not_implemented', 'Microsoft Calendar OAuth is not configured')
	}
	return {
		provider: 'microsoft',
		authorizationUrl: buildMicrosoftCalendarAuthUrl({
			clientId: args.cfg.microsoftCalendarClientId,
			redirectUri: args.redirectUri,
			state
		})
	}
}

export async function completeCalendarOAuth(
	sql: Sql,
	actor: ActorContext,
	args: {
		readonly provider: CalendarProviderKind
		readonly code: string
		readonly state: string
		readonly cfg: MeetingsModuleConfig
	}
): Promise<CalendarConnectionDto> {
	authorizeCalendarManage(actor)
	const verified = verifyCalendarOAuthState(args.cfg.rootSecret, args.state)
	if (
		verified.workspaceId !== actor.workspaceId ||
		verified.userId !== actor.userId ||
		verified.provider !== args.provider
	) {
		throw new HttpError(403, 'forbidden', 'Calendar OAuth state does not match current user/workspace')
	}

	const exchanged =
		args.provider === 'google'
			? await exchangeGoogleCalendarCode({
					clientId: args.cfg.googleCalendarClientId ?? '',
					clientSecret: args.cfg.googleCalendarClientSecret ?? '',
					code: args.code,
					redirectUri: verified.redirectUri,
					fetchImpl: args.cfg.fetchImpl,
					resolver: args.cfg.resolver
				})
			: await exchangeMicrosoftCalendarCode({
					clientId: args.cfg.microsoftCalendarClientId ?? '',
					clientSecret: args.cfg.microsoftCalendarClientSecret ?? '',
					code: args.code,
					redirectUri: verified.redirectUri,
					fetchImpl: args.cfg.fetchImpl,
					resolver: args.cfg.resolver
				})

	const enc = encryptSecret(
		args.cfg.rootSecret,
		connAad(actor.workspaceId, actor.userId, args.provider),
		JSON.stringify(exchanged.credentials)
	)

	return withWorkspace(sql, { workspaceId: actor.workspaceId, userId: actor.userId }, async (tx) => {
		const [row] = await tx<CalendarConnectionDto[]>`
			INSERT INTO calendar_connections (
				workspace_id, user_id, provider, account_email, calendar_id, credentials_enc, sync_status
			)
			VALUES (
				${actor.workspaceId}, ${actor.userId}, ${args.provider}, ${exchanged.accountEmail},
				'primary', ${enc}, 'active'
			)
			ON CONFLICT (workspace_id, user_id, provider, account_email) DO UPDATE
			SET
				credentials_enc = EXCLUDED.credentials_enc,
				sync_status = 'active',
				last_error = NULL,
				version = calendar_connections.version + 1
			RETURNING
				id,
				provider,
				account_email AS "accountEmail",
				calendar_id AS "calendarId",
				sync_status AS "syncStatus",
				last_synced_at::text AS "lastSyncedAt",
				last_error AS "lastError"
		`
		if (!row) throw new Error('Failed to save calendar connection')
		await emitMeetingAuditAndOutbox(tx, {
			workspaceId: actor.workspaceId,
			actorType: 'user',
			actorId: actor.userId,
			action: 'meetings.calendar.connected',
			targetType: 'calendar_connection',
			targetId: row.id,
			eventType: MEETINGS_EVENTS.CalendarConnected,
			payload: { workspaceId: actor.workspaceId, userId: actor.userId, provider: args.provider }
		})
		return row
	})
}

export async function listMyCalendarConnections(
	tx: Queryable,
	actor: ActorContext
): Promise<CalendarConnectionDto[]> {
	authorizeCalendarManage(actor)
	return tx<CalendarConnectionDto[]>`
		SELECT
			id,
			provider,
			account_email AS "accountEmail",
			calendar_id AS "calendarId",
			sync_status AS "syncStatus",
			last_synced_at::text AS "lastSyncedAt",
			last_error AS "lastError"
		FROM calendar_connections
		WHERE workspace_id = ${actor.workspaceId} AND user_id = ${actor.userId}
		ORDER BY created_at DESC
	`
}

export async function disconnectCalendarConnection(
	tx: Queryable,
	actor: ActorContext,
	connectionId: string
): Promise<{ readonly deleted: boolean }> {
	authorizeCalendarManage(actor)
	const [deleted] = await tx<{ id: string }[]>`
		DELETE FROM calendar_connections
		WHERE workspace_id = ${actor.workspaceId} AND user_id = ${actor.userId} AND id = ${connectionId}
		RETURNING id
	`
	if (!deleted) throw new HttpError(404, 'not_found', 'Calendar connection not found')
	await emitMeetingAuditAndOutbox(tx, {
		workspaceId: actor.workspaceId,
		actorType: 'user',
		actorId: actor.userId,
		action: 'meetings.calendar.disconnected',
		targetType: 'calendar_connection',
		targetId: connectionId,
		eventType: MEETINGS_EVENTS.CalendarDisconnected,
		payload: { workspaceId: actor.workspaceId, userId: actor.userId, connectionId }
	})
	return { deleted: true }
}

async function resolveValidCredentials(
	tx: Queryable,
	row: CalendarConnectionRow,
	cfg: MeetingsModuleConfig
): Promise<GoogleCalendarCredentials> {
	const aad = connAad(row.workspaceId, row.userId, row.provider)
	const creds = JSON.parse(
		decryptSecret(cfg.rootSecret, aad, row.credentialsEnc)
	) as GoogleCalendarCredentials
	if (creds.expiresAtMs > Date.now() + 60_000 || !creds.refreshToken) {
		return creds
	}
	const refreshed =
		row.provider === 'google'
			? await refreshGoogleCalendarToken({
					clientId: cfg.googleCalendarClientId ?? '',
					clientSecret: cfg.googleCalendarClientSecret ?? '',
					refreshToken: creds.refreshToken,
					fetchImpl: cfg.fetchImpl,
					resolver: cfg.resolver
				})
			: await refreshMicrosoftCalendarToken({
					clientId: cfg.microsoftCalendarClientId ?? '',
					clientSecret: cfg.microsoftCalendarClientSecret ?? '',
					refreshToken: creds.refreshToken,
					fetchImpl: cfg.fetchImpl,
					resolver: cfg.resolver
				})
	const reEncrypted = encryptSecret(cfg.rootSecret, aad, JSON.stringify(refreshed))
	await tx`
		UPDATE calendar_connections
		SET credentials_enc = ${reEncrypted}, version = version + 1
		WHERE workspace_id = ${row.workspaceId} AND id = ${row.id}
	`
	return refreshed
}

export async function pushMeetingToUserCalendars(
	sql: Sql,
	args: {
		readonly workspaceId: string
		readonly meetingId: string
		readonly userId: string
		readonly canceled?: boolean
		readonly cfg: MeetingsModuleConfig
	}
): Promise<void> {
	await withWorkspace(sql, { workspaceId: args.workspaceId }, async (tx) => {
		const [meeting] = await tx<
			{
				id: string
				title: string
				description: string
				scheduledStartAt: string | null
				scheduledEndAt: string | null
				timezone: string
				publicCode: string | null
				version: number
			}[]
		>`
			SELECT
				id, title, description,
				scheduled_start_at::text AS "scheduledStartAt",
				scheduled_end_at::text AS "scheduledEndAt",
				timezone, public_code AS "publicCode", version
			FROM meetings
			WHERE workspace_id = ${args.workspaceId} AND id = ${args.meetingId}
		`
		if (!meeting?.scheduledStartAt) return
		const endsAtIso =
			meeting.scheduledEndAt ?? new Date(Date.parse(meeting.scheduledStartAt) + 30 * 60_000).toISOString()

		const attendeesRows = await tx<{ email: string }[]>`
			SELECT COALESCE(mp.guest_email, u.email::text) AS email
			FROM meeting_participants mp
			LEFT JOIN users u ON u.id = mp.user_id
			WHERE mp.workspace_id = ${args.workspaceId} AND mp.meeting_id = ${meeting.id}
				AND COALESCE(mp.guest_email, u.email::text) IS NOT NULL
		`
		const attendees = attendeesRows.map((r) => r.email)
		const connections = await tx<CalendarConnectionRow[]>`
			SELECT
				id, workspace_id AS "workspaceId", user_id AS "userId", provider,
				account_email AS "accountEmail", calendar_id AS "calendarId",
				credentials_enc AS "credentialsEnc", sync_cursor AS "syncCursor",
				sync_status AS "syncStatus", last_synced_at::text AS "lastSyncedAt",
				last_error AS "lastError"
			FROM calendar_connections
			WHERE workspace_id = ${args.workspaceId} AND user_id = ${args.userId} AND sync_status = 'active'
		`
		const joinHint = meeting.publicCode
			? `${(args.cfg.publicBaseUrl ?? '').replace(/\/$/, '')}/meet/${meeting.publicCode}`
			: ''
		const desc = [meeting.description, joinHint ? `Join Huriro Meeting: ${joinHint}` : '']
			.filter(Boolean)
			.join('\n\n')

		for (const conn of connections) {
			try {
				const creds = await resolveValidCredentials(tx, conn, args.cfg)
				const [existingMap] = await tx<{ externalEventId: string }[]>`
					SELECT external_event_id AS "externalEventId"
					FROM calendar_event_mappings
					WHERE workspace_id = ${args.workspaceId} AND meeting_id = ${meeting.id} AND connection_id = ${conn.id}
				`
				const pushed =
					conn.provider === 'google'
						? await pushGoogleCalendarEvent({
								accessToken: creds.accessToken,
								calendarId: conn.calendarId,
								externalEventId: existingMap?.externalEventId,
								title: meeting.title,
								description: desc,
								startsAtIso: meeting.scheduledStartAt,
								endsAtIso,
								timezone: meeting.timezone,
								attendees,
								canceled: args.canceled,
								fetchImpl: args.cfg.fetchImpl,
								resolver: args.cfg.resolver
							})
						: await pushMicrosoftCalendarEvent({
								accessToken: creds.accessToken,
								externalEventId: existingMap?.externalEventId,
								title: meeting.title,
								description: desc,
								startsAtIso: meeting.scheduledStartAt,
								endsAtIso,
								timezone: meeting.timezone,
								attendees,
								canceled: args.canceled,
								fetchImpl: args.cfg.fetchImpl,
								resolver: args.cfg.resolver
							})
				if (!args.canceled && pushed.externalEventId) {
					await tx`
						INSERT INTO calendar_event_mappings (
							workspace_id, meeting_id, connection_id, external_event_id, external_etag, last_pushed_version
						)
						VALUES (
							${args.workspaceId}, ${meeting.id}, ${conn.id}, ${pushed.externalEventId},
							${pushed.etag}, ${meeting.version}
						)
						ON CONFLICT (workspace_id, meeting_id, connection_id) DO UPDATE
						SET
							external_event_id = EXCLUDED.external_event_id,
							external_etag = EXCLUDED.external_etag,
							last_pushed_version = EXCLUDED.last_pushed_version,
							last_synced_at = now()
					`
				}
			} catch (err) {
				log.warn({ err, connectionId: conn.id, meetingId: meeting.id }, 'Calendar push failed')
			}
		}
	})
}

export async function syncCalendarConnectionOnce(
	sql: Sql,
	args: {
		readonly workspaceId: string
		readonly connectionId: string
		readonly cfg: MeetingsModuleConfig
	}
): Promise<{ readonly syncedEvents: number }> {
	return withWorkspace(sql, { workspaceId: args.workspaceId }, async (tx) => {
		const [conn] = await tx<CalendarConnectionRow[]>`
			SELECT
				id, workspace_id AS "workspaceId", user_id AS "userId", provider,
				account_email AS "accountEmail", calendar_id AS "calendarId",
				credentials_enc AS "credentialsEnc", sync_cursor AS "syncCursor",
				sync_status AS "syncStatus", last_synced_at::text AS "lastSyncedAt",
				last_error AS "lastError"
			FROM calendar_connections
			WHERE workspace_id = ${args.workspaceId} AND id = ${args.connectionId}
		`
		if (!conn || conn.syncStatus !== 'active') return { syncedEvents: 0 }

		const creds = await resolveValidCredentials(tx, conn, args.cfg)
		const delta =
			conn.provider === 'google'
				? await pullGoogleCalendarDelta({
						accessToken: creds.accessToken,
						calendarId: conn.calendarId,
						syncToken: conn.syncCursor,
						fetchImpl: args.cfg.fetchImpl,
						resolver: args.cfg.resolver
					})
				: await pullMicrosoftCalendarDelta({
						accessToken: creds.accessToken,
						deltaLink: conn.syncCursor,
						fetchImpl: args.cfg.fetchImpl,
						resolver: args.cfg.resolver
					})

		for (const ev of delta.events) {
			const [mapped] = await tx<{ meetingId: string }[]>`
				SELECT meeting_id AS "meetingId"
				FROM calendar_event_mappings
				WHERE workspace_id = ${args.workspaceId} AND connection_id = ${conn.id}
					AND external_event_id = ${ev.externalEventId}
			`
			if (mapped) {
				if (ev.status === 'cancelled') {
					await tx`
						UPDATE meetings
						SET status = 'canceled', version = version + 1
						WHERE workspace_id = ${args.workspaceId} AND id = ${mapped.meetingId} AND status = 'scheduled'
					`
				} else if (ev.startsAt && ev.endsAt) {
					await tx`
						UPDATE meetings
						SET scheduled_start_at = ${ev.startsAt}, scheduled_end_at = ${ev.endsAt}, version = version + 1
						WHERE workspace_id = ${args.workspaceId} AND id = ${mapped.meetingId} AND status = 'scheduled'
					`
				}
				continue
			}

			if (ev.status === 'cancelled' || !ev.isBusy || !ev.startsAt || !ev.endsAt) {
				await tx`
					DELETE FROM calendar_busy_blocks
					WHERE workspace_id = ${args.workspaceId} AND connection_id = ${conn.id}
						AND external_event_id = ${ev.externalEventId}
				`
				continue
			}
			if (Date.parse(ev.endsAt) <= Date.parse(ev.startsAt)) continue

			await tx`
				INSERT INTO calendar_busy_blocks (
					workspace_id, connection_id, user_id, external_event_id, starts_at, ends_at, summary_redacted
				)
				VALUES (
					${args.workspaceId}, ${conn.id}, ${conn.userId}, ${ev.externalEventId},
					${ev.startsAt}, ${ev.endsAt}, true
				)
				ON CONFLICT (workspace_id, connection_id, external_event_id) DO UPDATE
				SET starts_at = EXCLUDED.starts_at, ends_at = EXCLUDED.ends_at, updated_at = now()
			`
		}

		await tx`
			UPDATE calendar_connections
			SET sync_cursor = ${delta.nextSyncCursor}, last_synced_at = now(), last_error = NULL, version = version + 1
			WHERE workspace_id = ${args.workspaceId} AND id = ${conn.id}
		`
		return { syncedEvents: delta.events.length }
	})
}

export async function runCalendarSyncSweepOnce(sql: Sql, cfg: MeetingsModuleConfig): Promise<number> {
	const conns = await withSystem(
		sql,
		(tx) =>
			tx<{ workspaceId: string; connectionId: string }[]>`
				SELECT workspace_id AS "workspaceId", connection_id AS "connectionId"
				FROM list_calendar_connections_for_sync()
			`
	)
	let synced = 0
	for (const c of conns) {
		try {
			await syncCalendarConnectionOnce(sql, { ...c, cfg })
			synced++
		} catch (err) {
			log.warn({ err, ...c }, 'Calendar delta sync failed')
		}
	}
	return synced
}

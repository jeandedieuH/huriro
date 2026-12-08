/**
 * RFC 5545 iCalendar (.ics) generator for scheduled meeting invitations.
 */

function escapeIcsText(value: string): string {
	return value.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;')
}

function formatIcsUtc(iso: string): string {
	const d = new Date(iso)
	const pad = (n: number) => String(n).padStart(2, '0')
	return (
		`${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}` +
		`T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`
	)
}

export function buildMeetingIcsInvite(args: {
	readonly meetingId: string
	readonly title: string
	readonly description: string
	readonly startsAtIso: string
	readonly endsAtIso: string
	readonly joinUrl: string
	readonly organizerEmail: string
	readonly attendeeEmails: readonly string[]
	readonly method?: 'REQUEST' | 'CANCEL'
	readonly sequence?: number
}): string {
	const method = args.method ?? 'REQUEST'
	const status = method === 'CANCEL' ? 'CANCELLED' : 'CONFIRMED'
	const lines = [
		'BEGIN:VCALENDAR',
		'VERSION:2.0',
		'PRODID:-//Huriro//Meetings//EN',
		'CALSCALE:GREGORIAN',
		`METHOD:${method}`,
		'BEGIN:VEVENT',
		`UID:huriro-meeting-${args.meetingId}@huriro.xyz`,
		`DTSTAMP:${formatIcsUtc(new Date().toISOString())}`,
		`DTSTART:${formatIcsUtc(args.startsAtIso)}`,
		`DTEND:${formatIcsUtc(args.endsAtIso)}`,
		`SEQUENCE:${args.sequence ?? 0}`,
		`STATUS:${status}`,
		`SUMMARY:${escapeIcsText(args.title)}`,
		`DESCRIPTION:${escapeIcsText(`${args.description}\n\nJoin meeting: ${args.joinUrl}`.trim())}`,
		`URL:${args.joinUrl}`,
		`ORGANIZER:mailto:${args.organizerEmail}`,
		...args.attendeeEmails.map((email) => `ATTENDEE;RSVP=TRUE:mailto:${email}`),
		'END:VEVENT',
		'END:VCALENDAR'
	]
	return `${lines.join('\r\n')}\r\n`
}

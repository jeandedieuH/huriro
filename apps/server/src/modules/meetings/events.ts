export const MEETINGS_EVENTS = {
	ByokConfigured: 'meetings.byok.configured.v1',
	MeetingCreated: 'meetings.meeting.created.v1',
	MeetingStarted: 'meetings.meeting.started.v1',
	MeetingUpdated: 'meetings.meeting.updated.v1',
	MeetingEnded: 'meetings.meeting.ended.v1',
	MeetingCanceled: 'meetings.meeting.canceled.v1',
	GuestKnocked: 'meetings.guest.knocked.v1',
	GuestAdmitted: 'meetings.guest.admitted.v1',
	GuestDenied: 'meetings.guest.denied.v1',
	QuotaWarned80: 'meetings.quota.warned_80.v1',
	QuotaCapped100: 'meetings.quota.capped_100.v1',
	CalendarConnected: 'meetings.calendar.connected.v1',
	CalendarDisconnected: 'meetings.calendar.disconnected.v1',
	CalendarSynced: 'meetings.calendar.synced.v1',
	MeetingBoardAttached: 'meetings.board.attached.v1',
	MeetingBoardDetached: 'meetings.board.detached.v1',
	GuestBoardAccess: 'meetings.guest.board_access.v1'
} as const

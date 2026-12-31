/**
 * Re-export shared meeting collaboration protocol & allowlists from `@huriro/sync-client`
 * so web and mobile stay 100% in sync without duplicating event parsers or reaction catalogs.
 */
export {
	type FloatingReaction,
	MEETING_REACTIONS,
	type MeetingCustomEvent,
	type MeetingNotificationItem,
	type MeetingReactionSpec,
	mergeMeetingChatMessages,
	parseMeetingCustomEvent,
	type RaisedHandEntry,
	resolveAllowedReaction,
	type SharedWhiteboardSession,
	upsertRaisedHand
} from '@huriro/sync-client'

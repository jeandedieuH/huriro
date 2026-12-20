import type {
	CalendarConnectionDto,
	MeetingDto,
	MeetingGuestRequestDto,
	MeetingJoinTokenDto,
	MeetingQuotaDto
} from '@huriro/contracts'
import { create } from 'zustand'
import type { TaskApiBridge } from '@/lib/api-bridge'

function activeCallConflictError(): Error & { code: string } {
	const err = new Error('Another call is already active') as Error & { code: string }
	err.code = 'active_call_conflict'
	return err
}

export interface ActiveCallState {
	readonly join: MeetingJoinTokenDto
	readonly title: string
	readonly channelId: string | null
	readonly isHost: boolean
	readonly isPreview: boolean
	readonly minimized: boolean
}

export interface MeetingsState {
	meetings: readonly MeetingDto[]
	quota: MeetingQuotaDto | null
	calendarConnections: readonly CalendarConnectionDto[]
	waitingRoomByMeeting: Readonly<Record<string, readonly MeetingGuestRequestDto[]>>
	activeCall: ActiveCallState | null
	loading: boolean

	loadMeetings: (api: TaskApiBridge) => Promise<void>
	loadQuota: (api: TaskApiBridge) => Promise<void>
	loadCalendarConnections: (api: TaskApiBridge) => Promise<void>
	loadWaitingRoom: (api: TaskApiBridge, meetingId: string) => Promise<void>
	setActiveCall: (call: ActiveCallState | null) => void
	setMinimized: (minimized: boolean) => void
	joinWorkspaceMeeting: (
		api: TaskApiBridge,
		args: {
			readonly meetingId: string
			readonly title: string
			readonly channelId?: string | null | undefined
			readonly isHost?: boolean | undefined
			readonly isPreview?: boolean | undefined
			readonly minimized?: boolean | undefined
		}
	) => Promise<MeetingJoinTokenDto>
	leaveActiveCall: (api: TaskApiBridge) => Promise<void>
}

export const useMeetingsStore = create<MeetingsState>((set, get) => ({
	meetings: [],
	quota: null,
	calendarConnections: [],
	waitingRoomByMeeting: {},
	activeCall: null,
	loading: false,

	loadMeetings: async (api) => {
		set({ loading: true })
		try {
			const meetings = await api.listMeetings()
			set({ meetings, loading: false })
		} catch {
			set({ loading: false })
		}
	},

	loadQuota: async (api) => {
		try {
			const quota = await api.getMeetingsQuota()
			set({ quota })
		} catch {
			// Ignore on preview/unconfigured paths
		}
	},

	loadCalendarConnections: async (api) => {
		try {
			const calendarConnections = await api.listCalendarConnections()
			set({ calendarConnections })
		} catch {
			// Optional permission
		}
	},

	loadWaitingRoom: async (api, meetingId) => {
		try {
			const requests = await api.listMeetingWaitingRoom(meetingId)
			set((s) => ({
				waitingRoomByMeeting: { ...s.waitingRoomByMeeting, [meetingId]: requests }
			}))
		} catch {
			// Host-only
		}
	},

	setActiveCall: (activeCall) => set({ activeCall }),

	setMinimized: (minimized) =>
		set((s) => ({
			activeCall: s.activeCall ? { ...s.activeCall, minimized } : null
		})),

	joinWorkspaceMeeting: async (api, args) => {
		const beforeJoin = get().activeCall
		if (beforeJoin) {
			if (beforeJoin.join.meetingId === args.meetingId) {
				set({ activeCall: { ...beforeJoin, minimized: false } })
				return beforeJoin.join
			}
			throw activeCallConflictError()
		}
		const join = await api.joinMeeting(args.meetingId)
		const afterJoin = get().activeCall
		if (afterJoin) {
			if (afterJoin.join.meetingId === args.meetingId) {
				set({ activeCall: { ...afterJoin, minimized: false } })
				return afterJoin.join
			}
			// A concurrent join won while this request was in flight: back out only
			// the call we just joined and preserve the user's current session.
			void api.leaveMeeting(join.meetingId).catch(() => {})
			throw activeCallConflictError()
		}
		set({
			activeCall: {
				join,
				title: args.title,
				channelId: args.channelId ?? null,
				isHost: Boolean(args.isHost),
				isPreview: Boolean(args.isPreview),
				minimized: Boolean(args.minimized)
			}
		})
		return join
	},

	leaveActiveCall: async (api) => {
		const current = get().activeCall
		set({ activeCall: null })
		if (!current) return
		try {
			await api.leaveMeeting(current.join.meetingId)
		} catch {
			// Best-effort leave notification
		}
	}
}))

import type { MeetingDto, MeetingQuotaDto } from '@huriro/contracts'
import {
	buildPreviewCallSession,
	type SharedActiveCallSession,
	toActiveCallSessionFromHuddle,
	toActiveCallSessionFromJoin
} from '@huriro/sync-client'
import { create } from 'zustand'
import type { HuriroMobileApiClient } from '../lib/api-client'

export type MobileActiveCallSession = SharedActiveCallSession

export interface MobileCallBadges {
	readonly unreadChatCount: number
	readonly raisedHandCount: number
	readonly hasActiveWhiteboard: boolean
	readonly hasActiveScreenShare: boolean
}

const EMPTY_BADGES: MobileCallBadges = {
	unreadChatCount: 0,
	raisedHandCount: 0,
	hasActiveWhiteboard: false,
	hasActiveScreenShare: false
}

interface MobileMeetingsState {
	readonly meetings: readonly MeetingDto[]
	readonly quota: MeetingQuotaDto | null
	readonly loading: boolean
	readonly activeCall: MobileActiveCallSession | null
	readonly minimized: boolean
	readonly muted: boolean
	readonly cameraOff: boolean
	readonly speakerOn: boolean
	readonly badges: MobileCallBadges
	loadMeetings: (api: HuriroMobileApiClient) => Promise<void>
	loadQuota: (api: HuriroMobileApiClient) => Promise<void>
	startOrJoinMeeting: (
		api: HuriroMobileApiClient,
		args: {
			readonly meetingId: string
			readonly title: string
			readonly channelId?: string | null | undefined
			readonly canManage?: boolean | undefined
			readonly isPreview?: boolean | undefined
		}
	) => Promise<void>
	startOrJoinChannelHuddle: (
		api: HuriroMobileApiClient,
		args: {
			readonly channelId: string
			readonly title: string
			readonly audioOnly?: boolean | undefined
			readonly isPreview?: boolean | undefined
		}
	) => Promise<void>
	joinChannelHuddleById: (
		api: HuriroMobileApiClient,
		args: {
			readonly huddleId: string
			readonly title: string
			readonly channelId?: string | null | undefined
			readonly tier?: 'voice' | 'video' | undefined
			readonly isPreview?: boolean | undefined
		}
	) => Promise<void>
	leaveActiveCall: (api: HuriroMobileApiClient) => Promise<void>
	endActiveCall: (api: HuriroMobileApiClient) => Promise<void>
	setMinimized: (minimized: boolean) => void
	setMuted: (muted: boolean) => void
	setCameraOff: (cameraOff: boolean) => void
	setSpeakerOn: (speakerOn: boolean) => void
	setBadges: (patch: Partial<MobileCallBadges>) => void
	clearCall: () => void
}

export const useMobileMeetingsStore = create<MobileMeetingsState>((set, get) => ({
	meetings: [],
	quota: null,
	loading: false,
	activeCall: null,
	minimized: false,
	muted: false,
	cameraOff: false,
	speakerOn: true,
	badges: EMPTY_BADGES,
	loadMeetings: async (api) => {
		set({ loading: true })
		try {
			set({ meetings: await api.listMeetings(), loading: false })
		} catch {
			set({ loading: false })
		}
	},
	loadQuota: async (api) => {
		const quota = await api.getMeetingsQuotaReadOnly().catch(() => null)
		if (quota) set({ quota })
	},
	startOrJoinMeeting: async (api, args) => {
		const session = args.isPreview
			? buildPreviewCallSession({ ...args, tier: 'video' })
			: toActiveCallSessionFromJoin(
					await api.joinMeeting(args.meetingId),
					args.title,
					Boolean(args.canManage),
					args.channelId
				)
		set({
			activeCall: session,
			minimized: false,
			muted: false,
			cameraOff: session.tier === 'voice',
			speakerOn: session.tier === 'video',
			badges: EMPTY_BADGES
		})
	},
	startOrJoinChannelHuddle: async (api, args) => {
		const audioOnly = args.audioOnly ?? true
		const session = args.isPreview
			? buildPreviewCallSession({
					meetingId: `huddle-${args.channelId}`,
					title: args.title,
					tier: audioOnly ? 'voice' : 'video',
					channelId: args.channelId,
					canManage: true
				})
			: toActiveCallSessionFromHuddle(
					await api.joinChannelHuddle(args.channelId, { audioOnly }),
					args.title,
					true,
					args.channelId
				)
		set({
			activeCall: session,
			minimized: false,
			muted: false,
			cameraOff: session.tier === 'voice',
			speakerOn: session.tier !== 'voice',
			badges: EMPTY_BADGES
		})
	},
	joinChannelHuddleById: async (api, args) => {
		const session = args.isPreview
			? buildPreviewCallSession({
					meetingId: args.huddleId,
					title: args.title,
					tier: args.tier ?? 'voice',
					channelId: args.channelId,
					canManage: true
				})
			: toActiveCallSessionFromHuddle(
					await api.joinChatHuddle(args.huddleId),
					args.title,
					true,
					args.channelId
				)
		set({
			activeCall: session,
			minimized: false,
			muted: false,
			cameraOff: session.tier === 'voice',
			speakerOn: session.tier !== 'voice',
			badges: EMPTY_BADGES
		})
	},
	leaveActiveCall: async (api) => {
		const active = get().activeCall
		set({ activeCall: null, minimized: false, badges: EMPTY_BADGES })
		if (active && !active.isPreview) await api.leaveMeeting(active.meetingId).catch(() => {})
	},
	endActiveCall: async (api) => {
		const active = get().activeCall
		set({ activeCall: null, minimized: false, badges: EMPTY_BADGES })
		if (active && !active.isPreview) await api.endMeeting(active.meetingId).catch(() => {})
	},
	setMinimized: (minimized) => set({ minimized }),
	setMuted: (muted) => set({ muted }),
	setCameraOff: (cameraOff) => set({ cameraOff }),
	setSpeakerOn: (speakerOn) => set({ speakerOn }),
	setBadges: (patch) => set((state) => ({ badges: { ...state.badges, ...patch } })),
	clearCall: () => set({ activeCall: null, minimized: false, badges: EMPTY_BADGES })
}))

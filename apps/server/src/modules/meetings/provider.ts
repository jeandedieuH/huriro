import type { MediaTierCapabilities, MeetingTier } from '@huriro/domain'

export interface MediaProviderCredentials {
	readonly provider: 'getstream'
	readonly apiKey: string
	readonly apiSecret: string
	readonly webhookSecret?: string | null | undefined
}

export interface EnsureMediaCallInput {
	readonly credentials: MediaProviderCredentials
	readonly workspaceId: string
	readonly meetingId: string
	readonly tier: MeetingTier
	readonly createdByUserId: string
	readonly maxParticipants?: number | undefined
	readonly maxDurationSeconds?: number | undefined
}

export interface EnsureMediaCallResult {
	readonly callType: 'huriro_voice' | 'huriro_video'
	readonly callId: string
	readonly callCid: string
}

export interface MintMediaTokenInput {
	readonly credentials: MediaProviderCredentials
	readonly userId: string
	readonly callCid: string
	readonly role: 'host' | 'cohost' | 'participant' | 'guest'
	readonly ttlSeconds?: number | undefined
}

export interface MediaControlInput {
	readonly credentials: MediaProviderCredentials
	readonly callType: 'huriro_voice' | 'huriro_video'
	readonly callId: string
	readonly action: 'mute_all' | 'kick' | 'lock' | 'unlock'
	readonly targetUserId?: string | undefined
}

/** Provider-neutral seam so an alternate SFU can be plugged in later (ADR-0039). */
export interface MeetingsMediaProvider {
	readonly kind: 'getstream'
	buildCallIdentifier(workspaceId: string, meetingId: string, tier: MeetingTier): EnsureMediaCallResult
	ensureCall(input: EnsureMediaCallInput): Promise<EnsureMediaCallResult>
	mintToken(input: MintMediaTokenInput): string
	endCall(args: {
		readonly credentials: MediaProviderCredentials
		readonly callType: 'huriro_voice' | 'huriro_video'
		readonly callId: string
	}): Promise<void>
	applyControl(input: MediaControlInput): Promise<void>
	queryActiveParticipantCount(args: {
		readonly credentials: MediaProviderCredentials
		readonly callType: 'huriro_voice' | 'huriro_video'
		readonly callId: string
	}): Promise<number | null>
	capabilitiesForTier(tier: MeetingTier): MediaTierCapabilities
}

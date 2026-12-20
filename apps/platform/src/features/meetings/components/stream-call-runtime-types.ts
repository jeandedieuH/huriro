import type { MeetingChatMessageDto, MeetingGuestRequestDto, MeetingJoinTokenDto } from '@huriro/contracts'

export interface StreamCallRuntimeProps {
	readonly join: MeetingJoinTokenDto
	readonly title: string
	readonly minimized: boolean
	readonly isHost: boolean
	readonly isPreview?: boolean | undefined
	readonly isLocked?: boolean | undefined
	readonly waitingRoomRequests?: readonly MeetingGuestRequestDto[] | undefined
	readonly chatMessages?: readonly MeetingChatMessageDto[] | undefined
	readonly onToggleMinimized: (minimized: boolean) => void
	readonly onLeave: () => Promise<void> | void
	readonly onEndForAll?: (() => Promise<void> | void) | undefined
	readonly onMuteAll?: (() => Promise<void> | void) | undefined
	readonly onToggleLock?: (() => Promise<void> | void) | undefined
	readonly onAdmitGuest?: ((requestId: string) => Promise<void> | void) | undefined
	readonly onDenyGuest?: ((requestId: string) => Promise<void> | void) | undefined
	readonly onSendChat?: ((bodyText: string) => Promise<void> | void) | undefined
	readonly boardPanel?: React.ReactNode | undefined
	readonly restoreFocusTo?: HTMLElement | null | undefined
}

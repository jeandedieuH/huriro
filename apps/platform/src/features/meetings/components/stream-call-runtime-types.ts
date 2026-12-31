import type {
	FileDto,
	MeetingChatMessageDto,
	MeetingGuestRequestDto,
	MeetingJoinTokenDto
} from '@huriro/contracts'

export interface MeetingBoardRenderArgs {
	readonly activePageId: string | null
	readonly startedByName: string | null
	readonly canManageSession: boolean
	readonly onBoardActivated: (board: { readonly pageId: string; readonly title: string }) => void
	readonly onHideLocal: () => void
	readonly onEndForAll: () => void
}

export interface StreamCallRuntimeProps {
	readonly join: MeetingJoinTokenDto
	readonly title: string
	readonly minimized: boolean
	readonly isHost: boolean
	readonly isPreview?: boolean | undefined
	readonly isLocked?: boolean | undefined
	readonly isLinkedToConversation?: boolean | undefined
	readonly waitingRoomRequests?: readonly MeetingGuestRequestDto[] | undefined
	readonly chatMessages?: readonly MeetingChatMessageDto[] | undefined
	readonly onToggleMinimized: (minimized: boolean) => void
	readonly onLeave: () => Promise<void> | void
	readonly onEndForAll?: (() => Promise<void> | void) | undefined
	readonly onMuteAll?: (() => Promise<void> | void) | undefined
	readonly onToggleLock?: (() => Promise<void> | void) | undefined
	readonly onAdmitGuest?: ((requestId: string) => Promise<void> | void) | undefined
	readonly onDenyGuest?: ((requestId: string) => Promise<void> | void) | undefined
	readonly onSendChat?:
		| ((
				bodyText: string,
				attachmentFileIds?: readonly string[]
		  ) => Promise<MeetingChatMessageDto | undefined> | Promise<void> | void)
		| undefined
	readonly onUploadChatFile?: ((file: File) => Promise<FileDto>) | undefined
	readonly onRefreshChat?: (() => Promise<void> | void) | undefined
	readonly onNotifyMinimized?:
		| ((notice: { readonly title: string; readonly description?: string | undefined }) => void)
		| undefined
	readonly boardPanel?: React.ReactNode | ((args: MeetingBoardRenderArgs) => React.ReactNode) | undefined
	readonly restoreFocusTo?: HTMLElement | null | undefined
}

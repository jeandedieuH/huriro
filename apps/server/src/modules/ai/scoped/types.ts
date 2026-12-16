import type {
	AiAssistantCitationDto,
	AiScopedCoverageDto,
	ChatMessageDto,
	MailConversationDto,
	TaskDto,
	TaskRelationDto
} from '@huriro/contracts'

/** One permission-checked source fragment that may be fenced into a prompt. */
export interface ScopedSourceDocument {
	readonly key: string
	readonly entityType: AiAssistantCitationDto['entityType']
	readonly entityId: string
	readonly label: string
	readonly text: string
}

export interface ScopedTaskEvidence {
	readonly task: TaskDto
	readonly relations: readonly TaskRelationDto[]
	readonly commentCount: number
	/** Source task ids with a recorded `blocks` relation pointing at this task. */
	readonly recordedBlockingTaskIds: readonly string[]
}

export interface ScopedMailConversationEvidence {
	readonly conversation: MailConversationDto
	readonly messageCount: number
	readonly noteCount: number
	readonly availableTagNames: readonly string[]
}

export interface ScopedWhiteboardElement {
	readonly id: string
	readonly type: string
	readonly [key: string]: unknown
}

export interface ScopedDocSelectionEvidence {
	readonly pageId: string
	readonly blockId: string
	readonly targetText: string
	readonly targetHash: string
	readonly blockText: string
}

export interface ScopedPrepared {
	readonly documents: readonly ScopedSourceDocument[]
	readonly citations: readonly AiAssistantCitationDto[]
	readonly coverage: AiScopedCoverageDto
	readonly tasks?: readonly ScopedTaskEvidence[] | undefined
	readonly mailConversations?: readonly ScopedMailConversationEvidence[] | undefined
	readonly whiteboard?:
		| {
				readonly pageTitle: string
				readonly outline: string
				readonly elements: readonly ScopedWhiteboardElement[]
				readonly textById: Readonly<Record<string, string>>
		  }
		| undefined
	readonly docSelection?: ScopedDocSelectionEvidence | undefined
	readonly chatMessages?: readonly ChatMessageDto[] | undefined
}

export interface ScopedStreamEventHooks {
	readonly onEvent?: ((event: string, data: unknown) => void) | undefined
}

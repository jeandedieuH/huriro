import {
	AiAssistantChatRequest,
	AiContextualActionRequest,
	AiDocBlockAssistRequest,
	AiMailAssistRequest,
	AiProviderUpsert,
	AiScopedRequest,
	AiSemanticSearchQuery,
	AiSettingsPatch,
	AiSummarizeRequest,
	BoardAiClusterBody,
	BoardAiGenerateBody,
	BoardAiSummarizeBody,
	TestAiProviderBody,
	UpsertAiMemberCapBody
} from '@huriro/contracts'
import { Type } from 'typebox'

export {
	AiAssistantChatRequest,
	AiContextualActionRequest,
	AiDocBlockAssistRequest,
	AiMailAssistRequest,
	AiProviderUpsert,
	AiScopedRequest,
	AiSemanticSearchQuery,
	AiSettingsPatch,
	AiSummarizeRequest,
	BoardAiClusterBody,
	BoardAiGenerateBody,
	BoardAiSummarizeBody,
	TestAiProviderBody,
	UpsertAiMemberCapBody
}

export const AiProviderIdParam = Type.Object({ id: Type.String({ format: 'uuid' }) })
export const AiThreadIdParam = Type.Object({ id: Type.String({ format: 'uuid' }) })
export const AiMemberCapUserParam = Type.Object({ userId: Type.String({ format: 'uuid' }) })

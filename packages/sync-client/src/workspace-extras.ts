import type {
	AiAssistantChatRequest,
	AiAssistantChatResponse,
	AiAssistantThreadDto,
	AiContextualActionRequest,
	AiContextualActionResponse,
	AiSemanticSearchResponse,
	ChatCanvasDto,
	ChatChannelCanvasResponse,
	EnsureChannelCanvasBody,
	SearchResponse
} from '@huriro/contracts'

export type ExtrasJsonRequester = <T>(path: string, init?: RequestInit) => Promise<T>

/** Shared REST wrappers for workspace search, AI assistant, and channel canvas endpoints. */
export interface SharedWorkspaceExtrasApi {
	searchWorkspace(q: string, limit?: number): Promise<SearchResponse>
	semanticSearch(q: string, limit?: number): Promise<AiSemanticSearchResponse>
	listAiThreads(): Promise<AiAssistantThreadDto[]>
	chatWithAssistant(body: AiAssistantChatRequest): Promise<AiAssistantChatResponse>
	runContextualAiAction(body: AiContextualActionRequest): Promise<AiContextualActionResponse>
	getChannelCanvas(channelId: string, kind?: 'doc' | 'whiteboard'): Promise<ChatChannelCanvasResponse>
	ensureChannelCanvas(channelId: string, body?: EnsureChannelCanvasBody): Promise<ChatCanvasDto>
}

export function createSharedWorkspaceExtrasApi(request: ExtrasJsonRequester): SharedWorkspaceExtrasApi {
	return {
		searchWorkspace(q, limit = 20) {
			return request<SearchResponse>(
				`/api/v1/search?q=${encodeURIComponent(q)}&limit=${encodeURIComponent(String(limit))}`
			)
		},
		semanticSearch(q, limit = 15) {
			return request<AiSemanticSearchResponse>(
				`/api/v1/ai/search?q=${encodeURIComponent(q)}&limit=${encodeURIComponent(String(limit))}`
			)
		},
		async listAiThreads() {
			const res = await request<{ data: AiAssistantThreadDto[] }>('/api/v1/ai/assistant/threads')
			return res.data ?? []
		},
		chatWithAssistant(body) {
			return request<AiAssistantChatResponse>('/api/v1/ai/assistant/chat', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		runContextualAiAction(body) {
			return request<AiContextualActionResponse>('/api/v1/ai/contextual', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		getChannelCanvas(channelId, kind) {
			const suffix = kind ? `?kind=${encodeURIComponent(kind)}` : ''
			return request<ChatChannelCanvasResponse>(
				`/api/v1/chat/channels/${encodeURIComponent(channelId)}/canvas${suffix}`
			)
		},
		ensureChannelCanvas(channelId, body) {
			return request<ChatCanvasDto>(`/api/v1/chat/channels/${encodeURIComponent(channelId)}/canvas`, {
				method: 'POST',
				body: JSON.stringify(body ?? {})
			})
		}
	}
}

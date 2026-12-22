import type {
	AiAssistantChatRequest,
	AiAssistantCitationDto,
	AiAssistantMessageDto,
	AiAssistantThreadDto,
	AiAssistantToolTraceDto,
	AiCreditsSummaryDto,
	AiModelTier,
	DecideApprovalResult
} from '@huriro/contracts'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { TaskApiBridge } from '@/lib/api-bridge'
import { useUiStore } from '@/stores/ui-store'

export interface UseAiAssistantResult {
	readonly threads: readonly AiAssistantThreadDto[]
	readonly activeThreadId: string | null
	readonly messages: readonly AiAssistantMessageDto[]
	readonly streamingText: string
	readonly streamingCitations: readonly AiAssistantCitationDto[]
	readonly streamingTools: readonly AiAssistantToolTraceDto[]
	readonly loading: boolean
	readonly sending: boolean
	readonly error: string | null
	readonly errorCode: string | null
	readonly modelTier: AiModelTier
	readonly setModelTier: (tier: AiModelTier) => void
	readonly availableModelTiers: readonly AiModelTier[]
	readonly credits: AiCreditsSummaryDto | null
	readonly loadThread: (threadId: string) => Promise<void>
	readonly startNewThread: () => void
	readonly removeThread: (threadId: string) => Promise<void>
	readonly sendMessage: (message: string) => Promise<void>
	readonly undoTool: (undoId: string) => Promise<{ readonly ok: boolean; readonly message?: string }>
	readonly decideToolApproval: (
		approvalId: string,
		decision: 'approve' | 'deny'
	) => Promise<DecideApprovalResult>
}

export function useAiAssistant(api: TaskApiBridge, open: boolean): UseAiAssistantResult {
	const destination = useUiStore((s) => s.destination)
	const selectedTaskId = useUiStore((s) => s.selectedTaskId)
	const activeProjectId = useUiStore((s) => s.activeProjectId)

	const [threads, setThreads] = useState<AiAssistantThreadDto[]>([])
	const [activeThreadId, setActiveThreadId] = useState<string | null>(null)
	const [messages, setMessages] = useState<AiAssistantMessageDto[]>([])
	const [streamingText, setStreamingText] = useState('')
	const [streamingCitations, setStreamingCitations] = useState<AiAssistantCitationDto[]>([])
	const [streamingTools, setStreamingTools] = useState<AiAssistantToolTraceDto[]>([])
	const [loading, setLoading] = useState(false)
	const [sending, setSending] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const [errorCode, setErrorCode] = useState<string | null>(null)
	const [modelTier, setModelTier] = useState<AiModelTier>('balanced')
	const [credits, setCredits] = useState<AiCreditsSummaryDto | null>(null)
	const abortRef = useRef<AbortController | null>(null)

	useEffect(() => {
		if (!open) return
		let cancelled = false
		setLoading(true)
		api
			.listAssistantThreads()
			.then((list) => {
				if (cancelled) return
				setThreads(list)
			})
			.catch((err) => {
				if (cancelled) return
				setError(err instanceof Error ? err.message : 'Failed to load assistant history')
			})
			.finally(() => {
				if (!cancelled) setLoading(false)
			})
		if (api.getAiCredits) {
			void api
				.getAiCredits()
				.then((c) => {
					if (cancelled) return
					setCredits(c)
					setModelTier(c.defaultModelTier)
				})
				.catch(() => {
					// Self-host returns 404 for billing credits; silently ignore.
				})
		}
		return () => {
			cancelled = true
		}
	}, [api, open])

	useEffect(() => {
		return () => {
			abortRef.current?.abort()
		}
	}, [])

	const loadThread = useCallback(
		async (threadId: string) => {
			setError(null)
			setLoading(true)
			try {
				const detail = await api.getAssistantThread(threadId)
				setActiveThreadId(detail.thread.id)
				setMessages(detail.messages)
			} catch (err) {
				setError(err instanceof Error ? err.message : 'Failed to open thread')
			} finally {
				setLoading(false)
			}
		},
		[api]
	)

	const startNewThread = useCallback(() => {
		abortRef.current?.abort()
		setActiveThreadId(null)
		setMessages([])
		setStreamingText('')
		setStreamingCitations([])
		setStreamingTools([])
		setError(null)
	}, [])

	const removeThread = useCallback(
		async (threadId: string) => {
			await api.deleteAssistantThread(threadId)
			setThreads((prev) => prev.filter((t) => t.id !== threadId))
			if (activeThreadId === threadId) {
				startNewThread()
			}
		},
		[activeThreadId, api, startNewThread]
	)

	const sendMessage = useCallback(
		async (rawMessage: string) => {
			const trimmed = rawMessage.trim()
			if (!trimmed || sending) return
			setError(null)
			setErrorCode(null)
			setSending(true)
			setStreamingText('')
			setStreamingCitations([])
			setStreamingTools([])

			const optimisticId = `optimistic-${Date.now()}`
			const optimisticUser: AiAssistantMessageDto = {
				id: optimisticId,
				threadId: activeThreadId ?? 'pending',
				role: 'user',
				content: trimmed,
				citations: [],
				toolCalls: [],
				model: null,
				createdAt: new Date().toISOString()
			}
			setMessages((prev) => [...prev, optimisticUser])

			const controller = new AbortController()
			abortRef.current = controller

			const req: AiAssistantChatRequest = {
				...(activeThreadId ? { threadId: activeThreadId } : {}),
				message: trimmed,
				...(destination === 'tasks' && selectedTaskId
					? { contextType: 'task' as const, contextId: selectedTaskId }
					: destination === 'tasks' && activeProjectId
						? { contextType: 'project' as const, contextId: activeProjectId }
						: {}),
				allowTools: true,
				modelTier
			}

			try {
				const res = await api.chatWithAssistant(req, {
					signal: controller.signal,
					onEvent: (event, data) => {
						if (event === 'delta') {
							const text = (data as { text?: string })?.text ?? ''
							setStreamingText((prev) => prev + text)
						} else if (event === 'citation') {
							setStreamingCitations((prev) => [...prev, data as AiAssistantCitationDto])
						} else if (event === 'tool_call') {
							setStreamingTools((prev) => [...prev, data as AiAssistantToolTraceDto])
						} else if (event === 'reset') {
							setStreamingText('')
						}
					}
				})
				setActiveThreadId(res.thread.id)
				setThreads((prev) => [res.thread, ...prev.filter((t) => t.id !== res.thread.id)])
				setMessages((prev) => [
					...prev.filter((m) => m.id !== optimisticId),
					res.userMessage,
					res.assistantMessage
				])
				setStreamingText('')
				setStreamingCitations([])
				setStreamingTools([])
				if (credits && api.getAiCredits) {
					void api
						.getAiCredits()
						.then((c) => setCredits(c))
						.catch(() => {})
				}
			} catch (err) {
				const apiErr = err as Error & { code?: string; status?: number }
				setError(err instanceof Error ? err.message : 'Assistant request failed')
				setErrorCode(apiErr.code ?? (apiErr.status === 402 ? 'ai_credits_exhausted' : null))
			} finally {
				setSending(false)
			}
		},
		[activeProjectId, activeThreadId, api, credits, destination, modelTier, selectedTaskId, sending]
	)

	const undoTool = useCallback(
		async (undoId: string) => {
			try {
				const res = await api.undoAgentAction(undoId)
				return { ok: res.undone }
			} catch (err) {
				const message = err instanceof Error ? err.message : 'Failed to undo tool action'
				setError(message)
				return { ok: false, message }
			}
		},
		[api]
	)

	const decideToolApproval = useCallback(
		async (approvalId: string, decision: 'approve' | 'deny'): Promise<DecideApprovalResult> => {
			try {
				return await api.decideApproval(approvalId, { decision })
			} catch (err) {
				const apiErr = err as Error & { code?: string }
				const message = err instanceof Error ? err.message : 'Failed to record approval decision'
				setError(message)
				return { status: 'failed', executionResult: apiErr.code ?? 'request_failed' }
			}
		},
		[api]
	)

	const availableModelTiers: readonly AiModelTier[] =
		credits?.availableModelTiers && credits.availableModelTiers.length > 0
			? credits.availableModelTiers
			: (['fast', 'balanced', 'deep'] as const)

	return {
		threads,
		activeThreadId,
		messages,
		streamingText,
		streamingCitations,
		streamingTools,
		loading,
		sending,
		error,
		errorCode,
		modelTier,
		setModelTier,
		availableModelTiers,
		credits,
		loadThread,
		startNewThread,
		removeThread,
		sendMessage,
		undoTool,
		decideToolApproval
	}
}

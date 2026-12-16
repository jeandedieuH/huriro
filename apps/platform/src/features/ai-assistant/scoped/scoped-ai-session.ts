import type {
	AiAssistantCitationDto,
	AiScopedCoverageDto,
	AiScopedFollowUpTurn,
	AiScopedRequest,
	AiScopedResponse,
	AiScopedResultDto
} from '@huriro/contracts'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { create } from 'zustand'

export const SCOPED_AI_MAX_SESSIONS = 12
export const SCOPED_AI_MAX_FOLLOW_UPS = 6
const MAX_TURN_CONTENT_LENGTH = 1200

export type ScopedAiSessionStatus =
	| 'idle'
	| 'loading'
	| 'streaming'
	| 'ready'
	| 'error'
	| 'cancelled'
	| 'applying'

export interface ScopedAiTurn {
	readonly id: string
	readonly role: 'user' | 'assistant'
	readonly content: string
	readonly createdAt: number
}

export interface ScopedAiSessionState {
	readonly key: string
	readonly status: ScopedAiSessionStatus
	readonly streamingText: string
	readonly citations: readonly AiAssistantCitationDto[]
	readonly coverage: AiScopedCoverageDto | null
	readonly result: AiScopedResultDto | null
	readonly turns: readonly ScopedAiTurn[]
	readonly errorCode: string | null
	readonly errorMessage: string | null
	readonly editedText: string | null
	readonly runId: string | null
	readonly updatedAt: number
	readonly lastRun: ScopedAiRunArgs | null
}

export interface ScopedAiRunArgs {
	readonly mode: 'initial' | 'followup'
	readonly input?: string
	readonly instruction?: string
}

export interface ScopedAiBuildRequestInput {
	readonly input?: string
	readonly instruction?: string
	readonly followUps: readonly AiScopedFollowUpTurn[]
}

export interface ScopedAiRunApi {
	runScopedAi(
		body: AiScopedRequest,
		opts?: {
			readonly onEvent?: (event: string, data: unknown) => void
			readonly signal?: AbortSignal
		}
	): Promise<AiScopedResponse>
}

interface ScopedAiSessionsStore {
	readonly sessions: Readonly<Record<string, ScopedAiSessionState>>
}

/**
 * Memory-only zustand store. It is intentionally NOT wrapped in persist and no
 * scoped content is mirrored into ui-store, replica storage, URLs, analytics,
 * or the global assistant: reload/sign-out naturally drops all proposal text.
 */
export const useScopedAiSessionsStore = create<ScopedAiSessionsStore>()(() => ({ sessions: {} }))

const abortControllers = new Map<string, { readonly runId: string; readonly controller: AbortController }>()
let nextRunCounter = 0
let nextTurnCounter = 0

function createEmptySession(key: string): ScopedAiSessionState {
	return {
		key,
		status: 'idle',
		streamingText: '',
		citations: [],
		coverage: null,
		result: null,
		turns: [],
		errorCode: null,
		errorMessage: null,
		editedText: null,
		runId: null,
		updatedAt: Date.now(),
		lastRun: null
	}
}

function isActiveStatus(status: ScopedAiSessionStatus): boolean {
	return status === 'loading' || status === 'streaming' || status === 'applying'
}

function abortRuntime(key: string) {
	abortControllers.get(key)?.controller.abort()
	abortControllers.delete(key)
}

function pruneSessions(
	sessions: Readonly<Record<string, ScopedAiSessionState>>,
	protectedKey: string
): Readonly<Record<string, ScopedAiSessionState>> {
	const entries = Object.entries(sessions)
	if (entries.length <= SCOPED_AI_MAX_SESSIONS) return sessions
	const next: Record<string, ScopedAiSessionState> = { ...sessions }
	let count = entries.length
	// Evict least-recent inactive sessions first. If every session is active the
	// oldest run is aborted; memory bounds win over keeping an orphan in-flight run.
	const victims = entries
		.filter(([key]) => key !== protectedKey)
		.sort((a, b) => {
			const activeDelta = Number(isActiveStatus(a[1].status)) - Number(isActiveStatus(b[1].status))
			return activeDelta || a[1].updatedAt - b[1].updatedAt
		})
	for (const [victimKey] of victims) {
		if (count <= SCOPED_AI_MAX_SESSIONS) break
		abortRuntime(victimKey)
		delete next[victimKey]
		count -= 1
	}
	return next
}

function ensureScopedAiSession(key: string) {
	if (useScopedAiSessionsStore.getState().sessions[key]) return
	useScopedAiSessionsStore.setState((state) => {
		if (state.sessions[key]) return state
		const sessions = pruneSessions({ ...state.sessions, [key]: createEmptySession(key) }, key)
		return { ...state, sessions }
	})
}

function updateScopedAiSession(
	key: string,
	updater: (session: ScopedAiSessionState) => ScopedAiSessionState
): ScopedAiSessionState | null {
	let updated: ScopedAiSessionState | null = null
	useScopedAiSessionsStore.setState((state) => {
		const current = state.sessions[key]
		if (!current) return state
		updated = updater(current)
		return { ...state, sessions: { ...state.sessions, [key]: updated } }
	})
	return updated
}

function getScopedAiSession(key: string): ScopedAiSessionState | null {
	return useScopedAiSessionsStore.getState().sessions[key] ?? null
}

function clampTurnContent(content: string): string {
	const trimmed = content.trim()
	return trimmed.length <= MAX_TURN_CONTENT_LENGTH ? trimmed : trimmed.slice(0, MAX_TURN_CONTENT_LENGTH)
}

function newTurn(role: 'user' | 'assistant', content: string): ScopedAiTurn | null {
	const clamped = clampTurnContent(content)
	if (!clamped) return null
	nextTurnCounter += 1
	return { id: `scoped-turn-${nextTurnCounter}`, role, content: clamped, createdAt: Date.now() }
}

function contractFollowUps(turns: readonly ScopedAiTurn[]): AiScopedFollowUpTurn[] {
	return turns.slice(-SCOPED_AI_MAX_FOLLOW_UPS).map((turn) => ({ role: turn.role, content: turn.content }))
}

function syncEditedAssistantTurn(key: string, editedText: string | null) {
	if (editedText === null) return
	const replacement = clampTurnContent(editedText)
	if (!replacement) return
	updateScopedAiSession(key, (session) => {
		const assistantIndex = session.turns.map((turn) => turn.role).lastIndexOf('assistant')
		if (assistantIndex < 0) return session
		const current = session.turns[assistantIndex]
		if (!current || current.content === replacement) return session
		const turns = session.turns.map((turn, index) =>
			index === assistantIndex ? { ...turn, content: replacement } : turn
		)
		// Refinement must use the text the human actually sees, not the stale model
		// output that existed before they edited the proposal.
		return { ...session, turns, updatedAt: Date.now() }
	})
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null
}

function deltaText(data: unknown): string {
	if (typeof data === 'string') return data
	if (!isRecord(data)) return ''
	const text = data['text'] ?? data['delta']
	return typeof text === 'string' ? text : ''
}

function parseCitation(data: unknown): AiAssistantCitationDto | null {
	if (!isRecord(data)) return null
	if (
		typeof data['entityType'] !== 'string' ||
		typeof data['entityId'] !== 'string' ||
		typeof data['label'] !== 'string' ||
		typeof data['deepLink'] !== 'string'
	) {
		return null
	}
	return data as unknown as AiAssistantCitationDto
}

function parseCoverage(data: unknown): AiScopedCoverageDto | null {
	if (!isRecord(data)) return null
	if (
		typeof data['label'] !== 'string' ||
		typeof data['sourceCount'] !== 'number' ||
		typeof data['includedCount'] !== 'number' ||
		typeof data['truncated'] !== 'boolean'
	) {
		return null
	}
	return data as unknown as AiScopedCoverageDto
}

function parseStreamError(data: unknown): { message: string; code: string | null } {
	if (isRecord(data)) {
		const message = typeof data['message'] === 'string' ? data['message'] : 'Scoped AI request failed'
		const code = typeof data['code'] === 'string' ? data['code'] : null
		return { message, code }
	}
	return { message: typeof data === 'string' && data ? data : 'Scoped AI request failed', code: null }
}

function isAbortError(error: unknown): boolean {
	return isRecord(error) && error['name'] === 'AbortError'
}

function normalizedRunError(error: unknown): { code: string; message: string } {
	const apiError = error as Error & { code?: string; status?: number }
	return {
		code: apiError.code ?? (apiError.status === 402 ? 'ai_credits_exhausted' : 'ai_request_failed'),
		message: error instanceof Error ? error.message : 'Scoped AI request failed'
	}
}

function buildRequestInput(
	args: ScopedAiRunArgs,
	followUps: readonly AiScopedFollowUpTurn[]
): ScopedAiBuildRequestInput {
	return {
		...(args.input !== undefined ? { input: args.input } : {}),
		...(args.instruction !== undefined ? { instruction: args.instruction } : {}),
		followUps
	}
}

function copyRunArgs(args: ScopedAiRunArgs): ScopedAiRunArgs {
	return {
		mode: args.mode,
		...(args.input !== undefined ? { input: args.input } : {}),
		...(args.instruction !== undefined ? { instruction: args.instruction } : {})
	}
}

async function executeScopedAiRun(
	key: string,
	args: ScopedAiRunArgs,
	deps: {
		readonly api: ScopedAiRunApi
		readonly buildRequest: (input: ScopedAiBuildRequestInput) => AiScopedRequest
		readonly summarizeResult: (result: AiScopedResultDto, editedText?: string) => string
	},
	opts: { readonly freshTranscript: boolean }
): Promise<boolean> {
	ensureScopedAiSession(key)
	// A new run intentionally supersedes the old one. The runId check below then
	// makes events/resolution from the aborted request inert instead of racy.
	abortRuntime(key)

	const existing = getScopedAiSession(key)
	const editedText = existing?.editedText ?? null
	if (args.mode === 'followup') syncEditedAssistantTurn(key, editedText)

	nextRunCounter += 1
	const runId = `scoped-run-${nextRunCounter}`
	const controller = new AbortController()
	abortControllers.set(key, { runId, controller })
	const runArgs = copyRunArgs(args)

	updateScopedAiSession(key, (session) => {
		const base = opts.freshTranscript ? { ...createEmptySession(key), updatedAt: Date.now() } : session
		return {
			...base,
			status: 'loading',
			streamingText: '',
			// Follow-up refinement keeps the previous proposal visible/editable while
			// the replacement is generated; only a fresh action clears the transcript.
			...(opts.freshTranscript ? { citations: [], coverage: null, result: null } : {}),
			errorCode: null,
			errorMessage: null,
			runId,
			updatedAt: Date.now(),
			lastRun: runArgs
		}
	})

	if (typeof navigator !== 'undefined' && navigator.onLine === false) {
		abortRuntime(key)
		updateScopedAiSession(key, (session) =>
			session.runId === runId
				? {
						...session,
						status: 'error',
						errorCode: 'offline',
						errorMessage: 'Offline',
						runId: null,
						updatedAt: Date.now()
					}
				: session
		)
		return false
	}

	const sessionBeforeRequest = getScopedAiSession(key)
	const followUps = args.mode === 'followup' ? contractFollowUps(sessionBeforeRequest?.turns ?? []) : []
	const request = deps.buildRequest(buildRequestInput(args, followUps))

	const isCurrentRun = () => getScopedAiSession(key)?.runId === runId
	const handleEvent = (event: string, data: unknown) => {
		if (!isCurrentRun()) return
		if (event === 'delta') {
			const text = deltaText(data)
			if (!text) return
			updateScopedAiSession(key, (session) =>
				session.runId === runId
					? {
							...session,
							status: 'streaming',
							streamingText: session.streamingText + text,
							updatedAt: Date.now()
						}
					: session
			)
			return
		}
		if (event === 'citation') {
			const citation = parseCitation(data)
			if (!citation) return
			updateScopedAiSession(key, (session) => {
				if (session.runId !== runId) return session
				const exists = session.citations.some(
					(item) => item.entityType === citation.entityType && item.entityId === citation.entityId
				)
				return exists
					? session
					: { ...session, citations: [...session.citations, citation], updatedAt: Date.now() }
			})
			return
		}
		if (event === 'coverage') {
			const coverage = parseCoverage(data)
			if (!coverage) return
			updateScopedAiSession(key, (session) =>
				session.runId === runId ? { ...session, coverage, updatedAt: Date.now() } : session
			)
			return
		}
		if (event === 'result') {
			updateScopedAiSession(key, (session) =>
				session.runId === runId
					? { ...session, result: data as AiScopedResultDto, updatedAt: Date.now() }
					: session
			)
			return
		}
		if (event === 'error') {
			const streamError = parseStreamError(data)
			updateScopedAiSession(key, (session) =>
				session.runId === runId
					? {
							...session,
							status: 'error',
							errorCode: streamError.code ?? 'ai_request_failed',
							errorMessage: streamError.message,
							runId: null,
							updatedAt: Date.now()
						}
					: session
			)
		}
	}

	try {
		const response = await deps.api.runScopedAi(request, { signal: controller.signal, onEvent: handleEvent })
		if (!isCurrentRun()) return false
		const completedSession = getScopedAiSession(key)
		const currentEdit = completedSession?.editedText ?? undefined
		const assistantSummary = deps.summarizeResult(response.result, currentEdit)
		const echoText = args.instruction ?? args.input ?? ''
		const userTurn = newTurn('user', echoText)
		const assistantTurn = newTurn('assistant', assistantSummary || `Result: ${response.result.type}`)
		const priorTurns = completedSession?.turns ?? []
		const turns = [
			...priorTurns,
			...(userTurn ? [userTurn] : []),
			...(assistantTurn ? [assistantTurn] : [])
		].slice(-SCOPED_AI_MAX_FOLLOW_UPS)
		updateScopedAiSession(key, (session) =>
			session.runId === runId
				? {
						...session,
						status: 'ready',
						result: response.result,
						citations: response.result.citations,
						coverage: response.result.coverage,
						turns,
						editedText: null,
						errorCode: null,
						errorMessage: null,
						runId: null,
						updatedAt: Date.now()
					}
				: session
		)
		return true
	} catch (error) {
		if (!isCurrentRun()) return false
		if (isAbortError(error)) {
			updateScopedAiSession(key, (session) =>
				session.runId === runId
					? {
							...session,
							status: 'cancelled',
							errorCode: 'cancelled',
							errorMessage: null,
							runId: null,
							updatedAt: Date.now()
						}
					: session
			)
			return false
		}
		const normalized = normalizedRunError(error)
		updateScopedAiSession(key, (session) =>
			session.runId === runId
				? {
						...session,
						status: 'error',
						errorCode: normalized.code,
						errorMessage: normalized.message,
						runId: null,
						updatedAt: Date.now()
					}
				: session
		)
		return false
	} finally {
		const runtime = abortControllers.get(key)
		if (runtime?.runId === runId) abortControllers.delete(key)
	}
}

export function stopScopedAiSession(key: string) {
	const session = getScopedAiSession(key)
	if (!session || (session.status !== 'loading' && session.status !== 'streaming')) return
	abortRuntime(key)
	updateScopedAiSession(key, (current) => ({
		...current,
		status: 'cancelled',
		errorCode: 'cancelled',
		errorMessage: null,
		runId: null,
		updatedAt: Date.now()
	}))
}

export function resetScopedAiSession(key: string) {
	abortRuntime(key)
	useScopedAiSessionsStore.setState((state) => ({
		...state,
		sessions: { ...state.sessions, [key]: createEmptySession(key) }
	}))
}

export function clearScopedAiSession(key: string) {
	abortRuntime(key)
	useScopedAiSessionsStore.setState((state) => {
		if (!state.sessions[key]) return state
		const sessions = { ...state.sessions }
		delete sessions[key]
		return { ...state, sessions }
	})
}

/** Call on sign-out or workspace/user switch; reload also clears this memory naturally. */
export function clearAllScopedAiSessions() {
	for (const key of Object.keys(useScopedAiSessionsStore.getState().sessions)) abortRuntime(key)
	useScopedAiSessionsStore.setState((state) => ({ ...state, sessions: {} }))
}

export function clearScopedAiSessionsForWorkspace(workspaceId: string) {
	for (const key of Object.keys(useScopedAiSessionsStore.getState().sessions)) {
		// Keys are JSON after the scoped-ai: prefix; workspace switching is rare, so
		// a narrow string check is preferable to exposing or parsing private content.
		if (key.includes(`"workspaceId":"${workspaceId}"`)) clearScopedAiSession(key)
	}
}

export interface UseScopedAiSessionOptions {
	readonly api: ScopedAiRunApi
	readonly sessionKey: string
	readonly buildRequest: (input: ScopedAiBuildRequestInput) => AiScopedRequest
	readonly summarizeResult: (result: AiScopedResultDto, editedText?: string) => string
}

export interface UseScopedAiSessionResult {
	readonly session: ScopedAiSessionState
	readonly start: (args?: Omit<ScopedAiRunArgs, 'mode'>) => Promise<boolean>
	readonly sendFollowUp: (instruction: string, opts?: { readonly editedText?: string }) => Promise<boolean>
	readonly retry: () => Promise<boolean>
	readonly stop: () => void
	readonly cancel: () => void
	readonly reset: () => void
	readonly dismiss: () => void
	readonly setEditedText: (text: string | null) => void
	readonly setApplying: (applying: boolean) => void
}

export function useScopedAiSession(options: UseScopedAiSessionOptions): UseScopedAiSessionResult {
	const { api, buildRequest, sessionKey, summarizeResult } = options
	const storedSession = useScopedAiSessionsStore((state) => state.sessions[sessionKey])
	const session = useMemo(() => storedSession ?? createEmptySession(sessionKey), [storedSession, sessionKey])
	const previousKeyRef = useRef(sessionKey)

	useEffect(() => {
		ensureScopedAiSession(sessionKey)
	}, [sessionKey])

	useEffect(() => {
		if (previousKeyRef.current === sessionKey) return
		// A real scope change starts a clean exchange. There is intentionally no
		// unmount cleanup here: collapsing or moving through a panel must retain memory.
		clearScopedAiSession(previousKeyRef.current)
		previousKeyRef.current = sessionKey
	}, [sessionKey])

	const start = useCallback(
		(args: Omit<ScopedAiRunArgs, 'mode'> = {}) =>
			executeScopedAiRun(
				sessionKey,
				{
					mode: 'initial',
					...(args.input !== undefined ? { input: args.input } : {}),
					...(args.instruction !== undefined ? { instruction: args.instruction } : {})
				},
				{ api, buildRequest, summarizeResult },
				{ freshTranscript: true }
			),
		[api, buildRequest, sessionKey, summarizeResult]
	)

	const sendFollowUp = useCallback(
		async (instruction: string, opts?: { readonly editedText?: string }) => {
			const trimmed = instruction.trim()
			if (!trimmed) return false
			const currentEdit = opts?.editedText ?? getScopedAiSession(sessionKey)?.editedText ?? null
			syncEditedAssistantTurn(sessionKey, currentEdit)
			return executeScopedAiRun(
				sessionKey,
				{ mode: 'followup', instruction: trimmed },
				{ api, buildRequest, summarizeResult },
				{ freshTranscript: false }
			)
		},
		[api, buildRequest, sessionKey, summarizeResult]
	)

	const retry = useCallback(async () => {
		const lastRun = getScopedAiSession(sessionKey)?.lastRun
		if (!lastRun) return false
		if (lastRun.mode === 'followup') {
			syncEditedAssistantTurn(sessionKey, getScopedAiSession(sessionKey)?.editedText ?? null)
		}
		return executeScopedAiRun(
			sessionKey,
			lastRun,
			{ api, buildRequest, summarizeResult },
			{ freshTranscript: lastRun.mode === 'initial' }
		)
	}, [api, buildRequest, sessionKey, summarizeResult])

	const stop = useCallback(() => stopScopedAiSession(sessionKey), [sessionKey])
	const reset = useCallback(() => resetScopedAiSession(sessionKey), [sessionKey])
	const dismiss = useCallback(() => clearScopedAiSession(sessionKey), [sessionKey])
	const setEditedText = useCallback(
		(text: string | null) => {
			ensureScopedAiSession(sessionKey)
			updateScopedAiSession(sessionKey, (current) => ({
				...current,
				editedText: text,
				updatedAt: Date.now()
			}))
		},
		[sessionKey]
	)
	const setApplying = useCallback(
		(applying: boolean) => {
			updateScopedAiSession(sessionKey, (current) => {
				if (applying && current.status === 'ready') {
					return { ...current, status: 'applying', updatedAt: Date.now() }
				}
				if (!applying && current.status === 'applying') {
					return { ...current, status: 'ready', updatedAt: Date.now() }
				}
				return current
			})
		},
		[sessionKey]
	)

	return {
		session,
		start,
		sendFollowUp,
		retry,
		stop,
		cancel: stop,
		reset,
		dismiss,
		setEditedText,
		setApplying
	}
}

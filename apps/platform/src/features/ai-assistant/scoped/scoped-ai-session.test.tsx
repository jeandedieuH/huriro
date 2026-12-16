import type { AiScopedRequest, AiScopedResponse, AiScopedResultDto } from '@huriro/contracts'
import { act, render, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
	clearAllScopedAiSessions,
	SCOPED_AI_MAX_FOLLOW_UPS,
	SCOPED_AI_MAX_SESSIONS,
	type ScopedAiBuildRequestInput,
	type ScopedAiRunApi,
	useScopedAiSession,
	useScopedAiSessionsStore
} from './scoped-ai-session'

const TASK_ID = '0190a0b1-0000-7000-8000-000000000201'
const SESSION_KEY = 'scoped-ai:test-session'

function testResult(text: string): AiScopedResultDto {
	return {
		type: 'text',
		text,
		model: 'test-model',
		cached: false,
		citations: [
			{
				entityType: 'task',
				entityId: TASK_ID,
				label: 'ENG-1 — Test task',
				deepLink: '/tasks?task=ENG-1'
			}
		],
		coverage: {
			label: 'Task ENG-1',
			sourceCount: 1,
			includedCount: 1,
			truncated: false
		}
	}
}

function testResponse(text: string, requestId = 'test-request'): AiScopedResponse {
	return { requestId, action: 'tasks.summarize', result: testResult(text) }
}

function buildRequest(input: ScopedAiBuildRequestInput): AiScopedRequest {
	return {
		action: 'tasks.summarize',
		scope: { type: 'task', taskId: TASK_ID },
		...(input.input !== undefined ? { input: input.input } : {}),
		...(input.instruction !== undefined ? { instruction: input.instruction } : {}),
		...(input.followUps.length > 0 ? { followUps: [...input.followUps] } : {})
	}
}

function summarizeResult(result: AiScopedResultDto): string {
	return result.type === 'text' ? result.text : result.type
}

function createHookOptions(api: ScopedAiRunApi, sessionKey = SESSION_KEY) {
	return { api, sessionKey, buildRequest, summarizeResult }
}

function ScopedSessionOwner({
	api,
	sessionKey
}: {
	readonly api: ScopedAiRunApi
	readonly sessionKey: string
}) {
	useScopedAiSession(createHookOptions(api, sessionKey))
	return null
}

describe('scoped AI session controller', () => {
	beforeEach(() => {
		clearAllScopedAiSessions()
		vi.restoreAllMocks()
	})

	it('completes a successful non-streaming run and stores a bounded exchange in memory', async () => {
		const runScopedAi = vi.fn(async (_body: AiScopedRequest) => testResponse('Task summary ready'))
		const api: ScopedAiRunApi = { runScopedAi }
		const { result } = renderHook(() => useScopedAiSession(createHookOptions(api)))

		let succeeded = false
		await act(async () => {
			succeeded = await result.current.start({ input: 'Summarize this task' })
		})

		expect(succeeded).toBe(true)
		expect(runScopedAi).toHaveBeenCalledTimes(1)
		const [request] = runScopedAi.mock.calls[0] ?? []
		expect(request).toMatchObject({ action: 'tasks.summarize', input: 'Summarize this task' })
		expect(result.current.session.status).toBe('ready')
		expect(result.current.session.result).toEqual(testResult('Task summary ready'))
		expect(result.current.session.turns.map((turn) => [turn.role, turn.content])).toEqual([
			['user', 'Summarize this task'],
			['assistant', 'Task summary ready']
		])
		expect(useScopedAiSessionsStore.getState().sessions[SESSION_KEY]?.status).toBe('ready')
	})

	it('applies mocked streaming events before the validated done payload', async () => {
		const response = testResponse('Streamed summary')
		const runScopedAi = vi.fn(
			async (
				_body: AiScopedRequest,
				opts?: { readonly onEvent?: (event: string, data: unknown) => void; readonly signal?: AbortSignal }
			) => {
				opts?.onEvent?.('coverage', response.result.coverage)
				opts?.onEvent?.('citation', response.result.citations[0])
				opts?.onEvent?.('delta', { text: 'Streamed ' })
				opts?.onEvent?.('delta', 'summary')
				opts?.onEvent?.('result', response.result)
				opts?.onEvent?.('done', response)
				return response
			}
		)
		const api: ScopedAiRunApi = { runScopedAi }
		const { result } = renderHook(() => useScopedAiSession(createHookOptions(api)))

		await act(async () => {
			await result.current.start({ input: 'Summarize' })
		})

		expect(result.current.session.streamingText).toBe('Streamed summary')
		expect(result.current.session.citations).toHaveLength(1)
		expect(result.current.session.coverage?.label).toBe('Task ENG-1')
		expect(result.current.session.status).toBe('ready')
	})

	it('rejects a late response after a newer run supersedes it', async () => {
		let resolveFirst: ((response: AiScopedResponse) => void) | null = null
		let resolveSecond: ((response: AiScopedResponse) => void) | null = null
		const first = new Promise<AiScopedResponse>((resolve) => {
			resolveFirst = resolve
		})
		const second = new Promise<AiScopedResponse>((resolve) => {
			resolveSecond = resolve
		})
		const runScopedAi = vi
			.fn()
			.mockImplementationOnce(() => first)
			.mockImplementationOnce(() => second)
		const api: ScopedAiRunApi = { runScopedAi }
		const { result } = renderHook(() => useScopedAiSession(createHookOptions(api)))

		let firstRun!: Promise<boolean>
		let secondRun!: Promise<boolean>
		act(() => {
			firstRun = result.current.start({ input: 'first' })
		})
		await waitFor(() => expect(result.current.session.status).toBe('loading'))
		act(() => {
			secondRun = result.current.start({ input: 'second' })
		})

		await act(async () => {
			resolveFirst?.(testResponse('late first response', 'first'))
			expect(await firstRun).toBe(false)
		})
		expect(result.current.session.result).toBeNull()

		await act(async () => {
			resolveSecond?.(testResponse('fresh second response', 'second'))
			expect(await secondRun).toBe(true)
		})
		expect(result.current.session.result).toEqual(testResult('fresh second response'))
		expect(result.current.session.turns.at(-1)?.content).toBe('fresh second response')
	})

	it('aborts an in-flight run and exposes a cancelled state', async () => {
		const runScopedAi = vi.fn(
			(
				_body: AiScopedRequest,
				opts?: { readonly onEvent?: (event: string, data: unknown) => void; readonly signal?: AbortSignal }
			) =>
				new Promise<AiScopedResponse>((_resolve, reject) => {
					opts?.signal?.addEventListener('abort', () => {
						const error = new Error('aborted')
						error.name = 'AbortError'
						reject(error)
					})
				})
		)
		const api: ScopedAiRunApi = { runScopedAi }
		const { result } = renderHook(() => useScopedAiSession(createHookOptions(api)))

		let run!: Promise<boolean>
		act(() => {
			run = result.current.start({ input: 'cancel me' })
		})
		await waitFor(() => expect(result.current.session.status).toBe('loading'))
		act(() => result.current.stop())

		await expect(run).resolves.toBe(false)
		expect(result.current.session.status).toBe('cancelled')
		expect(result.current.session.errorCode).toBe('cancelled')
	})

	it('fails offline before fetch and does not queue the generation', async () => {
		const originalOnline = window.navigator.onLine
		Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: false })
		const runScopedAi = vi.fn(async () => testResponse('must not run'))
		const api: ScopedAiRunApi = { runScopedAi }
		const { result } = renderHook(() => useScopedAiSession(createHookOptions(api)))

		try {
			let succeeded = true
			await act(async () => {
				succeeded = await result.current.start({ input: 'offline attempt' })
			})
			expect(succeeded).toBe(false)
			expect(runScopedAi).not.toHaveBeenCalled()
			expect(result.current.session.status).toBe('error')
			expect(result.current.session.errorCode).toBe('offline')

			Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: true })
			await act(async () => {
				await new Promise((resolve) => setTimeout(resolve, 10))
			})
			expect(runScopedAi).not.toHaveBeenCalled()
		} finally {
			Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: originalOnline })
		}
	})

	it('bounds stored sessions in memory', async () => {
		const api: ScopedAiRunApi = { runScopedAi: vi.fn(async () => testResponse('unused')) }
		render(
			Array.from({ length: SCOPED_AI_MAX_SESSIONS + 1 }, (_, index) => {
				const sessionKey = `scoped-ai:session-${index}`
				return <ScopedSessionOwner key={sessionKey} api={api} sessionKey={sessionKey} />
			})
		)

		await waitFor(() => {
			expect(Object.keys(useScopedAiSessionsStore.getState().sessions)).toHaveLength(SCOPED_AI_MAX_SESSIONS)
		})
	})

	it('caps follow-ups, preserves edited draft text, and never duplicates the current instruction', async () => {
		const buildRequestSpy = vi.fn(buildRequest)
		const runScopedAi = vi.fn(async () => testResponse('Revision'))
		const api: ScopedAiRunApi = { runScopedAi }
		const { result } = renderHook(() =>
			useScopedAiSession({ api, sessionKey: SESSION_KEY, buildRequest: buildRequestSpy, summarizeResult })
		)

		await act(async () => {
			await result.current.start({ input: 'Summarize this task' })
		})
		act(() => result.current.setEditedText('Edited draft preserved by the user'))
		await act(async () => {
			await result.current.sendFollowUp('Make it shorter')
		})

		const refinementInput = buildRequestSpy.mock.calls[1]?.[0]
		expect(
			refinementInput?.followUps.some((turn) => turn.content === 'Edited draft preserved by the user')
		).toBe(true)
		expect(refinementInput?.followUps.some((turn) => turn.content === 'Make it shorter')).toBe(false)

		for (const instruction of ['Second refinement', 'Third refinement', 'Fourth refinement']) {
			await act(async () => {
				await result.current.sendFollowUp(instruction)
			})
		}

		const latestInput = buildRequestSpy.mock.calls.at(-1)?.[0]
		expect(latestInput?.followUps).toHaveLength(SCOPED_AI_MAX_FOLLOW_UPS)
		expect(latestInput?.followUps.some((turn) => turn.content === 'Fourth refinement')).toBe(false)
		expect(result.current.session.turns.length).toBeLessThanOrEqual(SCOPED_AI_MAX_FOLLOW_UPS)
	})
})

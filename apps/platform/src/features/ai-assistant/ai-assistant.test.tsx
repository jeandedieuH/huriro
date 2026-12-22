import { activateI18n } from '@huriro/i18n'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPreviewWorkspace } from '@/lib/sync-bootstrap'
import { expectNoViolations } from '@/lib/test-setup'
import { useUiStore } from '@/stores/ui-store'
import { AiAssistantDrawer } from './components/ai-assistant-drawer'

activateI18n('en')

describe('M12 AI Assistant Drawer (§7.3)', () => {
	beforeEach(() => {
		useUiStore.setState({ aiAssistantOpen: true })
	})

	it('streams grounded response with citations, R1 undo, and R2 approve/deny cards, zero axe violations', async () => {
		const boot = await createPreviewWorkspace()
		try {
			const chatSpy = vi.spyOn(boot.api, 'chatWithAssistant').mockResolvedValueOnce({
				thread: {
					id: '00000000-0000-7000-8000-000000000101',
					workspaceId: boot.workspaceId,
					title: 'Triage auth bugs',
					contextType: null,
					contextId: null,
					createdAt: '2026-12-01T10:00:00Z',
					updatedAt: '2026-12-01T10:00:00Z'
				},
				userMessage: {
					id: '00000000-0000-7000-8000-000000000102',
					threadId: '00000000-0000-7000-8000-000000000101',
					role: 'user',
					content: 'Summarize auth task and notify #eng',
					citations: [],
					toolCalls: [],
					model: null,
					createdAt: '2026-12-01T10:00:00Z'
				},
				assistantMessage: {
					id: '00000000-0000-7000-8000-000000000103',
					threadId: '00000000-0000-7000-8000-000000000101',
					role: 'assistant',
					content: 'Triaged ENG-142 and queued a post to #eng for approval.',
					citations: [
						{
							entityType: 'task',
							entityId: '00000000-0000-7000-8000-000000000201',
							label: 'ENG-142 — Fix SSO callback',
							deepLink: '/tasks?task=ENG-142'
						}
					],
					toolCalls: [
						{
							tool: 'tasks.triage',
							tier: 'R1',
							status: 'ok',
							summary: 'Accepted ENG-142 into backlog',
							undoId: '00000000-0000-7000-8000-000000000301'
						},
						{
							tool: 'chat.post_message',
							tier: 'R2',
							status: 'approval_required',
							summary: 'Approval required for chat.post_message',
							approvalId: '00000000-0000-7000-8000-000000000302'
						}
					],
					model: 'gpt-4o-mini',
					createdAt: '2026-12-01T10:00:01Z'
				}
			})

			const undoSpy = vi.spyOn(boot.api, 'undoAgentAction').mockResolvedValue({ undone: true })
			const decideSpy = vi
				.spyOn(boot.api, 'decideApproval')
				.mockResolvedValueOnce({ status: 'executed', executionResult: { markdown: 'Posted.' } })

			const { container } = render(<AiAssistantDrawer api={boot.api} />)
			expect(screen.getByRole('dialog', { name: 'Workspace Assistant' })).toBeInTheDocument()

			const input = screen.getByLabelText('Ask anything or request a workspace action…')
			fireEvent.change(input, { target: { value: 'Summarize auth task and notify #eng' } })
			fireEvent.click(screen.getByRole('button', { name: 'Send' }))

			await waitFor(() => expect(chatSpy).toHaveBeenCalledTimes(1))
			expect(await screen.findByText('ENG-142 — Fix SSO callback')).toBeInTheDocument()
			expect(screen.getByText('tasks.triage')).toBeInTheDocument()
			expect(screen.getByText('chat.post_message')).toBeInTheDocument()

			fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
			await waitFor(() => expect(undoSpy).toHaveBeenCalledWith('00000000-0000-7000-8000-000000000301'))
			expect(await screen.findByText('Undone')).toBeInTheDocument()

			fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
			await waitFor(() =>
				expect(decideSpy).toHaveBeenCalledWith('00000000-0000-7000-8000-000000000302', {
					decision: 'approve'
				})
			)
			expect(await screen.findByText('Executed')).toBeInTheDocument()
			expect(await screen.findByText('Posted.')).toBeInTheDocument()

			await expectNoViolations(container)
		} finally {
			boot.engine.dispose()
		}
	})

	it('shows the shared member-safe availability state and disables sending when unavailable', async () => {
		const boot = await createPreviewWorkspace()
		try {
			vi.spyOn(boot.api, 'getScopedAiAvailability').mockResolvedValueOnce({
				available: false,
				reason: 'ai_credits_exhausted',
				defaultModelTier: 'balanced'
			})
			vi.spyOn(boot.api, 'listAssistantThreads').mockResolvedValueOnce([])
			const { container } = render(<AiAssistantDrawer api={boot.api} />)
			expect(await screen.findByText('AI assistance is unavailable')).toBeInTheDocument()
			expect(screen.getByText(/credits are exhausted/i)).toBeInTheDocument()
			expect(screen.getByLabelText(/Ask anything or request a workspace action/)).toBeDisabled()
			expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
			await expectNoViolations(container)
		} finally {
			boot.engine.dispose()
		}
	})

	it('renders a failed approval distinctly with its error code instead of approved', async () => {
		const boot = await createPreviewWorkspace()
		try {
			vi.spyOn(boot.api, 'listAssistantThreads').mockResolvedValueOnce([])
			vi.spyOn(boot.api, 'chatWithAssistant').mockResolvedValueOnce({
				thread: {
					id: '00000000-0000-7000-8000-000000000101',
					workspaceId: boot.workspaceId,
					title: 'Approve write',
					contextType: null,
					contextId: null,
					createdAt: '2026-12-01T10:00:00Z',
					updatedAt: '2026-12-01T10:00:01Z'
				},
				userMessage: {
					id: '00000000-0000-7000-8000-000000000102',
					threadId: '00000000-0000-7000-8000-000000000101',
					role: 'user',
					content: 'Post the update',
					citations: [],
					toolCalls: [],
					model: null,
					createdAt: '2026-12-01T10:00:00Z'
				},
				assistantMessage: {
					id: '00000000-0000-7000-8000-000000000103',
					threadId: '00000000-0000-7000-8000-000000000101',
					role: 'assistant',
					content: 'Queued for approval.',
					citations: [],
					toolCalls: [
						{
							tool: 'chat.post_message',
							tier: 'R2',
							status: 'approval_required',
							summary: 'Approval required for chat.post_message',
							approvalId: '00000000-0000-7000-8000-000000000303'
						}
					],
					model: 'gpt-4o-mini',
					createdAt: '2026-12-01T10:00:01Z'
				}
			})
			vi.spyOn(boot.api, 'decideApproval').mockResolvedValueOnce({
				status: 'failed',
				executionResult: 'insufficient_role'
			})
			const { container } = render(<AiAssistantDrawer api={boot.api} />)
			fireEvent.change(screen.getByLabelText(/Ask anything or request a workspace action/), {
				target: { value: 'Post the update' }
			})
			fireEvent.click(screen.getByRole('button', { name: 'Send' }))
			expect(await screen.findByText('Approval required for chat.post_message')).toBeInTheDocument()
			fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
			expect(await screen.findByText('Failed: insufficient_role')).toBeInTheDocument()
			expect(screen.queryByText('Executed')).not.toBeInTheDocument()
			await expectNoViolations(container)
		} finally {
			boot.engine.dispose()
		}
	})

	it('renders assistant Markdown cleanly and keeps pure R0 ok tool traces collapsed by default', async () => {
		const boot = await createPreviewWorkspace()
		try {
			vi.spyOn(boot.api, 'listAssistantThreads').mockResolvedValueOnce([])
			vi.spyOn(boot.api, 'chatWithAssistant').mockResolvedValueOnce({
				thread: {
					id: '00000000-0000-7000-8000-000000000201',
					workspaceId: boot.workspaceId,
					title: 'Tasks due tomorrow',
					contextType: null,
					contextId: null,
					createdAt: '2026-12-22T10:00:00Z',
					updatedAt: '2026-12-22T10:00:01Z'
				},
				userMessage: {
					id: '00000000-0000-7000-8000-000000000202',
					threadId: '00000000-0000-7000-8000-000000000201',
					role: 'user',
					content: 'Do I have a task due tomorrow?',
					citations: [],
					toolCalls: [],
					model: null,
					createdAt: '2026-12-22T10:00:00Z'
				},
				assistantMessage: {
					id: '00000000-0000-7000-8000-000000000203',
					threadId: '00000000-0000-7000-8000-000000000201',
					role: 'assistant',
					content: '### Tasks due tomorrow\n\n- **ENG-7** Ship release',
					citations: [],
					toolCalls: [
						{
							tool: 'workspace.describe',
							tier: 'R0',
							status: 'ok',
							summary: 'Loaded workspace (2 projects, 3 members)'
						},
						{
							tool: 'tasks.search',
							tier: 'R0',
							status: 'ok',
							summary: 'Found 1 task'
						}
					],
					model: 'gpt-4o-mini',
					createdAt: '2026-12-22T10:00:01Z'
				}
			})

			const { container } = render(<AiAssistantDrawer api={boot.api} />)
			fireEvent.change(screen.getByLabelText(/Ask anything or request a workspace action/), {
				target: { value: 'Do I have a task due tomorrow?' }
			})
			fireEvent.click(screen.getByRole('button', { name: 'Send' }))

			expect(await screen.findByText('ENG-7')).toBeInTheDocument()
			expect(screen.getByText('ENG-7').tagName).toBe('STRONG')
			expect(screen.getByText('Tasks due tomorrow')).toHaveClass('font-semibold')
			expect(container.textContent).not.toContain('**ENG-7**')
			expect(container.textContent).not.toContain('### Tasks due tomorrow')

			// Pure R0 ok traces start collapsed.
			const toggle = screen.getByRole('button', { name: /Tool trace \(2\)/i })
			expect(screen.queryByText('Loaded workspace (2 projects, 3 members)')).not.toBeInTheDocument()

			fireEvent.click(toggle)
			expect(await screen.findByText('Loaded workspace (2 projects, 3 members)')).toBeInTheDocument()
			expect(screen.getByText('Found 1 task')).toBeInTheDocument()
			await expectNoViolations(container)
		} finally {
			boot.engine.dispose()
		}
	})

	it('clears pre-tool streaming preamble when an SSE reset event arrives', async () => {
		const boot = await createPreviewWorkspace()
		try {
			vi.spyOn(boot.api, 'listAssistantThreads').mockResolvedValueOnce([])
			let resolveChat!: () => void
			const pendingChat = new Promise<void>((resolve) => {
				resolveChat = resolve
			})
			vi.spyOn(boot.api, 'chatWithAssistant').mockImplementationOnce(async (_body, opts) => {
				opts?.onEvent?.('delta', { text: 'Let me check…' })
				await pendingChat
				opts?.onEvent?.('reset', {})
				opts?.onEvent?.('delta', { text: '**All clear** — nothing due.' })
				return {
					thread: {
						id: '00000000-0000-7000-8000-000000000301',
						workspaceId: boot.workspaceId,
						title: 'Check',
						contextType: null,
						contextId: null,
						createdAt: '2026-12-22T10:00:00Z',
						updatedAt: '2026-12-22T10:00:01Z'
					},
					userMessage: {
						id: '00000000-0000-7000-8000-000000000302',
						threadId: '00000000-0000-7000-8000-000000000301',
						role: 'user',
						content: 'Anything due?',
						citations: [],
						toolCalls: [],
						model: null,
						createdAt: '2026-12-22T10:00:00Z'
					},
					assistantMessage: {
						id: '00000000-0000-7000-8000-000000000303',
						threadId: '00000000-0000-7000-8000-000000000301',
						role: 'assistant',
						content: '**All clear** — nothing due.',
						citations: [],
						toolCalls: [],
						model: 'gpt-4o-mini',
						createdAt: '2026-12-22T10:00:01Z'
					}
				}
			})

			render(<AiAssistantDrawer api={boot.api} />)
			fireEvent.change(screen.getByLabelText(/Ask anything or request a workspace action/), {
				target: { value: 'Anything due?' }
			})
			fireEvent.click(screen.getByRole('button', { name: 'Send' }))

			expect(await screen.findByText('Let me check…')).toBeInTheDocument()
			resolveChat()
			expect(await screen.findByText('All clear')).toBeInTheDocument()
			expect(screen.queryByText('Let me check…')).not.toBeInTheDocument()
		} finally {
			boot.engine.dispose()
		}
	})
})

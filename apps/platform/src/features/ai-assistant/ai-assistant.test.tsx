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
})

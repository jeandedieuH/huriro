import { activateI18n } from '@huriro/i18n'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { createPreviewWorkspace } from '@/lib/sync-bootstrap'
import { expectNoViolations } from '@/lib/test-setup'
import { ApprovalDetailView, ApprovalsQueueView } from './approvals-view'

activateI18n('en')

const PREVIEW_APPROVAL_ID = '0190a0b1-0000-7000-8000-000000000880'

describe('dedicated approvals queue & detail (P2-3)', () => {
	it('renders the queue, links to the detail route, and decides a pending approval', async () => {
		const boot = await createPreviewWorkspace()
		try {
			const decideSpy = vi.spyOn(boot.api, 'decideApproval')
			const { container } = render(<ApprovalsQueueView api={boot.api} />)
			expect(await screen.findByRole('heading', { name: 'Agent approvals' })).toBeInTheDocument()
			expect(screen.getAllByText('tasks.bulk_update').length).toBeGreaterThan(0)
			const detailLink = screen.getByRole('link', { name: /Inspect/i })
			expect(detailLink.getAttribute('href')).toBe(`/approvals/${PREVIEW_APPROVAL_ID}`)

			fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
			await waitFor(() => expect(decideSpy).toHaveBeenCalled())
			expect(await screen.findByText('No approvals waiting.')).toBeInTheDocument()
			await expectNoViolations(container)
		} finally {
			boot.engine.dispose()
		}
	})

	it('renders approval detail with status, preview, and approve/deny actions', async () => {
		const boot = await createPreviewWorkspace()
		try {
			const decideSpy = vi.spyOn(boot.api, 'decideApproval')
			const { container } = render(<ApprovalDetailView api={boot.api} approvalId={PREVIEW_APPROVAL_ID} />)
			expect(await screen.findByRole('heading', { name: 'Approval details' })).toBeInTheDocument()
			expect((await screen.findAllByText('pending')).length).toBeGreaterThan(0)
			expect(container.textContent).toContain('tasks.bulk_update')
			expect(screen.getByRole('link', { name: /Back to approvals/i }).getAttribute('href')).toBe('/approvals')

			fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
			await waitFor(() =>
				expect(decideSpy).toHaveBeenCalledWith(PREVIEW_APPROVAL_ID, { decision: 'approve' })
			)
			expect((await screen.findAllByText('executed')).length).toBeGreaterThan(0)
			await expectNoViolations(container)
		} finally {
			boot.engine.dispose()
		}
	})

	it('shows a not-found message for an unknown approval id', async () => {
		const boot = await createPreviewWorkspace()
		try {
			render(<ApprovalDetailView api={boot.api} approvalId="0190a0b1-0000-7000-8000-000000000999" />)
			expect((await screen.findByText(/Approval not found/i)).textContent).toMatch(/Approval not found/i)
		} finally {
			boot.engine.dispose()
		}
	})
})

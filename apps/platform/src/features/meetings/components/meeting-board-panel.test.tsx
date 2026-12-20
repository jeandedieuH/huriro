import { activateI18n } from '@huriro/i18n'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { createPreviewWorkspace } from '@/lib/sync-bootstrap'
import { MeetingBoardPanel } from './meeting-board-panel'

activateI18n('en')

const MEETING_ID = '01950000-0000-7000-8000-000000002001'

describe('MeetingBoardPanel', () => {
	it('distinguishes denied board access, keeps creation disabled, and retries into an empty ready state', async () => {
		const boot = await createPreviewWorkspace()
		try {
			let denied = true
			const listMeetingBoards = vi.fn(async () => {
				if (denied) {
					const err = new Error('forbidden') as Error & { status?: number }
					err.status = 403
					throw err
				}
				return []
			})
			const createMeetingBoard = vi.fn()
			boot.api.listMeetingBoards = listMeetingBoards
			boot.api.createMeetingBoard = createMeetingBoard as never
			boot.api.attachMeetingBoard = vi.fn() as never
			boot.api.getDocDetail = vi.fn() as never

			render(
				<MeetingBoardPanel
					meetingId={MEETING_ID}
					api={boot.api}
					isPreview
					currentUserId={boot.currentUserId}
					userDisplayName={boot.userDisplayName}
				/>
			)

			expect(
				await screen.findByText(
					'Meeting boards are unavailable. Ask an administrator to check workspace access.'
				)
			).toBeInTheDocument()
			expect(screen.getByRole('alert')).toBeInTheDocument()
			expect(screen.getByRole('button', { name: 'New meeting board' })).toBeDisabled()

			denied = false
			fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
			expect(await screen.findByText('No board is attached to this meeting yet.')).toBeInTheDocument()
			expect(screen.getByRole('button', { name: 'New meeting board' })).toBeEnabled()
			expect(listMeetingBoards).toHaveBeenCalledTimes(2)
		} finally {
			boot.engine.dispose()
		}
	})

	it('enables creation after an initially empty successful list', async () => {
		const boot = await createPreviewWorkspace()
		try {
			boot.api.listMeetingBoards = vi.fn(async () => [])
			boot.api.createMeetingBoard = vi.fn() as never
			boot.api.attachMeetingBoard = vi.fn() as never
			boot.api.getDocDetail = vi.fn() as never

			render(
				<MeetingBoardPanel
					meetingId={MEETING_ID}
					api={boot.api}
					isPreview
					currentUserId={boot.currentUserId}
					userDisplayName={boot.userDisplayName}
				/>
			)

			expect(await screen.findByText('No board is attached to this meeting yet.')).toBeInTheDocument()
			expect(screen.getByRole('button', { name: 'New meeting board' })).toBeEnabled()
			expect(screen.getByLabelText('Whiteboard page ID')).toBeEnabled()
		} finally {
			boot.engine.dispose()
		}
	})
})

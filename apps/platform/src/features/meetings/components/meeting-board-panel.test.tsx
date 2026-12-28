import { activateI18n } from '@huriro/i18n'
import { SyncProvider } from '@huriro/sync-client'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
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

	it('refreshes board list silently on entity_link invalidation without clearing active board detail', async () => {
		const boot = await createPreviewWorkspace()
		try {
			const pageA = {
				pageId: '01950000-0000-7000-8000-000000003001',
				title: 'Board A',
				slug: 'board-a',
				icon: null,
				updatedAt: new Date().toISOString()
			}
			const pageB = {
				pageId: '01950000-0000-7000-8000-000000003002',
				title: 'Board B',
				slug: 'board-b',
				icon: null,
				updatedAt: new Date().toISOString()
			}
			let callCount = 0
			const listMeetingBoards = vi.fn(async () => {
				callCount += 1
				return callCount === 1 ? [pageA] : [pageA, pageB]
			})
			const getDocDetail = vi.fn(async () => ({
				page: {
					id: pageA.pageId,
					workspaceId: boot.workspaceId,
					parentId: null,
					path: pageA.pageId,
					depth: 0,
					slug: pageA.slug,
					title: pageA.title,
					icon: null,
					visibility: 'workspace' as const,
					pageKind: 'whiteboard' as const,
					isTemplate: false,
					isFavorite: false,
					position: 'a',
					createdBy: boot.currentUserId,
					archivedAt: null,
					createdAt: pageA.updatedAt,
					updatedAt: pageA.updatedAt,
					version: 1,
					byteSize: 0
				},
				stateBase64: '',
				stateVectorBase64: '',
				byteSize: 0,
				plainText: '',
				headings: [],
				comments: [],
				canWrite: true,
				canComment: true,
				canShare: true
			}))

			boot.api.listMeetingBoards = listMeetingBoards as never
			boot.api.getDocDetail = getDocDetail as never

			const listeners = new Set<(batch: { resync: boolean; changes: unknown[] }) => void>()
			const origSub = boot.engine.subscribeEntityChanges.bind(boot.engine)
			vi.spyOn(boot.engine, 'subscribeEntityChanges').mockImplementation((fn) => {
				listeners.add(fn as never)
				const unsub = origSub(fn)
				return () => {
					listeners.delete(fn as never)
					unsub()
				}
			})

			render(
				<SyncProvider engine={boot.engine}>
					<MeetingBoardPanel
						meetingId={MEETING_ID}
						api={boot.api}
						isPreview={false}
						currentUserId={boot.currentUserId}
						userDisplayName={boot.userDisplayName}
					/>
				</SyncProvider>
			)

			await waitFor(() => expect(listMeetingBoards).toHaveBeenCalledTimes(1))
			await waitFor(() => expect(getDocDetail).toHaveBeenCalledTimes(1))

			for (const fn of listeners) {
				fn({
					resync: false,
					changes: [
						{
							entity: 'entity_link',
							id: 'link-1',
							scope: [`links:meeting:${MEETING_ID}`]
						}
					]
				})
			}

			await waitFor(() => expect(listMeetingBoards).toHaveBeenCalledTimes(2), { timeout: 1500 })
			// Selected board remained attached, so detail must NOT have been wiped or re-fetched
			expect(getDocDetail).toHaveBeenCalledTimes(1)
		} finally {
			boot.engine.dispose()
		}
	})
})

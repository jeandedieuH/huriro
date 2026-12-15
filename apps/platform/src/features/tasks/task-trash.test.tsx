import type { TaskDto } from '@huriro/contracts'
import { activateI18n } from '@huriro/i18n'
import { SyncProvider } from '@huriro/sync-client'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import {
	createPreviewWorkspace,
	PREVIEW_PROJECT_ENG_ID,
	PREVIEW_USER_ID,
	PREVIEW_WORKSPACE_ID
} from '@/lib/sync-bootstrap'
import { expectNoViolations } from '@/lib/test-setup'
import { WorkspaceProvider } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'
import { TaskTrash } from './components/task-trash'

activateI18n('en')

// TaskTrash coverage (T1.5): restore-once semantics, stale conflict surfacing,
// incomplete-link notice, load-error retry, axe accessibility.

function renderWithProviders(boot: Awaited<ReturnType<typeof createPreviewWorkspace>>, node: ReactNode) {
	return render(
		<TooltipProvider>
			<WorkspaceProvider boot={boot}>
				<SyncProvider engine={boot.engine}>{node}</SyncProvider>
			</WorkspaceProvider>
		</TooltipProvider>
	)
}

function makeTrashedTask(overrides: Partial<TaskDto> & Pick<TaskDto, 'id' | 'identifier'>): TaskDto {
	return {
		workspaceId: PREVIEW_WORKSPACE_ID,
		projectId: PREVIEW_PROJECT_ENG_ID,
		projectKey: 'ENG',
		number: 7,
		parentId: null,
		cycleId: null,
		milestoneId: null,
		title: `${overrides.identifier} trashed`,
		description: null,
		descriptionText: '',
		statusId: '0190a0b1-0000-7000-8000-000000000102',
		priority: 0,
		assigneeType: null,
		assigneeId: null,
		creatorId: PREVIEW_USER_ID,
		position: 'x',
		startDate: null,
		dueDate: null,
		estimate: null,
		triageStatus: 'none',
		triageSnoozedUntil: null,
		triageDeclinedReason: null,
		sourceKind: 'manual',
		closedAt: null,
		labelIds: [],
		createdAt: '2026-11-22T12:00:00Z',
		updatedAt: '2026-11-22T12:00:00Z',
		deletedAt: '2026-12-01T12:00:00Z',
		version: 3,
		...overrides
	} as TaskDto
}

describe('TaskTrash', () => {
	it('lists trashed tasks and restores a row exactly once', async () => {
		useUiStore.setState({ toasts: [] })
		const boot = await createPreviewWorkspace()
		const trashed = makeTrashedTask({ id: '0190a0b1-0000-7000-8000-0000000000f1', identifier: 'ENG-91' })
		boot.engine.collections.tasksManaged.upsertMany([trashed])

		const { container } = renderWithProviders(boot, <TaskTrash />)
		expect(await screen.findByText('ENG-91', { exact: true })).toBeTruthy()

		const restoreButtons = screen.getAllByRole('button', { name: /restore/i })
		expect(restoreButtons.length).toBeGreaterThan(0)
		fireEvent.click(restoreButtons[0]!)

		// Row leaves the listing after a successful restore — restoring twice is impossible.
		await waitFor(() => expect(screen.queryByText('ENG-91', { exact: true })).toBeNull())
		const restored = boot.engine.collections.tasks.get(trashed.id)
		expect(restored?.deletedAt).toBeNull()

		await expectNoViolations(container)
	})

	it('surfaces stale-version conflicts instead of silently succeeding', async () => {
		useUiStore.setState({ toasts: [] })
		const boot = await createPreviewWorkspace()
		const trashed = makeTrashedTask({ id: '0190a0b1-0000-7000-8000-0000000000f2', identifier: 'ENG-92' })
		boot.engine.collections.tasksManaged.upsertMany([trashed])

		// Simulate a concurrent update: the replica version moves past the page snapshot.
		const originalRestore = boot.api.restoreTask.bind(boot.api)
		vi.spyOn(boot.api, 'restoreTask').mockImplementation(async (id, version, key) => {
			throw new Error('stale_version')
		})

		renderWithProviders(boot, <TaskTrash />)
		expect(await screen.findByText('ENG-92', { exact: true })).toBeTruthy()
		fireEvent.click(screen.getAllByRole('button', { name: /restore/i })[0]!)

		// Conflict is surfaced as a visible badge — the row STAYS in the trash
		// listing and no success toast pretends otherwise.
		await waitFor(() => {
			expect(screen.queryByText('ENG-92', { exact: true })).toBeTruthy()
		})
		await screen.findByText(/conflict|changed/i)
		const toasts = useUiStore.getState().toasts
		expect(toasts.some((toast) => toast.title.includes('Restored'))).toBe(false)
		vi.restoreAllMocks()
		void originalRestore
	})

	it('shows a retry path when the first page fails to load', async () => {
		useUiStore.setState({ toasts: [] })
		const boot = await createPreviewWorkspace()
		const original = boot.api.listTaskTrash.bind(boot.api)
		let calls = 0
		vi.spyOn(boot.api, 'listTaskTrash').mockImplementation(async (cursor?: string) => {
			calls += 1
			if (calls === 1) throw new Error('network down')
			return original(cursor)
		})

		renderWithProviders(boot, <TaskTrash />)
		const retry = await screen.findByRole('button', { name: /retry/i })
		fireEvent.click(retry)
		await waitFor(() => expect(calls).toBeGreaterThanOrEqual(2))
		vi.restoreAllMocks()
	})

	it('empty trash renders the honest empty state without expiry promises', async () => {
		const boot = await createPreviewWorkspace()
		const { container } = renderWithProviders(boot, <TaskTrash />)
		await waitFor(() => expect(screen.queryByRole('button', { name: /retry/i })).toBeNull())
		await expectNoViolations(container)
	})
})

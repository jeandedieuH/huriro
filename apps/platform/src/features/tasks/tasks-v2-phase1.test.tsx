import type { SavedViewDto, TaskDto } from '@huriro/contracts'
import { activateI18n } from '@huriro/i18n'
import { SyncProvider } from '@huriro/sync-client'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import {
	createPreviewWorkspace,
	PREVIEW_PROJECT_ENG_ID,
	PREVIEW_PROJECT_SEC_ID,
	PREVIEW_USER_ID,
	PREVIEW_WORKSPACE_ID
} from '@/lib/sync-bootstrap'
import { WorkspaceProvider } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'
import { TasksSidebarNav } from './components/tasks-sidebar-nav'
import { TasksWorkspace } from './components/tasks-workspace'

activateI18n('en')

// Phase-1 regression coverage for tasks-and-projects-v2 (T1.1–T1.4):
// workspace-scope boards group by category across DISTINCT project statuses,
// selection can never act on hidden rows, invalid views fail closed, saved
// layouts round-trip, the consolidated inbox equals the sum of its scoped
// parts, and failed triage actions stay visible.

function resetStore() {
	useUiStore.setState({
		destination: 'tasks',
		sidebarLevel: 'feature',
		sidebarCollapsed: false,
		activeProjectId: null,
		tasksPreset: 'all',
		tasksLayout: 'list',
		density: 'comfortable',
		shortcutsEnabled: true,
		selectedTaskId: null,
		focusedTaskId: null,
		selectedTaskIds: [],
		detailPanelOpen: false,
		filters: {
			query: '',
			statusId: 'all',
			priority: 'all',
			assigneeId: 'all',
			activeViewId: null
		},
		filterExpr: null,
		tasksDisplay: {
			groupBy: 'none',
			subGroupBy: 'none',
			sortBy: 'manual',
			sortDirection: 'asc',
			showSubTasks: true
		},
		commandPaletteOpen: false,
		shortcutsDialogOpen: false,
		createTaskOpen: false,
		createProjectOpen: false,
		conflictDialogOpen: false,
		importDialogOpen: false,
		toasts: []
	})
}

function renderWithProviders(boot: Awaited<ReturnType<typeof createPreviewWorkspace>>, node: ReactNode) {
	return render(
		<TooltipProvider>
			<WorkspaceProvider boot={boot}>
				<SyncProvider engine={boot.engine}>{node}</SyncProvider>
			</WorkspaceProvider>
		</TooltipProvider>
	)
}

function makeTask(overrides: Partial<TaskDto> & Pick<TaskDto, 'id' | 'identifier' | 'projectId'>): TaskDto {
	return {
		workspaceId: PREVIEW_WORKSPACE_ID,
		projectKey: 'ENG',
		number: 90,
		parentId: null,
		cycleId: null,
		milestoneId: null,
		title: `${overrides.identifier} injected row`,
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
		deletedAt: null,
		version: 1,
		...overrides
	} as TaskDto
}

describe('T1.1 workspace board category projection', () => {
	beforeEach(resetStore)

	it('workspace scope groups distinct project statuses into category columns', async () => {
		useUiStore.setState({ tasksLayout: 'board' })
		const boot = await createPreviewWorkspace()
		try {
			renderWithProviders(boot, <TasksWorkspace api={boot.api} currentUserId={boot.currentUserId} />)
			await waitFor(() => {
				expect(screen.getByText('ENG-1')).toBeInTheDocument()
			})
			// Two active projects → synthetic category columns. The ENG workflow's
			// exact status name "In Progress" must NOT be a column header; the
			// category label is sentence-case "In progress".
			expect(screen.queryByText('In Progress')).not.toBeInTheDocument()
			expect(screen.getByText('In progress')).toBeInTheDocument()
			// Tasks from BOTH projects render — the board is not the first
			// project's filtered view anymore.
			await waitFor(() => {
				expect(screen.getByText('SEC-1')).toBeInTheDocument()
			})
		} finally {
			boot.engine.dispose()
		}
	})

	it('project scope keeps the exact workflow column names', async () => {
		useUiStore.setState({ tasksLayout: 'board', activeProjectId: PREVIEW_PROJECT_ENG_ID })
		const boot = await createPreviewWorkspace()
		try {
			renderWithProviders(boot, <TasksWorkspace api={boot.api} currentUserId={boot.currentUserId} />)
			await waitFor(() => {
				expect(screen.getByText('In Progress')).toBeInTheDocument()
			})
			// Foreign project rows never leak into the scoped board.
			expect(screen.queryByText('SEC-1')).not.toBeInTheDocument()
		} finally {
			boot.engine.dispose()
		}
	})
})

describe('T1.1 hidden selection clearing', () => {
	beforeEach(resetStore)

	it('changing the layout clears the multi-selection', () => {
		useUiStore.getState().selectAllTasks(['a', 'b'])
		expect(useUiStore.getState().selectedTaskIds).toHaveLength(2)
		useUiStore.getState().setTasksLayout('board')
		expect(useUiStore.getState().selectedTaskIds).toEqual([])
	})

	it('changing filters clears the multi-selection', () => {
		useUiStore.getState().selectAllTasks(['a'])
		useUiStore.getState().setFilterPatch({ query: 'eng' })
		expect(useUiStore.getState().selectedTaskIds).toEqual([])
	})
})

describe('T1.3 invalid saved filter fails closed with a repair affordance', () => {
	beforeEach(resetStore)

	it('an invalid filter expression empties the list, shows the banner, and reset repairs', async () => {
		useUiStore.setState({ filterExpr: { op: 'definitely-not-a-real-op' } as never })
		const boot = await createPreviewWorkspace()
		try {
			renderWithProviders(boot, <TasksWorkspace api={boot.api} currentUserId={boot.currentUserId} />)
			await waitFor(() => {
				expect(screen.getByText(/saved filter expression is invalid/i)).toBeInTheDocument()
			})
			// Fail-closed: no rows render while the expression is invalid.
			expect(screen.queryByText('ENG-1')).not.toBeInTheDocument()

			fireEvent.click(screen.getByRole('button', { name: /reset filters/i }))
			await waitFor(() => {
				expect(screen.getByText('ENG-1')).toBeInTheDocument()
			})
			expect(useUiStore.getState().filterExpr).toBeNull()
		} finally {
			boot.engine.dispose()
		}
	})
})

function makeView(overrides: Partial<SavedViewDto> & Pick<SavedViewDto, 'id' | 'name'>): SavedViewDto {
	return {
		workspaceId: PREVIEW_WORKSPACE_ID,
		projectId: null,
		ownerUserId: PREVIEW_USER_ID,
		layout: 'list',
		filters: {},
		filterExpr: null,
		displayOptions: {},
		sort: {},
		isShared: false,
		position: 'a',
		createdAt: '2026-11-22T12:00:00Z',
		updatedAt: '2026-11-22T12:00:00Z',
		version: 1,
		...overrides
	} as SavedViewDto
}

describe('T1.3 saved view layout restoration', () => {
	beforeEach(resetStore)

	it('selecting a calendar-layout view restores the calendar layout', async () => {
		const boot = await createPreviewWorkspace()
		try {
			act(() => {
				boot.engine.collections.viewsManaged.upsertMany([
					makeView({
						id: '0190a0b1-0000-7000-8000-000000000a01',
						name: 'Calendar view',
						layout: 'calendar'
					}),
					makeView({
						id: '0190a0b1-0000-7000-8000-000000000a02',
						name: 'Timeline view',
						layout: 'timeline'
					})
				])
			})
			renderWithProviders(boot, <TasksSidebarNav />)
			const entry = await screen.findByRole('button', { name: /calendar view/i })
			fireEvent.click(entry)
			expect(useUiStore.getState().tasksLayout).toBe('calendar')

			const timelineEntry = await screen.findByRole('button', { name: /timeline view/i })
			fireEvent.click(timelineEntry)
			expect(useUiStore.getState().tasksLayout).toBe('timeline')
		} finally {
			boot.engine.dispose()
		}
	})

	it('selecting a view restores unassigned and named-assignee filters', async () => {
		const boot = await createPreviewWorkspace()
		try {
			act(() => {
				boot.engine.collections.viewsManaged.upsertMany([
					makeView({
						id: '0190a0b1-0000-7000-8000-000000000a03',
						name: 'Unassigned view',
						filters: { unassigned: true }
					}),
					makeView({
						id: '0190a0b1-0000-7000-8000-000000000a04',
						name: 'Named assignee view',
						filters: { assigneeIds: [PREVIEW_USER_ID] }
					})
				])
			})
			renderWithProviders(boot, <TasksSidebarNav />)
			fireEvent.click(await screen.findByRole('button', { name: /unassigned view/i }))
			expect(useUiStore.getState().filters.assigneeId).toBe('unassigned')

			fireEvent.click(await screen.findByRole('button', { name: /named assignee view/i }))
			expect(useUiStore.getState().filters.assigneeId).toBe(PREVIEW_USER_ID)
		} finally {
			boot.engine.dispose()
		}
	})
})

describe('T1.2 consolidated inbox equals the sum of its scoped parts', () => {
	beforeEach(resetStore)

	async function seedTriage(boot: Awaited<ReturnType<typeof createPreviewWorkspace>>) {
		const eng = boot.engine.collections.projects.get(PREVIEW_PROJECT_ENG_ID)
		const sec = boot.engine.collections.projects.get(PREVIEW_PROJECT_SEC_ID)
		if (!eng || !sec) throw new Error('seed projects missing')
		act(() => {
			boot.engine.collections.projectsManaged.upsertMany([
				{ ...eng, triageEnabled: true },
				{ ...sec, triageEnabled: true }
			])
			boot.engine.collections.tasksManaged.upsertMany([
				makeTask({
					id: '0190a0b1-0000-7000-8000-000000000b01',
					identifier: 'ENG-90',
					projectId: PREVIEW_PROJECT_ENG_ID,
					triageStatus: 'pending'
				}),
				makeTask({
					id: '0190a0b1-0000-7000-8000-000000000b02',
					identifier: 'ENG-91',
					projectId: PREVIEW_PROJECT_ENG_ID,
					triageStatus: 'pending'
				}),
				makeTask({
					id: '0190a0b1-0000-7000-8000-000000000b03',
					identifier: 'SEC-90',
					projectId: PREVIEW_PROJECT_SEC_ID,
					projectKey: 'SEC',
					triageStatus: 'pending'
				})
			])
		})
	}

	it('the global inbox shows pending rows from every triage-enabled project', async () => {
		useUiStore.setState({ tasksPreset: 'triage' })
		const boot = await createPreviewWorkspace()
		try {
			await seedTriage(boot)
			renderWithProviders(boot, <TasksWorkspace api={boot.api} currentUserId={boot.currentUserId} />)
			await waitFor(() => {
				expect(screen.getByText('ENG-90')).toBeInTheDocument()
			})
			expect(screen.getByText('ENG-91')).toBeInTheDocument()
			expect(screen.getByText('SEC-90')).toBeInTheDocument()
			// 2 (ENG) + 1 (SEC) = 3 in the consolidated queue header.
			expect(screen.getByText(/Pending review/).parentElement?.textContent).toContain('3')
		} finally {
			boot.engine.dispose()
		}
	})

	it('scoping to one project narrows the same selector to that project', async () => {
		useUiStore.setState({ tasksPreset: 'triage', activeProjectId: PREVIEW_PROJECT_ENG_ID })
		const boot = await createPreviewWorkspace()
		try {
			await seedTriage(boot)
			renderWithProviders(boot, <TasksWorkspace api={boot.api} currentUserId={boot.currentUserId} />)
			await waitFor(() => {
				expect(screen.getByText('ENG-90')).toBeInTheDocument()
			})
			expect(screen.getByText('ENG-91')).toBeInTheDocument()
			expect(screen.queryByText('SEC-90')).not.toBeInTheDocument()
		} finally {
			boot.engine.dispose()
		}
	})
})

describe('T1.4 failed triage actions stay visible', () => {
	beforeEach(resetStore)

	it('a rejected accept keeps the row in the queue and surfaces the failure', async () => {
		useUiStore.setState({ tasksPreset: 'triage' })
		const boot = await createPreviewWorkspace()
		try {
			const eng = boot.engine.collections.projects.get(PREVIEW_PROJECT_ENG_ID)
			if (!eng) throw new Error('seed project missing')
			act(() => {
				boot.engine.collections.projectsManaged.upsertMany([{ ...eng, triageEnabled: true }])
				boot.engine.collections.tasksManaged.upsertMany([
					makeTask({
						id: '0190a0b1-0000-7000-8000-000000000c01',
						identifier: 'ENG-95',
						projectId: PREVIEW_PROJECT_ENG_ID,
						triageStatus: 'pending'
					})
				])
			})
			// Force the server action to fail — the UI must not report success.
			vi.spyOn(boot.api, 'triageTask').mockRejectedValue(new Error('network down'))

			renderWithProviders(boot, <TasksWorkspace api={boot.api} currentUserId={boot.currentUserId} />)
			await waitFor(() => {
				expect(screen.getByText('ENG-95')).toBeInTheDocument()
			})

			fireEvent.click(screen.getByRole('button', { name: /accept ENG-95/i }))
			await waitFor(() => {
				expect(screen.getByText(/last triage action failed/i)).toBeInTheDocument()
			})
			// No silent success: the row is still pending in the queue.
			expect(screen.getByText('ENG-95')).toBeInTheDocument()
		} finally {
			boot.engine.dispose()
		}
	})
})

describe('keyboard scope: triage exposes no hidden rows to select-all', () => {
	beforeEach(resetStore)

	it('mod+A inside the triage preset selects nothing', async () => {
		useUiStore.setState({ tasksPreset: 'triage' })
		const boot = await createPreviewWorkspace()
		try {
			const eng = boot.engine.collections.projects.get(PREVIEW_PROJECT_ENG_ID)
			if (!eng) throw new Error('seed project missing')
			act(() => {
				boot.engine.collections.projectsManaged.upsertMany([{ ...eng, triageEnabled: true }])
				boot.engine.collections.tasksManaged.upsertMany([
					makeTask({
						id: '0190a0b1-0000-7000-8000-000000000d01',
						identifier: 'ENG-96',
						projectId: PREVIEW_PROJECT_ENG_ID,
						triageStatus: 'pending'
					})
				])
			})
			renderWithProviders(boot, <TasksWorkspace api={boot.api} currentUserId={boot.currentUserId} />)
			await waitFor(() => {
				expect(screen.getByText('ENG-96')).toBeInTheDocument()
			})
			fireEvent.keyDown(window, { key: 'a', ctrlKey: true })
			expect(useUiStore.getState().selectedTaskIds).toEqual([])
		} finally {
			boot.engine.dispose()
		}
	})
})

describe('triage failure honesty', () => {
	beforeEach(resetStore)

	it('a failed decline keeps the dialog open with the draft reason intact', async () => {
		useUiStore.setState({ tasksPreset: 'triage' })
		const boot = await createPreviewWorkspace()
		try {
			const eng = boot.engine.collections.projects.get(PREVIEW_PROJECT_ENG_ID)
			if (!eng) throw new Error('seed project missing')
			act(() => {
				boot.engine.collections.projectsManaged.upsertMany([{ ...eng, triageEnabled: true }])
				boot.engine.collections.tasksManaged.upsertMany([
					makeTask({
						id: '0190a0b1-0000-7000-8000-000000000d02',
						identifier: 'ENG-97',
						projectId: PREVIEW_PROJECT_ENG_ID,
						triageStatus: 'pending'
					})
				])
			})
			vi.spyOn(boot.api, 'triageTask').mockRejectedValue(new Error('network down'))

			renderWithProviders(boot, <TasksWorkspace api={boot.api} currentUserId={boot.currentUserId} />)
			await waitFor(() => {
				expect(screen.getByText('ENG-97')).toBeInTheDocument()
			})

			fireEvent.click(screen.getByRole('button', { name: /decline ENG-97/i }))
			const reasonInput = await screen.findByRole('textbox')
			fireEvent.change(reasonInput, { target: { value: 'not relevant anymore' } })
			fireEvent.click(screen.getByRole('button', { name: /decline request/i }))

			await waitFor(() => {
				expect(screen.getByText(/last triage action failed/i)).toBeInTheDocument()
			})
			// The dialog stays open and the typed reason is preserved for retry.
			expect(screen.getByRole('textbox')).toHaveValue('not relevant anymore')
		} finally {
			boot.engine.dispose()
		}
	})
})

describe('T1.6 in-app selection of a task missing from the replica', () => {
	beforeEach(resetStore)

	const MISSING_ID = '0190a0b1-0000-7000-8000-000000000e01'

	it('cold-resolves the row through the bridge and opens the detail panel', async () => {
		// Notifications/search/home select entity ids directly — a row outside
		// the tier-1 replica must still open, never fail silently.
		useUiStore.setState({ selectedTaskId: MISSING_ID, detailPanelOpen: true })
		const boot = await createPreviewWorkspace()
		try {
			const cold = makeTask({
				id: MISSING_ID,
				identifier: 'ENG-120',
				projectId: PREVIEW_PROJECT_ENG_ID,
				title: 'Closed into history months ago'
			})
			const resolveSpy = vi.spyOn(boot.api, 'resolveTask').mockResolvedValue(cold)

			renderWithProviders(boot, <TasksWorkspace api={boot.api} currentUserId={boot.currentUserId} />)

			// Loading state first, then the bridge resolution upserts the row and
			// the real detail panel takes over.
			expect(screen.getByText('Opening task…')).toBeInTheDocument()
			await waitFor(() => {
				expect(screen.getByText('Closed into history months ago')).toBeInTheDocument()
			})
			expect(resolveSpy).toHaveBeenCalledWith(MISSING_ID)
			expect(screen.queryByText('Task unavailable')).not.toBeInTheDocument()
		} finally {
			boot.engine.dispose()
		}
	})

	it('unresolvable rows surface an explicit unavailable state with retry and close', async () => {
		useUiStore.setState({ selectedTaskId: MISSING_ID, detailPanelOpen: true })
		const boot = await createPreviewWorkspace()
		try {
			const resolveSpy = vi.spyOn(boot.api, 'resolveTask').mockResolvedValue(null)

			renderWithProviders(boot, <TasksWorkspace api={boot.api} currentUserId={boot.currentUserId} />)
			await waitFor(() => {
				expect(screen.getByText('Task unavailable')).toBeInTheDocument()
			})

			// Retry re-asks the bridge.
			fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
			await waitFor(() => {
				expect(resolveSpy.mock.calls.length).toBeGreaterThanOrEqual(2)
			})

			// Close clears the selection and the panel disappears.
			fireEvent.click(screen.getByRole('button', { name: 'Close' }))
			await waitFor(() => {
				expect(useUiStore.getState().selectedTaskId).toBeNull()
			})
		} finally {
			boot.engine.dispose()
		}
	})
})

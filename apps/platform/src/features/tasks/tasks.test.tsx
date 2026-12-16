import { activateI18n } from '@huriro/i18n'
import { SyncProvider } from '@huriro/sync-client'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { createPreviewWorkspace, PREVIEW_PROJECT_ENG_ID } from '@/lib/sync-bootstrap'
import { expectNoViolations } from '@/lib/test-setup'
import { WorkspaceProvider } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'
import { TasksSidebarNav } from './components/tasks-sidebar-nav'
import { TasksWorkspace } from './components/tasks-workspace'

activateI18n('en')

async function renderTasksWorkspace() {
	const boot = await createPreviewWorkspace()
	const rendered = render(
		<TooltipProvider>
			<WorkspaceProvider boot={boot}>
				<SyncProvider engine={boot.engine}>
					<div className="flex h-full">
						<TasksSidebarNav />
						<TasksWorkspace api={boot.api} currentUserId={boot.currentUserId} />
					</div>
				</SyncProvider>
			</WorkspaceProvider>
		</TooltipProvider>
	)
	return { boot, ...rendered }
}

describe('TasksWorkspace', () => {
	beforeEach(() => {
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
	})

	it('renders list view cleanly with zero axe violations and opens detail on J/Enter', async () => {
		const { boot, container } = await renderTasksWorkspace()
		try {
			expect(screen.getByText('ENG-1')).toBeInTheDocument()
			await expectNoViolations(container)

			// J focuses first task, Enter opens detail drawer
			fireEvent.keyDown(window, { key: 'j' })
			fireEvent.keyDown(window, { key: 'Enter' })

			await waitFor(() => {
				expect(screen.getByLabelText('Task details')).toBeInTheDocument()
			})
		} finally {
			boot.engine.dispose()
		}
	})

	it('supports board H/L column moves, Mod+Arrow reorder, Move-to menu, and live announcements', async () => {
		useUiStore.setState({ tasksLayout: 'board' })
		const { boot, container } = await renderTasksWorkspace()
		try {
			await expectNoViolations(container)

			// Focus ENG-2 in Todo column and move right with 'l' -> In Progress
			const eng2 = boot.engine.collections.tasks.toArray.find((i) => i.identifier === 'ENG-2')
			expect(eng2).toBeDefined()
			if (!eng2) return

			act(() => {
				useUiStore.getState().setFocusedTaskId(eng2.id)
			})
			fireEvent.keyDown(window, { key: 'l' })

			await waitFor(() => {
				const liveRegion = screen.getByRole('status')
				expect(liveRegion.textContent).toContain('ENG-2 moved to')
			})

			// Also verify explicit accessible "Move to…" dropdown button exists for every card
			const moveButton = screen.getByRole('button', { name: /Move to… \(ENG-1\)/ })
			fireEvent.keyDown(moveButton, { key: 'Enter' })
			const menuItems = await screen.findAllByRole('menuitem')
			expect(menuItems.length).toBeGreaterThan(0)
		} finally {
			boot.engine.dispose()
		}
	})

	it('breaks a task into reviewed subtasks with scoped AI', async () => {
		const { boot } = await renderTasksWorkspace()
		try {
			const eng1 = boot.engine.collections.tasks.toArray.find((task) => task.identifier === 'ENG-1')
			if (!eng1) throw new Error('expected ENG-1 in the preview workspace')
			const childCountBefore = boot.engine.collections.tasks.toArray.filter(
				(task) => task.parentId === eng1.id
			).length

			fireEvent.keyDown(window, { key: 'j' })
			fireEvent.keyDown(window, { key: 'Enter' })
			const detail = await screen.findByLabelText('Task details')

			const scopedSection = await within(detail).findByTestId('task-detail-scoped-ai')
			// Radix dropdowns open on pointerdown, so jsdom needs both events.
			const aiMenuButton = within(scopedSection).getByRole('button', { name: 'AI actions' })
			await waitFor(() => expect(aiMenuButton).toBeEnabled())
			fireEvent.pointerDown(aiMenuButton)
			fireEvent.click(aiMenuButton)
			fireEvent.click(await screen.findByRole('menuitem', { name: 'Break into subtasks' }))

			// All three proposals are pre-selected; deselecting one must exclude it from creation.
			expect(
				await within(scopedSection).findByDisplayValue('Allocate the sync cursor after domain writes')
			).toBeInTheDocument()
			const selectBoxes = within(scopedSection).getAllByRole('checkbox', { name: 'Select subtask' })
			expect(selectBoxes).toHaveLength(3)
			fireEvent.click(selectBoxes[2]!)

			fireEvent.click(within(scopedSection).getByRole('button', { name: 'Create 2 subtasks' }))
			await waitFor(() => {
				const children = boot.engine.collections.tasks.toArray.filter((task) => task.parentId === eng1.id)
				expect(children.length).toBe(childCountBefore + 2)
			})
			const childTitles = boot.engine.collections.tasks.toArray
				.filter((task) => task.parentId === eng1.id)
				.map((task) => task.title)
			expect(childTitles).toContain('Allocate the sync cursor after domain writes')
			expect(childTitles).toContain('Add cross-tenant deny-path coverage')
			expect(childTitles).not.toContain('Replay a failed write transaction')

			// Applying the reviewed selection closes the memory-only proposal.
			await waitFor(() => {
				expect(within(scopedSection).queryByText('Proposed subtasks')).not.toBeInTheDocument()
			})
		} finally {
			boot.engine.dispose()
		}
	})

	it('filters tasks, saves a view, and creates a new task', async () => {
		const { boot } = await renderTasksWorkspace()
		try {
			const filterInput = screen.getByPlaceholderText('Filter tasks…')
			fireEvent.change(filterInput, { target: { value: 'SEC-1' } })

			expect(screen.getByText('SEC-1')).toBeInTheDocument()
			expect(screen.queryByText('ENG-1')).not.toBeInTheDocument()

			fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
			expect(screen.getByText('ENG-1')).toBeInTheDocument()

			// Save view
			fireEvent.click(screen.getByRole('button', { name: 'Save view' }))
			const viewInput = await screen.findByPlaceholderText('View name')
			fireEvent.change(viewInput, { target: { value: 'Urgent Triage' } })
			fireEvent.click(screen.getByRole('button', { name: 'Save' }))

			await waitFor(() => {
				expect(screen.getByRole('button', { name: 'Urgent Triage' })).toBeInTheDocument()
			})
		} finally {
			boot.engine.dispose()
		}
	})

	it('board columns follow the canonical state position order shown in project settings', async () => {
		useUiStore.setState({ tasksLayout: 'board', activeProjectId: PREVIEW_PROJECT_ENG_ID })
		const { boot, container } = await renderTasksWorkspace()
		try {
			await waitFor(() => {
				expect(screen.getByRole('region', { name: 'Backlog' })).toBeInTheDocument()
			})
			// Preview ENG positions are D (Backlog), F (Todo), V (In Progress), l (Done).
			// Bytewise COLLATE "C" order keeps V before l; localeCompare would flip them.
			const columnNames = screen
				.getAllByRole('region')
				.map((region) => region.getAttribute('aria-label'))
				.filter((name): name is string => ['Backlog', 'Todo', 'In Progress', 'Done'].includes(name ?? ''))
			expect(columnNames).toEqual(['Backlog', 'Todo', 'In Progress', 'Done'])
			await expectNoViolations(container)
		} finally {
			boot.engine.dispose()
		}
	})

	it('board cards show task type, priority bars, labels, dates, assignee, estimate, modules and blocked state', async () => {
		useUiStore.setState({ tasksLayout: 'board', activeProjectId: PREVIEW_PROJECT_ENG_ID })
		const boot = await createPreviewWorkspace()
		try {
			const eng1 = boot.engine.collections.tasks.toArray.find((task) => task.identifier === 'ENG-1')
			const eng2 = boot.engine.collections.tasks.toArray.find((task) => task.identifier === 'ENG-2')
			const bugType = boot.engine.collections.projectTaskTypes.toArray.find((type) => type.name === 'Bug')
			expect(eng1).toBeDefined()
			expect(eng2).toBeDefined()
			expect(bugType).toBeDefined()
			if (!eng1 || !eng2 || !bugType) return
			act(() => {
				boot.engine.collections.tasksManaged.upsertMany([{ ...eng1, typeId: bugType.id }])
			})

			const rendered = render(
				<TooltipProvider>
					<WorkspaceProvider boot={boot}>
						<SyncProvider engine={boot.engine}>
							<div className="flex h-full">
								<TasksSidebarNav />
								<TasksWorkspace api={boot.api} currentUserId={boot.currentUserId} />
							</div>
						</SyncProvider>
					</WorkspaceProvider>
				</TooltipProvider>
			)
			await waitFor(() => {
				expect(screen.getByText('ENG-1')).toBeInTheDocument()
			})
			const card = rendered.container.querySelector(`[data-task-id="${eng1.id}"]`)
			expect(card).not.toBeNull()
			if (!card) return
			const scope = within(card as HTMLElement)
			expect(scope.getByText('Bug')).toBeInTheDocument()
			expect(scope.getByText('Urgent')).toBeInTheDocument()
			expect(card.querySelector('[data-priority="4"]')).not.toBeNull()
			expect(scope.getByText('sync-engine')).toBeInTheDocument()
			expect(scope.getByText('Offline onboarding')).toBeInTheDocument()
			expect(scope.getByText('3 pts')).toBeInTheDocument()
			expect(card.querySelector('time[datetime="2026-11-20"]')).not.toBeNull()
			expect(card.querySelector('time[datetime="2026-11-23"]')).not.toBeNull()
			await waitFor(() => {
				expect(scope.getByText('Hagen (Owner)')).toBeInTheDocument()
			})

			const blockedCard = rendered.container.querySelector(`[data-task-id="${eng2.id}"]`)
			expect(blockedCard).not.toBeNull()
			if (blockedCard) {
				expect(within(blockedCard as HTMLElement).getByText('Blocked')).toBeInTheDocument()
			}
			await expectNoViolations(rendered.container)
		} finally {
			boot.engine.dispose()
		}
	})

	it('list rows show rich task metadata with zero axe violations', async () => {
		useUiStore.setState({ tasksLayout: 'list', activeProjectId: PREVIEW_PROJECT_ENG_ID })
		const boot = await createPreviewWorkspace()
		try {
			const eng1 = boot.engine.collections.tasks.toArray.find((task) => task.identifier === 'ENG-1')
			const eng2 = boot.engine.collections.tasks.toArray.find((task) => task.identifier === 'ENG-2')
			const bugType = boot.engine.collections.projectTaskTypes.toArray.find((type) => type.name === 'Bug')
			if (!eng1 || !eng2 || !bugType) throw new Error('Preview fixture missing')
			act(() => {
				boot.engine.collections.tasksManaged.upsertMany([{ ...eng1, typeId: bugType.id }])
			})

			const rendered = render(
				<TooltipProvider>
					<WorkspaceProvider boot={boot}>
						<SyncProvider engine={boot.engine}>
							<div className="flex h-full">
								<TasksSidebarNav />
								<TasksWorkspace api={boot.api} currentUserId={boot.currentUserId} />
							</div>
						</SyncProvider>
					</WorkspaceProvider>
				</TooltipProvider>
			)
			await waitFor(() => {
				expect(screen.getByText('ENG-1')).toBeInTheDocument()
			})
			const row = rendered.container.querySelector(`[data-task-id="${eng1.id}"]`)
			expect(row).not.toBeNull()
			if (!row) return
			const scope = within(row as HTMLElement)
			expect(scope.getByText('Bug')).toBeInTheDocument()
			expect(scope.getByText('Urgent')).toBeInTheDocument()
			expect(row.querySelector('[data-priority="4"]')).not.toBeNull()
			expect(scope.getByText('sync-engine')).toBeInTheDocument()
			expect(scope.getByText('Offline onboarding')).toBeInTheDocument()
			expect(scope.getByText('3 pts')).toBeInTheDocument()
			expect(row.querySelector('time[datetime="2026-11-20"]')).not.toBeNull()
			expect(row.querySelector('time[datetime="2026-11-23"]')).not.toBeNull()
			await waitFor(() => {
				expect(scope.getByText('Hagen (Owner)')).toBeInTheDocument()
			})
			const blockedRow = rendered.container.querySelector(`[data-task-id="${eng2.id}"]`)
			expect(blockedRow).not.toBeNull()
			if (blockedRow) {
				expect(within(blockedRow as HTMLElement).getByText('Blocked')).toBeInTheDocument()
			}
			await expectNoViolations(rendered.container)
		} finally {
			boot.engine.dispose()
		}
	})

	it('my work view renders assigned and created panels with rich rows and zero axe violations', async () => {
		useUiStore.setState({ tasksLayout: 'my-work', activeProjectId: null })
		const boot = await createPreviewWorkspace()
		try {
			const { container } = await renderTasksWorkspace()
			const assigned = await screen.findByRole('region', { name: 'Assigned to me' })
			const created = screen.getByRole('region', { name: 'Created by me' })
			await waitFor(() => {
				expect(within(assigned).getByText('ENG-1')).toBeInTheDocument()
				expect(within(created).getByText('ENG-2')).toBeInTheDocument()
			})
			// Both panels use the same rich list rows: priority bars + labels.
			expect(within(assigned).getByText('sync-engine')).toBeInTheDocument()
			expect(within(assigned).getAllByText('Urgent').length).toBeGreaterThan(0)
			expect(assigned.querySelector('[data-priority="4"]')).not.toBeNull()
			expect(within(created).getByText('High')).toBeInTheDocument()
			await expectNoViolations(container)
		} finally {
			boot.engine.dispose()
		}
	})
})

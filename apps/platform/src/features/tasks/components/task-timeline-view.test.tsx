import type { TaskDto } from '@huriro/contracts'
import { activateI18n } from '@huriro/i18n'
import { SyncProvider } from '@huriro/sync-client'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { type BootstrappedWorkspace, createPreviewWorkspace } from '@/lib/sync-bootstrap'
import { expectNoViolations } from '@/lib/test-setup'
import { useUiStore } from '@/stores/ui-store'
import { TaskTimelineView } from './task-timeline-view'

activateI18n('en')

let boot: BootstrappedWorkspace | null = null

afterEach(() => {
	boot?.engine.dispose()
	boot = null
	useUiStore.setState({ toasts: [] })
})

describe('TaskTimelineView', () => {
	it('renders dependency connectors and resizes the start edge with bracket shortcuts', async () => {
		boot = await createPreviewWorkspace()
		const engine = boot.engine
		const tasks = engine.collections.tasks.toArray
		const firstTask = tasks.find((task) => task.identifier === 'ENG-1')
		expect(firstTask?.startDate).toBe('2026-11-20')

		const { container } = render(
			<SyncProvider engine={engine}>
				<TaskTimelineView
					tasks={tasks}
					projects={engine.collections.projects.toArray}
					initiatives={engine.collections.initiatives.toArray}
					milestones={engine.collections.projectMilestones.toArray}
					relations={engine.collections.taskRelations.toArray}
					statusesById={
						new Map(engine.collections.projectStatuses.toArray.map((status) => [status.id, status]))
					}
					canManageInitiatives
					canWriteProjects
					initialAnchorDate="2026-11-22"
					onPatchTask={(id, patch) => engine.updateTask(id, patch)}
				/>
			</SyncProvider>
		)

		expect(screen.getByText('Offline-first launch')).toBeInTheDocument()
		expect(container.querySelector('svg path[marker-end]')).not.toBeNull()

		fireEvent.keyDown(screen.getByTitle('2026-11-20 — 2026-11-23'), {
			key: '[',
			code: 'BracketLeft'
		})
		if (!firstTask) throw new Error('missing ENG-1 preview task')
		await waitFor(() => expect(engine.collections.tasks.get(firstTask.id)?.startDate).toBe('2026-11-19'))
		await expectNoViolations(container)
	})

	it('renders inverted date ranges without crashing and offers one-click fix', async () => {
		boot = await createPreviewWorkspace()
		const engine = boot.engine
		const base = engine.collections.tasks.toArray[0]
		if (!base) throw new Error('missing preview task')
		const inverted: TaskDto = { ...base, startDate: '2026-11-26', dueDate: '2026-11-22' }
		const onPatchTask = vi.fn(async () => {})

		const { container } = render(
			<SyncProvider engine={engine}>
				<TaskTimelineView
					tasks={[inverted]}
					projects={engine.collections.projects.toArray}
					initiatives={[]}
					milestones={[]}
					relations={[]}
					statusesById={new Map(engine.collections.projectStatuses.toArray.map((s) => [s.id, s]))}
					canManageInitiatives={false}
					canWriteProjects={false}
					initialAnchorDate="2026-11-24"
					onPatchTask={onPatchTask}
				/>
			</SyncProvider>
		)

		expect(screen.getByText('Invalid range')).toBeInTheDocument()
		fireEvent.click(
			screen.getByRole('button', { name: `Swap inverted start and due dates for ${inverted.identifier}` })
		)
		await waitFor(() =>
			expect(onPatchTask).toHaveBeenCalledWith(inverted.id, {
				startDate: '2026-11-22',
				dueDate: '2026-11-26'
			})
		)
		await expectNoViolations(container)
	})

	it('uses the full track width for pointer dragging instead of the bar width', async () => {
		boot = await createPreviewWorkspace()
		const engine = boot.engine
		const base = engine.collections.tasks.toArray[0]
		if (!base) throw new Error('missing preview task')
		const singleDay: TaskDto = { ...base, startDate: '2026-11-22', dueDate: '2026-11-22' }
		const onPatchTask = vi.fn(async () => {})

		render(
			<SyncProvider engine={engine}>
				<TaskTimelineView
					tasks={[singleDay]}
					projects={engine.collections.projects.toArray}
					initiatives={[]}
					milestones={[]}
					relations={[]}
					statusesById={new Map(engine.collections.projectStatuses.toArray.map((s) => [s.id, s]))}
					canManageInitiatives={false}
					canWriteProjects={false}
					initialAnchorDate="2026-11-22"
					onPatchTask={onPatchTask}
				/>
			</SyncProvider>
		)

		const barBtn = screen.getByTitle('2026-11-22 — 2026-11-22')
		// Track lane is 840px wide for 42 days (20px per day). Bar is only ~44px wide.
		const trackEl = barBtn.closest('.relative.z-20')?.parentElement as HTMLElement
		expect(trackEl).not.toBeNull()
		vi.spyOn(trackEl, 'getBoundingClientRect').mockReturnValue({
			x: 0,
			y: 0,
			left: 0,
			top: 0,
			right: 840,
			bottom: 200,
			width: 840,
			height: 200,
			toJSON: () => ({})
		})

		fireEvent.pointerDown(barBtn, { clientX: 400, button: 0, pointerId: 1, pointerType: 'mouse' })
		fireEvent.pointerMove(barBtn, { clientX: 460, pointerId: 1 })
		expect(screen.getByRole('status')).toHaveTextContent('+3d')
		fireEvent.pointerUp(barBtn, { clientX: 460, pointerId: 1 })

		await waitFor(() =>
			expect(onPatchTask).toHaveBeenCalledWith(singleDay.id, {
				startDate: '2026-11-25',
				dueDate: '2026-11-25'
			})
		)
	})

	it('shows out-of-range recovery with Fit all tasks and directional initiative jump', async () => {
		boot = await createPreviewWorkspace()
		const engine = boot.engine
		const farInitiative = {
			...engine.collections.initiatives.toArray[0]!,
			targetDate: '2027-06-15'
		}
		const datedTask = engine.collections.tasks.toArray.find((t) => t.identifier === 'ENG-1')!

		render(
			<SyncProvider engine={engine}>
				<TaskTimelineView
					tasks={[datedTask]}
					projects={engine.collections.projects.toArray}
					initiatives={[farInitiative]}
					milestones={[]}
					relations={[]}
					statusesById={new Map(engine.collections.projectStatuses.toArray.map((s) => [s.id, s]))}
					canManageInitiatives={false}
					canWriteProjects={false}
					initialAnchorDate="2026-01-15"
					onPatchTask={async () => {}}
				/>
			</SyncProvider>
		)

		expect(screen.getByText('No tasks in this date range')).toBeInTheDocument()
		expect(screen.getByRole('button', { name: /Jun 15 →/ })).toBeInTheDocument()

		fireEvent.click(screen.getByRole('button', { name: 'Fit all tasks' }))
		await waitFor(() => expect(screen.getByTitle('2026-11-20 — 2026-11-23')).toBeInTheDocument())
	})

	it('opens the unscheduled drawer and schedules an undated task', async () => {
		boot = await createPreviewWorkspace()
		const engine = boot.engine
		const base = engine.collections.tasks.toArray[0]
		if (!base) throw new Error('missing preview task')
		const undated: TaskDto = {
			...base,
			id: '0190a0b1-0000-7000-8000-000000000999',
			identifier: 'ENG-99',
			startDate: null,
			dueDate: null
		}
		const onPatchTask = vi.fn(async () => {})

		render(
			<SyncProvider engine={engine}>
				<TaskTimelineView
					tasks={[undated]}
					projects={engine.collections.projects.toArray}
					initiatives={[]}
					milestones={[]}
					relations={[]}
					statusesById={new Map(engine.collections.projectStatuses.toArray.map((s) => [s.id, s]))}
					canManageInitiatives={false}
					canWriteProjects={false}
					initialAnchorDate="2026-11-22"
					onPatchTask={onPatchTask}
				/>
			</SyncProvider>
		)

		fireEvent.click(screen.getAllByRole('button', { name: 'Unscheduled (1)' })[0]!)
		expect(screen.getByText('ENG-99')).toBeInTheDocument()
		fireEvent.click(screen.getByRole('button', { name: 'Schedule' }))
		await waitFor(() => expect(onPatchTask).toHaveBeenCalledOnce())
	})

	it('surfaces a danger toast when onPatchTask fails', async () => {
		boot = await createPreviewWorkspace()
		const engine = boot.engine
		const firstTask = engine.collections.tasks.toArray.find((t) => t.identifier === 'ENG-1')!
		const onPatchTask = vi.fn(async () => {
			throw new Error('Server unreachable')
		})

		render(
			<SyncProvider engine={engine}>
				<TaskTimelineView
					tasks={[firstTask]}
					projects={engine.collections.projects.toArray}
					initiatives={[]}
					milestones={[]}
					relations={[]}
					statusesById={new Map(engine.collections.projectStatuses.toArray.map((s) => [s.id, s]))}
					canManageInitiatives={false}
					canWriteProjects={false}
					initialAnchorDate="2026-11-22"
					onPatchTask={onPatchTask}
				/>
			</SyncProvider>
		)

		fireEvent.keyDown(screen.getByTitle('2026-11-20 — 2026-11-23'), { key: 'ArrowRight' })
		await waitFor(() => {
			const toasts = useUiStore.getState().toasts
			expect(
				toasts.some((toast) => toast.tone === 'danger' && toast.title === 'Could not update task dates')
			).toBe(true)
		})
	})

	it('renders parent-subtask connecting links independent of the Dependencies toggle', async () => {
		boot = await createPreviewWorkspace()
		const engine = boot.engine
		const base = engine.collections.tasks.toArray[0]
		if (!base) throw new Error('missing preview task')
		const parent: TaskDto = {
			...base,
			id: '0190a0b1-0000-7000-8000-000000000101',
			identifier: 'SOFT-1',
			title: 'Content correction',
			parentId: null,
			startDate: '2026-11-17',
			dueDate: '2026-12-06',
			position: 'a'
		}
		const offsetSubtask: TaskDto = {
			...base,
			id: '0190a0b1-0000-7000-8000-000000000102',
			identifier: 'SOFT-2',
			title: 'Adding graphics',
			parentId: parent.id,
			startDate: '2026-11-25',
			dueDate: '2026-11-30',
			position: 'b'
		}
		const alignedSubtask: TaskDto = {
			...base,
			id: '0190a0b1-0000-7000-8000-000000000103',
			identifier: 'SOFT-3',
			title: 'Outline pass',
			parentId: parent.id,
			startDate: '2026-11-17',
			dueDate: '2026-11-20',
			position: 'c'
		}

		const { container } = render(
			<SyncProvider engine={engine}>
				<TaskTimelineView
					tasks={[alignedSubtask, offsetSubtask, parent]}
					projects={engine.collections.projects.toArray}
					initiatives={[]}
					milestones={[]}
					relations={[]}
					statusesById={new Map(engine.collections.projectStatuses.toArray.map((s) => [s.id, s]))}
					canManageInitiatives={false}
					canWriteProjects={false}
					initialAnchorDate="2026-11-25"
					onPatchTask={async () => {}}
				/>
			</SyncProvider>
		)

		const hierarchyPaths = container.querySelectorAll('svg path[data-connector-kind="hierarchy"]')
		expect(hierarchyPaths).toHaveLength(2)

		const offsetPath = container.querySelector(
			`svg path[data-connector-kind="hierarchy"][data-parent-id="${parent.id}"][data-child-id="${offsetSubtask.id}"]`
		)
		const alignedPath = container.querySelector(
			`svg path[data-connector-kind="hierarchy"][data-parent-id="${parent.id}"][data-child-id="${alignedSubtask.id}"]`
		)
		expect(offsetPath).not.toBeNull()
		expect(alignedPath).not.toBeNull()

		// Offset subtask path starts from the parent bar bottom edge (centerY 22 + half-height 16 = 38)
		// and turns smoothly into the subtask bar with a quadratic bezier elbow.
		const offsetD = offsetPath?.getAttribute('d') ?? ''
		expect(offsetD).toMatch(/^M [\d.]+ 38 V [\d.]+ Q [\d.]+ [\d.]+ [\d.]+ [\d.]+ H [\d.]+$/)

		// Turning off Dependencies should not hide structural parent-subtask hierarchy links.
		fireEvent.click(screen.getByRole('button', { name: 'Dependencies' }))
		expect(container.querySelectorAll('svg path[data-connector-kind="hierarchy"]')).toHaveLength(2)

		await expectNoViolations(container)
	})
})

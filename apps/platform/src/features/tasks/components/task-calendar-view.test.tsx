import type { ProjectStatusDto, TaskDto } from '@huriro/contracts'
import { activateI18n } from '@huriro/i18n'
import { SyncProvider, useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { type BootstrappedWorkspace, createPreviewWorkspace } from '@/lib/sync-bootstrap'
import { expectNoViolations } from '@/lib/test-setup'
import { useUiStore } from '@/stores/ui-store'
import { TaskCalendarView } from './task-calendar-view'

activateI18n('en')

let boot: BootstrappedWorkspace | null = null

afterEach(() => {
	boot?.engine.dispose()
	boot = null
	useUiStore.setState({ toasts: [], selectedTaskId: null, detailPanelOpen: false })
})

function cloneTask(base: TaskDto, overrides: Partial<TaskDto>): TaskDto {
	return { ...base, ...overrides }
}

function ReactiveSingleTaskCalendar({
	taskId,
	statusesById,
	initialDate
}: {
	readonly taskId: string
	readonly statusesById: ReadonlyMap<string, ProjectStatusDto>
	readonly initialDate: string
}) {
	const liveEngine = useSyncEngine()
	const liveTasks = useCollectionItems(liveEngine.collections.tasks).filter((task) => task.id === taskId)
	return (
		<TaskCalendarView
			tasks={liveTasks}
			milestones={[]}
			statusesById={statusesById}
			initialDate={initialDate}
			onPatchTask={(id, patch) => liveEngine.updateTask(id, patch)}
		/>
	)
}

describe('TaskCalendarView', () => {
	it('renders weekday headers, localized month heading, milestones, and start-only tasks', async () => {
		boot = await createPreviewWorkspace()
		const engine = boot.engine
		const base = engine.collections.tasks.toArray[0]!
		const startOnly = cloneTask(base, {
			id: '0190a0b1-0000-7000-8000-000000000910',
			identifier: 'ENG-50',
			title: 'Start-only item',
			startDate: '2026-11-18',
			dueDate: null
		})
		const statusesById = new Map(engine.collections.projectStatuses.toArray.map((s) => [s.id, s]))

		const { container } = render(
			<SyncProvider engine={engine}>
				<TaskCalendarView
					tasks={[startOnly]}
					milestones={engine.collections.projectMilestones.toArray}
					statusesById={statusesById}
					projects={engine.collections.projects.toArray}
					canWriteProjects
					initialDate="2026-11-18"
					onPatchTask={async () => {}}
				/>
			</SyncProvider>
		)

		expect(screen.getByRole('heading', { name: /November 2026/i })).toBeInTheDocument()
		expect(screen.getAllByRole('columnheader')).toHaveLength(7)
		expect(screen.getByText('Sync preview complete')).toBeInTheDocument()
		expect(screen.getByText('Start-only item')).toBeInTheDocument()
		expect(screen.getByRole('button', { name: 'Unscheduled (0)' })).toBeInTheDocument()
		await expectNoViolations(container)
	})

	it('expands busy days (>4 tasks) in an accessible popover and switches to Week view', async () => {
		boot = await createPreviewWorkspace()
		const engine = boot.engine
		const base = engine.collections.tasks.toArray[0]!
		const busyDayTasks = Array.from({ length: 6 }, (_, i) =>
			cloneTask(base, {
				id: `0190a0b1-0000-7000-8000-00000000092${i}`,
				identifier: `ENG-${60 + i}`,
				title: `Busy task ${i + 1}`,
				startDate: '2026-11-24',
				dueDate: '2026-11-24'
			})
		)
		const statusesById = new Map(engine.collections.projectStatuses.toArray.map((s) => [s.id, s]))

		const { container } = render(
			<SyncProvider engine={engine}>
				<TaskCalendarView
					tasks={busyDayTasks}
					milestones={[]}
					statusesById={statusesById}
					initialDate="2026-11-24"
					onPatchTask={async () => {}}
				/>
			</SyncProvider>
		)

		expect(screen.getByText('Busy task 1')).toBeInTheDocument()
		expect(screen.queryByText('Busy task 5')).not.toBeInTheDocument()
		fireEvent.click(screen.getByRole('button', { name: '+2 more' }))
		expect(await screen.findByText('Busy task 5')).toBeInTheDocument()
		fireEvent.click(screen.getByText('Busy task 5'))
		expect(useUiStore.getState().selectedTaskId).toBe(busyDayTasks[4]!.id)

		fireEvent.click(screen.getByRole('button', { name: 'Week' }))
		expect(await screen.findByText('Busy task 6')).toBeInTheDocument()
		await expectNoViolations(container)
	})

	it('moves multi-day tasks with arrow keys without inverting dates and preserves focus', async () => {
		boot = await createPreviewWorkspace()
		const engine = boot.engine
		const base = engine.collections.tasks.toArray[0]
		if (!base) throw new Error('missing preview task')
		const multiDay = cloneTask(base, {
			id: '0190a0b1-0000-7000-8000-000000000930',
			identifier: 'ENG-70',
			title: 'Span task',
			startDate: '2026-11-20',
			dueDate: '2026-11-22'
		})
		engine.collections.tasksManaged.upsertMany([multiDay])
		const statusesById = new Map(engine.collections.projectStatuses.toArray.map((s) => [s.id, s]))

		render(
			<SyncProvider engine={engine}>
				<ReactiveSingleTaskCalendar
					taskId={multiDay.id}
					statusesById={statusesById}
					initialDate="2026-11-22"
				/>
			</SyncProvider>
		)

		const chip = screen.getByTitle('ENG-70 Span task — 2026-11-22')
		chip.focus()
		fireEvent.keyDown(chip, { key: 'ArrowLeft' })

		await waitFor(() => {
			const updated = engine.collections.tasks.get(multiDay.id)
			expect(updated?.startDate).toBe('2026-11-19')
			expect(updated?.dueDate).toBe('2026-11-21')
			expect(document.activeElement).toHaveAttribute('data-task-id', multiDay.id)
		})
	})

	it('schedules an unscheduled task via quick action and supports drag-and-drop', async () => {
		boot = await createPreviewWorkspace()
		const engine = boot.engine
		const base = engine.collections.tasks.toArray[0]!
		const scheduled = cloneTask(base, {
			id: '0190a0b1-0000-7000-8000-000000000940',
			identifier: 'ENG-80',
			title: 'Draggable task',
			startDate: '2026-11-20',
			dueDate: '2026-11-20'
		})
		const unscheduled = cloneTask(base, {
			id: '0190a0b1-0000-7000-8000-000000000941',
			identifier: 'ENG-81',
			title: 'Backlog task',
			startDate: null,
			dueDate: null
		})
		const onPatchTask = vi.fn(async () => {})

		const { container } = render(
			<SyncProvider engine={engine}>
				<TaskCalendarView
					tasks={[scheduled, unscheduled]}
					milestones={[]}
					initialDate="2026-11-20"
					onPatchTask={onPatchTask}
				/>
			</SyncProvider>
		)

		// Drag scheduled task to 2026-11-25
		const chip = screen.getByTitle('ENG-80 Draggable task — 2026-11-20')
		const targetCell = container.querySelector('[data-date="2026-11-25"]') as HTMLElement
		const dataStore = new Map<string, string>()
		const dt = {
			types: ['application/x-huriro-calendar-task-id'],
			setData: (type: string, value: string) => {
				dataStore.set(type, value)
			},
			getData: (type: string) => dataStore.get(type) ?? '',
			effectAllowed: 'move',
			dropEffect: 'move'
		}
		fireEvent.dragStart(chip, { dataTransfer: dt })
		fireEvent.dragOver(targetCell, { dataTransfer: dt })
		fireEvent.drop(targetCell, { dataTransfer: dt })

		await waitFor(() =>
			expect(onPatchTask).toHaveBeenCalledWith(scheduled.id, {
				startDate: '2026-11-25',
				dueDate: '2026-11-25'
			})
		)

		// Open Unscheduled panel and schedule via button
		fireEvent.click(screen.getByRole('button', { name: 'Unscheduled (1)' }))
		expect(screen.getByText('Backlog task')).toBeInTheDocument()
		fireEvent.click(screen.getByRole('button', { name: 'Schedule' }))
		await waitFor(() => expect(onPatchTask).toHaveBeenCalledTimes(2))
	})
})

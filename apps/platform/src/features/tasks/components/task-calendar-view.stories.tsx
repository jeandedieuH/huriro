import type { TaskDto } from '@huriro/contracts'
import { activateI18n } from '@huriro/i18n'
import { SyncProvider, useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useEffect, useMemo, useState } from 'react'
import { userEvent, within } from 'storybook/test'
import { TooltipProvider } from '@/components/ui/tooltip'
import { type BootstrappedWorkspace, createPreviewWorkspace } from '@/lib/sync-bootstrap'
import { WorkspaceProvider } from '@/lib/workspace'
import { TaskCalendarView } from './task-calendar-view'

activateI18n('en')

function CalendarCanvas({ busyAndUnscheduled = false }: { readonly busyAndUnscheduled?: boolean }) {
	const engine = useSyncEngine()
	const baseTasks = useCollectionItems(engine.collections.tasks)
	const projects = useCollectionItems(engine.collections.projects)
	const milestones = useCollectionItems(engine.collections.projectMilestones)
	const statuses = useCollectionItems(engine.collections.projectStatuses)
	const statusesById = useMemo(() => new Map(statuses.map((s) => [s.id, s])), [statuses])

	const tasks = useMemo<readonly TaskDto[]>(() => {
		if (!busyAndUnscheduled || baseTasks.length === 0) return baseTasks
		const seed = baseTasks[0]!
		const extras: TaskDto[] = Array.from({ length: 6 }, (_, i) => ({
			...seed,
			id: `0190a0b1-0000-7000-8000-00000000095${i}`,
			identifier: `ENG-${90 + i}`,
			title: `Launch check #${i + 1}`,
			startDate: '2026-11-24',
			dueDate: '2026-11-24'
		}))
		const unscheduled: TaskDto = {
			...seed,
			id: '0190a0b1-0000-7000-8000-000000000960',
			identifier: 'ENG-99',
			title: 'Undated polish task',
			startDate: null,
			dueDate: null
		}
		return [...baseTasks, ...extras, unscheduled]
	}, [baseTasks, busyAndUnscheduled])

	return (
		<TaskCalendarView
			tasks={tasks}
			milestones={milestones}
			statusesById={statusesById}
			projects={projects}
			canWriteProjects
			initialDate="2026-11-24"
			onPatchTask={(id, patch) => engine.updateTask(id, patch)}
		/>
	)
}

function PreviewHarness({ busyAndUnscheduled = false }: { readonly busyAndUnscheduled?: boolean }) {
	const [boot, setBoot] = useState<BootstrappedWorkspace | null>(null)
	useEffect(() => {
		let active: BootstrappedWorkspace | null = null
		let cancelled = false
		void createPreviewWorkspace().then((created) => {
			if (cancelled) {
				created.engine.dispose()
				return
			}
			active = created
			setBoot(created)
		})
		return () => {
			cancelled = true
			active?.engine.dispose()
		}
	}, [])
	if (!boot) return null
	return (
		<div className="h-[640px] w-[1040px] border border-border bg-background text-foreground">
			<TooltipProvider>
				<WorkspaceProvider boot={boot}>
					<SyncProvider engine={boot.engine}>
						<CalendarCanvas busyAndUnscheduled={busyAndUnscheduled} />
					</SyncProvider>
				</WorkspaceProvider>
			</TooltipProvider>
		</div>
	)
}

const meta: Meta = {
	title: 'Tasks/Calendar',
	render: () => <PreviewHarness />,
	parameters: { layout: 'centered' }
}
export default meta

type Story = StoryObj

export const MonthView: Story = {
	play: async () => {
		const body = within(document.body)
		await body.findByRole('heading', { name: /November 2026/i })
		await userEvent.click(await body.findByRole('button', { name: 'Week' }))
		await body.findByRole('heading', { name: /2026/i })
	}
}

export const BusyDayAndUnscheduled: Story = {
	render: () => <PreviewHarness busyAndUnscheduled />,
	play: async () => {
		const body = within(document.body)
		await userEvent.click(await body.findByRole('button', { name: /\+2 more/i }))
		await body.findByText('Launch check #5')
		await userEvent.keyboard('{Escape}')
		await userEvent.click(await body.findByRole('button', { name: /Unscheduled \(1\)/i }))
		await body.findByText('Undated polish task')
	}
}

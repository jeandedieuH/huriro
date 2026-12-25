import type { TaskDto } from '@huriro/contracts'
import { activateI18n } from '@huriro/i18n'
import { SyncProvider, useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useEffect, useMemo, useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { TooltipProvider } from '@/components/ui/tooltip'
import { type BootstrappedWorkspace, createPreviewWorkspace } from '@/lib/sync-bootstrap'
import { WorkspaceProvider } from '@/lib/workspace'
import { TaskTimelineView } from './task-timeline-view'

activateI18n('en')

function TimelineCanvas({
	includeInvalidAndUndated = false
}: {
	readonly includeInvalidAndUndated?: boolean
}) {
	const engine = useSyncEngine()
	const baseTasks = useCollectionItems(engine.collections.tasks)
	const projects = useCollectionItems(engine.collections.projects)
	const initiatives = useCollectionItems(engine.collections.initiatives)
	const milestones = useCollectionItems(engine.collections.projectMilestones)
	const relations = useCollectionItems(engine.collections.taskRelations)
	const statuses = useCollectionItems(engine.collections.projectStatuses)
	const statusesById = useMemo(() => new Map(statuses.map((status) => [status.id, status])), [statuses])

	const tasks = useMemo<readonly TaskDto[]>(() => {
		if (!includeInvalidAndUndated || baseTasks.length === 0) return baseTasks
		const seed = baseTasks[0]!
		return [
			...baseTasks,
			{
				...seed,
				id: '0190a0b1-0000-7000-8000-000000000991',
				identifier: 'ENG-91',
				title: 'Inverted schedule example',
				startDate: '2026-11-28',
				dueDate: '2026-11-24'
			},
			{
				...seed,
				id: '0190a0b1-0000-7000-8000-000000000992',
				identifier: 'ENG-92',
				title: 'Backlog item waiting for dates',
				startDate: null,
				dueDate: null
			}
		]
	}, [baseTasks, includeInvalidAndUndated])

	return (
		<TaskTimelineView
			tasks={tasks}
			projects={projects}
			initiatives={initiatives}
			milestones={milestones}
			relations={relations}
			statusesById={statusesById}
			canManageInitiatives
			canWriteProjects
			initialAnchorDate="2026-11-22"
			onPatchTask={(id, patch) => engine.updateTask(id, patch)}
		/>
	)
}

function PreviewHarness({
	includeInvalidAndUndated = false
}: {
	readonly includeInvalidAndUndated?: boolean
}) {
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
		<div className="h-[560px] w-[1040px] border border-border bg-background text-foreground">
			<TooltipProvider>
				<WorkspaceProvider boot={boot}>
					<SyncProvider engine={boot.engine}>
						<TimelineCanvas includeInvalidAndUndated={includeInvalidAndUndated} />
					</SyncProvider>
				</WorkspaceProvider>
			</TooltipProvider>
		</div>
	)
}

const meta: Meta = {
	title: 'Tasks/Timeline',
	render: () => <PreviewHarness />,
	parameters: { layout: 'centered' }
}
export default meta

type Story = StoryObj

export const PlanningTimeline: Story = {
	play: async () => {
		const body = within(document.body)
		await body.findByText('Offline-first launch')
		await body.findByText(/ENG-1/)
		await expect(document.body.querySelector('svg path[marker-end]')).not.toBeNull()
		await userEvent.click(await body.findByRole('button', { name: 'New initiative' }))
		await body.findByText('Create initiative')
		await userEvent.keyboard('{Escape}')
	}
}

export const InvalidRangeAndUnscheduled: Story = {
	render: () => <PreviewHarness includeInvalidAndUndated />,
	play: async () => {
		const body = within(document.body)
		await body.findByText('Invalid range')
		await userEvent.click(await body.findByRole('button', { name: /Unscheduled \(/i }))
		await body.findByText('Backlog item waiting for dates')
	}
}

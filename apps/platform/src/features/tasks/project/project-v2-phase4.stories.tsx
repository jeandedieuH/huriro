import type { PublicIntakeFormDto, PublicRoadmapResponseDto } from '@huriro/contracts'
import { activateI18n, t } from '@huriro/i18n'
import { SyncProvider } from '@huriro/sync-client'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useEffect, useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { BootstrappedWorkspace } from '@/lib/sync-bootstrap'
import { createPreviewWorkspace } from '@/lib/sync-bootstrap'
import { WorkspaceProvider } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'
import {
	SecondaryAssigneesSection,
	TaskTypePropertiesSection,
	TaskWorklogsSection
} from '../components/task-advanced-sections'
import { ProjectCapacityPage } from './project-capacity'
import { ProjectIntakeExternalSections } from './project-intake-external'
import { ProjectReleasesPage } from './project-releases'
import { ProjectReportsPage } from './project-reports'
import { ProjectTemplatesPage } from './project-templates'
import { PublicIntakeFormView } from './public-intake-form'
import { PublicRoadmapView } from './public-roadmap'

activateI18n('en')

const PREVIEW_PROJECT_ENG_ID = '0190a0b1-0000-7000-8000-000000000010'
const PREVIEW_TASK_ID = '0190a0b1-0000-7000-8000-000000000201'

function PreviewHarness({
	children
}: {
	readonly children: (boot: BootstrappedWorkspace) => React.ReactNode
}) {
	const [boot, setBoot] = useState<BootstrappedWorkspace | null>(null)
	useEffect(() => {
		let cancelled = false
		let active: BootstrappedWorkspace | null = null
		useUiStore.setState({ toasts: [], activeProjectId: null, tasksPreset: 'all' })
		void createPreviewWorkspace().then((b) => {
			if (cancelled) {
				b.engine.dispose()
				return
			}
			active = b
			setBoot(b)
		})
		return () => {
			cancelled = true
			active?.engine.dispose()
		}
	}, [])
	if (!boot) return <div className="p-6 text-sm text-muted-foreground">Loading preview.</div>
	return (
		<TooltipProvider>
			<WorkspaceProvider boot={boot}>
				<SyncProvider engine={boot.engine}>
					<div className="h-dvh">{children(boot)}</div>
				</SyncProvider>
			</WorkspaceProvider>
		</TooltipProvider>
	)
}

const meta: Meta = {
	title: 'Tasks/Projects v2 (Phase 4)',
	parameters: { layout: 'fullscreen' }
}
export default meta

type Story = StoryObj

export const TemplatesTypesDefault: Story = {
	render: () => (
		<PreviewHarness>
			{(boot) => {
				const project = boot.engine.collections.projects.get(PREVIEW_PROJECT_ENG_ID)
				return project ? <ProjectTemplatesPage project={project} /> : null
			}}
		</PreviewHarness>
	),
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		await expect(await canvas.findByText('Severity')).toBeInTheDocument()
		await userEvent.click(canvas.getByRole('button', { name: 'New property' }))
		await expect(await canvas.findByRole('dialog')).toBeInTheDocument()
	}
}

export const TemplatesRecurrencesVariant: Story = {
	render: () => (
		<PreviewHarness>
			{(boot) => {
				const project = boot.engine.collections.projects.get(PREVIEW_PROJECT_ENG_ID)
				return project ? <ProjectTemplatesPage project={project} /> : null
			}}
		</PreviewHarness>
	),
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		await userEvent.click(await canvas.findByRole('tab', { name: 'Recurrence' }))
		await expect(await canvas.findByText('Weekly standup notes')).toBeInTheDocument()
		await userEvent.click(canvas.getByRole('button', { name: 'New recurrence' }))
		await expect(await canvas.findByRole('dialog')).toBeInTheDocument()
	}
}

export const ReleasesDefault: Story = {
	render: () => (
		<PreviewHarness>
			{(boot) => {
				const project = boot.engine.collections.projects.get(PREVIEW_PROJECT_ENG_ID)
				return project ? <ProjectReleasesPage project={project} /> : null
			}}
		</PreviewHarness>
	),
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		await expect(await canvas.findByText('v1.0 Offline launch')).toBeInTheDocument()
		await userEvent.click(canvas.getByRole('button', { name: t('projects.releases.new-roadmap') }))
		await expect(await canvas.findByRole('dialog')).toBeInTheDocument()
	}
}

export const ReleasesFrozenVariant: Story = {
	render: () => (
		<PreviewHarness>
			{(boot) => {
				const project = boot.engine.collections.projects.get(PREVIEW_PROJECT_ENG_ID)
				return project ? <ProjectReleasesPage project={project} /> : null
			}}
		</PreviewHarness>
	),
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		const row = (await canvas.findByText('v1.0 Offline launch')).closest('li')!
		await userEvent.click(within(row).getByRole('button', { name: t('projects.releases.changelog') }))
		await expect(await canvas.findByRole('dialog')).toBeInTheDocument()
	}
}

export const CapacityDefault: Story = {
	render: () => (
		<PreviewHarness>
			{(boot) => {
				const project = boot.engine.collections.projects.get(PREVIEW_PROJECT_ENG_ID)
				return project ? <ProjectCapacityPage project={project} /> : null
			}}
		</PreviewHarness>
	),
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		await expect(await canvas.findByText(t('projects.capacity.totals'))).toBeInTheDocument()
		await userEvent.click(canvas.getByRole('button', { name: t('projects.capacity.new-allocation') }))
		await expect(await canvas.findByRole('dialog')).toBeInTheDocument()
	}
}

export const CapacityEmptyAllocationsVariant: Story = {
	render: () => (
		<PreviewHarness>
			{(boot) => {
				const project = boot.engine.collections.projects.get(PREVIEW_PROJECT_ENG_ID)
				return project ? <ProjectCapacityPage project={project} /> : null
			}}
		</PreviewHarness>
	),
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		await expect(await canvas.findByText('Hagen (Owner)')).toBeInTheDocument()
	}
}

export const ReportsDefault: Story = {
	render: () => (
		<PreviewHarness>
			{(boot) => {
				const project = boot.engine.collections.projects.get(PREVIEW_PROJECT_ENG_ID)
				return project ? <ProjectReportsPage project={project} /> : null
			}}
		</PreviewHarness>
	),
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		await expect(await canvas.findByText(t('projects.reports.title'))).toBeInTheDocument()
		await userEvent.click(canvas.getByRole('button', { name: t('projects.reports.new') }))
		await expect(await canvas.findByRole('dialog')).toBeInTheDocument()
	}
}

export const ReportsAutomationVariant: Story = {
	render: () => (
		<PreviewHarness>
			{(boot) => {
				const project = boot.engine.collections.projects.get(PREVIEW_PROJECT_ENG_ID)
				return project ? <ProjectReportsPage project={project} /> : null
			}}
		</PreviewHarness>
	),
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		await expect(await canvas.findByText(t('projects.reports.automation-title'))).toBeInTheDocument()
		await userEvent.click(canvas.getByRole('button', { name: t('projects.reports.new-rule') }))
		await expect(await canvas.findByRole('dialog')).toBeInTheDocument()
	}
}

export const IntakeExternalDefault: Story = {
	render: () => (
		<PreviewHarness>
			{(boot) => {
				const project = boot.engine.collections.projects.get(PREVIEW_PROJECT_ENG_ID)
				return project ? (
					<div className="p-6">
						<ProjectIntakeExternalSections project={project} canManage />
					</div>
				) : null
			}}
		</PreviewHarness>
	),
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		await expect(await canvas.findByText('Support request')).toBeInTheDocument()
		await userEvent.click(canvas.getByRole('button', { name: t('projects.intakeExternal.new-policy') }))
		await expect(await canvas.findByRole('dialog')).toBeInTheDocument()
	}
}

export const TaskTypePropertiesDefault: Story = {
	render: () => (
		<PreviewHarness>
			{(boot) => {
				const task = boot.engine.collections.tasks.get(PREVIEW_TASK_ID)
				return task ? (
					<div className="max-w-md p-6">
						<TaskTypePropertiesSection
							task={task}
							members={[
								{
									userId: boot.currentUserId,
									displayName: boot.userDisplayName,
									email: 'hagen@huriro.local',
									role: 'owner'
								}
							]}
							api={boot.api}
						/>
					</div>
				) : null
			}}
		</PreviewHarness>
	),
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		await expect(await canvas.findByText('Summary')).toBeInTheDocument()
	}
}

export const TaskWorklogsDefault: Story = {
	render: () => (
		<PreviewHarness>
			{(boot) => {
				const task = boot.engine.collections.tasks.get(PREVIEW_TASK_ID)
				return task ? (
					<div className="max-w-md p-6">
						<TaskWorklogsSection task={task} api={boot.api} />
					</div>
				) : null
			}}
		</PreviewHarness>
	),
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		await userEvent.click(await canvas.findByRole('button', { name: t('tasks.detail.start-timer') }))
		await expect(
			await canvas.findByRole('button', { name: t('tasks.detail.stop-timer') })
		).toBeInTheDocument()
	}
}

export const TaskSecondaryAssigneesVariant: Story = {
	render: () => (
		<PreviewHarness>
			{(boot) => {
				const task = boot.engine.collections.tasks.get(PREVIEW_TASK_ID)
				return task ? (
					<div className="max-w-md p-6">
						<SecondaryAssigneesSection
							task={task}
							members={[
								{
									userId: boot.currentUserId,
									displayName: boot.userDisplayName,
									email: 'hagen@huriro.local',
									role: 'owner'
								},
								{
									userId: '0190a0b1-0000-7000-8000-000000000003',
									displayName: 'Ada Lovelace',
									email: 'ada@huriro.local',
									role: 'admin'
								}
							]}
							api={boot.api}
						/>
					</div>
				) : null
			}}
		</PreviewHarness>
	),
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		await userEvent.click(await canvas.findByRole('checkbox', { name: 'Ada Lovelace' }))
		await expect(canvas.getByRole('checkbox', { name: 'Ada Lovelace' })).toBeChecked()
	}
}

const SAMPLE_PUBLIC_FORM: PublicIntakeFormDto = {
	name: 'Support request',
	description: 'Report an issue to the engineering team',
	projectName: 'Engineering',
	fields: [
		{ id: 'title', label: 'Summary', type: 'text', required: true },
		{ id: 'email', label: 'Email', type: 'email', required: true }
	],
	expiresAt: null,
	accepting: true
}

export const PublicIntakeDefault: Story = {
	render: () => <PublicIntakeFormView token="frm_preview" form={SAMPLE_PUBLIC_FORM} />,
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		await userEvent.type(await canvas.findByLabelText(/Summary/), 'SSO broken')
		await expect(canvas.getByLabelText(/Summary/)).toHaveValue('SSO broken')
	}
}

export const PublicIntakeClosedVariant: Story = {
	render: () => (
		<PublicIntakeFormView token="frm_preview" form={{ ...SAMPLE_PUBLIC_FORM, accepting: false }} />
	),
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		await expect(await canvas.findByRole('alert')).toBeInTheDocument()
	}
}

const SAMPLE_ROADMAP: PublicRoadmapResponseDto = {
	projectName: 'Engineering',
	fieldAllowlist: ['identifier', 'title', 'status'],
	releases: [
		{
			id: 'r1',
			name: 'v1.0 Offline launch',
			status: 'in_progress',
			startDate: '2026-11-18',
			releaseDate: '2026-12-15'
		}
	],
	tasks: [
		{ identifier: 'ENG-1', title: 'Enforce contiguous cursor allocation', status: 'In progress' },
		{ identifier: 'ENG-3', title: 'Implement OPFS replica storage', status: 'Done' }
	]
}

export const PublicRoadmapDefault: Story = {
	render: () => <PublicRoadmapView roadmap={SAMPLE_ROADMAP} />,
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		await expect(await canvas.findByText('v1.0 Offline launch')).toBeInTheDocument()
		await expect(canvas.getByText('Implement OPFS replica storage')).toBeInTheDocument()
	}
}

export const PublicRoadmapEmptyVariant: Story = {
	render: () => <PublicRoadmapView roadmap={{ ...SAMPLE_ROADMAP, releases: [], tasks: [] }} />,
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		await expect(await canvas.findByText(t('public.roadmap.empty'))).toBeInTheDocument()
	}
}

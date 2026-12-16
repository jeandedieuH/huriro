import { activateI18n } from '@huriro/i18n'
import { SyncProvider } from '@huriro/sync-client'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useEffect, useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { TooltipProvider } from '@/components/ui/tooltip'
import { type BootstrappedWorkspace, createPreviewWorkspace } from '@/lib/sync-bootstrap'
import { WorkspaceProvider } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'
import { ArchivedProjectsPage } from './project-archived'
import { CycleCenterPage } from './project-cycles'
import { ProjectDirectoryPage } from './project-directory'
import { ProjectOverviewPage } from './project-overview'
import { ProjectPagesPage } from './project-pages'
import { ProjectSettingsPage } from './project-settings'
import { ViewsManager } from './project-views'

activateI18n('en')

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
	if (!boot) return <div className="p-6 text-sm text-muted-foreground">Loading preview…</div>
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
	title: 'Tasks/Projects v2 (Phase 2)',
	parameters: { layout: 'fullscreen' }
}
export default meta

type Story = StoryObj

export const DirectoryDefault: Story = {
	render: () => <PreviewHarness>{() => <ProjectDirectoryPage />}</PreviewHarness>,
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		const search = await canvas.findByRole('textbox', { name: 'Search projects' })
		await userEvent.type(search, 'sec')
		await expect(canvas.getByText('Security')).toBeInTheDocument()
		await expect(canvas.queryByText('Engineering')).not.toBeInTheDocument()
	}
}

export const DirectoryGrid: Story = {
	render: () => <PreviewHarness>{() => <ProjectDirectoryPage />}</PreviewHarness>,
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		await userEvent.click(await canvas.findByRole('button', { name: 'Grid' }))
		await expect(canvas.getByRole('button', { name: 'Grid' })).toHaveAttribute('aria-pressed', 'true')
	}
}

export const ArchivedEmpty: Story = {
	render: () => <PreviewHarness>{() => <ArchivedProjectsPage />}</PreviewHarness>
}

export const OverviewDefault: Story = {
	render: () => (
		<PreviewHarness>
			{(boot) => {
				const project = boot.engine.collections.projects.get('0190a0b1-0000-7000-8000-000000000010')
				return project ? <ProjectOverviewPage project={project} /> : null
			}}
		</PreviewHarness>
	)
}

export const OverviewZeroScope: Story = {
	render: () => (
		<PreviewHarness>
			{(boot) => {
				const project = boot.engine.collections.projects.get('0190a0b1-0000-7000-8000-000000000011')
				return project ? <ProjectOverviewPage project={project} /> : null
			}}
		</PreviewHarness>
	)
}

export const SettingsGeneral: Story = {
	render: () => (
		<PreviewHarness>
			{(boot) => {
				const project = boot.engine.collections.projects.get('0190a0b1-0000-7000-8000-000000000010')
				return project ? (
					<ProjectSettingsPage project={project} initialSection="general" canManage canWrite />
				) : null
			}}
		</PreviewHarness>
	),
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		await userEvent.click(await canvas.findByRole('button', { name: 'Icon' }))
		const picker = await within(document.body).findByRole('dialog', { name: 'Choose project icon' })
		await userEvent.click(within(picker).getByRole('button', { name: '🚀' }))
		await expect(canvas.getByRole('button', { name: 'Icon' })).toHaveTextContent('🚀')

		const timezone = canvas.getByRole('combobox', { name: 'Timezone' })
		await userEvent.click(timezone)
		await userEvent.click(await within(document.body).findByRole('option', { name: 'Asia/Tokyo' }))
		await expect(timezone).toHaveTextContent('Asia/Tokyo')
	}
}

export const SettingsFeatures: Story = {
	render: () => (
		<PreviewHarness>
			{(boot) => {
				const project = boot.engine.collections.projects.get('0190a0b1-0000-7000-8000-000000000010')
				return project ? (
					<ProjectSettingsPage project={project} initialSection="features" canManage canWrite />
				) : null
			}}
		</PreviewHarness>
	)
}

export const SettingsReadOnly: Story = {
	render: () => (
		<PreviewHarness>
			{(boot) => {
				const project = boot.engine.collections.projects.get('0190a0b1-0000-7000-8000-000000000010')
				return project ? (
					<ProjectSettingsPage
						project={project}
						initialSection="members"
						canManage={false}
						canWrite={false}
					/>
				) : null
			}}
		</PreviewHarness>
	)
}

export const ViewsProject: Story = {
	render: () => (
		<PreviewHarness>
			{(boot) => {
				const project = boot.engine.collections.projects.get('0190a0b1-0000-7000-8000-000000000010')
				return project ? <ViewsManager scope={{ kind: 'project', project }} /> : null
			}}
		</PreviewHarness>
	)
}

export const ViewsWorkspace: Story = {
	render: () => <PreviewHarness>{() => <ViewsManager scope={{ kind: 'workspace' }} />}</PreviewHarness>
}

export const PagesProject: Story = {
	render: () => (
		<PreviewHarness>
			{(boot) => {
				const project = boot.engine.collections.projects.get('0190a0b1-0000-7000-8000-000000000010')
				return project ? <ProjectPagesPage project={project} /> : null
			}}
		</PreviewHarness>
	)
}

export const CycleCenterDefault: Story = {
	render: () => (
		<PreviewHarness>
			{(boot) => {
				const project = boot.engine.collections.projects.get('0190a0b1-0000-7000-8000-000000000010')
				return project ? <CycleCenterPage project={project} /> : null
			}}
		</PreviewHarness>
	)
}

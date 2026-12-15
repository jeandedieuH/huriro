import { activateI18n } from '@huriro/i18n'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { FolderKanban, Layers, ListChecks, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { EmptyState } from '@/components/ui/empty-state'
import { type AppDestination, SIDEBAR_WIDTH_DEFAULT } from '@/stores/ui-store'
import { AppShell } from './app-shell'
import { SidebarActionRow } from './sidebar/sidebar-action-row'
import { SidebarCollapsibleSection } from './sidebar/sidebar-collapsible-section'
import { SidebarProjectDot } from './sidebar/sidebar-primitives'

activateI18n('en')

function SampleTasksFeatureSidebar() {
	return (
		<nav aria-label="Tasks" className="space-y-0.5">
			<SidebarActionRow icon={<ListChecks className="size-4" />} label="All tasks" active />
			<SidebarActionRow icon={<Layers className="size-4" />} label="Views" />
			<SidebarCollapsibleSection title="Projects">
				<SidebarActionRow icon={<FolderKanban className="size-4" />} label="All projects" active />
				<SidebarActionRow icon={<SidebarProjectDot index={0} />} label="Engineering" />
				<SidebarActionRow icon={<SidebarProjectDot index={1} />} label="Security" />
			</SidebarCollapsibleSection>
		</nav>
	)
}

function InteractiveShellStory() {
	const [activeNav, setActiveNav] = useState<AppDestination>('home')
	const [collapsed, setCollapsed] = useState(false)
	const [width, setWidth] = useState(SIDEBAR_WIDTH_DEFAULT)

	return (
		<div className="dark">
			<AppShell
				workspaceName="Orbit Development"
				userName="Maya Chen"
				activeNav={activeNav}
				sidebarCollapsed={collapsed}
				sidebarWidth={width}
				inboxUnreadCount={3}
				chatUnreadCount={2}
				featureTitle={activeNav === 'tasks' ? 'Tasks' : undefined}
				featureSidebar={activeNav === 'tasks' ? <SampleTasksFeatureSidebar /> : undefined}
				featureFooterUtility={
					activeNav === 'tasks' ? (
						<SidebarActionRow icon={<Trash2 className="size-4" />} label="Trash" />
					) : undefined
				}
				onSelectNav={(dest) => setActiveNav(dest)}
				onToggleSidebarCollapsed={() => setCollapsed((prev) => !prev)}
				onSidebarWidthChange={setWidth}
				onSidebarWidthReset={() => setWidth(SIDEBAR_WIDTH_DEFAULT)}
				onToggleAiAssistant={() => {}}
				onOpenShortcuts={() => {}}
			>
				<EmptyState className="m-6" title={`Active view: ${activeNav}`} />
			</AppShell>
		</div>
	)
}

const meta: Meta<typeof AppShell> = {
	title: 'Shell/AppShell',
	component: AppShell,
	parameters: { layout: 'fullscreen' },
	args: {
		workspaceName: 'Orbit Development',
		userName: 'Maya Chen',
		activeNav: 'home',
		inboxUnreadCount: 3,
		chatUnreadCount: 2,
		onToggleAiAssistant: () => {},
		onOpenShortcuts: () => {},
		children: <EmptyState className="m-6" />
	}
}
export default meta
type Story = StoryObj<typeof AppShell>

export const HomeLight: Story = {}

export const HomeDark: Story = {
	args: { theme: 'dark' },
	decorators: [
		(Story) => (
			<div className="dark">
				<Story />
			</div>
		)
	]
}

export const TasksDark: Story = {
	args: {
		theme: 'dark',
		activeNav: 'tasks',
		featureTitle: 'Tasks',
		featureSidebar: <SampleTasksFeatureSidebar />,
		featureFooterUtility: <SidebarActionRow icon={<Trash2 className="size-4" />} label="Trash" />
	},
	decorators: [
		(Story) => (
			<div className="dark">
				<Story />
			</div>
		)
	]
}

export const CollapsedPanelDark: Story = {
	args: {
		theme: 'dark',
		activeNav: 'tasks',
		sidebarCollapsed: true,
		featureTitle: 'Tasks',
		featureSidebar: <SampleTasksFeatureSidebar />
	},
	decorators: [
		(Story) => (
			<div className="dark">
				<Story />
			</div>
		)
	]
}

export const InteractiveNavigation: Story = {
	render: () => <InteractiveShellStory />,
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		await userEvent.click(canvas.getByRole('button', { name: /^Tasks$/i }))
		await expect(canvas.getByText('All projects')).toBeInTheDocument()

		const collapseBtn = canvas.getByRole('button', { name: 'Collapse sidebar' })
		await userEvent.click(collapseBtn)
		await expect(canvas.getByRole('button', { name: 'Expand sidebar' })).toHaveAttribute(
			'aria-expanded',
			'false'
		)

		await userEvent.click(canvas.getByRole('button', { name: 'Expand sidebar' }))
		await expect(canvas.getByText('All projects')).toBeInTheDocument()

		await userEvent.click(canvas.getByRole('button', { name: /^Home$/i }))
		await expect(canvas.queryByText('All projects')).not.toBeInTheDocument()
	}
}

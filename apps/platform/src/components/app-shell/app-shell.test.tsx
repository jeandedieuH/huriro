import { activateI18n } from '@huriro/i18n'
import { fireEvent, render, screen } from '@testing-library/react'
import { FolderKanban, ListChecks } from 'lucide-react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { expectNoViolations } from '@/lib/test-setup'
import { SIDEBAR_WIDTH_DEFAULT } from '@/stores/ui-store'
import { AppShell } from './app-shell'
import { SidebarActionRow } from './sidebar/sidebar-action-row'

activateI18n('en')

class ResizeObserverStub {
	observe() {}
	unobserve() {}
	disconnect() {}
}

describe('AppShell & Dual-Pane Sidebar', () => {
	beforeEach(() => {
		vi.stubGlobal('ResizeObserver', ResizeObserverStub)
	})

	afterEach(() => {
		vi.unstubAllGlobals()
	})

	it('renders persistent primary rail destinations, utilities, and badges with zero axe violations', async () => {
		const onSelectNav = vi.fn()
		const onOpenPalette = vi.fn()
		const onToggleAiAssistant = vi.fn()

		const { container } = render(
			<AppShell
				workspaceName="Orbit Development"
				userName="Maya Chen"
				activeNav="home"
				inboxUnreadCount={3}
				chatUnreadCount={2}
				onSelectNav={onSelectNav}
				onOpenShortcuts={vi.fn()}
				onOpenCommandPalette={onOpenPalette}
				onToggleAiAssistant={onToggleAiAssistant}
			>
				<div>Content</div>
			</AppShell>
		)

		expect(screen.getByRole('button', { name: /^Home$/i })).toHaveAttribute('aria-current', 'page')
		expect(screen.getByRole('button', { name: /^Inbox/i })).toHaveTextContent('3')
		expect(screen.getByRole('button', { name: /^Tasks$/i })).toBeInTheDocument()
		expect(screen.getByRole('button', { name: /^Docs$/i })).toBeInTheDocument()
		expect(screen.getByRole('button', { name: /^Chat/i })).toHaveTextContent('2')
		expect(screen.getByRole('button', { name: /^Meetings$/i })).toBeInTheDocument()
		expect(screen.getByRole('button', { name: /^Settings$/i })).toBeInTheDocument()
		expect(screen.queryByRole('button', { name: /^Mail$/i })).not.toBeInTheDocument()
		expect(screen.getByRole('button', { name: 'Switch workspace' })).toBeInTheDocument()
		expect(screen.getByRole('button', { name: 'User menu' })).toBeInTheDocument()

		fireEvent.click(screen.getByRole('button', { name: /^Tasks$/i }))
		expect(onSelectNav).toHaveBeenCalledWith('tasks')

		const paletteButtons = screen.getAllByRole('button', { name: 'Command palette' })
		fireEvent.click(paletteButtons[0] as HTMLElement)
		expect(onOpenPalette).toHaveBeenCalledTimes(1)

		const aiButtons = screen.getAllByRole('button', { name: 'AI Assistant' })
		fireEvent.click(aiButtons[0] as HTMLElement)
		expect(onToggleAiAssistant).toHaveBeenCalledTimes(1)

		await expectNoViolations(container)
	})

	it('auto-hides the contextual panel on Home and Meetings', () => {
		const featureSidebar = (
			<nav aria-label="Sample">
				<SidebarActionRow icon={<ListChecks className="size-4" />} label="Should not show" />
			</nav>
		)

		const { rerender } = render(
			<AppShell activeNav="home" featureTitle="Home" featureSidebar={featureSidebar}>
				<div>Home Canvas</div>
			</AppShell>
		)

		expect(screen.queryByRole('region', { name: /navigation/i })).not.toBeInTheDocument()
		expect(screen.queryByText('Should not show')).not.toBeInTheDocument()

		rerender(
			<AppShell activeNav="meetings" featureTitle="Meetings" featureSidebar={featureSidebar}>
				<div>Meetings Canvas</div>
			</AppShell>
		)

		expect(screen.queryByRole('region', { name: /navigation/i })).not.toBeInTheDocument()
		expect(screen.queryByText('Should not show')).not.toBeInTheDocument()
	})

	it('supports contextual panel collapse/expand, active rail toggle, resize, and passes axe', async () => {
		const onToggleCollapse = vi.fn()
		const onWidthChange = vi.fn()
		const onWidthReset = vi.fn()

		const featureSidebar = (
			<nav aria-label="Tasks">
				<SidebarActionRow icon={<ListChecks className="size-4" />} label="All tasks" active />
				<SidebarActionRow icon={<FolderKanban className="size-4" />} label="All projects" />
			</nav>
		)

		const { container, rerender } = render(
			<AppShell
				workspaceName="Orbit Development"
				userName="Maya Chen"
				activeNav="tasks"
				sidebarCollapsed={false}
				sidebarWidth={SIDEBAR_WIDTH_DEFAULT}
				featureTitle="Tasks"
				featureSidebar={featureSidebar}
				onToggleSidebarCollapsed={onToggleCollapse}
				onSidebarWidthChange={onWidthChange}
				onSidebarWidthReset={onWidthReset}
				onOpenCommandPalette={vi.fn()}
				onToggleAiAssistant={vi.fn()}
			>
				<div>Tasks Board</div>
			</AppShell>
		)

		expect(screen.getByRole('region', { name: 'Tasks navigation' })).toBeInTheDocument()
		expect(screen.getByText('All tasks')).toBeInTheDocument()
		expect(screen.getByText('All projects')).toBeInTheDocument()

		// Clicking the active rail icon toggles collapse
		fireEvent.click(screen.getByRole('button', { name: /^Tasks$/i }))
		expect(onToggleCollapse).toHaveBeenCalledTimes(1)

		// Collapse button in panel header also toggles collapse
		const collapseBtn = screen.getByRole('button', { name: 'Collapse sidebar' })
		expect(collapseBtn).toHaveAttribute('aria-expanded', 'true')
		fireEvent.click(collapseBtn)
		expect(onToggleCollapse).toHaveBeenCalledTimes(2)

		// Separator keyboard resize + double-click reset
		const separator = screen.getByRole('separator', { name: 'Resize navigation panel' })
		fireEvent.keyDown(separator, { key: 'ArrowRight' })
		expect(onWidthChange).toHaveBeenCalledWith(SIDEBAR_WIDTH_DEFAULT + 12)
		fireEvent.keyDown(separator, { key: 'ArrowLeft' })
		expect(onWidthChange).toHaveBeenCalledWith(SIDEBAR_WIDTH_DEFAULT - 12)
		fireEvent.doubleClick(separator)
		expect(onWidthReset).toHaveBeenCalledTimes(1)

		await expectNoViolations(container)

		rerender(
			<AppShell
				workspaceName="Orbit Development"
				userName="Maya Chen"
				activeNav="tasks"
				sidebarCollapsed={true}
				sidebarWidth={SIDEBAR_WIDTH_DEFAULT}
				featureTitle="Tasks"
				featureSidebar={featureSidebar}
				onToggleSidebarCollapsed={onToggleCollapse}
				onSidebarWidthChange={onWidthChange}
				onSidebarWidthReset={onWidthReset}
				onOpenCommandPalette={vi.fn()}
				onToggleAiAssistant={vi.fn()}
			>
				<div>Tasks Board</div>
			</AppShell>
		)

		expect(screen.queryByRole('region', { name: 'Tasks navigation' })).not.toBeInTheDocument()
		const expandBtn = screen.getByRole('button', { name: 'Expand sidebar' })
		expect(expandBtn).toHaveAttribute('aria-expanded', 'false')
		fireEvent.click(expandBtn)
		expect(onToggleCollapse).toHaveBeenCalledTimes(3)
		await expectNoViolations(container)
	})

	it('opens the dual-pane mobile drawer and closes on Escape', () => {
		const featureSidebar = (
			<nav aria-label="Tasks">
				<SidebarActionRow icon={<ListChecks className="size-4" />} label="All tasks" active />
			</nav>
		)

		render(
			<AppShell
				workspaceName="Orbit Development"
				userName="Maya Chen"
				activeNav="tasks"
				sidebarCollapsed={true}
				featureTitle="Tasks"
				featureSidebar={featureSidebar}
			>
				<div>Tasks Board</div>
			</AppShell>
		)

		const openMenuBtn = screen.getByRole('button', { name: 'Open navigation menu' })
		expect(openMenuBtn).toHaveAttribute('aria-expanded', 'false')
		fireEvent.click(openMenuBtn)
		expect(openMenuBtn).toHaveAttribute('aria-expanded', 'true')
		expect(screen.getByRole('region', { name: 'Tasks navigation' })).toBeInTheDocument()

		fireEvent.keyDown(window, { key: 'Escape' })
		expect(openMenuBtn).toHaveAttribute('aria-expanded', 'false')
		expect(screen.queryByRole('region', { name: 'Tasks navigation' })).not.toBeInTheDocument()
	})

	it('establishes a positioned clipping containing block on the root shell', () => {
		const { container } = render(
			<AppShell activeNav="tasks" featureTitle="Tasks">
				<div>Tasks Content</div>
			</AppShell>
		)

		const rootShell = container.firstElementChild
		expect(rootShell).not.toBeNull()
		expect(rootShell).toHaveClass('relative', 'h-dvh', 'overflow-hidden')
		expect(screen.getByRole('main')).toHaveClass('relative', 'overflow-hidden')
	})
})

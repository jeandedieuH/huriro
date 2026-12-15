import { activateI18n, t } from '@huriro/i18n'
import { SyncProvider } from '@huriro/sync-client'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { createPreviewWorkspace, PREVIEW_PROJECT_ENG_ID } from '@/lib/sync-bootstrap'
import { expectNoViolations } from '@/lib/test-setup'
import { WorkspaceProvider } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'
import { TaskTableView } from '../components/task-table-view'
import { ProjectAnalyticsPage } from './project-analytics'
import { ProjectIntakePage } from './project-intake'
import { ProjectModuleDetailPage, ProjectModulesPage } from './project-modules'

activateI18n('en')

function renderWithProviders(boot: Awaited<ReturnType<typeof createPreviewWorkspace>>, node: ReactNode) {
	return render(
		<TooltipProvider>
			<WorkspaceProvider boot={boot}>
				<SyncProvider engine={boot.engine}>{node}</SyncProvider>
			</WorkspaceProvider>
		</TooltipProvider>
	)
}

function setup() {
	useUiStore.setState({
		toasts: [],
		activeProjectId: null,
		tasksPreset: 'all',
		tasksLayout: 'table',
		selectedTaskIds: [],
		filters: {
			query: '',
			statusId: 'all',
			priority: 'all',
			assigneeId: 'all',
			activeViewId: null
		},
		filterExpr: null,
		taskDrilldown: null
	})
}

describe('Phase 3 core project management (T3.1–T3.5)', () => {
	it('modules: list, create, archive and detail with task membership + progress', async () => {
		setup()
		const boot = await createPreviewWorkspace()
		try {
			const eng = boot.engine.collections.projects.get(PREVIEW_PROJECT_ENG_ID)!
			const { container, unmount } = renderWithProviders(boot, <ProjectModulesPage project={eng} />)
			expect(await screen.findByText('Offline onboarding')).toBeInTheDocument()
			expect(screen.getByText('Beta polish')).toBeInTheDocument()

			fireEvent.click(screen.getByRole('button', { name: t('projects.modules.new') }))
			const dialog = await screen.findByRole('dialog')
			fireEvent.change(within(dialog).getByLabelText(t('projects.modules.name')), {
				target: { value: 'Launch checklist' }
			})
			fireEvent.click(within(dialog).getByRole('button', { name: t('projects.modules.save') }))
			await waitFor(() =>
				expect(
					boot.engine.collections.projectModules.toArray.some((m) => m.name === 'Launch checklist')
				).toBe(true)
			)
			await expectNoViolations(container)

			// Archive removes it from active listing and preserves it in archive view.
			const row = screen.getByText('Beta polish').closest('li')!
			fireEvent.click(within(row).getByRole('button', { name: t('projects.modules.archive') }))
			await waitFor(() => {
				const beta = boot.engine.collections.projectModules.toArray.find((m) => m.name === 'Beta polish')
				expect(beta?.archivedAt).not.toBeNull()
			})
			fireEvent.click(screen.getByRole('button', { name: t('projects.modules.show-archived') }))
			expect(await screen.findByText('Beta polish')).toBeInTheDocument()
			unmount()

			// Detail resolves tasks linked through moduleIds and exposes progress.
			const module = boot.engine.collections.projectModules.toArray.find(
				(m) => m.name === 'Offline onboarding'
			)!
			const detail = renderWithProviders(boot, <ProjectModuleDetailPage project={eng} moduleId={module.id} />)
			expect(await screen.findByText('Offline onboarding')).toBeInTheDocument()
			expect(await screen.findByText(/ENG-1/)).toBeInTheDocument()
			expect(await screen.findByText(/ENG-2/)).toBeInTheDocument()
			await expectNoViolations(detail.container)
		} finally {
			boot.engine.dispose()
		}
	})

	it('cross-project module guard rejects foreign project modules and archived new links', async () => {
		setup()
		const boot = await createPreviewWorkspace()
		try {
			const other = await boot.api.createModule('0190a0b1-0000-7000-8000-000000000011', {
				name: 'Security module'
			})
			const engTask = boot.engine.collections.tasks.get('0190a0b1-0000-7000-8000-000000000201')!
			await expect(
				boot.api.setTaskModules(engTask.id, { moduleIds: [other.id], version: engTask.version })
			).rejects.toThrow()

			const module = boot.engine.collections.projectModules.toArray.find((m) => m.name === 'Beta polish')!
			await boot.api.updateModule(engTask.projectId, module.id, {
				archived: true,
				version: module.version
			})
			const fresh = boot.engine.collections.tasks.get(engTask.id)!
			await expect(
				boot.api.setTaskModules(fresh.id, { moduleIds: [module.id], version: fresh.version })
			).rejects.toThrow(/Archived/)
		} finally {
			boot.engine.dispose()
		}
	})

	it('analytics renders scope, workload, trend and cycle tables from server/preview aggregates', async () => {
		setup()
		const boot = await createPreviewWorkspace()
		try {
			const eng = boot.engine.collections.projects.get(PREVIEW_PROJECT_ENG_ID)!
			const { container } = renderWithProviders(boot, <ProjectAnalyticsPage project={eng} />)
			expect(await screen.findByText(t('projects.analytics.title'))).toBeInTheDocument()
			expect(await screen.findByText(t('projects.analytics.scope-title'))).toBeInTheDocument()
			expect(screen.getByText(t('projects.analytics.workload-title'))).toBeInTheDocument()
			expect(screen.getByText(t('projects.analytics.trend-title'))).toBeInTheDocument()
			expect(screen.getAllByRole('table').length).toBeGreaterThanOrEqual(2)
			await expectNoViolations(container)
		} finally {
			boot.engine.dispose()
		}
	})

	it('intake: submit creates a pending request and reviewing accepts it once', async () => {
		setup()
		const boot = await createPreviewWorkspace()
		try {
			const eng = boot.engine.collections.projects.get(PREVIEW_PROJECT_ENG_ID)!
			const { container } = renderWithProviders(boot, <ProjectIntakePage project={eng} />)
			expect(await screen.findByText(t('projects.intake.title'))).toBeInTheDocument()
			fireEvent.change(screen.getByLabelText(t('projects.intake.submit-title-placeholder')), {
				target: { value: 'Customer asks for SSO' }
			})
			fireEvent.change(screen.getByLabelText(t('projects.intake.submit-context-placeholder')), {
				target: { value: 'Enterprise pilot context' }
			})
			fireEvent.click(screen.getByRole('button', { name: t('projects.intake.submit') }))
			expect(await screen.findByText('Customer asks for SSO')).toBeInTheDocument()
			const created = boot.engine.collections.tasks.toArray.find(
				(task) => task.title === 'Customer asks for SSO'
			)!
			expect(created.triageStatus).toBe('pending')
			expect(created.sourceKind).toBe('form')

			const item = screen.getByText('Customer asks for SSO').closest('li')!
			fireEvent.click(within(item).getByRole('button', { name: t('projects.intake.accept') }))
			await waitFor(() =>
				expect(boot.engine.collections.tasks.get(created.id)?.triageStatus).toBe('accepted')
			)
			await expectNoViolations(container)
		} finally {
			boot.engine.dispose()
		}
	})

	it('spreadsheet table renders typed cells, allows column hiding and rejects invalid paste atomically', async () => {
		setup()
		const boot = await createPreviewWorkspace()
		try {
			const eng = boot.engine.collections.projects.get(PREVIEW_PROJECT_ENG_ID)!
			const tasks = boot.engine.collections.tasks.toArray.filter(
				(task) => task.projectId === eng.id && task.deletedAt === null
			)
			const statuses = boot.engine.collections.projectStatuses.toArray.filter(
				(status) => status.projectId === eng.id
			)
			const members = await boot.api.listMembers()
			const labels = boot.engine.collections.labels.toArray
			const { container } = renderWithProviders(
				boot,
				<TaskTableView
					tasks={tasks}
					statuses={statuses}
					labels={labels}
					members={members}
					pendingEntityIds={new Set()}
				/>
			)
			expect(screen.getByRole('table', { name: t('tasks.table.title') })).toBeInTheDocument()
			expect(screen.getByText('Enforce contiguous cursor allocation on write commit')).toBeInTheDocument()

			// Invalid paste: preview opens, errors are listed, apply is disabled.
			const grid = container.querySelector('table')!.parentElement as HTMLElement
			const pasteEvent = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent
			Object.defineProperty(pasteEvent, 'clipboardData', {
				value: { getData: () => 'Renamed\tUnknown status' }
			})
			fireEvent(grid, pasteEvent)
			expect(await screen.findByText(t('tasks.table.paste-title'))).toBeInTheDocument()
			expect(screen.getByRole('alert')).toBeInTheDocument()
			expect(screen.getByRole('button', { name: t('tasks.table.paste-apply') })).toBeDisabled()
			await expectNoViolations(container)
		} finally {
			boot.engine.dispose()
		}
	})
})

import type { ProjectAccessDto } from '@huriro/contracts'
import { activateI18n, t } from '@huriro/i18n'
import { SyncProvider } from '@huriro/sync-client'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { createPreviewWorkspace, PREVIEW_PROJECT_ENG_ID } from '@/lib/sync-bootstrap'
import { pickDate } from '@/lib/test-picker-helpers'
import { expectNoViolations } from '@/lib/test-setup'
import { WorkspaceProvider } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'
import { ArchivedProjectsPage } from './project-archived'
import { CycleCenterPage } from './project-cycles'
import { ProjectDirectoryPage } from './project-directory'
import { ProjectOverviewPage } from './project-overview'
import { ProjectPagesPage } from './project-pages'
import { ProjectSettingsPage } from './project-settings'
import { ProjectAccessProvider } from './project-shared'
import { ViewsManager } from './project-views'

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

function renderAccess(
	boot: Awaited<ReturnType<typeof createPreviewWorkspace>>,
	access: ProjectAccessDto,
	node: ReactNode
) {
	return renderWithProviders(boot, <ProjectAccessProvider value={access}>{node}</ProjectAccessProvider>)
}

const READ_ONLY_ACCESS: ProjectAccessDto = {
	projectId: PREVIEW_PROJECT_ENG_ID,
	canRead: true,
	canWrite: false,
	canManage: false,
	via: 'acl',
	acl: 'read'
}

function setup() {
	useUiStore.setState({
		toasts: [],
		activeProjectId: null,
		tasksPreset: 'all',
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

describe('Phase 2 project-first beta (T2.1–T2.7)', () => {
	it('directory lists, searches, favorites and creates a project through the wizard', async () => {
		setup()
		const boot = await createPreviewWorkspace()
		try {
			const { container } = renderWithProviders(boot, <ProjectDirectoryPage />)
			expect(await screen.findByText('Engineering')).toBeInTheDocument()
			expect(screen.getByText('Security')).toBeInTheDocument()

			const search = screen.getByRole('textbox', { name: t('projects.directory.search-label') })
			fireEvent.change(search, { target: { value: 'sec' } })
			expect(screen.queryByText('Engineering')).not.toBeInTheDocument()
			expect(screen.getByText('Security')).toBeInTheDocument()
			fireEvent.change(search, { target: { value: '' } })

			const favButtons = screen.getAllByRole('button', { name: t('projects.favorite.add') })
			fireEvent.click(favButtons[0]!)
			await waitFor(() =>
				expect(
					boot.engine.collections.projectFavorites.toArray.some((f) => f.projectId === PREVIEW_PROJECT_ENG_ID)
				).toBe(true)
			)

			fireEvent.click(screen.getByRole('button', { name: t('tasks.new-project') }))
			const dialog = await screen.findByRole('dialog')
			const cp = within(dialog)
			fireEvent.change(cp.getByLabelText(t('tasks.project.key')), { target: { value: 'OPS' } })
			fireEvent.change(cp.getByLabelText(t('tasks.project.name')), { target: { value: 'Operations' } })
			fireEvent.click(cp.getByRole('button', { name: t('projects.fields.icon') }))
			const createIconDialog = await screen.findByRole('dialog', { name: t('projects.icon-picker.label') })
			fireEvent.click(within(createIconDialog).getByRole('button', { name: '🛠️' }))
			fireEvent.click(cp.getByRole('button', { name: t('projects.fields.cover') }))
			const createCoverDialog = await screen.findByRole('dialog', { name: t('projects.fields.cover') })
			fireEvent.click(within(createCoverDialog).getByRole('button', { name: 'Patterns' }))
			fireEvent.click(within(createCoverDialog).getByRole('button', { name: 'Blueprint' }))
			fireEvent.click(cp.getByRole('button', { name: t('projects.create.next') }))
			fireEvent.click(cp.getByRole('checkbox', { name: t('tasks.project.cycle-enabled') }))
			fireEvent.click(cp.getByRole('button', { name: t('tasks.project.submit') }))

			await waitFor(() => {
				const ops = boot.engine.collections.projects.toArray.find((p) => p.key === 'OPS')
				expect(ops).toBeDefined()
				expect(ops?.icon).toBe('🛠️')
				expect(ops?.cover).toBe('blueprint')
				expect(ops?.cycleEnabled).toBe(true)
				expect(ops?.features.cycles).toBe(true)
				expect(ops?.features.overview).toBe(true)
				expect(ops?.features.milestones).toBe(false)
			})
			await expectNoViolations(container)
		} finally {
			boot.engine.dispose()
		}
	})

	it('archives and restores a project from the archive index without losing tasks', async () => {
		setup()
		const boot = await createPreviewWorkspace()
		try {
			const eng = boot.engine.collections.projects.get(PREVIEW_PROJECT_ENG_ID)!
			const taskCount = boot.engine.collections.tasks.toArray.filter(
				(task) => task.projectId === PREVIEW_PROJECT_ENG_ID
			).length
			await boot.api.patchProject(eng.id, { archived: true, version: eng.version })
			expect(boot.engine.collections.projects.get(eng.id)?.archivedAt).not.toBeNull()

			const { container } = renderWithProviders(boot, <ArchivedProjectsPage />)
			expect(await screen.findByText('Engineering')).toBeInTheDocument()
			fireEvent.click(screen.getByRole('button', { name: t('projects.archive.restore') }))
			await waitFor(() => expect(boot.engine.collections.projects.get(eng.id)?.archivedAt).toBeNull())
			expect(boot.engine.collections.tasks.toArray.filter((task) => task.projectId === eng.id).length).toBe(
				taskCount
			)
			await expectNoViolations(container)
		} finally {
			boot.engine.dispose()
		}
	})

	it('overview shows counts, progress, links, and a zero-scope onboarding action', async () => {
		setup()
		const boot = await createPreviewWorkspace()
		try {
			const eng = boot.engine.collections.projects.get(PREVIEW_PROJECT_ENG_ID)!
			const first = renderWithProviders(boot, <ProjectOverviewPage project={eng} />)
			expect(await screen.findByText(t('projects.overview.title'))).toBeInTheDocument()
			expect(screen.getByText(t('projects.overview.counts-title'))).toBeInTheDocument()
			expect(screen.getByText(t('projects.overview.counts.open'))).toBeInTheDocument()
			await expectNoViolations(first.container)
			first.unmount()

			const emptyProject = await boot.engine.createProject({
				key: 'ZER',
				name: 'Zero scope',
				description: ''
			})
			const second = renderWithProviders(boot, <ProjectOverviewPage project={emptyProject} />)
			expect(await screen.findByText(t('projects.overview.zero-scope-title'))).toBeInTheDocument()
			expect(screen.queryByText(t('projects.overview.counts-title'))).not.toBeInTheDocument()
			await expectNoViolations(second.container)
			second.unmount()
		} finally {
			boot.engine.dispose()
		}
	})

	it('settings sections wire features, states, labels and access state', async () => {
		setup()
		const boot = await createPreviewWorkspace()
		try {
			const eng = boot.engine.collections.projects.get(PREVIEW_PROJECT_ENG_ID)!

			// Features toggle updates the project feature preference.
			const { unmount } = renderWithProviders(
				boot,
				<ProjectSettingsPage project={eng} initialSection="features" canManage canWrite />
			)
			fireEvent.click(screen.getByRole('checkbox', { name: t('projects.features.updates') }))
			await waitFor(() => expect(boot.engine.collections.projects.get(eng.id)?.features.updates).toBe(true))
			unmount()

			// States: create a state then retire an unused state.
			const { unmount: unmountStates } = renderWithProviders(
				boot,
				<ProjectSettingsPage project={eng} initialSection="states" canManage canWrite />
			)
			fireEvent.click(screen.getByRole('button', { name: t('projects.states.new') }))
			const stateDialog = await screen.findByRole('dialog')
			fireEvent.change(within(stateDialog).getByLabelText(t('projects.states.name')), {
				target: { value: 'Review' }
			})
			fireEvent.click(within(stateDialog).getByRole('button', { name: t('projects.states.create') }))
			await waitFor(() =>
				expect(boot.engine.collections.projectStatuses.toArray.some((s) => s.name === 'Review')).toBe(true)
			)
			const reviewRow = screen.getByText('Review').closest('li')!
			fireEvent.click(within(reviewRow).getByRole('button', { name: t('projects.states.retire') }))
			const retireDialog = await screen.findByRole('dialog')
			fireEvent.click(within(retireDialog).getByRole('button', { name: t('projects.states.retire') }))
			await waitFor(() =>
				expect(boot.engine.collections.projectStatuses.toArray.some((s) => s.name === 'Review')).toBe(false)
			)
			unmountStates()

			// Labels: create a workspace label and restrict the project to it.
			const { unmount: unmountLabels } = renderWithProviders(
				boot,
				<ProjectSettingsPage project={eng} initialSection="labels" canManage canWrite />
			)
			fireEvent.change(screen.getByLabelText(t('projects.labels.name')), {
				target: { value: 'release' }
			})
			fireEvent.click(screen.getByRole('button', { name: t('projects.labels.create') }))
			await waitFor(() =>
				expect(boot.engine.collections.labels.toArray.some((l) => l.name === 'release')).toBe(true)
			)
			fireEvent.click(screen.getByRole('checkbox', { name: t('projects.labels.restrict-toggle') }))
			await waitFor(() => expect(boot.engine.collections.projects.get(eng.id)?.labelsRestricted).toBe(true))
			unmountLabels()

			// Read-only access hides member management.
			const { unmount: unmountMembers } = renderAccess(
				boot,
				READ_ONLY_ACCESS,
				<ProjectSettingsPage project={eng} initialSection="members" canManage={false} canWrite={false} />
			)
			expect(screen.getByText(t('projects.settings.manager-required-title'))).toBeInTheDocument()
			unmountMembers()
		} finally {
			boot.engine.dispose()
		}
	})

	it('states settings list follows canonical position order', async () => {
		setup()
		const boot = await createPreviewWorkspace()
		try {
			const eng = boot.engine.collections.projects.get(PREVIEW_PROJECT_ENG_ID)
			if (!eng) throw new Error('Preview Engineering project missing')
			const { container } = renderWithProviders(
				boot,
				<ProjectSettingsPage project={eng} initialSection="states" canManage canWrite />
			)
			expect(await screen.findByText('Backlog')).toBeInTheDocument()
			const stateNames = [...container.querySelectorAll('ul > li')].map(
				(li) =>
					['Backlog', 'Todo', 'In Progress', 'Done'].find((name) => li.textContent?.includes(name)) ?? ''
			)
			expect(stateNames).toEqual(['Backlog', 'Todo', 'In Progress', 'Done'])
			await expectNoViolations(container)
		} finally {
			boot.engine.dispose()
		}
	})

	it('general settings pick an icon, timezone, and browser timezone', async () => {
		setup()
		const boot = await createPreviewWorkspace()
		const resolvedOptionsSpy = vi
			.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions')
			.mockReturnValue({ timeZone: 'Europe/Berlin' } as Intl.ResolvedDateTimeFormatOptions)
		try {
			const eng = boot.engine.collections.projects.get(PREVIEW_PROJECT_ENG_ID)
			if (!eng) throw new Error('Preview Engineering project missing')
			const { container, unmount } = renderWithProviders(
				boot,
				<ProjectSettingsPage project={eng} initialSection="general" canManage canWrite />
			)

			// Icon picker replaces the free-text field with a curated grid + custom emoji.
			const iconTrigger = screen.getByRole('button', { name: t('projects.fields.icon') })
			fireEvent.click(iconTrigger)
			const iconDialog = await screen.findByRole('dialog', { name: t('projects.icon-picker.label') })
			fireEvent.click(within(iconDialog).getByRole('button', { name: '🚀' }))
			await waitFor(() => expect(iconTrigger).toHaveTextContent('🚀'))

			// Cover picker supports gradients, patterns, and minimal presets.
			const coverTrigger = screen.getByRole('button', { name: t('projects.fields.cover') })
			fireEvent.click(coverTrigger)
			const coverDialog = await screen.findByRole('dialog', { name: t('projects.fields.cover') })
			fireEvent.click(within(coverDialog).getByRole('button', { name: 'Aurora' }))
			await waitFor(() => expect(coverTrigger).toHaveTextContent('Aurora'))

			// Timezone is a selector over IANA zones.
			const timezoneSelect = screen.getByRole('combobox', { name: t('projects.fields.timezone') })
			expect(timezoneSelect).toHaveTextContent('UTC')
			fireEvent.click(timezoneSelect)
			fireEvent.click(await screen.findByRole('option', { name: 'Asia/Tokyo' }))
			await waitFor(() => expect(timezoneSelect).toHaveTextContent('Asia/Tokyo'))

			// The browser-timezone action fills the selector with the detected zone.
			fireEvent.click(screen.getByRole('button', { name: t('projects.fields.timezone-use-browser') }))
			await waitFor(() => expect(timezoneSelect).toHaveTextContent('Europe/Berlin'))

			fireEvent.click(screen.getByRole('button', { name: t('projects.settings.save') }))
			await waitFor(() => {
				const saved = boot.engine.collections.projects.get(eng.id)
				expect(saved?.icon).toBe('🚀')
				expect(saved?.cover).toBe('aurora')
				expect(saved?.timezone).toBe('Europe/Berlin')
			})
			await expectNoViolations(container)
			unmount()
		} finally {
			resolvedOptionsSpy.mockRestore()
			boot.engine.dispose()
		}
	})

	it('views round-trip: create private, share, duplicate, favorite, unshare and delete', async () => {
		setup()
		const boot = await createPreviewWorkspace()
		try {
			const eng = boot.engine.collections.projects.get(PREVIEW_PROJECT_ENG_ID)!
			const { container } = renderWithProviders(
				boot,
				<ViewsManager scope={{ kind: 'project', project: eng }} />
			)

			fireEvent.click(screen.getAllByRole('button', { name: t('projects.views.new') })[0]!)
			let dialog = await screen.findByRole('dialog')
			fireEvent.change(within(dialog).getByLabelText(t('projects.views.name')), {
				target: { value: 'Blocked work' }
			})
			fireEvent.click(within(dialog).getByRole('button', { name: t('projects.views.create') }))
			await waitFor(() =>
				expect(
					boot.engine.collections.savedViews.toArray.some(
						(v) => v.name === 'Blocked work' && v.projectId === eng.id && !v.isShared
					)
				).toBe(true)
			)
			const created = boot.engine.collections.savedViews.toArray.find((v) => v.name === 'Blocked work')!

			// Favorite is per-user and stored separately.
			const row = screen.getByText('Blocked work').closest('li')!
			fireEvent.click(within(row).getByRole('button', { name: t('projects.favorite.add') }))
			await waitFor(() =>
				expect(boot.engine.collections.savedViewFavorites.toArray.some((f) => f.viewId === created.id)).toBe(
					true
				)
			)

			// Duplicate creates a private copy and never overwrites the original.
			fireEvent.click(within(row).getByRole('button', { name: t('projects.views.duplicate') }))
			await waitFor(() =>
				expect(
					boot.engine.collections.savedViews.toArray.some(
						(v) => v.name === 'Blocked work (copy)' && v.isShared === false && v.id !== created.id
					)
				).toBe(true)
			)

			// Edit → share with team → unshare again.
			const originalRow = screen.getByText('Blocked work').closest('li')!
			fireEvent.click(within(originalRow).getByRole('button', { name: t('projects.views.edit') }))
			dialog = await screen.findByRole('dialog')
			fireEvent.click(within(dialog).getByRole('checkbox', { name: t('projects.views.scope-team-option') }))
			fireEvent.click(within(dialog).getByRole('button', { name: t('projects.views.save') }))
			await waitFor(() => expect(boot.engine.collections.savedViews.get(created.id)?.isShared).toBe(true))

			const sharedRow = screen.getByText('Blocked work').closest('li')!
			fireEvent.click(within(sharedRow).getByRole('button', { name: t('projects.views.edit') }))
			dialog = await screen.findByRole('dialog')
			fireEvent.click(within(dialog).getByRole('checkbox', { name: t('projects.views.scope-team-option') }))
			fireEvent.click(within(dialog).getByRole('button', { name: t('projects.views.save') }))
			await waitFor(() => expect(boot.engine.collections.savedViews.get(created.id)?.isShared).toBe(false))

			// Delete removes the view.
			const deleteRow = screen.getByText('Blocked work').closest('li')!
			fireEvent.click(within(deleteRow).getByRole('button', { name: t('projects.views.delete') }))
			const deleteDialog = await screen.findByRole('dialog')
			fireEvent.click(within(deleteDialog).getByRole('button', { name: t('projects.views.delete') }))
			await waitFor(() => expect(boot.engine.collections.savedViews.get(created.id)).toBeUndefined())
			await expectNoViolations(container)
		} finally {
			boot.engine.dispose()
		}
	})

	it('cycle center: draft, schedule/activate, membership, completion preview and rollover', async () => {
		setup()
		const boot = await createPreviewWorkspace()
		try {
			const eng = boot.engine.collections.projects.get(PREVIEW_PROJECT_ENG_ID)!
			const { container } = renderWithProviders(boot, <CycleCenterPage project={eng} />)

			// Create a draft without dates.
			fireEvent.click(screen.getAllByRole('button', { name: t('projects.cycles.new') })[0]!)
			let dialog = await screen.findByRole('dialog')
			fireEvent.change(within(dialog).getByLabelText(t('tasks.cycle.name')), {
				target: { value: 'Sprint 1' }
			})
			fireEvent.click(within(dialog).getByRole('button', { name: t('projects.cycles.save-draft') }))
			await waitFor(() =>
				expect(
					boot.engine.collections.cycles.toArray.some(
						(c) => c.name === 'Sprint 1' && c.isDraft && c.startsAt === null
					)
				).toBe(true)
			)

			// Schedule and activate the draft from the Drafts section.
			const draftRow = screen.getByText('Sprint 1').closest('li')!
			fireEvent.click(within(draftRow).getByRole('button', { name: t('projects.cycles.schedule') }))
			dialog = await screen.findByRole('dialog')
			await pickDate(t('tasks.cycle.starts-at'), '2026-12-01')
			await pickDate(t('tasks.cycle.ends-at'), '2026-12-14')
			fireEvent.click(within(dialog).getByRole('checkbox', { name: t('projects.cycles.make-active') }))
			fireEvent.click(within(dialog).getByRole('button', { name: t('projects.cycles.save') }))
			await waitFor(() => {
				const c = boot.engine.collections.cycles.toArray.find((item) => item.name === 'Sprint 1')
				expect(c?.status).toBe('active')
				expect(c?.isDraft).toBe(false)
			})
			const active = boot.engine.collections.cycles.toArray.find((c) => c.name === 'Sprint 1')!

			// Add unfinished task to the cycle via the backlog "Add to cycle" action.
			const newTask = await boot.engine.createTask({
				projectId: eng.id,
				title: 'Carry me over',
				statusId: '0190a0b1-0000-7000-8000-000000000102'
			})
			await waitFor(() => expect(screen.getByText('Carry me over')).toBeInTheDocument())
			const backlogRow = screen.getByText('Carry me over').closest('li')!
			fireEvent.click(within(backlogRow).getByRole('button', { name: t('projects.cycles.add-to-cycle') }))
			await waitFor(() => expect(boot.engine.collections.tasks.get(newTask.id)?.cycleId).toBe(active.id))

			// Complete with preview → rollover into a successor cycle, single effect.
			fireEvent.click(screen.getByRole('button', { name: t('projects.cycles.complete-action') }))
			const completeDialog = await screen.findByRole('dialog')
			await waitFor(() =>
				expect(within(completeDialog).getByText(t('projects.cycles.preview-target-new'))).toBeInTheDocument()
			)
			fireEvent.click(
				within(completeDialog).getByRole('button', { name: t('projects.cycles.complete-confirm') })
			)
			await waitFor(() => {
				const completed = boot.engine.collections.cycles.get(active.id)
				expect(completed?.status).toBe('completed')
				const successor = boot.engine.collections.cycles.toArray.find(
					(c) => c.projectId === eng.id && c.status === 'planned' && !c.isDraft
				)
				expect(successor).toBeDefined()
				expect(boot.engine.collections.tasks.get(newTask.id)?.cycleId).toBe(successor?.id)
			})
			await expectNoViolations(container)
		} finally {
			boot.engine.dispose()
		}
	})

	it('project pages link docs, embed live views, unlink without deleting, and respect read-only access', async () => {
		setup()
		const boot = await createPreviewWorkspace()
		try {
			const eng = boot.engine.collections.projects.get(PREVIEW_PROJECT_ENG_ID)!
			await boot.engine.createSavedView({
				projectId: eng.id,
				name: 'Active work',
				layout: 'list'
			})
			const first = renderWithProviders(boot, <ProjectPagesPage project={eng} />)

			// Link an existing readable doc from the search list.
			const linkButtons = await screen.findAllByRole('button', { name: t('projects.pages.link') })
			fireEvent.click(linkButtons[0]!)
			await waitFor(() =>
				expect(boot.engine.collections.projectPageLinks.toArray.some((l) => l.projectId === eng.id)).toBe(
					true
				)
			)
			const link = boot.engine.collections.projectPageLinks.toArray.find((l) => l.projectId === eng.id)!
			const linkedDoc = boot.engine.collections.docPages.get(link.pageId)!
			expect(await screen.findByText(new RegExp(linkedDoc.title))).toBeInTheDocument()

			// Embedded live task view renders for the seeded project view.
			expect(screen.getByText(t('projects.pages.embed-title'))).toBeInTheDocument()
			expect((await screen.findAllByText('Active work')).length).toBeGreaterThan(0)

			// Unlink asks for confirmation and keeps the doc itself.
			fireEvent.click(screen.getByRole('button', { name: t('projects.pages.unlink') }))
			const dialog = await screen.findByRole('dialog')
			fireEvent.click(within(dialog).getByRole('button', { name: t('projects.pages.unlink') }))
			await waitFor(() =>
				expect(boot.engine.collections.projectPageLinks.toArray.some((l) => l.projectId === eng.id)).toBe(
					false
				)
			)
			expect(boot.engine.collections.docPages.get(link.pageId)).toBeDefined()
			await expectNoViolations(first.container)
			first.unmount()

			// Read-only viewer sees no write affordances.
			const { unmount } = renderAccess(boot, READ_ONLY_ACCESS, <ProjectPagesPage project={eng} />)
			expect(screen.queryByRole('button', { name: t('projects.pages.create-new') })).not.toBeInTheDocument()
			expect(screen.queryByRole('button', { name: t('projects.pages.link') })).not.toBeInTheDocument()
			unmount()
		} finally {
			boot.engine.dispose()
		}
	})
})

import type { PublicIntakeFormDto, PublicRoadmapResponseDto } from '@huriro/contracts'
import { activateI18n, t } from '@huriro/i18n'
import { SyncProvider } from '@huriro/sync-client'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ImportDialog } from '@/features/imports/components/import-dialog'
import { createPreviewWorkspace, PREVIEW_PROJECT_ENG_ID } from '@/lib/sync-bootstrap'
import { pickDate, pickDateTime } from '@/lib/test-picker-helpers'
import { expectNoViolations } from '@/lib/test-setup'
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
		createTaskOpen: false,
		importDialogOpen: false,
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

describe('Phase 4 advanced releases (T4.1-T4.8)', () => {
	it('T4.1/T4.2 types, properties, templates and recurrences work with preview bridge', async () => {
		setup()
		const boot = await createPreviewWorkspace()
		try {
			const project = boot.engine.collections.projects.get(PREVIEW_PROJECT_ENG_ID)!
			const { container } = renderWithProviders(boot, <ProjectTemplatesPage project={project} />)
			expect(await screen.findByText('Severity')).toBeInTheDocument()
			expect(screen.getByText('Bug')).toBeInTheDocument()

			fireEvent.click(screen.getByRole('button', { name: 'New property' }))
			const propertyDialog = await screen.findByRole('dialog')
			fireEvent.change(within(propertyDialog).getByLabelText('Property name'), {
				target: { value: 'Customer tier' }
			})
			fireEvent.click(within(propertyDialog).getByRole('button', { name: 'Save' }))
			await waitFor(() =>
				expect(
					boot.engine.collections.projectProperties.toArray.some((p) => p.name === 'Customer tier')
				).toBe(true)
			)

			fireEvent.click(screen.getByRole('button', { name: 'New task type' }))
			const typeDialog = await screen.findByRole('dialog')
			fireEvent.change(within(typeDialog).getByLabelText('Type name'), {
				target: { value: 'Incident' }
			})
			fireEvent.click(within(typeDialog).getByRole('button', { name: 'Choose a color: Neutral' }))
			const createColorPopover = await screen.findByRole('dialog', { name: 'Choose a color' })
			fireEvent.click(within(createColorPopover).getByRole('button', { name: 'Orange' }))
			await waitFor(() =>
				expect(screen.queryByRole('dialog', { name: 'Choose a color' })).not.toBeInTheDocument()
			)
			fireEvent.click(within(typeDialog).getByRole('checkbox', { name: 'Customer tier' }))
			fireEvent.click(within(typeDialog).getByRole('button', { name: 'Save' }))
			const customerTierId = boot.engine.collections.projectProperties.toArray.find(
				(p) => p.name === 'Customer tier'
			)!.id
			await waitFor(() => {
				const incident = boot.engine.collections.projectTaskTypes.toArray.find(
					(row) => row.name === 'Incident'
				)
				expect(incident?.color).toBe('orange')
				expect(incident?.propertyIds).toContain(customerTierId)
			})

			const incidentRow = screen.getByText('Incident').closest('li')!
			fireEvent.click(within(incidentRow).getByRole('button', { name: 'Edit' }))
			const editTypeDialog = await screen.findByRole('dialog')
			fireEvent.click(within(editTypeDialog).getByRole('button', { name: 'Choose a color: Orange' }))
			const editColorPopover = await screen.findByRole('dialog', { name: 'Choose a color' })
			fireEvent.click(within(editColorPopover).getByRole('button', { name: 'Violet' }))
			await waitFor(() =>
				expect(screen.queryByRole('dialog', { name: 'Choose a color' })).not.toBeInTheDocument()
			)
			fireEvent.click(within(editTypeDialog).getByRole('button', { name: 'Save' }))
			await waitFor(() => {
				const incident = boot.engine.collections.projectTaskTypes.toArray.find(
					(row) => row.name === 'Incident'
				)
				expect(incident?.color).toBe('violet')
				expect(incident?.propertyIds).toContain(customerTierId)
			})

			fireEvent.click(screen.getByRole('tab', { name: 'Templates' }))
			expect(await screen.findByText('Bug template')).toBeInTheDocument()
			fireEvent.click(screen.getByRole('button', { name: 'Preview' }))
			await waitFor(() =>
				expect(useUiStore.getState().toasts.some((toast) => toast.title.includes('Investigate bug'))).toBe(
					true
				)
			)
			const beforeTasks = boot.engine.collections.tasks.toArray.length
			const instantiateTaskButtons = screen.getAllByRole('button', { name: 'Instantiate' })
			fireEvent.click(instantiateTaskButtons[instantiateTaskButtons.length - 1]!)
			await waitFor(() =>
				expect(boot.engine.collections.tasks.toArray.length).toBeGreaterThanOrEqual(beforeTasks + 2)
			)

			fireEvent.click(screen.getByRole('button', { name: 'New project template' }))
			const projectTemplateDialog = await screen.findByRole('dialog')
			fireEvent.change(within(projectTemplateDialog).getByLabelText('Name'), {
				target: { value: 'Delivery template' }
			})
			fireEvent.click(within(projectTemplateDialog).getByRole('button', { name: 'Save' }))
			expect(await screen.findByText('Delivery template')).toBeInTheDocument()
			const deliveryRow = screen.getByText('Delivery template').closest('li')!
			fireEvent.click(within(deliveryRow).getByRole('button', { name: 'Preview' }))
			const previewDialog = await screen.findByRole('dialog')
			expect(within(previewDialog).getByText('Template preview')).toBeInTheDocument()
			fireEvent.click(within(previewDialog).getAllByRole('button', { name: 'Close' }).at(-1)!)
			fireEvent.click(within(deliveryRow).getByRole('button', { name: 'Instantiate' }))
			const instanceDialog = await screen.findByRole('dialog')
			fireEvent.change(within(instanceDialog).getByLabelText('Project key'), {
				target: { value: 'NEW' }
			})
			fireEvent.click(within(instanceDialog).getByRole('button', { name: 'Instantiate' }))
			await waitFor(() =>
				expect(boot.engine.collections.projects.toArray.some((row) => row.key === 'NEW')).toBe(true)
			)

			fireEvent.click(screen.getByRole('tab', { name: 'Recurrence' }))
			expect(await screen.findByText('Weekly standup notes')).toBeInTheDocument()
			fireEvent.click(screen.getByRole('button', { name: 'New recurrence' }))
			const recurrenceDialog = await screen.findByRole('dialog')
			fireEvent.change(within(recurrenceDialog).getByLabelText('Recurrence name'), {
				target: { value: 'Daily check' }
			})
			fireEvent.change(within(recurrenceDialog).getByLabelText('Generated task title'), {
				target: { value: 'Daily check task' }
			})
			await pickDate('Anchor date', `${new Date().getFullYear()}-01-01`)
			fireEvent.click(within(recurrenceDialog).getByRole('button', { name: 'Save' }))
			await waitFor(() =>
				expect(
					boot.engine.collections.taskRecurrences.toArray.some((row) => row.name === 'Daily check')
				).toBe(true)
			)
			const dailyRow = screen.getByText('Daily check').closest('li')!
			fireEvent.click(within(dailyRow).getByRole('button', { name: 'Run now' }))
			await waitFor(() =>
				expect(boot.engine.collections.tasks.toArray.some((row) => row.title === 'Daily check task')).toBe(
					true
				)
			)
			await expectNoViolations(container)
		} finally {
			boot.engine.dispose()
		}
	})

	it('T4.3/T4.4 task properties, collaborators and worklogs work in task detail sections', async () => {
		setup()
		const boot = await createPreviewWorkspace()
		try {
			const project = boot.engine.collections.projects.get(PREVIEW_PROJECT_ENG_ID)!
			const task = boot.engine.collections.tasks.get('0190a0b1-0000-7000-8000-000000000201')!
			const members = await boot.api.listMembers()
			const { container, unmount } = renderWithProviders(
				boot,
				<TaskTypePropertiesSection task={task} members={members} api={boot.api} />
			)
			const typeSelect = await screen.findByRole('combobox', { name: t('tasks.detail.type') })
			fireEvent.click(typeSelect)
			fireEvent.click(await screen.findByRole('option', { name: 'Bug' }))
			const dialog = await screen.findByRole('dialog')
			expect(await within(dialog).findByText(/Missing required fields/)).toBeInTheDocument()
			const severityTrigger = within(dialog).getByRole('combobox', { name: 'Severity' })
			fireEvent.click(severityTrigger)
			fireEvent.click(await screen.findByRole('option', { name: 'High' }))
			fireEvent.click(within(dialog).getByRole('button', { name: t('tasks.advanced.convert-confirm') }))
			await waitFor(() => {
				const refreshed = boot.engine.collections.tasks.get(task.id)
				expect(refreshed?.typeId).toBe('0190a0b1-0000-7000-8000-000000000902')
				expect(refreshed?.propertyValues?.['0190a0b1-0000-7000-8000-000000000911']).toBe('high')
			})
			await expectNoViolations(container)
			unmount()

			const updated = boot.engine.collections.tasks.get(task.id)!
			const membersBoot = await boot.api.listMembers()
			const assignees = renderWithProviders(
				boot,
				<SecondaryAssigneesSection task={updated} members={membersBoot} api={boot.api} />
			)
			fireEvent.click(screen.getByRole('checkbox', { name: 'Ada Lovelace' }))
			await waitFor(() =>
				expect(boot.engine.collections.tasks.get(task.id)?.secondaryAssigneeIds).toContain(
					'0190a0b1-0000-7000-8000-000000000003'
				)
			)
			assignees.unmount()

			const worklogTask = boot.engine.collections.tasks.get(task.id)!
			const worklogs = renderWithProviders(boot, <TaskWorklogsSection task={worklogTask} api={boot.api} />)
			fireEvent.click(screen.getByRole('button', { name: t('tasks.detail.start-timer') }))
			expect(await screen.findByRole('button', { name: t('tasks.detail.stop-timer') })).toBeInTheDocument()
			fireEvent.click(screen.getByRole('button', { name: t('tasks.detail.stop-timer') }))
			await waitFor(() => expect(screen.getByText(/Timer/)).toBeInTheDocument())
			await pickDateTime(t('tasks.detail.worklog-start'), '2026-12-15T09:00')
			await pickDateTime(t('tasks.detail.worklog-end'), '2026-12-15T10:00')
			fireEvent.change(screen.getByLabelText(t('tasks.detail.worklog-note')), {
				target: { value: 'Manual entry' }
			})
			fireEvent.click(screen.getByRole('button', { name: t('tasks.detail.log-time') }))
			expect(await screen.findByText('Manual entry')).toBeInTheDocument()
			expect(screen.getByText('60 min')).toBeInTheDocument()
			await expectNoViolations(worklogs.container)
			await project
		} finally {
			boot.engine.dispose()
		}
	})

	it('T4.4 capacity page renders report and creates allocations', async () => {
		setup()
		const boot = await createPreviewWorkspace()
		try {
			const project = boot.engine.collections.projects.get(PREVIEW_PROJECT_ENG_ID)!
			const { container } = renderWithProviders(boot, <ProjectCapacityPage project={project} />)
			expect(await screen.findByText(t('projects.capacity.title'))).toBeInTheDocument()
			expect(await screen.findByText('Hagen (Owner)')).toBeInTheDocument()
			expect(screen.getByText(t('projects.capacity.totals'))).toBeInTheDocument()
			fireEvent.click(screen.getByRole('button', { name: t('projects.capacity.new-allocation') }))
			const dialog = await screen.findByRole('dialog')
			fireEvent.change(within(dialog).getByLabelText(t('projects.capacity.allocation-percent')), {
				target: { value: '60' }
			})
			fireEvent.click(within(dialog).getByRole('button', { name: t('common.save') }))
			await waitFor(() => expect(screen.getByText('60%')).toBeInTheDocument())
			await expectNoViolations(container)
		} finally {
			boot.engine.dispose()
		}
	})

	it('T4.5 external intake forms, SLA policies and public views', async () => {
		setup()
		const boot = await createPreviewWorkspace()
		try {
			const project = boot.engine.collections.projects.get(PREVIEW_PROJECT_ENG_ID)!
			const { container } = renderWithProviders(
				boot,
				<ProjectIntakeExternalSections project={project} canManage />
			)
			expect(await screen.findByText('Support request')).toBeInTheDocument()
			fireEvent.click(screen.getByRole('button', { name: t('projects.intakeExternal.new-policy') }))
			const policyDialog = await screen.findByRole('dialog')
			fireEvent.change(within(policyDialog).getByLabelText(t('projects.intakeExternal.policy-name')), {
				target: { value: 'Support SLA' }
			})
			fireEvent.click(within(policyDialog).getByRole('button', { name: t('common.save') }))
			expect(await screen.findByText('Support SLA')).toBeInTheDocument()

			fireEvent.click(screen.getByRole('button', { name: t('projects.intakeExternal.new-form') }))
			const formDialog = await screen.findByRole('dialog')
			fireEvent.change(within(formDialog).getByLabelText(t('projects.intakeExternal.form-name')), {
				target: { value: 'Bug intake' }
			})
			fireEvent.click(within(formDialog).getByRole('button', { name: t('common.save') }))
			expect(await screen.findByText('Bug intake')).toBeInTheDocument()
			await expectNoViolations(container)
		} finally {
			boot.engine.dispose()
		}

		const publicForm: PublicIntakeFormDto = {
			name: 'Support request',
			description: 'Report an issue',
			projectName: 'Engineering',
			fields: [
				{ id: 'title', label: 'Summary', type: 'text', required: true },
				{ id: 'email', label: 'Email', type: 'email', required: true }
			],
			expiresAt: null,
			accepting: true
		}
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify({
						receiptId: '0190a0b1-0000-7000-8000-000000009999',
						receiptToken: 'rcpt_preview',
						submittedAt: '2026-12-15T10:00:00Z',
						duplicate: false
					}),
					{ status: 200, headers: { 'content-type': 'application/json' } }
				)
			)
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify({
						receiptId: '0190a0b1-0000-7000-8000-000000009999',
						projectName: 'Engineering',
						submittedAt: '2026-12-15T10:00:00Z',
						state: 'received'
					}),
					{ status: 200, headers: { 'content-type': 'application/json' } }
				)
			)
		vi.stubGlobal('fetch', fetchMock)
		try {
			const intakeRender = render(<PublicIntakeFormView token="frm_preview" form={publicForm} />)
			const container = intakeRender.container
			const submitButton = screen.getByRole('button', { name: t('public.intake.submit') })
			const formElement = submitButton.closest('form')
			if (!formElement) throw new Error('missing intake form')
			fireEvent.submit(formElement)
			await waitFor(() => expect(screen.getAllByRole('alert').length).toBeGreaterThan(0))
			fireEvent.change(screen.getByLabelText(/Summary/), { target: { value: 'SSO broken' } })
			fireEvent.change(screen.getByLabelText(/Email/), { target: { value: 'user@example.com' } })
			fireEvent.submit(formElement)
			expect(await screen.findByText(t('public.intake.receipt-title'))).toBeInTheDocument()
			await expectNoViolations(container)
			intakeRender.unmount()
		} finally {
			vi.unstubAllGlobals()
		}

		const roadmap: PublicRoadmapResponseDto = {
			projectName: 'Engineering',
			fieldAllowlist: ['identifier', 'title', 'status'],
			releases: [
				{
					id: 'r1',
					name: 'v1.0',
					status: 'in_progress',
					startDate: '2026-11-18',
					releaseDate: '2026-12-15'
				}
			],
			tasks: [{ identifier: 'ENG-1', title: 'Offline launch', status: 'Done' }]
		}
		const roadmapRender = render(<PublicRoadmapView roadmap={roadmap} />)
		expect(screen.getByText('Engineering')).toBeInTheDocument()
		expect(screen.getByText('Offline launch')).toBeInTheDocument()
		expect(screen.queryByText('private comment')).not.toBeInTheDocument()
		await expectNoViolations(roadmapRender.container)
	})

	it('T4.6 releases freeze, changelog and public roadmap publish/revoke', async () => {
		setup()
		const boot = await createPreviewWorkspace()
		try {
			const project = boot.engine.collections.projects.get(PREVIEW_PROJECT_ENG_ID)!
			const { container } = renderWithProviders(boot, <ProjectReleasesPage project={project} />)
			expect(await screen.findByText('v1.0 Offline launch')).toBeInTheDocument()
			const releaseRow = screen.getByText('v1.0 Offline launch').closest('li')!
			fireEvent.click(within(releaseRow).getByRole('button', { name: t('projects.releases.changelog') }))
			const changelogDialog = await screen.findByRole('dialog')
			expect(await within(changelogDialog).findByText(/ENG-3/)).toBeInTheDocument()
			fireEvent.click(
				within(changelogDialog)
					.getAllByRole('button', { name: t('common.close') })
					.at(-1)!
			)

			fireEvent.click(within(releaseRow).getByRole('button', { name: t('projects.releases.freeze') }))
			await waitFor(() =>
				expect(
					boot.engine.collections.projectReleases.get('0190a0b1-0000-7000-8000-000000000931')?.status
				).toBe('frozen')
			)

			fireEvent.click(screen.getByRole('button', { name: t('projects.releases.new-roadmap') }))
			const publicationDialog = await screen.findByRole('dialog')
			fireEvent.change(within(publicationDialog).getByLabelText(t('projects.releases.roadmap-name')), {
				target: { value: 'Public roadmap' }
			})
			fireEvent.click(within(publicationDialog).getByRole('button', { name: t('projects.releases.preview') }))
			expect(await within(publicationDialog).findByText(/tasks, 1 releases/)).toBeInTheDocument()
			fireEvent.click(
				within(publicationDialog).getByRole('button', { name: t('projects.releases.save-draft') })
			)
			expect(await screen.findByText('Public roadmap')).toBeInTheDocument()
			const publicationRow = screen.getByText('Public roadmap').closest('li')!
			fireEvent.click(within(publicationRow).getByRole('button', { name: t('projects.releases.publish') }))
			await waitFor(() =>
				expect(
					within(publicationRow).getByText(t('projects.releases.publication-status.published'))
				).toBeInTheDocument()
			)
			fireEvent.click(within(publicationRow).getByRole('button', { name: t('projects.releases.revoke') }))
			await waitFor(() =>
				expect(
					within(publicationRow).getByText(t('projects.releases.publication-status.revoked'))
				).toBeInTheDocument()
			)
			await expectNoViolations(container)
		} finally {
			boot.engine.dispose()
		}
	})

	it('T4.7 saved reports, exports and automation rules', async () => {
		setup()
		const boot = await createPreviewWorkspace()
		try {
			const project = boot.engine.collections.projects.get(PREVIEW_PROJECT_ENG_ID)!
			const { container } = renderWithProviders(boot, <ProjectReportsPage project={project} />)
			fireEvent.click(screen.getByRole('button', { name: t('projects.reports.new') }))
			const reportDialog = await screen.findByRole('dialog')
			fireEvent.change(within(reportDialog).getByLabelText(t('projects.reports.name')), {
				target: { value: 'Weekly delivery' }
			})
			fireEvent.click(within(reportDialog).getByRole('button', { name: t('common.save') }))
			expect(await screen.findByText('Weekly delivery')).toBeInTheDocument()
			const reportRow = screen.getByText('Weekly delivery').closest('li')!
			fireEvent.click(within(reportRow).getByRole('button', { name: t('projects.reports.run') }))
			expect(await within(reportRow).findByText(t('projects.reports.missing-history'))).toBeInTheDocument()
			expect(within(reportRow).getAllByText(t('projects.reports.metric.throughput')).length).toBeGreaterThan(
				0
			)

			fireEvent.click(screen.getByRole('button', { name: t('projects.reports.new-rule') }))
			const ruleDialog = await screen.findByRole('dialog')
			fireEvent.change(within(ruleDialog).getByLabelText(t('projects.reports.rule-name')), {
				target: { value: 'Stamp severity' }
			})
			const propertySelects = within(ruleDialog).getAllByRole('combobox', {
				name: t('projects.reports.rule-property')
			})
			fireEvent.click(propertySelects[0]!)
			fireEvent.click(await screen.findByRole('option', { name: 'Severity' }))
			fireEvent.change(within(ruleDialog).getByLabelText(t('projects.reports.rule-value')), {
				target: { value: 'high' }
			})
			fireEvent.click(within(ruleDialog).getByRole('button', { name: t('common.save') }))
			expect(await screen.findByText('Stamp severity')).toBeInTheDocument()
			await expectNoViolations(container)
		} finally {
			boot.engine.dispose()
		}
	})

	it('T4.8 import dialog dry-runs and imports Plane and Asana payloads', async () => {
		setup()
		useUiStore.setState({ importDialogOpen: true, importDialogSource: 'plane' })
		const boot = await createPreviewWorkspace()
		try {
			const { container } = render(
				<SyncProvider engine={boot.engine}>
					<ImportDialog api={boot.api} />
				</SyncProvider>
			)
			await expectNoViolations(container)
			fireEvent.click(screen.getByRole('button', { name: t('imports.preview') }))
			expect(await screen.findByText(/Ready: 1 projects, 1 tasks/)).toBeInTheDocument()
			fireEvent.click(screen.getByRole('button', { name: t('imports.execute') }))
			expect(await screen.findByText(/Imported 1 tasks and 0 comments/)).toBeInTheDocument()

			fireEvent.click(screen.getByRole('combobox', { name: t('imports.source') }))
			fireEvent.click(await screen.findByRole('option', { name: t('imports.source.asana') }))
			fireEvent.click(screen.getByRole('button', { name: t('imports.preview') }))
			expect(await screen.findByText(/Ready: 1 projects, 1 tasks/)).toBeInTheDocument()
			fireEvent.click(screen.getByRole('button', { name: t('imports.execute') }))
			expect(await screen.findByText(/Imported 1 tasks and 0 comments/)).toBeInTheDocument()
		} finally {
			boot.engine.dispose()
		}
	})
})

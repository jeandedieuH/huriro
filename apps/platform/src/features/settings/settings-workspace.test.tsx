import { activateI18n } from '@huriro/i18n'
import { HuriroSyncEngine, MemoryReplicaStorage, SyncProvider, type SyncTransport } from '@huriro/sync-client'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { createPreviewSeedSnapshot } from '@/lib/preview-workspace'
import { createPreviewWorkspace } from '@/lib/sync-bootstrap'
import { expectNoViolations } from '@/lib/test-setup'
import { WorkspaceProvider } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'
import { AppearanceSettingsPanel } from './components/appearance-settings-panel'
import { GeneralSettingsPanel } from './components/general-settings-panel'
import { ImportsSettingsPanel } from './components/imports-settings-panel'
import { MembersSettingsPanel } from './components/members-settings-panel'
import { NotificationsSettingsPanel } from './components/notifications-settings-panel'
import { SettingsSidebarNav } from './components/settings-sidebar-nav'
import { SettingsWorkspace } from './components/settings-workspace'

activateI18n('en')

describe('Settings Workspace redesign', () => {
	beforeEach(() => {
		document.documentElement.classList.remove('dark')
		useUiStore.setState({
			destination: 'settings',
			settingsSection: 'general',
			theme: 'light',
			density: 'comfortable',
			shortcutsEnabled: true,
			importDialogOpen: false,
			importDialogSource: 'linear'
		})
	})

	afterEach(() => {
		cleanup()
		document.documentElement.classList.remove('dark')
	})

	it('renders only the active section instead of stacking all panels and passes axe', async () => {
		const boot = await createPreviewWorkspace()
		try {
			const { container } = render(
				<WorkspaceProvider boot={boot}>
					<SyncProvider engine={boot.engine}>
						<SettingsWorkspace />
					</SyncProvider>
				</WorkspaceProvider>
			)

			expect(screen.getByRole('heading', { level: 1, name: 'General' })).toBeInTheDocument()
			expect(screen.getByText('Workspace profile')).toBeInTheDocument()
			expect(screen.queryByText('Outbound webhooks')).not.toBeInTheDocument()
			expect(screen.queryByText('Notification preferences')).not.toBeInTheDocument()

			await expectNoViolations(container)
		} finally {
			boot.engine.dispose()
		}
	})

	it('filters sidebar sections, activates matching section on Enter, clears on Escape, and marks aria-current', async () => {
		const boot = await createPreviewWorkspace()
		try {
			const { container } = render(
				<TooltipProvider>
					<WorkspaceProvider boot={boot}>
						<SyncProvider engine={boot.engine}>
							<SettingsSidebarNav />
						</SyncProvider>
					</WorkspaceProvider>
				</TooltipProvider>
			)

			expect(screen.getByRole('button', { name: 'General' })).toHaveAttribute('aria-current', 'page')
			expect(screen.getByRole('button', { name: 'Members & roles' })).toBeEnabled()

			const filterInput = screen.getByLabelText('Filter settings sections') as HTMLInputElement
			fireEvent.change(filterInput, { target: { value: 'webhook' } })

			expect(screen.getByRole('button', { name: 'Webhooks' })).toBeInTheDocument()
			expect(screen.queryByRole('button', { name: 'General' })).not.toBeInTheDocument()

			fireEvent.keyDown(filterInput, { key: 'Enter' })
			expect(useUiStore.getState().settingsSection).toBe('webhooks')

			fireEvent.keyDown(filterInput, { key: 'Escape' })
			expect(filterInput.value).toBe('')
			expect(screen.getByRole('button', { name: 'General' })).toBeInTheDocument()

			await expectNoViolations(container)
		} finally {
			boot.engine.dispose()
		}
	})

	it('displays workspace members, filters by search, and renders the role capabilities matrix cleanly', async () => {
		const boot = await createPreviewWorkspace()
		try {
			const { container } = render(
				<WorkspaceProvider boot={boot}>
					<MembersSettingsPanel />
				</WorkspaceProvider>
			)

			expect(await screen.findByText('Hagen (Owner)')).toBeInTheDocument()
			expect(screen.getByText('Ada Lovelace')).toBeInTheDocument()
			expect(screen.getByRole('heading', { level: 2, name: 'Role capabilities' })).toBeInTheDocument()

			const searchInput = screen.getByLabelText('Filter by name, email, or role…')
			fireEvent.change(searchInput, { target: { value: 'ada' } })

			expect(screen.getByText('Ada Lovelace')).toBeInTheDocument()
			expect(screen.queryByText('Hagen (Owner)')).not.toBeInTheDocument()

			fireEvent.change(searchInput, { target: { value: 'nonexistent-member' } })
			expect(screen.getByText('No members match your filter.')).toBeInTheDocument()

			await expectNoViolations(container)
		} finally {
			boot.engine.dispose()
		}
	})

	it('switches theme, interface density, and single-key shortcut preference with zero axe violations', async () => {
		const { container } = render(<AppearanceSettingsPanel />)

		fireEvent.click(screen.getByRole('button', { name: /Dark/i }))
		expect(useUiStore.getState().theme).toBe('dark')
		expect(document.documentElement.classList.contains('dark')).toBe(true)

		fireEvent.click(screen.getByRole('button', { name: /Compact/i }))
		expect(useUiStore.getState().density).toBe('compact')

		fireEvent.click(screen.getByRole('checkbox', { name: 'Enable single-key shortcuts' }))
		expect(useUiStore.getState().shortcutsEnabled).toBe(false)

		await expectNoViolations(container)
	})

	it('opens the import dialog preselected to the clicked source in ImportsSettingsPanel', async () => {
		const { container } = render(<ImportsSettingsPanel />)

		fireEvent.click(screen.getByRole('button', { name: /Import from Slack JSON export/i }))
		expect(useUiStore.getState().importDialogOpen).toBe(true)
		expect(useUiStore.getState().importDialogSource).toBe('slack')

		await expectNoViolations(container)
	})

	it('shows GeneralSettingsPanel metrics and dismisses billing status banner in SettingsWorkspace', async () => {
		const boot = await createPreviewWorkspace(undefined, { mode: 'cloud' })
		let dismissed = false
		try {
			useUiStore.setState({ settingsSection: 'billing' })
			const { container } = render(
				<WorkspaceProvider boot={boot}>
					<SyncProvider engine={boot.engine}>
						<SettingsWorkspace
							billingStatus="success"
							onDismissBillingStatus={() => {
								dismissed = true
							}}
						/>
					</SyncProvider>
				</WorkspaceProvider>
			)

			expect(screen.getByText('Payment received')).toBeInTheDocument()
			fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
			expect(dismissed).toBe(true)

			await waitFor(
				() => {
					expect(
						screen.getByRole('heading', { level: 2, name: 'Billing & subscription' })
					).toBeInTheDocument()
				},
				{ timeout: 5000 }
			)
			await expectNoViolations(container)

			const generalRender = render(
				<WorkspaceProvider boot={boot}>
					<SyncProvider engine={boot.engine}>
						<GeneralSettingsPanel />
					</SyncProvider>
				</WorkspaceProvider>
			)
			expect(generalRender.getByText('Open tasks')).toBeInTheDocument()
			expect(generalRender.getByRole('button', { name: 'Force resync' })).toBeInTheDocument()
			await expectNoViolations(generalRender.container)
			generalRender.unmount()
		} finally {
			boot.engine.dispose()
		}
	})

	it('renders email delivery status, toggles instant email alerts, and sends a test email with zero axe violations', async () => {
		const boot = await createPreviewWorkspace()
		try {
			const { container } = render(
				<WorkspaceProvider boot={boot}>
					<NotificationsSettingsPanel />
				</WorkspaceProvider>
			)

			expect(await screen.findByText('Outbound email delivery')).toBeInTheDocument()
			expect(screen.getByText('Configured')).toBeInTheDocument()

			const instantCheckbox = screen.getByRole('checkbox', {
				name: /Send instant email alerts for @mentions/i
			})
			expect(instantCheckbox).toBeChecked()
			fireEvent.click(instantCheckbox)
			fireEvent.click(screen.getByRole('button', { name: 'Save preferences' }))

			await waitFor(async () => {
				const prefs = await boot.api.getNotificationPreferences()
				expect(prefs.emailInstantEnabled).toBe(false)
			})

			const recipientInput = screen.getByLabelText('Test recipient (optional)')
			fireEvent.change(recipientInput, { target: { value: 'alerts@example.com' } })
			fireEvent.click(screen.getByRole('button', { name: 'Send test email' }))

			expect(await screen.findByText('Test email sent to alerts@example.com via resend.')).toBeInTheDocument()
			await expectNoViolations(container)
		} finally {
			boot.engine.dispose()
		}
	})

	it('submits workspace member invitation and shows delivery status in MembersSettingsPanel', async () => {
		const boot = await createPreviewWorkspace(undefined, { mode: 'cloud' })
		try {
			const { container } = render(
				<WorkspaceProvider boot={boot}>
					<MembersSettingsPanel />
				</WorkspaceProvider>
			)

			expect(await screen.findByText('Invite teammate')).toBeInTheDocument()
			const emailInput = screen.getByLabelText('Work email')
			fireEvent.change(emailInput, { target: { value: 'teammate@example.com' } })
			fireEvent.click(screen.getByRole('button', { name: 'Send invitation' }))

			expect(
				await screen.findByText('Invitation email sent to teammate@example.com via emailit.')
			).toBeInTheDocument()
			await expectNoViolations(container)
		} finally {
			boot.engine.dispose()
		}
	})
	it('warns with a shareable token when invitation email delivery fails (distinct from not_configured)', async () => {
		const boot = await createPreviewWorkspace()
		try {
			// Simulate the server reporting a configured provider whose delivery failed.
			boot.api.createInvitation = async () => ({
				id: 'inv_failed',
				token: 'tok_manual_share',
				resent: false,
				emailStatus: 'failed',
				emailProvider: 'smtp'
			})

			render(
				<WorkspaceProvider boot={boot}>
					<MembersSettingsPanel />
				</WorkspaceProvider>
			)

			expect(await screen.findByText('Invite teammate')).toBeInTheDocument()
			fireEvent.change(screen.getByLabelText('Work email'), { target: { value: 'teammate@example.com' } })
			fireEvent.click(screen.getByRole('button', { name: 'Send invitation' }))

			// The failure copy names the provider and still hands over the manual token —
			// never the neutral "no provider configured" phrasing.
			expect(
				await screen.findByText(
					/Invitation created for teammate@example.com, but the invitation email could not be sent via smtp/
				)
			).toBeInTheDocument()
			expect(screen.getByText(/tok_manual_share/)).toBeInTheDocument()
			expect(screen.queryByText(/No outbound email provider is configured/)).not.toBeInTheDocument()
		} finally {
			boot.engine.dispose()
		}
	})

	it('shows the manual-sharing info notice when no email provider is configured', async () => {
		const boot = await createPreviewWorkspace()
		try {
			boot.api.createInvitation = async () => ({
				id: 'inv_manual',
				token: 'tok_manual_share',
				resent: false,
				emailStatus: 'not_configured',
				emailProvider: 'noop'
			})

			render(
				<WorkspaceProvider boot={boot}>
					<MembersSettingsPanel />
				</WorkspaceProvider>
			)

			expect(await screen.findByText('Invite teammate')).toBeInTheDocument()
			fireEvent.change(screen.getByLabelText('Work email'), { target: { value: 'teammate@example.com' } })
			fireEvent.click(screen.getByRole('button', { name: 'Send invitation' }))

			expect(await screen.findByText(/No outbound email provider is configured/)).toBeInTheDocument()
			expect(screen.queryByText(/could not be sent via/)).not.toBeInTheDocument()
		} finally {
			boot.engine.dispose()
		}
	})

	it('GeneralSettingsPanel Force resync triggers an authoritative full snapshot resync', async () => {
		const previewBoot = await createPreviewWorkspace()
		const seed = createPreviewSeedSnapshot()
		let snapshotCalls = 0
		const transport: SyncTransport = {
			async fetchSnapshot() {
				snapshotCalls += 1
				return seed
			},
			async fetchChanges(since) {
				return {
					changes: [],
					nextCursor: since,
					hasMore: false,
					serverTime: new Date().toISOString()
				}
			},
			async sendBatch() {
				return { cursor: seed.cursor, results: [] }
			}
		}
		const engine = new HuriroSyncEngine({
			workspaceId: previewBoot.engine.workspaceId,
			currentUserId: previewBoot.currentUserId,
			storage: new MemoryReplicaStorage(),
			transport
		})
		await engine.bootstrap()
		previewBoot.engine.dispose()
		expect(snapshotCalls).toBe(1)

		try {
			render(
				<WorkspaceProvider boot={{ ...previewBoot, engine }}>
					<SyncProvider engine={engine}>
						<GeneralSettingsPanel />
					</SyncProvider>
				</WorkspaceProvider>
			)
			fireEvent.click(screen.getByRole('button', { name: 'Force resync' }))
			await waitFor(() => expect(snapshotCalls).toBe(2))
		} finally {
			engine.dispose()
		}
	})
})

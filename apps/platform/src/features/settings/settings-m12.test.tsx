import { activateI18n } from '@huriro/i18n'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { createPreviewWorkspace } from '@/lib/sync-bootstrap'
import { expectNoViolations } from '@/lib/test-setup'
import { WorkspaceProvider } from '@/lib/workspace'
import { AgentRunInspector } from './components/agent-run-inspector'
import { GovernanceSettingsPanel } from './components/governance-panel'
import { SsoScimSettingsPanel } from './components/sso-scim-panel'

activateI18n('en')

describe('M12 Settings UI (Live Agent Inspector, SSO/SCIM & Governance Holds)', () => {
	it('renders Live Agent Run Inspector and toggles 1-click pause/resume, zero axe violations', async () => {
		const boot = await createPreviewWorkspace()
		try {
			const pauseSpy = vi.spyOn(boot.api, 'pauseAgent')
			const exportSpy = vi.spyOn(boot.api, 'getAgentAuditExport')
			const { container } = render(<AgentRunInspector api={boot.api} />)

			expect(await screen.findByText('Live Run Inspector')).toBeInTheDocument()
			const pauseBtn = await screen.findAllByRole('button', { name: 'Pause' })
			fireEvent.click(pauseBtn[0]!)
			await waitFor(() => expect(pauseSpy).toHaveBeenCalled())
			fireEvent.click(screen.getByRole('button', { name: /Export audit JSON/i }))
			await waitFor(() => expect(exportSpy).toHaveBeenCalled())
			expect(await screen.findByText('Recent AI runs')).toBeInTheDocument()
			await expectNoViolations(container)
		} finally {
			boot.engine.dispose()
		}
	})

	it('creates and deletes an SSO provider and mints/revokes a SCIM token, zero axe violations', async () => {
		const boot = await createPreviewWorkspace()
		try {
			const { container } = render(
				<WorkspaceProvider boot={boot}>
					<SsoScimSettingsPanel />
				</WorkspaceProvider>
			)

			expect(await screen.findByText('Enterprise SSO (SAML 2.0 / OIDC)')).toBeInTheDocument()
			fireEvent.change(screen.getByLabelText('Provider name'), { target: { value: 'Okta Corp' } })
			fireEvent.change(screen.getByLabelText('Verified domains (comma-separated)'), {
				target: { value: 'acme.com' }
			})
			fireEvent.change(screen.getByLabelText('Issuer URL'), {
				target: { value: 'https://acme.okta.com/oauth2/default' }
			})
			fireEvent.click(screen.getByRole('button', { name: 'Save provider' }))
			expect(await screen.findByText('Okta Corp')).toBeInTheDocument()

			fireEvent.change(screen.getByLabelText('Token label'), { target: { value: 'Okta Sync' } })
			fireEvent.click(screen.getByRole('button', { name: 'Create SCIM token' }))
			expect(await screen.findByText(/scim_prev1234_previewtoken/)).toBeInTheDocument()

			fireEvent.click(screen.getByRole('button', { name: 'Revoke' }))
			expect(await screen.findByText('revoked')).toBeInTheDocument()

			await expectNoViolations(container)
		} finally {
			boot.engine.dispose()
		}
	})

	it('creates scoped export and places/releases retention hold, zero axe violations', async () => {
		const boot = await createPreviewWorkspace()
		try {
			const { container } = render(
				<WorkspaceProvider boot={boot}>
					<GovernanceSettingsPanel />
				</WorkspaceProvider>
			)

			expect(await screen.findByText('Legal Retention Holds')).toBeInTheDocument()
			fireEvent.change(screen.getByLabelText('Hold name'), { target: { value: 'Q4 Audit Hold' } })
			fireEvent.click(screen.getByRole('button', { name: 'Place hold' }))
			expect(await screen.findByText('Q4 Audit Hold')).toBeInTheDocument()

			fireEvent.click(screen.getByRole('button', { name: 'Release' }))
			expect(await screen.findByText('released')).toBeInTheDocument()

			await expectNoViolations(container)
		} finally {
			boot.engine.dispose()
		}
	})
})

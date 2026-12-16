import type { PlatformAdminRole } from '@huriro/domain'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { BootstrapSetupCard } from '@/components/auth/bootstrap-setup-card'
import { MiniBarChart } from '@/components/charts/bar-chart'
import { Sparkline } from '@/components/charts/sparkline'
import { type AdminColumnDef, DataTable } from '@/components/data/data-table'
import { WorkspaceDrawer } from '@/components/drawers/workspace-drawer'
import { ConfirmActionDialog } from '@/components/security/confirm-action-dialog'
import { formatBytes, formatUsdCents } from '@/lib/format'
import { expectNoViolations } from '@/lib/test-setup'
import AcceptInvitePage from '@/pages/accept-invite-page'
import AiModelsPage from '@/pages/ai-models-page'
import AiSettingsPage from '@/pages/ai-settings-page'
import { SignInPage } from '@/pages/sign-in-page'

describe('apps/admin core UI & accessibility', () => {
	it('formats currency and byte counters accurately', () => {
		expect(formatUsdCents(1000)).toBe('$10')
		expect(formatUsdCents(1250)).toBe('$12.50')
		expect(formatBytes(0)).toBe('0 B')
		expect(formatBytes(1_073_741_824)).toBe('1.0 GB')
	})

	it('SignInPage renders HURIRO CLOUD ADMIN badge and inline TOTP MFA enrollment with zero axe violations', async () => {
		const { container } = render(
			<SignInPage blockedCode="mfa_required" initialPassword="secret-password" onAuthenticated={() => {}} />
		)
		expect(screen.getByText('HURIRO CLOUD ADMIN')).toBeInTheDocument()
		await waitFor(() => {
			expect(screen.getByText('Two-Factor Authentication Required')).toBeInTheDocument()
		})
		expect(screen.getByRole('button', { name: /Generate Authenticator QR/i })).toBeEnabled()
		await expectNoViolations(container)
	})

	it('BootstrapSetupCard validates matching passwords and renders with zero axe violations', async () => {
		const user = userEvent.setup()
		const { container } = render(
			<BootstrapSetupCard hasBootstrapToken onCompleted={() => {}} onSwitchToSignIn={() => {}} />
		)
		await user.type(screen.getByLabelText(/One-Time Bootstrap Token/i), 'bootstrap-token-1234567890')
		await user.type(screen.getByLabelText(/Full Name/i), 'Platform Lead')
		await user.type(screen.getByLabelText(/Staff Email/i), 'ops@huriro.xyz')
		await user.type(screen.getByLabelText(/^Password/i), 'StrongPass123!')
		await user.type(screen.getByLabelText(/Confirm Password/i), 'DifferentPass!')
		await user.click(screen.getByRole('button', { name: /Create Super Admin/i }))
		expect(screen.getByRole('alert')).toHaveTextContent('Passwords do not match')
		await expectNoViolations(container)
	})

	it('AcceptInvitePage renders invite preview and form with zero axe violations', async () => {
		const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
			new Response(
				JSON.stringify({
					email: 'staff@huriro.xyz',
					role: 'support',
					expiresAt: '2026-12-20T12:00:00.000Z',
					userExists: false
				}),
				{ status: 200, headers: { 'content-type': 'application/json' } }
			)
		)
		try {
			const { container } = render(
				<AcceptInvitePage token="invite-token-1234567890" onAccepted={() => {}} onBackToSignIn={() => {}} />
			)
			await waitFor(() => {
				expect(screen.getByText('staff@huriro.xyz')).toBeInTheDocument()
			})
			expect(screen.getByLabelText(/Full Name/i)).toBeInTheDocument()
			await expectNoViolations(container)
		} finally {
			fetchSpy.mockRestore()
		}
	})

	it('ConfirmActionDialog enforces 8+ char audit reason and typed confirmation phrase', async () => {
		const user = userEvent.setup()
		const onConfirm = vi.fn()
		render(
			<ConfirmActionDialog
				open
				onOpenChange={() => {}}
				title="Suspend acme-corp"
				description="Suspends tenant requests"
				confirmLabel="Suspend"
				confirmPhrase="acme-corp"
				isTier1
				onConfirm={onConfirm}
			/>
		)

		const submitBtn = screen.getByRole('button', { name: 'Suspend' })
		expect(submitBtn).toBeDisabled()

		await user.type(screen.getByLabelText(/Audit reason/i), 'short')
		await user.type(screen.getByLabelText(/Type/i), 'acme-corp')
		expect(submitBtn).toBeDisabled()

		await user.clear(screen.getByLabelText(/Audit reason/i))
		await user.type(screen.getByLabelText(/Audit reason/i), 'Security ticket INC-4021')
		expect(submitBtn).toBeEnabled()

		await user.click(submitBtn)
		expect(onConfirm).toHaveBeenCalledWith('Security ticket INC-4021')
	})

	it('DataTable and SVG charts render cleanly with zero axe violations', async () => {
		interface Row {
			readonly id: string
			readonly slug: string
			readonly seats: number
		}
		const cols: AdminColumnDef<Row>[] = [
			{ accessorKey: 'slug', header: 'Slug' },
			{ accessorKey: 'seats', header: 'Seats' }
		]
		const { container } = render(
			<div className="space-y-4">
				<Sparkline data={[2, 5, 4, 9]} label="Signups sparkline" />
				<MiniBarChart
					data={[
						{ label: '2026-12-01', primary: 4, secondary: 2 },
						{ label: '2026-12-02', primary: 7, secondary: 3 }
					]}
					ariaLabel="Acquisition trend"
					primaryLabel="Users"
					secondaryLabel="Workspaces"
				/>
				<DataTable data={[{ id: '1', slug: 'acme', seats: 12 }]} columns={cols} />
			</div>
		)
		expect(screen.getByText('acme')).toBeInTheDocument()
		await expectNoViolations(container)
	})

	it('WorkspaceDrawer exposes Limit Exemption controls only to super_admin with slug confirmation', async () => {
		const wsDetail = {
			id: '01950000-0000-7000-8000-000000000099',
			slug: 'acme-corp',
			name: 'Acme Corp',
			plan: 'free',
			createdAt: '2026-01-01T00:00:00.000Z',
			deletedAt: null,
			suspendedAt: null,
			suspendedReason: null,
			suspendedBy: null,
			allowExportWhenSuspended: false,
			limitsExempt: false,
			limitsExemptAt: null,
			limitsExemptExpiresAt: null,
			limitsExemptReason: null,
			limitsExemptBy: null,
			seatCount: 3,
			pendingInvitesCount: 0,
			storageBytes: 1024,
			activeRetentionHoldsCount: 0,
			subscription: null,
			meetingsAddon: null,
			aiAddon: null,
			owners: []
		}
		const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
			async () =>
				new Response(JSON.stringify(wsDetail), {
					status: 200,
					headers: { 'content-type': 'application/json' }
				})
		)
		try {
			const billingRole: PlatformAdminRole = 'billing_ops'
			const superRole: PlatformAdminRole = 'super_admin'
			const billingClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
			const billingView = render(
				<QueryClientProvider client={billingClient}>
					<WorkspaceDrawer workspaceId={wsDetail.id} role={billingRole} onClose={() => {}} />
				</QueryClientProvider>
			)
			await waitFor(() => {
				expect(screen.getByText('Acme Corp')).toBeInTheDocument()
			})
			expect(screen.queryByRole('button', { name: /Grant Limit Exemption/i })).not.toBeInTheDocument()
			billingView.unmount()

			const superClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
			const user = userEvent.setup()
			const { container } = render(
				<QueryClientProvider client={superClient}>
					<WorkspaceDrawer workspaceId={wsDetail.id} role={superRole} onClose={() => {}} />
				</QueryClientProvider>
			)
			await waitFor(() => {
				expect(screen.getByRole('button', { name: /Grant Limit Exemption/i })).toBeInTheDocument()
			})
			await user.click(screen.getByRole('button', { name: /Grant Limit Exemption/i }))
			expect(screen.getByText(/Exempt acme-corp from limits/i)).toBeInTheDocument()
			expect(screen.getByLabelText(/Type/i)).toBeInTheDocument()
			await expectNoViolations(container)
		} finally {
			fetchSpy.mockRestore()
		}
	})

	it('AI models and AI controls pages render metadata-only surfaces with zero axe violations', async () => {
		const posture = {
			userId: '01950000-0000-7000-8000-000000000001',
			email: 'ops@huriro.xyz',
			displayName: 'Platform Lead',
			role: 'super_admin',
			permissions: ['ai.read', 'ai.write'],
			mfaEnabled: true,
			passkeyCount: 0,
			stepUpExpiresAt: null
		}
		const models = {
			chatModels: [
				{
					tier: 'fast',
					gatewayModelId: 'google/gemini-2.5-flash',
					label: 'Fast',
					description: 'Quick edits.',
					estimatedUsdMicrosPer1kChars: 400,
					active: true,
					updatedBy: null,
					updatedAt: '2026-12-16T00:00:00.000Z'
				},
				{
					tier: 'balanced',
					gatewayModelId: 'anthropic/claude-sonnet-4.5',
					label: 'Balanced',
					description: 'Balanced.',
					estimatedUsdMicrosPer1kChars: 2500,
					active: true,
					updatedBy: null,
					updatedAt: '2026-12-16T00:00:00.000Z'
				},
				{
					tier: 'deep',
					gatewayModelId: 'anthropic/claude-opus-4.5',
					label: 'Deep',
					description: 'Deep.',
					estimatedUsdMicrosPer1kChars: 8000,
					active: true,
					updatedBy: null,
					updatedAt: '2026-12-16T00:00:00.000Z'
				}
			],
			embeddingModels: [
				{
					id: 'openai/text-embedding-3-small',
					provider: 'openai',
					dimensions: 1536,
					isActive: true,
					chunkCount: 12,
					hasHnswIndex: true,
					updatedBy: null,
					updatedAt: '2026-12-16T00:00:00.000Z'
				}
			],
			activeEmbeddingModelId: 'openai/text-embedding-3-small',
			embeddingSwitch: null
		}
		const settings = {
			data: [
				{
					key: 'ai_kill_switch',
					value: null,
					envDefault: false,
					effective: false,
					updatedAt: null
				},
				{
					key: 'ai_default_model_tier',
					value: null,
					envDefault: 'balanced',
					effective: 'balanced',
					updatedAt: null
				},
				{
					key: 'ai_cost_multiplier',
					value: null,
					envDefault: 1.5,
					effective: 1.5,
					updatedAt: null
				},
				{
					key: 'ai_embedding_monthly_char_cap',
					value: null,
					envDefault: 5_000_000,
					effective: 5_000_000,
					updatedAt: null
				}
			]
		}
		const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
			const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
			const body = url.includes('/admin/me')
				? posture
				: url.includes('/admin/ai/settings')
					? settings
					: url.includes('/admin/ai/models')
						? models
						: {}
			return new Response(JSON.stringify(body), {
				status: 200,
				headers: { 'content-type': 'application/json' }
			})
		})
		try {
			const modelsClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
			const modelsView = render(
				<QueryClientProvider client={modelsClient}>
					<AiModelsPage />
				</QueryClientProvider>
			)
			await waitFor(() => {
				expect(screen.getByText('openai/text-embedding-3-small')).toBeInTheDocument()
			})
			await expectNoViolations(modelsView.container)
			modelsView.unmount()

			const settingsClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
			const { container } = render(
				<QueryClientProvider client={settingsClient}>
					<AiSettingsPage />
				</QueryClientProvider>
			)
			await waitFor(() => {
				expect(screen.getByText(/Global AI Kill Switch/i)).toBeInTheDocument()
			})
			await expectNoViolations(container)
		} finally {
			fetchSpy.mockRestore()
		}
	})
})

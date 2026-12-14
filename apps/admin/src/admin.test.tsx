import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { BootstrapSetupCard } from '@/components/auth/bootstrap-setup-card'
import { MiniBarChart } from '@/components/charts/bar-chart'
import { Sparkline } from '@/components/charts/sparkline'
import { type AdminColumnDef, DataTable } from '@/components/data/data-table'
import { ConfirmActionDialog } from '@/components/security/confirm-action-dialog'
import { formatBytes, formatUsdCents } from '@/lib/format'
import { expectNoViolations } from '@/lib/test-setup'
import AcceptInvitePage from '@/pages/accept-invite-page'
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
})

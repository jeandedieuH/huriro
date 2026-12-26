import { activateI18n, t } from '@huriro/i18n'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { AxiosResponse, InternalAxiosRequestConfig } from 'axios'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getStoredActiveWorkspaceId } from '@/lib/active-workspace'
import { api } from '@/lib/http'
import {
	isAllowedOnboardingPath,
	resolvePostOnboardingRedirect,
	sanitizeRedirectPath
} from '@/lib/navigation'
import { expectNoViolations } from '@/lib/test-setup'
import { ForgotPasswordForm } from './components/forgot-password-form'
import { OnboardingForm } from './components/onboarding-form'
import { ResetPasswordForm } from './components/reset-password-form'
import { SetupForm } from './components/setup-form'
import { SignInForm } from './components/sign-in-form'
import { SignUpForm } from './components/sign-up-form'
import { VerifyEmailPanel } from './components/verify-email-panel'
import { AuthFlowProvider } from './context'

activateI18n('en')

class ResizeObserverStub {
	observe() {}
	unobserve() {}
	disconnect() {}
}

const originalAdapter = api.defaults.adapter

/** Capture axios traffic through the shared api client (the fetch stub's axios-era equivalent). */
function stubApiAdapter(
	respond: (config: InternalAxiosRequestConfig) => { data: unknown; status?: number }
): { calls: { url: string; method: string; data: unknown }[] } {
	const calls: { url: string; method: string; data: unknown }[] = []
	api.defaults.adapter = async (config): Promise<AxiosResponse> => {
		calls.push({ url: config.url ?? '', method: config.method ?? 'get', data: config.data })
		const out = respond(config)
		return { data: out.data, status: out.status ?? 200, statusText: 'OK', headers: {}, config }
	}
	return { calls }
}

describe('auth forms', () => {
	beforeEach(() => {
		vi.stubGlobal('ResizeObserver', ResizeObserverStub)
	})

	afterEach(() => {
		if (originalAdapter !== undefined) api.defaults.adapter = originalAdapter
		vi.unstubAllGlobals()
		vi.restoreAllMocks()
	})

	it('SignInForm validates with Zod, toggles password, handles social auth, and passes axe', async () => {
		const assignMock = vi.fn()
		vi.stubGlobal('location', { ...window.location, assign: assignMock })

		const { calls } = stubApiAdapter((config) => {
			if ((config.url ?? '').endsWith('/api/auth/sign-in/social')) {
				return { data: { url: 'https://accounts.google.com/o/oauth2/v2/auth', redirect: true } }
			}
			return { data: { token: 'tok', user: { id: '1' } } }
		})

		const onComplete = vi.fn()
		const onNavigate = vi.fn()

		const { container } = render(
			<AuthFlowProvider
				value={{
					needsSetup: true,
					socialProviders: ['google'],
					onboardingUser: null,
					onAuthenticated: onComplete,
					onUsePreview: vi.fn(),
					onSignOut: async () => {},
					onNavigate
				}}
			>
				<SignInForm socialProviders={['google']} needsSetup redirectTo="/docs/rfc" onComplete={onComplete} />
			</AuthFlowProvider>
		)

		// Navigation links to /sign-up and /setup are present with redirect preserved
		const createLink = screen.getByRole('link', { name: t('auth.sign-in.create-link') })
		expect(createLink).toHaveAttribute('href', '/sign-up?redirect=%2Fdocs%2Frfc')
		fireEvent.click(createLink)
		expect(onNavigate).toHaveBeenCalledWith('/sign-up', { redirect: '/docs/rfc' })

		expect(screen.getByRole('link', { name: t('auth.sign-in.setup-link') })).toHaveAttribute(
			'href',
			'/setup?redirect=%2Fdocs%2Frfc'
		)

		// Unconfigured provider shows helpful config notice instead of silently failing
		fireEvent.click(screen.getByRole('button', { name: /github/i }))
		expect(await screen.findByRole('status')).toHaveTextContent('GITHUB_CLIENT_ID')

		// Configured provider calls better-auth social endpoint and redirects
		fireEvent.click(screen.getByRole('button', { name: /google/i }))
		await waitFor(() =>
			expect(assignMock).toHaveBeenCalledWith('https://accounts.google.com/o/oauth2/v2/auth')
		)

		// Empty submit triggers Zod errors
		fireEvent.click(screen.getByRole('button', { name: t('auth.sign-in.submit') }))
		expect(await screen.findByText(t('auth.validation.email-required'))).toBeInTheDocument()
		expect(screen.getByLabelText(t('auth.email'))).toHaveAttribute('aria-invalid', 'true')

		// Invalid email fails Zod validation
		fireEvent.input(screen.getByLabelText(t('auth.email')), { target: { value: 'not-an-email' } })
		fireEvent.input(screen.getByLabelText(t('auth.password')), { target: { value: 'secret1234' } })
		fireEvent.click(screen.getByRole('button', { name: t('auth.sign-in.submit') }))
		expect(await screen.findByText(t('auth.validation.email-invalid'))).toBeInTheDocument()

		// Password visibility toggle works
		const passwordInput = screen.getByLabelText(t('auth.password')) as HTMLInputElement
		expect(passwordInput.type).toBe('password')
		fireEvent.click(screen.getByRole('button', { name: t('auth.password.show') }))
		expect(passwordInput.type).toBe('text')

		// Valid credentials submit cleanly
		fireEvent.input(screen.getByLabelText(t('auth.email')), { target: { value: '  ada@huriro.xyz  ' } })
		fireEvent.click(screen.getByRole('button', { name: t('auth.sign-in.submit') }))

		await waitFor(() => expect(onComplete).toHaveBeenCalledWith('/docs/rfc'))
		const signInCall = calls.find((c) => c.url === '/api/auth/sign-in/email')
		expect(signInCall?.method).toBe('post')
		expect(JSON.parse(String(signInCall?.data))).toEqual({
			email: 'ada@huriro.xyz',
			password: 'secret1234',
			rememberMe: true
		})

		await expectNoViolations(container)
	})

	it('SignUpForm checks password strength + confirmation mismatch, submits, links to /sign-in, and passes axe', async () => {
		const { calls } = stubApiAdapter(() => ({ data: { token: 'tok', user: { id: '1' } } }))

		const onComplete = vi.fn()
		const onNavigate = vi.fn()

		const { container } = render(
			<AuthFlowProvider
				value={{
					needsSetup: false,
					socialProviders: ['google', 'github', 'apple'],
					onboardingUser: null,
					onAuthenticated: onComplete,
					onUsePreview: vi.fn(),
					onSignOut: async () => {},
					onNavigate
				}}
			>
				<SignUpForm
					socialProviders={['google', 'github', 'apple']}
					redirectTo="/inbox"
					onComplete={onComplete}
				/>
			</AuthFlowProvider>
		)

		const signInLink = screen.getByRole('link', { name: t('auth.sign-up.sign-in-link') })
		expect(signInLink).toHaveAttribute('href', '/sign-in?redirect=%2Finbox')

		fireEvent.input(screen.getByLabelText(t('auth.display-name')), { target: { value: 'Ada Lovelace' } })
		fireEvent.input(screen.getByLabelText(t('auth.email')), { target: { value: 'ada@huriro.xyz' } })
		fireEvent.input(screen.getByLabelText(t('auth.password')), { target: { value: 'CorrectHorse99!' } })
		expect(screen.getByText(t('auth.password.strength.strong'))).toBeInTheDocument()

		fireEvent.input(screen.getByLabelText(t('auth.confirm-password')), { target: { value: 'Mismatch99!' } })
		fireEvent.click(screen.getByRole('button', { name: t('auth.sign-up.submit') }))
		expect(await screen.findByText(t('auth.validation.passwords-mismatch'))).toBeInTheDocument()

		fireEvent.input(screen.getByLabelText(t('auth.confirm-password')), {
			target: { value: 'CorrectHorse99!' }
		})
		fireEvent.click(screen.getByRole('button', { name: t('auth.sign-up.submit') }))

		await waitFor(() => expect(onComplete).toHaveBeenCalledWith('/inbox'))
		const signUpCall = calls.find((c) => c.url === '/api/auth/sign-up/email')
		expect(signUpCall?.method).toBe('post')
		expect(JSON.parse(String(signUpCall?.data))).toEqual({
			name: 'Ada Lovelace',
			email: 'ada@huriro.xyz',
			password: 'CorrectHorse99!'
		})

		await expectNoViolations(container)
	})

	it('SetupForm auto-derives slug, respects manual edits, handles already-configured view, and passes axe', async () => {
		const { container, rerender } = render(<SetupForm needsSetup onComplete={vi.fn()} />)

		expect(screen.getByRole('link', { name: t('auth.setup.sign-in-link') })).toHaveAttribute(
			'href',
			'/sign-in'
		)

		const nameInput = screen.getByLabelText(t('auth.workspace-name')) as HTMLInputElement
		const slugInput = screen.getByLabelText(t('auth.workspace-slug')) as HTMLInputElement

		fireEvent.input(nameInput, { target: { value: 'Acme Engineering!' } })
		expect(slugInput.value).toBe('acme-engineering')

		// Once manually edited, workspace name changes no longer overwrite slug
		fireEvent.input(slugInput, { target: { value: 'custom-slug' } })
		fireEvent.input(nameInput, { target: { value: 'New Name' } })
		expect(slugInput.value).toBe('custom-slug')

		fireEvent.click(screen.getByRole('button', { name: t('auth.setup.submit') }))
		expect(await screen.findByText(t('auth.validation.setup-token-min'))).toBeInTheDocument()

		await expectNoViolations(container)

		// Already-configured state exposes clear redirects to sign-in & sign-up
		rerender(<SetupForm needsSetup={false} onComplete={vi.fn()} />)
		expect(screen.getByText(t('auth.setup.already-configured.title'))).toBeInTheDocument()
		expect(screen.getByRole('link', { name: t('auth.sign-in.title') })).toHaveAttribute('href', '/sign-in')
		expect(screen.getByRole('link', { name: t('auth.sign-up.title') })).toHaveAttribute('href', '/sign-up')
		await expectNoViolations(container)
	})

	it('OnboardingForm supports workspace creation + invite tabs and passes axe', async () => {
		const { calls } = stubApiAdapter(() => ({ data: { id: 'ws-1', slug: 'acme', name: 'Acme' } }))

		const onComplete = vi.fn()
		const { container } = render(
			<OnboardingForm
				user={{ id: 'u-1', email: 'ada@huriro.xyz', name: 'Ada' }}
				onComplete={onComplete}
				onSignOut={async () => {}}
			/>
		)

		fireEvent.input(screen.getByLabelText(t('auth.workspace-name')), { target: { value: 'Acme Labs' } })
		expect((screen.getByLabelText(t('auth.workspace-slug')) as HTMLInputElement).value).toBe('acme-labs')

		fireEvent.click(screen.getByRole('button', { name: t('auth.onboarding.create-submit') }))
		await waitFor(() => expect(onComplete).toHaveBeenCalled())
		const createCall = calls.find((c) => c.url === '/api/v1/workspaces')
		expect(createCall?.method).toBe('post')
		expect(JSON.parse(String(createCall?.data))).toEqual({ name: 'Acme Labs', slug: 'acme-labs' })

		await expectNoViolations(container)
	})

	it('isAllowedOnboardingPath admits /setup only while bootstrap is pending', () => {
		expect(isAllowedOnboardingPath('/onboarding', false)).toBe(true)
		expect(isAllowedOnboardingPath('/onboarding', true)).toBe(true)
		expect(isAllowedOnboardingPath('/setup', true)).toBe(true)
		expect(isAllowedOnboardingPath('/setup', false)).toBe(false)
		expect(isAllowedOnboardingPath('/sign-in', true)).toBe(false)
		expect(isAllowedOnboardingPath('/tasks', true)).toBe(false)
	})

	it('OnboardingForm shows first-run setup CTA when needsSetup is true and passes axe', async () => {
		const onNavigate = vi.fn()
		const { container } = render(
			<AuthFlowProvider
				value={{
					needsSetup: true,
					socialProviders: [],
					onboardingUser: { id: 'u-1', email: 'ada@huriro.xyz', name: 'Ada' },
					onAuthenticated: vi.fn(),
					onUsePreview: vi.fn(),
					onSignOut: async () => {},
					onNavigate
				}}
			>
				<OnboardingForm
					user={{ id: 'u-1', email: 'ada@huriro.xyz', name: 'Ada' }}
					needsSetup
					redirectTo="/tasks"
					onComplete={vi.fn()}
					onSignOut={async () => {}}
				/>
			</AuthFlowProvider>
		)

		expect(screen.getByText(t('auth.onboarding.setup-required'))).toBeInTheDocument()
		const setupLink = screen.getByRole('link', { name: t('auth.sign-in.setup-link') })
		expect(setupLink).toHaveAttribute('href', '/setup?redirect=%2Ftasks')
		fireEvent.click(setupLink)
		expect(onNavigate).toHaveBeenCalledWith('/setup', { redirect: '/tasks' })

		await expectNoViolations(container)
	})

	it('SetupForm pre-fills signedInUser fields and exposes sign-out cleanly', async () => {
		const onSignOut = vi.fn(async () => {})
		const { container } = render(
			<SetupForm
				needsSetup
				signedInUser={{ id: 'u-1', email: 'ada@huriro.xyz', name: 'Ada Lovelace' }}
				hideSwitchPrompt
				onComplete={vi.fn()}
				onSignOut={onSignOut}
			/>
		)

		expect(
			screen.getByText(t('auth.onboarding.signed-in-as', { email: 'ada@huriro.xyz' }))
		).toBeInTheDocument()
		expect((screen.getByLabelText(t('auth.display-name')) as HTMLInputElement).value).toBe('Ada Lovelace')
		expect((screen.getByLabelText(t('auth.email')) as HTMLInputElement).value).toBe('ada@huriro.xyz')

		fireEvent.click(screen.getByRole('button', { name: t('auth.sign-out') }))
		await waitFor(() => expect(onSignOut).toHaveBeenCalled())

		await expectNoViolations(container)
	})

	it('SignUpForm blocks account creation while needsSetup is true and passes axe', async () => {
		const onNavigate = vi.fn()
		const { container } = render(
			<AuthFlowProvider
				value={{
					needsSetup: true,
					socialProviders: ['google'],
					onboardingUser: null,
					onAuthenticated: vi.fn(),
					onUsePreview: vi.fn(),
					onSignOut: async () => {},
					onNavigate
				}}
			>
				<SignUpForm needsSetup redirectTo="/docs" onComplete={vi.fn()} />
			</AuthFlowProvider>
		)

		expect(screen.getByText(t('auth.sign-up.setup-required'))).toBeInTheDocument()
		expect(screen.queryByRole('button', { name: t('auth.sign-up.submit') })).not.toBeInTheDocument()
		expect(screen.getByRole('link', { name: t('auth.sign-in.setup-link') })).toHaveAttribute(
			'href',
			'/setup?redirect=%2Fdocs'
		)
		expect(screen.getByRole('link', { name: t('auth.sign-in.title') })).toHaveAttribute(
			'href',
			'/sign-in?redirect=%2Fdocs'
		)

		await expectNoViolations(container)
	})

	it('renders the forgot-password link from SignInForm and navigates in-app', async () => {
		const onNavigate = vi.fn()
		const { container } = render(
			<AuthFlowProvider
				value={{
					needsSetup: false,
					socialProviders: [],
					onboardingUser: null,
					onAuthenticated: vi.fn(),
					onUsePreview: vi.fn(),
					onSignOut: async () => {},
					onNavigate
				}}
			>
				<SignInForm socialProviders={[]} needsSetup={false} redirectTo="/tasks" onComplete={vi.fn()} />
			</AuthFlowProvider>
		)

		const forgotLink = screen.getByRole('link', { name: t('auth.forgot-password.link') })
		expect(forgotLink).toHaveAttribute('href', '/forgot-password?redirect=%2Ftasks')
		fireEvent.click(forgotLink)
		expect(onNavigate).toHaveBeenCalledWith('/forgot-password', { redirect: '/tasks' })
		await expectNoViolations(container)
	})

	it('submits ForgotPasswordForm via Better Auth request-password-reset and passes axe', async () => {
		const postSpy = vi.spyOn(api, 'post').mockResolvedValue({
			status: 200,
			statusText: 'OK',
			headers: {},
			config: {} as InternalAxiosRequestConfig,
			data: { status: true }
		} as AxiosResponse)
		try {
			const { container } = render(<ForgotPasswordForm redirectTo="/tasks" />)
			fireEvent.change(screen.getByLabelText(t('auth.email')), {
				target: { value: 'ada@example.com' }
			})
			fireEvent.click(screen.getByRole('button', { name: t('auth.forgot-password.submit') }))

			expect(await screen.findByText(t('auth.forgot-password.sent-title'))).toBeInTheDocument()
			expect(postSpy).toHaveBeenCalledWith('/api/auth/request-password-reset', {
				email: 'ada@example.com',
				redirectTo: `${window.location.origin}/reset-password`
			})
			await expectNoViolations(container)
		} finally {
			postSpy.mockRestore()
		}
	})

	it('handles missing token, mismatch validation, and submission on ResetPasswordForm cleanly', async () => {
		const missingRender = render(<ResetPasswordForm />)
		expect(screen.getByRole('alert')).toHaveTextContent(t('auth.reset-password.missing-token'))
		await expectNoViolations(missingRender.container)
		missingRender.unmount()

		const postSpy = vi.spyOn(api, 'post').mockResolvedValue({
			status: 200,
			statusText: 'OK',
			headers: {},
			config: {} as InternalAxiosRequestConfig,
			data: { status: true }
		} as AxiosResponse)
		try {
			const { container } = render(<ResetPasswordForm token="reset_tok_123" />)
			fireEvent.change(screen.getByLabelText(t('auth.reset-password.new-password')), {
				target: { value: 'CorrectHorse99!' }
			})
			fireEvent.change(screen.getByLabelText(t('auth.confirm-password')), {
				target: { value: 'DifferentPass99!' }
			})
			fireEvent.click(screen.getByRole('button', { name: t('auth.reset-password.submit') }))

			expect(await screen.findByText(t('auth.validation.passwords-mismatch'))).toBeInTheDocument()

			fireEvent.change(screen.getByLabelText(t('auth.confirm-password')), {
				target: { value: 'CorrectHorse99!' }
			})
			fireEvent.click(screen.getByRole('button', { name: t('auth.reset-password.submit') }))

			expect(await screen.findByText(t('auth.reset-password.success-title'))).toBeInTheDocument()
			expect(postSpy).toHaveBeenCalledWith('/api/auth/reset-password', {
				newPassword: 'CorrectHorse99!',
				token: 'reset_tok_123'
			})
			await expectNoViolations(container)
		} finally {
			postSpy.mockRestore()
		}
	})

	it('verifies email tokens, supports resending confirmation, and keeps /verify-email reachable during onboarding', async () => {
		expect(isAllowedOnboardingPath('/verify-email', false)).toBe(true)

		const getSpy = vi.spyOn(api, 'get').mockResolvedValue({
			status: 200,
			statusText: 'OK',
			headers: {},
			config: {} as InternalAxiosRequestConfig,
			data: { status: true }
		} as AxiosResponse)
		try {
			const { container } = render(<VerifyEmailPanel token="ver_tok_abc" />)
			expect(await screen.findByText(t('auth.verify-email.success-title'))).toBeInTheDocument()
			expect(getSpy).toHaveBeenCalledWith('/api/auth/verify-email?token=ver_tok_abc')
			await expectNoViolations(container)
		} finally {
			getSpy.mockRestore()
		}

		const postSpy = vi.spyOn(api, 'post').mockResolvedValue({
			status: 200,
			statusText: 'OK',
			headers: {},
			config: {} as InternalAxiosRequestConfig,
			data: { status: true }
		} as AxiosResponse)
		try {
			const { container } = render(<VerifyEmailPanel defaultEmail="ada@example.com" />)
			fireEvent.click(screen.getByRole('button', { name: t('auth.verify-email.resend-submit') }))

			expect(await screen.findByText(t('auth.verify-email.resent-title'))).toBeInTheDocument()
			expect(postSpy).toHaveBeenCalledWith('/api/auth/send-verification-email', {
				email: 'ada@example.com',
				callbackURL: `${window.location.origin}/verify-email`
			})
			await expectNoViolations(container)
		} finally {
			postSpy.mockRestore()
		}
	})

	it('SignUpForm shows verification inbox step and supports resend when email verification is required', async () => {
		const { calls } = stubApiAdapter((config) => {
			if (config.url === '/api/auth/sign-up/email') {
				return {
					data: {
						token: null,
						user: { id: 'u-verify', email: 'ada@huriro.xyz', emailVerified: false }
					}
				}
			}
			return { data: { status: true } }
		})

		const onComplete = vi.fn()
		const { container } = render(<SignUpForm onComplete={onComplete} />)

		fireEvent.input(screen.getByLabelText(t('auth.display-name')), { target: { value: 'Ada Lovelace' } })
		fireEvent.input(screen.getByLabelText(t('auth.email')), { target: { value: 'ada@huriro.xyz' } })
		fireEvent.input(screen.getByLabelText(t('auth.password')), { target: { value: 'CorrectHorse99!' } })
		fireEvent.input(screen.getByLabelText(t('auth.confirm-password')), {
			target: { value: 'CorrectHorse99!' }
		})
		fireEvent.click(screen.getByRole('button', { name: t('auth.sign-up.submit') }))

		expect(await screen.findByText(t('auth.sign-up.verify-title'))).toBeInTheDocument()
		expect(onComplete).not.toHaveBeenCalled()

		fireEvent.click(screen.getByRole('button', { name: t('auth.sign-up.verify-resend') }))
		expect(await screen.findByText(t('auth.sign-up.verify-resent'))).toBeInTheDocument()
		expect(calls.some((c) => c.url === '/api/auth/send-verification-email')).toBe(true)

		await expectNoViolations(container)
	})

	it('SignInForm surfaces a verification action link on 403 EMAIL_NOT_VERIFIED', async () => {
		stubApiAdapter(() => ({
			status: 403,
			data: { code: 'EMAIL_NOT_VERIFIED', message: 'Email not verified' }
		}))
		const onNavigate = vi.fn()
		const { container } = render(
			<AuthFlowProvider
				value={{
					needsSetup: false,
					socialProviders: [],
					onboardingUser: null,
					onAuthenticated: vi.fn(),
					onUsePreview: vi.fn(),
					onSignOut: async () => {},
					onNavigate
				}}
			>
				<SignInForm redirectTo="/tasks" onComplete={vi.fn()} />
			</AuthFlowProvider>
		)

		fireEvent.input(screen.getByLabelText(t('auth.email')), { target: { value: 'ada@huriro.xyz' } })
		fireEvent.input(screen.getByLabelText(t('auth.password')), { target: { value: 'CorrectHorse99!' } })
		fireEvent.click(screen.getByRole('button', { name: t('auth.sign-in.submit') }))

		const verifyLink = await screen.findByRole('link', { name: t('auth.sign-in.verify-action') })
		expect(verifyLink).toHaveAttribute('href', '/verify-email?email=ada%40huriro.xyz&redirect=%2Ftasks')
		fireEvent.click(verifyLink)
		expect(onNavigate).toHaveBeenCalledWith('/verify-email', {
			redirect: '/tasks',
			email: 'ada@huriro.xyz'
		})

		await expectNoViolations(container)
	})

	it('OnboardingForm hides creation when restricted and pins workspaceId after accepting an invite', async () => {
		window.localStorage.clear()
		stubApiAdapter((config) => {
			if (config.url === '/api/v1/invitations/accept') {
				return { data: { workspaceId: 'ws-invited-1', membershipCreated: true } }
			}
			return { data: {} }
		})
		const onComplete = vi.fn()
		const { container } = render(
			<OnboardingForm
				user={{ id: 'u-1', email: 'ada@huriro.xyz', name: 'Ada Lovelace' }}
				canCreateWorkspace={false}
				defaultInviteToken="invite_token_1234567890"
				onComplete={onComplete}
				onSignOut={async () => {}}
			/>
		)

		expect(screen.getByText(t('auth.onboarding.creation-restricted'))).toBeInTheDocument()
		expect(screen.queryByRole('tab', { name: t('auth.onboarding.tab-create') })).not.toBeInTheDocument()

		fireEvent.click(screen.getByRole('button', { name: t('auth.onboarding.invite-submit') }))
		await waitFor(() => expect(onComplete).toHaveBeenCalled())
		expect(getStoredActiveWorkspaceId()).toBe('ws-invited-1')

		await expectNoViolations(container)
	})

	it('SetupForm shows sign-in handoff when setup succeeds but auto sign-in fails', async () => {
		window.localStorage.clear()
		stubApiAdapter((config) => {
			if (config.url === '/api/v1/setup') {
				return {
					data: { workspaceId: 'ws-setup-1', userId: 'u-owner-1', slug: 'acme-eng' }
				}
			}
			if (config.url === '/api/auth/sign-in/email') {
				return { status: 403, data: { message: 'Sign-in blocked' } }
			}
			return { data: {} }
		})

		const onComplete = vi.fn()
		const { container } = render(<SetupForm needsSetup onComplete={onComplete} />)

		fireEvent.input(screen.getByLabelText(t('auth.setup-token')), { target: { value: 't'.repeat(40) } })
		fireEvent.input(screen.getByLabelText(t('auth.workspace-name')), { target: { value: 'Acme Eng' } })
		fireEvent.input(screen.getByLabelText(t('auth.display-name')), { target: { value: 'Ada Lovelace' } })
		fireEvent.input(screen.getByLabelText(t('auth.email')), { target: { value: 'ada@huriro.xyz' } })
		fireEvent.input(screen.getByLabelText(t('auth.password')), { target: { value: 'CorrectHorse99!' } })
		fireEvent.click(screen.getByRole('button', { name: t('auth.setup.submit') }))

		expect(await screen.findByText(t('auth.setup.created-sign-in-title'))).toBeInTheDocument()
		expect(onComplete).not.toHaveBeenCalled()
		expect(getStoredActiveWorkspaceId()).toBe('ws-setup-1')
		expect(screen.getByRole('link', { name: t('auth.sign-in.title') })).toHaveAttribute('href', '/sign-in')

		await expectNoViolations(container)
	})

	it('sanitizeRedirectPath preserves onboarding invite deep links while blocking plain auth loops', () => {
		expect(sanitizeRedirectPath('/onboarding?invite=tok123')).toBe('/onboarding?invite=tok123')
		expect(sanitizeRedirectPath('/onboarding')).toBe('/')
		expect(sanitizeRedirectPath('/onboarding?invite=')).toBe('/')
		expect(sanitizeRedirectPath('/sign-in')).toBe('/')
		expect(sanitizeRedirectPath('//evil.com')).toBe('/')
	})

	it('resolvePostOnboardingRedirect prevents redirecting back to onboarding invite links', () => {
		expect(resolvePostOnboardingRedirect('/onboarding?invite=tok123')).toBe('/')
		expect(resolvePostOnboardingRedirect('/onboarding')).toBe('/')
		expect(resolvePostOnboardingRedirect(undefined)).toBe('/')
		expect(resolvePostOnboardingRedirect('//evil.com')).toBe('/')
		expect(resolvePostOnboardingRedirect('/tasks')).toBe('/tasks')
		expect(resolvePostOnboardingRedirect('/projects/ENG/tasks')).toBe('/projects/ENG/tasks')
	})
})

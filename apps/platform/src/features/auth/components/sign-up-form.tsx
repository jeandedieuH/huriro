import { t } from '@huriro/i18n'
import { AlertCircle, ArrowLeft, Loader2, Mail, Sparkles } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { resendVerificationEmail, type SocialProviderId, signUp } from '@/lib/auth'
import { sanitizeRedirectPath } from '@/lib/navigation'
import { zodResolver } from '@/lib/zod-resolver'
import { AuthNavLink } from '../context'
import { createSignUpSchema, type SignUpValues } from '../schemas'
import { FormField } from './form-field'
import { PasswordInput } from './password-input'
import { SocialAuthButtons } from './social-auth-buttons'

export interface SignUpFormProps {
	readonly socialProviders?: readonly SocialProviderId[] | undefined
	readonly needsSetup?: boolean | undefined
	readonly redirectTo?: string | undefined
	readonly oauthError?: string | undefined
	readonly hideSwitchPrompt?: boolean | undefined
	readonly onComplete: (redirectTo?: string) => void
}

export function SignUpSwitchPrompt({ redirectTo }: { readonly redirectTo?: string | undefined }) {
	return (
		<p>
			{t('auth.sign-up.have-account')}{' '}
			<AuthNavLink
				to="/sign-in"
				redirect={redirectTo}
				className="font-medium text-primary underline-offset-4 hover:underline"
			>
				{t('auth.sign-up.sign-in-link')}
			</AuthNavLink>
		</p>
	)
}

/** Account registration via Better Auth (`/api/auth/sign-up/email`) or social OAuth. */
export function SignUpForm({
	socialProviders = [],
	needsSetup = false,
	redirectTo,
	oauthError,
	hideSwitchPrompt = false,
	onComplete
}: SignUpFormProps) {
	const schema = useMemo(() => createSignUpSchema(), [])
	const [serverError, setServerError] = useState<string | null>(() =>
		oauthError ? t('auth.social.error.default') : null
	)
	const [pendingVerificationEmail, setPendingVerificationEmail] = useState<string | null>(null)
	const [isResending, setIsResending] = useState(false)
	const [resentNotice, setResentNotice] = useState(false)
	const [resendError, setResendError] = useState<string | null>(null)
	const safeRedirect = sanitizeRedirectPath(redirectTo)

	const {
		register,
		watch,
		handleSubmit,
		formState: { errors, isSubmitting }
	} = useForm<SignUpValues>({
		resolver: zodResolver(schema),
		defaultValues: {
			displayName: '',
			email: '',
			password: '',
			confirmPassword: ''
		}
	})

	const passwordValue = watch('password')

	if (needsSetup) {
		return (
			<div className="flex flex-col items-center gap-4 py-2 text-center">
				<div className="inline-flex size-11 items-center justify-center rounded-full bg-primary/12 text-primary">
					<Sparkles className="size-5" aria-hidden />
				</div>
				<div className="space-y-1">
					<h2 className="text-base font-semibold text-foreground">{t('auth.setup.title')}</h2>
					<p className="text-xs leading-relaxed text-muted-foreground">{t('auth.sign-up.setup-required')}</p>
				</div>
				<div className="flex w-full flex-col gap-2 pt-1 sm:flex-row">
					<Button asChild className="flex-1">
						<AuthNavLink to="/setup" redirect={redirectTo}>
							{t('auth.sign-in.setup-link')}
						</AuthNavLink>
					</Button>
					<Button asChild tone="outline" className="flex-1">
						<AuthNavLink to="/sign-in" redirect={redirectTo}>
							{t('auth.sign-in.title')}
						</AuthNavLink>
					</Button>
				</div>
			</div>
		)
	}

	if (pendingVerificationEmail) {
		async function handleResend() {
			if (!pendingVerificationEmail || isResending) return
			setIsResending(true)
			setResendError(null)
			setResentNotice(false)
			try {
				await resendVerificationEmail({ email: pendingVerificationEmail })
				setResentNotice(true)
			} catch (err) {
				setResendError(err instanceof Error ? err.message : t('auth.error'))
			} finally {
				setIsResending(false)
			}
		}

		return (
			<div className="flex flex-col items-center gap-4 py-2 text-center" role="status">
				<div className="inline-flex size-11 items-center justify-center rounded-full bg-(--success)/15 text-(--success)">
					<Mail className="size-5" aria-hidden />
				</div>
				<div className="space-y-1.5">
					<h2 className="text-base font-semibold text-foreground">{t('auth.sign-up.verify-title')}</h2>
					<p className="text-xs leading-relaxed text-muted-foreground">
						{t('auth.sign-up.verify-desc', { email: pendingVerificationEmail })}
					</p>
				</div>
				{resentNotice ? (
					<p className="text-xs font-medium text-(--success)">{t('auth.sign-up.verify-resent')}</p>
				) : null}
				{resendError ? (
					<div
						role="alert"
						className="w-full rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
					>
						{resendError}
					</div>
				) : null}
				<div className="flex w-full flex-col gap-2 pt-1">
					<Button type="button" className="w-full" loading={isResending} onClick={() => void handleResend()}>
						{isResending ? (
							<Loader2 className="size-4 animate-spin" aria-hidden />
						) : (
							<Mail className="size-4" aria-hidden />
						)}
						<span>{t('auth.sign-up.verify-resend')}</span>
					</Button>
					<Button asChild tone="outline" className="w-full">
						<AuthNavLink to="/sign-in" redirect={redirectTo}>
							<ArrowLeft className="size-3.5" aria-hidden />
							<span>{t('auth.forgot-password.back-to-sign-in')}</span>
						</AuthNavLink>
					</Button>
				</div>
			</div>
		)
	}

	async function onSubmit(values: SignUpValues) {
		setServerError(null)
		try {
			const res = await signUp({
				name: values.displayName,
				email: values.email,
				password: values.password
			})
			// Better Auth omits a session token when EMAIL_REQUIRE_VERIFICATION=true;
			// guide the user to verify their inbox instead of bouncing through auth gate.
			if (res && (res.token === null || (!res.token && res.user?.emailVerified === false))) {
				setPendingVerificationEmail(values.email.trim())
				return
			}
			onComplete(redirectTo)
		} catch (err) {
			setServerError(err instanceof Error ? err.message : t('auth.error'))
		}
	}

	return (
		<div className="flex flex-col gap-4">
			<SocialAuthButtons
				enabledProviders={socialProviders}
				callbackURL={safeRedirect}
				errorCallbackURL="/sign-up"
				disabled={isSubmitting}
			/>

			<form noValidate onSubmit={(ev) => void handleSubmit(onSubmit)(ev)} className="flex flex-col gap-3.5">
				<FormField
					id="sign-up-display-name"
					label={t('auth.display-name')}
					error={errors.displayName?.message}
				>
					<Input
						id="sign-up-display-name"
						autoComplete="name"
						placeholder={t('auth.display-name.placeholder')}
						invalid={Boolean(errors.displayName)}
						aria-describedby={errors.displayName ? 'sign-up-display-name-error' : undefined}
						{...register('displayName')}
					/>
				</FormField>

				<FormField id="sign-up-email" label={t('auth.email')} error={errors.email?.message}>
					<Input
						id="sign-up-email"
						type="email"
						autoComplete="email"
						placeholder={t('auth.email.placeholder')}
						invalid={Boolean(errors.email)}
						aria-describedby={errors.email ? 'sign-up-email-error' : undefined}
						{...register('email')}
					/>
				</FormField>

				<FormField id="sign-up-password" label={t('auth.password')} error={errors.password?.message}>
					<PasswordInput
						id="sign-up-password"
						autoComplete="new-password"
						placeholder={t('auth.password.new-placeholder')}
						invalid={Boolean(errors.password)}
						aria-describedby={errors.password ? 'sign-up-password-error' : undefined}
						showStrength
						currentValue={passwordValue}
						{...register('password')}
					/>
				</FormField>

				<FormField
					id="sign-up-confirm-password"
					label={t('auth.confirm-password')}
					error={errors.confirmPassword?.message}
				>
					<PasswordInput
						id="sign-up-confirm-password"
						autoComplete="new-password"
						placeholder={t('auth.confirm-password.placeholder')}
						invalid={Boolean(errors.confirmPassword)}
						aria-describedby={errors.confirmPassword ? 'sign-up-confirm-password-error' : undefined}
						{...register('confirmPassword')}
					/>
				</FormField>

				{serverError ? (
					<div
						role="alert"
						className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
					>
						<AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
						<span>{serverError}</span>
					</div>
				) : null}

				<Button type="submit" className="mt-1 w-full" loading={isSubmitting}>
					{isSubmitting ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
					<span>{t('auth.sign-up.submit')}</span>
				</Button>
			</form>

			{!hideSwitchPrompt ? (
				<div className="border-t border-border pt-3.5 text-center text-xs text-muted-foreground">
					<SignUpSwitchPrompt redirectTo={redirectTo} />
				</div>
			) : null}
		</div>
	)
}

import type {
	PublicIntakeFormDto,
	PublicIntakeReceiptDto,
	PublicSubmitIntakeResponse
} from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { type FormEvent, useRef, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'

function resolveApiOrigin(): string {
	if (typeof window !== 'undefined') return ''
	return process.env['HURIRO_API_INTERNAL_URL'] ?? 'http://127.0.0.1:3001'
}

export function PublicIntakeFormView({
	token,
	form
}: {
	readonly token: string
	readonly form: PublicIntakeFormDto | null
}) {
	const [values, setValues] = useState<Record<string, string>>({})
	const [errors, setErrors] = useState<Record<string, string>>({})
	const [submitting, setSubmitting] = useState(false)
	const [submitError, setSubmitError] = useState<string | null>(null)
	const [receipt, setReceipt] = useState<PublicSubmitIntakeResponse | null>(null)
	const [receiptInfo, setReceiptInfo] = useState<PublicIntakeReceiptDto | null>(null)
	const submissionKeyRef = useRef<string | null>(null)

	if (!form) {
		return (
			<main className="mx-auto flex min-h-dvh max-w-2xl flex-col items-center justify-center p-8 text-center">
				<h1 className="text-xl font-semibold text-foreground">{t('public.intake.not-found')}</h1>
			</main>
		)
	}

	async function handleSubmit(event: FormEvent) {
		event.preventDefault()
		if (!form || submitting) return
		const nextErrors: Record<string, string> = {}
		for (const field of form.fields) {
			const raw = (values[field.id] ?? '').trim()
			if (field.required && !raw)
				nextErrors[field.id] = t('public.intake.required-field', { label: field.label })
			if (raw && field.type === 'email' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(raw)) {
				nextErrors[field.id] = t('public.intake.invalid-email', { label: field.label })
			}
			if (raw && field.maxLength && raw.length > field.maxLength) {
				nextErrors[field.id] = t('public.intake.too-long', { label: field.label, max: field.maxLength })
			}
		}
		setErrors(nextErrors)
		if (Object.keys(nextErrors).length > 0) return
		setSubmitting(true)
		setSubmitError(null)
		if (!submissionKeyRef.current) {
			submissionKeyRef.current =
				typeof crypto !== 'undefined' && 'randomUUID' in crypto
					? crypto.randomUUID()
					: `${Date.now()}-${Math.random().toString(36).slice(2)}`
		}
		try {
			const res = await fetch(
				`${resolveApiOrigin()}/api/v1/public/intake/forms/${encodeURIComponent(token)}/submissions`,
				{
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({
						submissionKey: submissionKeyRef.current,
						fields: values,
						...(values['email'] ? { submitterEmail: values['email'] } : {})
					})
				}
			)
			if (!res.ok) {
				const problem = (await res.json().catch(() => null)) as { detail?: string; title?: string } | null
				setSubmitError(problem?.detail ?? problem?.title ?? t('public.intake.submit-failed'))
				return
			}
			const result = (await res.json()) as PublicSubmitIntakeResponse
			setReceipt(result)
			const infoRes = await fetch(
				`${resolveApiOrigin()}/api/v1/public/intake/receipts/${encodeURIComponent(result.receiptToken)}`
			)
			if (infoRes.ok) setReceiptInfo((await infoRes.json()) as PublicIntakeReceiptDto)
		} catch {
			setSubmitError(t('public.intake.submit-failed'))
		} finally {
			setSubmitting(false)
		}
	}

	if (receipt) {
		return (
			<main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-4 p-6">
				<section className="space-y-3 rounded-xl border border-border bg-card p-6 shadow-(--shadow-1)">
					<Badge tone="success">{t('public.intake.receipt-badge')}</Badge>
					<h1 className="text-lg font-semibold">{t('public.intake.receipt-title')}</h1>
					<p className="text-sm text-muted-foreground">
						{receipt.duplicate ? t('public.intake.receipt-duplicate') : t('public.intake.receipt-hint')}
					</p>
					<dl className="space-y-1 text-xs">
						<div className="flex gap-2">
							<dt className="font-medium">{t('public.intake.receipt-id')}</dt>
							<dd className="font-mono">{receipt.receiptId}</dd>
						</div>
						{receiptInfo ? (
							<div className="flex gap-2">
								<dt className="font-medium">{t('public.intake.receipt-state')}</dt>
								<dd>{receiptInfo.state}</dd>
							</div>
						) : null}
						<div className="flex gap-2">
							<dt className="font-medium">{t('public.intake.receipt-project')}</dt>
							<dd>{form.projectName}</dd>
						</div>
					</dl>
				</section>
			</main>
		)
	}

	return (
		<main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center p-6">
			<form
				onSubmit={(event) => void handleSubmit(event)}
				className="space-y-4 rounded-xl border border-border bg-card p-6 shadow-(--shadow-1)"
			>
				<header className="space-y-1">
					<Badge tone="outline">{form.projectName}</Badge>
					<h1 className="text-xl font-semibold">{form.name}</h1>
					{form.description ? <p className="text-sm text-muted-foreground">{form.description}</p> : null}
				</header>
				{!form.accepting ? (
					<p
						role="alert"
						className="rounded-md border border-warning/40 bg-warning/10 p-2 text-xs text-warning"
					>
						{t('public.intake.closed')}
					</p>
				) : null}
				{form.fields.map((field) => {
					const id = `public-intake-${field.id}`
					const value = values[field.id] ?? ''
					const error = errors[field.id]
					return (
						<div key={field.id} className="space-y-1">
							<label htmlFor={id} className="text-xs font-medium">
								{field.label}
								{field.required ? (
									<span className="ml-0.5 text-destructive" aria-hidden>
										*
									</span>
								) : null}
							</label>
							{field.type === 'textarea' ? (
								<Textarea
									id={id}
									value={value}
									required={field.required}
									maxLength={field.maxLength}
									aria-invalid={error ? true : undefined}
									aria-describedby={error ? `${id}-error` : undefined}
									onChange={(event) => setValues((prev) => ({ ...prev, [field.id]: event.target.value }))}
									rows={4}
								/>
							) : field.type === 'select' ? (
								<Select
									value={value}
									onValueChange={(next) => setValues((prev) => ({ ...prev, [field.id]: next }))}
								>
									<SelectTrigger aria-label={field.label} aria-invalid={error ? true : undefined}>
										<SelectValue placeholder={t('public.intake.select-placeholder')} />
									</SelectTrigger>
									<SelectContent>
										{(field.options ?? []).map((option) => (
											<SelectItem key={option} value={option}>
												{option}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							) : (
								<Input
									id={id}
									type={field.type === 'email' ? 'email' : 'text'}
									value={value}
									required={field.required}
									maxLength={field.maxLength}
									aria-invalid={error ? true : undefined}
									aria-describedby={error ? `${id}-error` : undefined}
									onChange={(event) => setValues((prev) => ({ ...prev, [field.id]: event.target.value }))}
								/>
							)}
							{error ? (
								<p id={`${id}-error`} role="alert" className="text-xs text-destructive">
									{error}
								</p>
							) : null}
						</div>
					)
				})}
				{submitError ? (
					<p role="alert" className="text-xs text-destructive">
						{submitError}
					</p>
				) : null}
				<Button type="submit" className="w-full" loading={submitting} disabled={!form.accepting}>
					{t('public.intake.submit')}
				</Button>
			</form>
		</main>
	)
}

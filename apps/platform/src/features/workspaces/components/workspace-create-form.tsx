import { t } from '@huriro/i18n'
import { AlertCircle, Loader2, Sparkles } from 'lucide-react'
import { type ChangeEvent, useMemo, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { FormField } from '@/features/auth/components/form-field'
import { type CreateWorkspaceValues, createWorkspaceSchema } from '@/features/auth/schemas'
import {
	AuthApiError,
	type CreatedWorkspaceResponse,
	createWorkspace,
	slugifyWorkspaceName
} from '@/lib/auth'
import { zodResolver } from '@/lib/zod-resolver'

export interface WorkspaceCreateFormProps {
	/** Prefix for input ids so multiple instances on one page stay a11y-unique. */
	readonly idPrefix: string
	readonly submitLabel?: string | undefined
	/** Optional one-click suggestion chip shown while the name field is empty. */
	readonly suggestedName?: string | undefined
	readonly autoFocus?: boolean | undefined
	/** Called with the created workspace after the server accepts it. */
	readonly onCreated: (workspace: CreatedWorkspaceResponse) => void
}

function nextSlugCandidate(slug: string): string {
	const match = /^(.*?)-(\d+)$/.exec(slug)
	if (match) {
		const base = match[1] ?? slug
		const num = Number.parseInt(match[2] ?? '1', 10)
		const suffix = `-${num + 1}`
		return `${base.slice(0, 48 - suffix.length)}${suffix}`
	}
	return `${slug.slice(0, 46)}-2`
}

/**
 * Shared create-workspace form (name + auto-derived slug) — used by both the
 * post-auth onboarding flow and the in-app create dialog so the validation,
 * slug derivation, and error surface stay identical.
 */
export function WorkspaceCreateForm({
	idPrefix,
	submitLabel,
	suggestedName,
	autoFocus = false,
	onCreated
}: WorkspaceCreateFormProps) {
	const schema = useMemo(() => createWorkspaceSchema(), [])
	const [serverError, setServerError] = useState<string | null>(null)
	const [slugSuggestion, setSlugSuggestion] = useState<string | null>(null)
	const isSlugManuallyEdited = useRef(false)

	const form = useForm<CreateWorkspaceValues>({
		resolver: zodResolver(schema),
		defaultValues: { name: '', slug: '' }
	})
	const nameValue = form.watch('name')
	const slugValue = form.watch('slug')

	function handleNameChange(event: ChangeEvent<HTMLInputElement>) {
		if (!isSlugManuallyEdited.current) {
			form.setValue('slug', slugifyWorkspaceName(event.target.value), {
				shouldValidate: form.formState.isSubmitted
			})
			setSlugSuggestion(null)
		}
	}

	function applySuggestedName() {
		if (!suggestedName) return
		form.setValue('name', suggestedName, { shouldValidate: form.formState.isSubmitted })
		if (!isSlugManuallyEdited.current) {
			form.setValue('slug', slugifyWorkspaceName(suggestedName), {
				shouldValidate: form.formState.isSubmitted
			})
		}
		setSlugSuggestion(null)
	}

	function applySlugSuggestion() {
		if (!slugSuggestion) return
		isSlugManuallyEdited.current = true
		form.setValue('slug', slugSuggestion, { shouldValidate: true })
		form.clearErrors('slug')
		setSlugSuggestion(null)
	}

	async function onSubmit(values: CreateWorkspaceValues) {
		setServerError(null)
		setSlugSuggestion(null)
		try {
			const created = await createWorkspace({ name: values.name, slug: values.slug })
			onCreated(created)
		} catch (err) {
			const message = err instanceof Error ? err.message : t('workspaces.create.failed')
			if (err instanceof AuthApiError && err.status === 409) {
				form.setError('slug', { message })
				form.setFocus('slug')
				setSlugSuggestion(nextSlugCandidate(values.slug))
				return
			}
			setServerError(message)
		}
	}

	const nameId = `${idPrefix}-ws-name`
	const slugId = `${idPrefix}-ws-slug`

	return (
		<form
			noValidate
			onSubmit={(ev) => void form.handleSubmit(onSubmit)(ev)}
			className="flex flex-col gap-3.5"
		>
			<FormField
				id={nameId}
				label={t('auth.workspace-name')}
				error={form.formState.errors.name?.message}
				action={
					suggestedName && !nameValue.trim() ? (
						<button
							type="button"
							onClick={applySuggestedName}
							className="inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline"
						>
							<Sparkles className="size-3" aria-hidden />
							<span>{t('auth.onboarding.use-suggestion', { name: suggestedName })}</span>
						</button>
					) : undefined
				}
			>
				<Input
					id={nameId}
					autoFocus={autoFocus}
					placeholder={t('auth.setup.workspace-placeholder')}
					invalid={Boolean(form.formState.errors.name)}
					aria-describedby={form.formState.errors.name ? `${nameId}-error` : undefined}
					{...form.register('name', { onChange: handleNameChange })}
				/>
			</FormField>

			<FormField
				id={slugId}
				label={t('auth.workspace-slug')}
				hint={t('auth.slug.hint')}
				error={form.formState.errors.slug?.message}
				action={
					slugValue ? (
						<span className="font-mono text-[11px] text-muted-foreground">/{slugValue}</span>
					) : undefined
				}
			>
				<Input
					id={slugId}
					placeholder={t('auth.setup.slug-placeholder')}
					invalid={Boolean(form.formState.errors.slug)}
					aria-describedby={form.formState.errors.slug ? `${slugId}-error` : `${slugId}-hint`}
					{...form.register('slug', {
						onChange: () => {
							isSlugManuallyEdited.current = true
							setSlugSuggestion(null)
						}
					})}
				/>
			</FormField>

			{slugSuggestion ? (
				<div className="flex items-center justify-end">
					<button
						type="button"
						onClick={applySlugSuggestion}
						className="inline-flex items-center gap-1 rounded-md border border-primary/30 bg-primary/8 px-2.5 py-1 font-mono text-[11px] font-medium text-primary transition-colors hover:bg-primary/15"
					>
						{t('workspaces.create.slug-suggestion', { slug: slugSuggestion })}
					</button>
				</div>
			) : null}

			{serverError ? (
				<div
					role="alert"
					className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
				>
					<AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
					<span>{serverError}</span>
				</div>
			) : null}

			<Button type="submit" className="mt-1 w-full" loading={form.formState.isSubmitting}>
				{form.formState.isSubmitting ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
				<span>{submitLabel ?? t('auth.onboarding.create-submit')}</span>
			</Button>
		</form>
	)
}

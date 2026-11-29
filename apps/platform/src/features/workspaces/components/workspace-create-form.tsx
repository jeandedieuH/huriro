import { t } from '@huriro/i18n'
import { AlertCircle, Loader2 } from 'lucide-react'
import { type ChangeEvent, useMemo, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { FormField } from '@/features/auth/components/form-field'
import { type CreateWorkspaceValues, createWorkspaceSchema } from '@/features/auth/schemas'
import { type CreatedWorkspaceResponse, createWorkspace, slugifyWorkspaceName } from '@/lib/auth'
import { zodResolver } from '@/lib/zod-resolver'

export interface WorkspaceCreateFormProps {
	/** Prefix for input ids so multiple instances on one page stay a11y-unique. */
	readonly idPrefix: string
	readonly submitLabel?: string | undefined
	/** Called with the created workspace after the server accepts it. */
	readonly onCreated: (workspace: CreatedWorkspaceResponse) => void
}

/**
 * Shared create-workspace form (name + auto-derived slug) — used by both the
 * post-auth onboarding flow and the in-app create dialog so the validation,
 * slug derivation, and error surface stay identical.
 */
export function WorkspaceCreateForm({ idPrefix, submitLabel, onCreated }: WorkspaceCreateFormProps) {
	const schema = useMemo(() => createWorkspaceSchema(), [])
	const [serverError, setServerError] = useState<string | null>(null)
	const isSlugManuallyEdited = useRef(false)

	const form = useForm<CreateWorkspaceValues>({
		resolver: zodResolver(schema),
		defaultValues: { name: '', slug: '' }
	})
	const slugValue = form.watch('slug')

	function handleNameChange(event: ChangeEvent<HTMLInputElement>) {
		if (!isSlugManuallyEdited.current) {
			form.setValue('slug', slugifyWorkspaceName(event.target.value), {
				shouldValidate: form.formState.isSubmitted
			})
		}
	}

	async function onSubmit(values: CreateWorkspaceValues) {
		setServerError(null)
		try {
			const created = await createWorkspace({ name: values.name, slug: values.slug })
			onCreated(created)
		} catch (err) {
			setServerError(err instanceof Error ? err.message : t('workspaces.create.failed'))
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
			<FormField id={nameId} label={t('auth.workspace-name')} error={form.formState.errors.name?.message}>
				<Input
					id={nameId}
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
						}
					})}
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

			<Button type="submit" className="mt-1 w-full" loading={form.formState.isSubmitting}>
				{form.formState.isSubmitting ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
				<span>{submitLabel ?? t('auth.onboarding.create-submit')}</span>
			</Button>
		</form>
	)
}

import type { PublicDocResponse } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { createFileRoute } from '@tanstack/react-router'
import { type FormEvent, lazy, Suspense, useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'

const PublicDocView = lazy(() =>
	import('@/features/docs/components/public-doc-view').then((m) => ({ default: m.PublicDocView }))
)

function resolveApiOrigin(): string {
	if (typeof window !== 'undefined') return ''
	return process.env['HURIRO_API_INTERNAL_URL'] ?? 'http://127.0.0.1:3001'
}

export const Route = createFileRoute('/p/$workspaceSlug/$publicSlug')({
	ssr: true,
	loader: async ({ params }): Promise<PublicDocResponse | null> => {
		const url = `${resolveApiOrigin()}/api/v1/public/docs/${encodeURIComponent(params.workspaceSlug)}/${encodeURIComponent(params.publicSlug)}`
		try {
			const res = await fetch(url, { credentials: 'include' })
			if (!res.ok) return null
			return (await res.json()) as PublicDocResponse
		} catch {
			return null
		}
	},
	head: ({ loaderData }) => ({
		meta: [
			{ title: loaderData ? `${loaderData.title} — ${loaderData.workspaceName}` : 'Huriro' },
			...(loaderData?.description ? [{ name: 'description', content: loaderData.description }] : []),
			{
				name: 'robots',
				content: loaderData?.allowSearchIndexing ? 'index, follow' : 'noindex, nofollow'
			}
		]
	}),
	component: PublicDocPageRoute
})

function PublicDocPageRoute() {
	const { workspaceSlug, publicSlug } = Route.useParams()
	const initialData = Route.useLoaderData()
	const [docData, setDocData] = useState<PublicDocResponse | null>(initialData)
	const [password, setPassword] = useState('')
	const [unlockError, setUnlockError] = useState(false)
	const [busy, setBusy] = useState(false)
	const [wasUnlocked, setWasUnlocked] = useState(false)

	useEffect(() => {
		setDocData(initialData)
		setPassword('')
		setUnlockError(false)
		setWasUnlocked(false)
	}, [initialData])

	if (!docData) {
		return (
			<main className="mx-auto flex min-h-dvh max-w-2xl flex-col items-center justify-center p-8 text-center">
				<h1 className="text-xl font-semibold text-foreground">{t('docs.public.not-found')}</h1>
			</main>
		)
	}

	async function handleUnlock(ev: FormEvent) {
		ev.preventDefault()
		if (!password.trim() || busy) return
		setBusy(true)
		setUnlockError(false)
		try {
			const res = await fetch(
				`/api/v1/public/docs/${encodeURIComponent(workspaceSlug)}/${encodeURIComponent(publicSlug)}/unlock`,
				{
					method: 'POST',
					credentials: 'include',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({ password })
				}
			)
			if (!res.ok) {
				setUnlockError(true)
				return
			}
			setDocData((await res.json()) as PublicDocResponse)
			setWasUnlocked(true)
			setPassword('')
		} finally {
			setBusy(false)
		}
	}

	if (docData.passwordRequired) {
		return (
			<main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center p-6">
				<form
					onSubmit={(ev) => void handleUnlock(ev)}
					className="space-y-4 rounded-xl border border-border bg-card p-6 shadow-(--shadow-1)"
				>
					<div className="space-y-1">
						<Badge tone="outline">{docData.workspaceName}</Badge>
						<h1 className="text-lg font-semibold text-foreground">{t('docs.public.protected-title')}</h1>
						<p className="text-xs text-muted-foreground">{t('docs.public.password-prompt')}</p>
					</div>
					<div className="space-y-1.5">
						<label htmlFor="public-doc-password" className="text-xs font-medium">
							{t('docs.public.password-label')}
						</label>
						<Input
							id="public-doc-password"
							type="password"
							value={password}
							onChange={(ev) => {
								setPassword(ev.target.value)
								setUnlockError(false)
							}}
							required
						/>
					</div>
					{unlockError ? (
						<p role="alert" className="text-xs text-destructive">
							{t('docs.public.invalid-password')}
						</p>
					) : null}
					<Button type="submit" disabled={busy} className="w-full">
						{t('docs.public.unlock')}
					</Button>
				</form>
			</main>
		)
	}

	return (
		<Suspense
			fallback={
				<div className="mx-auto max-w-3xl space-y-4 p-8">
					<Skeleton className="h-8 w-64" />
					<Skeleton className="h-48 w-full" />
				</div>
			}
		>
			<PublicDocView docData={docData} wasUnlocked={wasUnlocked} />
		</Suspense>
	)
}

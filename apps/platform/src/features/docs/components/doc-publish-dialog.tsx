import type { DocPageDto, DocPublicShareDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { Copy, ExternalLink, Globe, Trash2 } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { DatePicker } from '@/components/ui/date-picker'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import type { TaskApiBridge } from '@/lib/sync-bootstrap'
import { useUiStore } from '@/stores/ui-store'

const PUBLIC_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,118}[a-z0-9]$|^[a-z0-9]$/

export function isPublicShareExpired(share: DocPublicShareDto | null): boolean {
	if (!share) return false
	if (typeof share.isExpired === 'boolean') return share.isExpired
	if (!share.expiresAt) return false
	const ts = Date.parse(share.expiresAt)
	return Number.isFinite(ts) && ts <= Date.now()
}

export interface DocPublishPanelProps {
	readonly api: TaskApiBridge
	readonly page: DocPageDto
	readonly workspaceSlug?: string | undefined
	readonly active?: boolean | undefined
	readonly onShareChange?: ((share: DocPublicShareDto | null) => void) | undefined
}

export function DocPublishPanel({
	api,
	page,
	workspaceSlug = 'default',
	active = true,
	onShareChange
}: DocPublishPanelProps) {
	const pushToast = useUiStore((s) => s.pushToast)

	const [share, setShare] = useState<DocPublicShareDto | null>(null)
	const [publicSlug, setPublicSlug] = useState('')
	const [slugError, setSlugError] = useState<string | null>(null)
	const [includeChildren, setIncludeChildren] = useState(false)
	const [allowSearchIndexing, setAllowSearchIndexing] = useState(false)
	const [password, setPassword] = useState('')
	const [removePassword, setRemovePassword] = useState(false)
	const [passwordError, setPasswordError] = useState<string | null>(null)
	const [expiresAt, setExpiresAt] = useState('')
	const [busy, setBusy] = useState(false)

	useEffect(() => {
		if (!active) return
		let cancelled = false
		setPublicSlug(page.slug)
		setSlugError(null)
		setPassword('')
		setRemovePassword(false)
		setPasswordError(null)
		void api
			.getDocPublicShare(page.id)
			.then((existing) => {
				if (cancelled) return
				setShare(existing)
				onShareChange?.(existing)
				if (existing) {
					setPublicSlug(existing.publicSlug)
					setIncludeChildren(existing.includeChildren)
					setAllowSearchIndexing(existing.allowSearchIndexing)
					setExpiresAt(existing.expiresAt ? existing.expiresAt.slice(0, 10) : '')
				} else {
					setIncludeChildren(false)
					setAllowSearchIndexing(false)
					setExpiresAt('')
				}
			})
			.catch(() => {
				if (!cancelled) setShare(null)
			})
		return () => {
			cancelled = true
		}
	}, [active, api, onShareChange, page.id, page.slug])

	const expired = isPublicShareExpired(share)

	async function handleSave(ev: FormEvent) {
		ev.preventDefault()
		if (busy) return
		const cleanSlug = publicSlug.trim().toLowerCase()
		if (cleanSlug && !PUBLIC_SLUG_RE.test(cleanSlug)) {
			setSlugError(t('docs.publish.slug-invalid'))
			return
		}
		setSlugError(null)

		const trimmedPw = password.trim()
		if (!removePassword && trimmedPw.length > 0 && trimmedPw.length < 8) {
			setPasswordError(t('docs.publish.password-too-short'))
			return
		}
		setPasswordError(null)
		setBusy(true)
		try {
			const next = await api.upsertDocPublicShare(page.id, {
				...(cleanSlug ? { publicSlug: cleanSlug } : {}),
				includeChildren,
				allowSearchIndexing,
				...(removePassword ? { password: null } : trimmedPw.length >= 8 ? { password: trimmedPw } : {}),
				...(expiresAt.trim()
					? { expiresAt: new Date(`${expiresAt.trim()}T23:59:59Z`).toISOString() }
					: { expiresAt: null })
			})
			setShare(next)
			onShareChange?.(next)
			setPassword('')
			setRemovePassword(false)
			pushToast({ tone: 'success', title: next.publicSlug })
		} catch (err) {
			pushToast({ tone: 'danger', title: err instanceof Error ? err.message : 'Publish failed' })
		} finally {
			setBusy(false)
		}
	}

	async function handleRevoke() {
		if (busy) return
		setBusy(true)
		try {
			await api.revokeDocPublicShare(page.id)
			setShare(null)
			onShareChange?.(null)
			setRemovePassword(false)
			setPasswordError(null)
			pushToast({ tone: 'success', title: t('docs.publish.revoke') })
		} catch (err) {
			pushToast({ tone: 'danger', title: err instanceof Error ? err.message : 'Unpublish failed' })
		} finally {
			setBusy(false)
		}
	}

	const effectiveSlug = share?.publicSlug ?? (publicSlug.trim() || page.slug)
	const publicPath = `/p/${encodeURIComponent(workspaceSlug)}/${encodeURIComponent(effectiveSlug)}`
	const mdPath = `/api/v1/public/docs/${encodeURIComponent(workspaceSlug)}/${encodeURIComponent(effectiveSlug)}.md`
	const llmsPath = `/api/v1/public/docs/${encodeURIComponent(workspaceSlug)}/llms.txt`

	function copyAbsolute(relPath: string) {
		const full = typeof window !== 'undefined' ? `${window.location.origin}${relPath}` : relPath
		if (typeof navigator !== 'undefined' && navigator.clipboard) {
			void navigator.clipboard.writeText(full)
		}
		pushToast({ tone: 'success', title: t('docs.link.copied') })
	}

	return (
		<form onSubmit={(ev) => void handleSave(ev)} className="space-y-3">
			{share ? (
				<div className="flex items-center justify-between gap-2 rounded-md border border-border bg-muted/30 px-2.5 py-1.5 text-xs">
					<span className="truncate font-mono text-muted-foreground">{publicPath}</span>
					<Badge tone={expired ? 'warning' : 'success'}>
						{expired ? t('docs.publish.expired-badge') : t('docs.publish.live-badge')}
					</Badge>
				</div>
			) : null}

			<div className="space-y-1">
				<label htmlFor="publish-slug" className="text-xs font-medium">
					{t('docs.publish.slug')}
				</label>
				<Input
					id="publish-slug"
					value={publicSlug}
					onChange={(ev) => {
						setPublicSlug(ev.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))
						setSlugError(null)
					}}
					className="h-8 text-xs"
				/>
				{slugError ? (
					<p role="alert" className="text-xs text-destructive">
						{slugError}
					</p>
				) : null}
			</div>

			<div className="flex items-center gap-2">
				<Checkbox
					id="publish-children"
					checked={includeChildren}
					onCheckedChange={(v) => setIncludeChildren(Boolean(v))}
				/>
				<label htmlFor="publish-children" className="text-xs">
					{t('docs.publish.include-children')}
				</label>
			</div>

			<div className="flex items-center gap-2">
				<Checkbox
					id="publish-indexing"
					checked={allowSearchIndexing}
					onCheckedChange={(v) => setAllowSearchIndexing(Boolean(v))}
				/>
				<label htmlFor="publish-indexing" className="text-xs">
					{t('docs.publish.allow-indexing')}
				</label>
			</div>

			<div className="grid grid-cols-2 gap-2">
				<div className="space-y-1">
					<label htmlFor="publish-password" className="text-xs font-medium">
						{t('docs.publish.password')}
					</label>
					<Input
						id="publish-password"
						type="password"
						value={password}
						onChange={(ev) => {
							setPassword(ev.target.value)
							setPasswordError(null)
						}}
						placeholder={share?.hasPassword ? '••••••••' : ''}
						className="h-8 text-xs"
					/>
				</div>
				<div className="space-y-1">
					<label htmlFor="publish-expires" className="text-xs font-medium">
						{t('docs.publish.expires-at')}
					</label>
					<DatePicker id="publish-expires" value={expiresAt} onChange={setExpiresAt} />
				</div>
			</div>

			<p className="text-[11px] text-muted-foreground">{t('docs.publish.password-hint')}</p>

			{share?.hasPassword ? (
				<div className="flex items-center gap-2">
					<Checkbox
						id="publish-remove-password"
						checked={removePassword}
						onCheckedChange={(v) => setRemovePassword(Boolean(v))}
					/>
					<label htmlFor="publish-remove-password" className="text-xs">
						{t('docs.publish.remove-password')}
					</label>
				</div>
			) : null}
			{passwordError ? (
				<p role="alert" className="text-xs text-destructive">
					{passwordError}
				</p>
			) : null}

			{share && !expired ? (
				<div className="space-y-2 rounded-md border border-border bg-muted/30 p-2.5 text-xs">
					<div className="flex flex-wrap items-center gap-1.5">
						<Button
							type="button"
							size="sm"
							tone="outline"
							className="h-7 gap-1 px-2 text-xs"
							onClick={() => copyAbsolute(publicPath)}
						>
							<Copy className="size-3" aria-hidden />
							<span>{t('docs.publish.copy-url')}</span>
						</Button>
						<Button
							type="button"
							size="sm"
							tone="outline"
							className="h-7 gap-1 px-2 text-xs"
							onClick={() => copyAbsolute(mdPath)}
						>
							<Copy className="size-3" aria-hidden />
							<span>{t('docs.publish.copy-md')}</span>
						</Button>
						<a
							href={publicPath}
							target="_blank"
							rel="noopener noreferrer"
							className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium text-primary hover:underline"
						>
							<ExternalLink className="size-3" aria-hidden />
							<span>{t('docs.publish.open')}</span>
						</a>
						{share.allowSearchIndexing ? (
							<a
								href={llmsPath}
								target="_blank"
								rel="noopener noreferrer"
								className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground hover:underline"
							>
								<span>{t('docs.publish.llms-txt')}</span>
							</a>
						) : null}
					</div>
				</div>
			) : null}

			<div className="flex items-center justify-between gap-2 pt-1">
				{share ? (
					<Button
						type="button"
						tone="outline"
						size="sm"
						disabled={busy}
						className="gap-1 text-destructive"
						onClick={() => void handleRevoke()}
					>
						<Trash2 className="size-3.5" aria-hidden />
						<span>{t('docs.publish.revoke')}</span>
					</Button>
				) : (
					<span />
				)}
				<Button type="submit" size="sm" disabled={busy}>
					{share ? t('docs.publish.update') : t('docs.publish.save')}
				</Button>
			</div>
		</form>
	)
}

export interface DocPublishDialogProps {
	readonly api: TaskApiBridge
	readonly page: DocPageDto | null
	readonly workspaceSlug?: string | undefined
	readonly onShareChange?: ((share: DocPublicShareDto | null) => void) | undefined
}

export function DocPublishDialog({
	api,
	page,
	workspaceSlug = 'default',
	onShareChange
}: DocPublishDialogProps) {
	const open = useUiStore((s) => s.docPublishOpen)
	const setOpen = useUiStore((s) => s.setDocPublishOpen)

	if (!page) return null

	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogContent className="max-w-md">
				<DialogHeader>
					<DialogTitle className="flex items-center gap-2">
						<Globe className="size-4" aria-hidden />
						<span>{t('docs.publish.title')}</span>
					</DialogTitle>
				</DialogHeader>
				<DocPublishPanel
					api={api}
					page={page}
					workspaceSlug={workspaceSlug}
					active={open}
					onShareChange={onShareChange}
				/>
			</DialogContent>
		</Dialog>
	)
}

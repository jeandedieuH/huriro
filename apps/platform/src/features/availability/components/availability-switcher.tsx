import type { UpdateMyAvailabilityBody } from '@huriro/contracts'
import { MANUAL_AVAILABILITY_STATES } from '@huriro/domain'
import { type MessageId, t } from '@huriro/i18n'
import {
	AVAILABILITY_DND_TIMERS,
	AVAILABILITY_MANUAL_STATE_LABEL_KEYS,
	AVAILABILITY_STATUS_PRESETS,
	buildDndPatch,
	buildManualOverridePatch,
	isDndActive,
	resolveAvailabilityDurationIso
} from '@huriro/sync-client'
import { Check, ChevronUp, RefreshCw, Settings2 } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { navigateToSettingsSection } from '@/lib/navigation'
import { cn } from '@/lib/utils'
import { useOptionalWorkspace } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'
import { AVAILABILITY_STATE_LABEL_ID, availabilityStateTone } from '../availability-state'
import { useWorkspaceAvailability } from '../hooks/use-availability'
import { AvailabilityDot } from './availability-dot'

const MANUAL_STATES = MANUAL_AVAILABILITY_STATES

function labelId(key: string): MessageId {
	return key as MessageId
}

export interface AvailabilityControlsProps {
	readonly onNavigateSettings?: (() => void) | undefined
}

function AvailabilityControlsInner({ onNavigateSettings }: AvailabilityControlsProps) {
	const { myAvailability, hydrating, hydrationError, refreshMyAvailability, updateMyAvailability } =
		useWorkspaceAvailability()
	const pushToast = useUiStore((s) => s.pushToast)
	const [draft, setDraft] = useState('')
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string | null>(null)

	const row = myAvailability
	const effectiveState = row?.effectiveState ?? 'offline'
	const tone = availabilityStateTone(effectiveState)
	const activeOoo = row?.windows.find(
		(window) =>
			window.kind === 'ooo' &&
			Date.parse(window.startsAt) <= Date.now() &&
			Date.parse(window.endsAt) > Date.now()
	)
	const dndActive = isDndActive(row)

	async function commit(patch: UpdateMyAvailabilityBody, onSuccess?: () => void) {
		if (busy) return
		setBusy(true)
		setError(null)
		try {
			await updateMyAvailability({
				...patch,
				...(row ? { expectedVersion: row.version } : {})
			})
			onSuccess?.()
		} catch (err) {
			const message = err instanceof Error ? err.message : 'Could not update availability'
			setError(message)
			pushToast({ tone: 'danger', title: message })
		} finally {
			setBusy(false)
		}
	}

	function openSettings() {
		onNavigateSettings?.()
		useUiStore.getState().setDestination('settings')
		useUiStore.getState().setSettingsSection('availability')
		navigateToSettingsSection('availability')
	}

	return (
		<>
			<div className="flex items-center justify-between gap-2">
				<p className="font-semibold text-sm">{t('availability.title')}</p>
				<span
					className={cn('inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs', tone.badge)}
				>
					<AvailabilityDot state={effectiveState} size="sm" className="ring-0" />
					{t(AVAILABILITY_STATE_LABEL_ID[effectiveState])}
				</span>
			</div>

			{!row ? (
				<div className="mt-3 space-y-2 text-xs text-muted-foreground">
					<p>
						{hydrationError ?? (hydrating ? 'Loading availability…' : t('availability.settings.load-error'))}
					</p>
					<Button
						type="button"
						size="sm"
						tone="outline"
						className="h-7 gap-1.5 text-xs"
						disabled={hydrating}
						onClick={() => void refreshMyAvailability()}
					>
						<RefreshCw className="size-3" aria-hidden />
						{t('error.retry')}
					</Button>
				</div>
			) : (
				<>
					{activeOoo ? (
						<p className="mt-2 rounded-md bg-info/10 px-2 py-1.5 text-info text-xs">
							{activeOoo.title || t('availability.state.ooo')} ·{' '}
							{new Date(activeOoo.endsAt).toLocaleDateString()}
						</p>
					) : null}

					<div className="mt-3 grid grid-cols-2 gap-1.5">
						{MANUAL_STATES.map((state) => (
							<Button
								key={state}
								type="button"
								size="sm"
								tone={row.manualState === state ? 'secondary' : 'ghost'}
								className="justify-start gap-2"
								disabled={busy}
								onClick={() => void commit(buildManualOverridePatch(state))}
							>
								{row.manualState === state ? (
									<Check className="size-3.5 text-primary" aria-hidden />
								) : (
									<span className="size-3.5" aria-hidden />
								)}
								{t(labelId(AVAILABILITY_MANUAL_STATE_LABEL_KEYS[state]))}
							</Button>
						))}
					</div>

					<form
						className="mt-3 flex gap-1.5"
						onSubmit={(event) => {
							event.preventDefault()
							const trimmed = draft.trim()
							void commit(
								{
									statusText: trimmed,
									statusEmoji: trimmed ? '💬' : null,
									statusExpiresAt: null
								},
								() => setDraft('')
							)
						}}
					>
						<Input
							value={draft}
							onChange={(event) => setDraft(event.target.value)}
							placeholder={t('availability.status.placeholder')}
							maxLength={200}
							className="h-8 text-xs"
						/>
						<Button type="submit" size="sm" className="h-8" disabled={busy}>
							{t('common.save')}
						</Button>
					</form>

					<div className="mt-2 flex flex-wrap gap-1">
						{AVAILABILITY_STATUS_PRESETS.map((preset) => {
							const label = t(labelId(preset.labelKey))
							return (
								<button
									key={preset.labelKey}
									type="button"
									disabled={busy}
									onClick={() =>
										void commit({
											statusEmoji: preset.emoji,
											statusText: label,
											statusExpiresAt: null
										})
									}
									className="inline-flex items-center gap-1 rounded-md border border-border bg-surface-2/60 px-2 py-0.5 text-[11px] text-foreground transition-colors hover:bg-accent"
								>
									<span aria-hidden>{preset.emoji}</span>
									<span>{label}</span>
								</button>
							)
						})}
					</div>

					<div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-border/70 pt-2.5">
						{dndActive ? (
							<Button
								type="button"
								size="sm"
								tone="outline"
								className="h-7 text-xs"
								disabled={busy}
								onClick={() => void commit(buildDndPatch(row, null))}
							>
								{t('availability.dnd.off')}
							</Button>
						) : (
							AVAILABILITY_DND_TIMERS.map((timer) => (
								<Button
									key={timer.choice}
									type="button"
									size="sm"
									tone="outline"
									className="h-7 text-xs"
									disabled={busy}
									onClick={() =>
										void commit(buildDndPatch(row, resolveAvailabilityDurationIso(timer.choice)))
									}
								>
									{t(labelId(timer.labelKey))}
								</Button>
							))
						)}
						{row.statusText || dndActive || row.manualState !== 'auto' ? (
							<Button
								type="button"
								size="sm"
								tone="outline"
								className="h-7 text-xs"
								disabled={busy}
								onClick={() =>
									void commit({
										statusText: '',
										statusEmoji: null,
										statusExpiresAt: null,
										dndUntil: null,
										manualState: 'auto',
										manualStateExpiresAt: null
									})
								}
							>
								{t('availability.status.clear')}
							</Button>
						) : null}
						<Button
							type="button"
							size="sm"
							tone="ghost"
							className="h-7 gap-1.5 text-xs"
							onClick={openSettings}
						>
							<Settings2 className="size-3.5" aria-hidden />
							{t('nav.settings')}
						</Button>
					</div>

					{error ? <p className="mt-2 text-destructive text-xs">{error}</p> : null}
				</>
			)}
		</>
	)
}

function AvailabilitySwitcherInner({ collapsed }: { readonly collapsed: boolean }) {
	const { myAvailability } = useWorkspaceAvailability()
	const [open, setOpen] = useState(false)

	const row = myAvailability
	const effectiveState = row?.effectiveState ?? 'offline'

	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger asChild>
				<Button
					type="button"
					tone="ghost"
					size={collapsed ? 'icon' : 'sm'}
					className={cn('w-full justify-start gap-2 text-sidebar-foreground', collapsed && 'mx-auto w-auto')}
					aria-label={t('availability.sidebar')}
				>
					<AvailabilityDot state={effectiveState} size="md" />
					{!collapsed ? (
						<>
							<span className="min-w-0 flex-1 truncate text-start">
								{row?.statusEmoji ? `${row.statusEmoji} ` : ''}
								{row?.statusText || t(AVAILABILITY_STATE_LABEL_ID[effectiveState])}
							</span>
							<ChevronUp className="size-3.5 shrink-0 opacity-60" aria-hidden />
						</>
					) : null}
				</Button>
			</PopoverTrigger>
			<PopoverContent side={collapsed ? 'right' : 'top'} align="start" className="w-80">
				<AvailabilityControlsInner onNavigateSettings={() => setOpen(false)} />
			</PopoverContent>
		</Popover>
	)
}

/** Workspace-guarded availability controls for embedding inside the rail account popover. */
export function AvailabilityControls({ onNavigateSettings }: AvailabilityControlsProps) {
	const workspace = useOptionalWorkspace()
	if (!workspace) return null
	return <AvailabilityControlsInner onNavigateSettings={onNavigateSettings} />
}

/** Workspace-guarded availability section rendered inside the sidebar account menu. */
export function AccountAvailabilitySection({ onClose }: { readonly onClose?: (() => void) | undefined }) {
	const workspace = useOptionalWorkspace()
	if (!workspace) return null
	return (
		<div className="border-t border-border/70 pt-2.5">
			<AvailabilityControlsInner onNavigateSettings={onClose} />
		</div>
	)
}

function MyAvailabilityDotBadgeInner({ className }: { readonly className?: string | undefined }) {
	const { myAvailability } = useWorkspaceAvailability()
	const effectiveState = myAvailability?.effectiveState ?? 'offline'
	return <AvailabilityDot state={effectiveState} size="sm" className={className} />
}

/** Live presence corner badge for the rail avatar (no-op outside a booted workspace). */
export function MyAvailabilityDotBadge({ className }: { readonly className?: string | undefined }) {
	const workspace = useOptionalWorkspace()
	if (!workspace) return null
	return <MyAvailabilityDotBadgeInner className={className} />
}

/** Renders only inside a booted workspace (sidebar stories render without one). */
export function AvailabilitySwitcher({ collapsed = false }: { readonly collapsed?: boolean }) {
	const workspace = useOptionalWorkspace()
	if (!workspace) return null
	return <AvailabilitySwitcherInner collapsed={collapsed} />
}

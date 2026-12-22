import type { AiModelTier } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { History, Plus, Send, Sparkles, Trash2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { TaskApiBridge } from '@/lib/api-bridge'
import { useUiStore } from '@/stores/ui-store'
import { useAiAssistant } from '../hooks/use-ai-assistant'
import {
	scopedAiUnavailableDescription,
	sharedScopedAiUnavailableReason,
	useSharedScopedAiAvailability
} from '../scoped'
import { AssistantMessageList } from './assistant-message-list'

export interface AiAssistantDrawerProps {
	readonly api: TaskApiBridge
}

/**
 * Built-in Workspace Assistant slide-over (`Mod+Shift+A`, §7.3).
 * Lazy-loaded in `__root.tsx` to preserve the <= 200 KB gzip initial shell budget.
 */
export function AiAssistantDrawer({ api }: AiAssistantDrawerProps) {
	const open = useUiStore((s) => s.aiAssistantOpen)
	const setOpen = useUiStore((s) => s.setAiAssistantOpen)
	const setDestination = useUiStore((s) => s.setDestination)
	const setSettingsSection = useUiStore((s) => s.setSettingsSection)
	const initialPrompt = useUiStore((s) => s.aiInitialPrompt)
	const setInitialPrompt = useUiStore((s) => s.setAiInitialPrompt)
	const [draft, setDraft] = useState('')
	const [showHistory, setShowHistory] = useState(false)

	useEffect(() => {
		if (!open || !initialPrompt) return
		setDraft(initialPrompt)
		setInitialPrompt(null)
	}, [initialPrompt, open, setInitialPrompt])

	const assistant = useAiAssistant(api, open)
	const availability = useSharedScopedAiAvailability(open ? api : null)
	const globalUnavailableReason = sharedScopedAiUnavailableReason(availability)
	const isCloudQuotaError =
		assistant.errorCode === 'ai_addon_required' ||
		assistant.errorCode === 'ai_credits_exhausted' ||
		assistant.errorCode === 'member_cap_exceeded'

	if (!open) return null

	async function handleSubmit(ev: React.FormEvent) {
		ev.preventDefault()
		const text = draft.trim()
		if (!text) return
		setDraft('')
		await assistant.sendMessage(text)
	}

	return (
		<div
			role="dialog"
			aria-modal="false"
			aria-label={t('ai.assistant.title')}
			className="fixed inset-y-0 end-0 z-50 flex w-full max-w-md flex-col border-s border-border bg-background shadow-2xl"
		>
			<header className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
				<div className="flex min-w-0 items-center gap-2.5">
					<span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
						<Sparkles className="size-4" aria-hidden />
					</span>
					<div className="min-w-0">
						<div className="flex items-center gap-2">
							<h2 className="truncate text-sm font-semibold text-foreground">{t('ai.assistant.title')}</h2>
							<Badge tone="outline" className="font-mono text-[10px]">
								{t('ai.assistant.shortcut')}
							</Badge>
						</div>
						<p className="truncate text-xs text-muted-foreground">{t('ai.assistant.subtitle')}</p>
					</div>
				</div>
				<div className="flex items-center gap-1">
					<Button
						type="button"
						size="sm"
						tone="ghost"
						aria-label={t('ai.assistant.threads')}
						onClick={() => setShowHistory((v) => !v)}
					>
						<History className="size-4" />
					</Button>
					<Button
						type="button"
						size="sm"
						tone="ghost"
						aria-label={t('ai.assistant.new-thread')}
						onClick={() => {
							setShowHistory(false)
							assistant.startNewThread()
						}}
					>
						<Plus className="size-4" />
					</Button>
					<Button
						type="button"
						size="sm"
						tone="ghost"
						aria-label={t('common.close')}
						onClick={() => setOpen(false)}
					>
						<X className="size-4" />
					</Button>
				</div>
			</header>

			{showHistory ? (
				<div className="max-h-56 space-y-1 overflow-y-auto border-b border-border bg-surface-2/30 p-2">
					{assistant.threads.length === 0 ? (
						<p className="p-2 text-xs text-muted-foreground">{t('empty.title')}</p>
					) : (
						assistant.threads.map((thread) => (
							<div
								key={thread.id}
								className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-xs hover:bg-surface-2"
							>
								<button
									type="button"
									className="min-w-0 flex-1 truncate text-start font-medium text-foreground"
									onClick={() => {
										setShowHistory(false)
										void assistant.loadThread(thread.id)
									}}
								>
									{thread.title}
								</button>
								<button
									type="button"
									aria-label={t('common.delete')}
									onClick={() => void assistant.removeThread(thread.id)}
									className="text-muted-foreground hover:text-destructive"
								>
									<Trash2 className="size-3.5" />
								</button>
							</div>
						))
					)}
				</div>
			) : null}

			{assistant.credits ? (
				<div className="flex items-center justify-between gap-2 border-b border-border bg-surface-2/40 px-4 py-2 text-xs">
					<div className="flex items-center gap-1">
						{assistant.availableModelTiers.map((tier: AiModelTier) => (
							<Button
								key={tier}
								type="button"
								size="sm"
								tone={assistant.modelTier === tier ? 'default' : 'ghost'}
								aria-pressed={assistant.modelTier === tier}
								onClick={() => assistant.setModelTier(tier)}
								className="h-6 px-2 text-[11px] capitalize"
							>
								{tier}
							</Button>
						))}
					</div>
					<Badge
						tone={
							assistant.credits.limitsExempt
								? 'success'
								: assistant.credits.warn80Pct
									? 'warning'
									: 'secondary'
						}
						className="tnum text-[11px]"
					>
						{assistant.credits.limitsExempt
							? 'Unlimited AI'
							: `${assistant.credits.remainingCredits.toLocaleString()} credits`}
					</Badge>
				</div>
			) : null}

			{globalUnavailableReason ? (
				<div
					role="status"
					className="space-y-1 border-b border-border bg-surface-2/60 px-4 py-2 text-xs text-muted-foreground"
				>
					<p className="font-medium text-foreground">{t('ai.scoped.unavailable.title')}</p>
					<p>{scopedAiUnavailableDescription(globalUnavailableReason)}</p>
				</div>
			) : null}

			{assistant.error ? (
				<div className="space-y-2 border-b border-destructive/30 bg-destructive/10 px-4 py-2 text-xs text-destructive">
					<p>{assistant.error}</p>
					{isCloudQuotaError ? (
						<Button
							type="button"
							size="sm"
							tone="outline"
							onClick={() => {
								setSettingsSection('billing')
								setDestination('settings')
								setOpen(false)
							}}
						>
							{t('settings.ai.assistant.upgrade-cta')}
						</Button>
					) : null}
				</div>
			) : null}

			<AssistantMessageList
				messages={assistant.messages}
				streamingText={assistant.streamingText}
				streamingCitations={assistant.streamingCitations}
				streamingTools={assistant.streamingTools}
				sending={assistant.sending}
				onUndo={assistant.undoTool}
				onDecideApproval={assistant.decideToolApproval}
			/>

			<form onSubmit={(e) => void handleSubmit(e)} className="border-t border-border p-3">
				<div className="flex items-center gap-2">
					<Input
						value={draft}
						onChange={(e) => setDraft(e.target.value)}
						placeholder={t('ai.assistant.placeholder')}
						aria-label={t('ai.assistant.placeholder')}
						disabled={assistant.sending || globalUnavailableReason !== null}
					/>
					<Button
						type="submit"
						size="sm"
						tone="default"
						disabled={assistant.sending || draft.trim().length === 0 || globalUnavailableReason !== null}
						loading={assistant.sending}
					>
						<Send className="size-3.5" aria-hidden />
						<span>{t('ai.assistant.send')}</span>
					</Button>
				</div>
			</form>
		</div>
	)
}

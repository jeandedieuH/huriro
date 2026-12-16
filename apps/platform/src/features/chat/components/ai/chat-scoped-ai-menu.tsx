import { t } from '@huriro/i18n'
import { ListChecks, PenLine } from 'lucide-react'
import { useMemo } from 'react'
import { ScopedAiActionMenu, type ScopedAiActionMenuItem } from '@/features/ai-assistant/scoped'
import { cn } from '@/lib/utils'
import {
	type ChatScopedAiAction,
	type ChatScopedAiScopeCapture,
	useChatScopedAiStore
} from './chat-scoped-ai-store'

export interface ChatScopedAiMenuProps {
	readonly surfaceId: string
	readonly composerKey: string
	/** Pure, read-only capture invoked exactly when a menu action is chosen. */
	readonly captureScope: () => ChatScopedAiScopeCapture | null
	readonly disabled?: boolean | undefined
	readonly actionsDisabled?: boolean | undefined
	/** Icon-only trigger for narrow surfaces such as the thread panel. */
	readonly compact?: boolean | undefined
	readonly className?: string | undefined
}

/** Compact verb menu shared by the channel header and thread panel; it never starts generation itself. */
export function ChatScopedAiMenu({
	surfaceId,
	composerKey,
	captureScope,
	disabled,
	actionsDisabled,
	compact,
	className
}: ChatScopedAiMenuProps) {
	const openAction = useChatScopedAiStore((state) => state.openAction)

	const items = useMemo<readonly ScopedAiActionMenuItem[]>(() => {
		function open(action: ChatScopedAiAction) {
			const capture = captureScope()
			if (!capture) return
			openAction(surfaceId, {
				action,
				composerKey,
				scope: capture.scope,
				rangeKind: capture.rangeKind,
				...(capture.rangeCount !== undefined ? { rangeCount: capture.rangeCount } : {})
			})
		}

		return [
			{
				id: 'chat.catch_up',
				label: t('ai.scoped.chat.catch-up'),
				icon: <ListChecks aria-hidden="true" />,
				disabled: Boolean(actionsDisabled),
				onSelect: () => open('chat.catch_up')
			},
			{
				id: 'chat.draft_reply',
				label: t('ai.scoped.chat.draft-reply'),
				icon: <PenLine aria-hidden="true" />,
				disabled: Boolean(actionsDisabled),
				onSelect: () => open('chat.draft_reply')
			}
		]
	}, [actionsDisabled, captureScope, composerKey, openAction, surfaceId])

	return (
		<ScopedAiActionMenu
			items={items}
			disabled={Boolean(disabled)}
			className={cn(compact && 'px-2.5 [&>span]:hidden', className)}
		/>
	)
}

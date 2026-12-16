import { t } from '@huriro/i18n'
import { SendHorizontal } from 'lucide-react'
import { type KeyboardEvent, useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

export interface FollowupComposerProps {
	readonly onSubmit: (text: string) => boolean | Promise<boolean>
	readonly disabled?: boolean
	readonly label?: string
	readonly placeholder?: string
	readonly className?: string
}

/**
 * Short same-scope refinement composer. The visible label is intentional —
 * placeholder copy disappears while typing and must never be the only name.
 */
export function FollowupComposer({
	onSubmit,
	disabled,
	label,
	placeholder,
	className
}: FollowupComposerProps) {
	const inputId = useId()
	const [value, setValue] = useState('')
	const [pending, setPending] = useState(false)
	const effectiveDisabled = Boolean(disabled || pending)

	async function submitCurrentValue() {
		const text = value.trim()
		if (!text || effectiveDisabled) return
		setPending(true)
		try {
			const accepted = await onSubmit(text)
			// Keep the text on failure so a retry does not force the user to retype it.
			if (accepted !== false) setValue('')
		} catch {
			// The session frame owns error presentation; the composer only preserves
			// the unsubmitted text and avoids an unhandled rejection from Enter.
		} finally {
			setPending(false)
		}
	}

	function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
		const isComposing = event.nativeEvent.isComposing || event.keyCode === 229
		if (event.key === 'Enter' && !event.shiftKey && !isComposing) {
			event.preventDefault()
			void submitCurrentValue()
			return
		}
		if (event.key === 'Escape' && value) {
			// Escape first clears local text; when empty it bubbles so a parent frame
			// or dialog can perform its normal close/collapse behavior.
			event.preventDefault()
			event.stopPropagation()
			setValue('')
		}
	}

	return (
		<form
			className={cn('space-y-1.5', className)}
			onSubmit={(event) => {
				event.preventDefault()
				void submitCurrentValue()
			}}
		>
			<label htmlFor={inputId} className="text-xs font-medium text-muted-foreground">
				{label ?? t('ai.scoped.followup.label')}
			</label>
			<div className="flex items-end gap-2">
				<Textarea
					id={inputId}
					value={value}
					onChange={(event) => setValue(event.target.value)}
					onKeyDown={handleKeyDown}
					placeholder={placeholder ?? t('ai.scoped.followup.placeholder')}
					disabled={effectiveDisabled}
					maxLength={1200}
					rows={1}
					className="min-h-11 flex-1 resize-y px-3 py-2.5"
				/>
				<Button
					type="submit"
					size="sm"
					disabled={effectiveDisabled || !value.trim()}
					loading={pending}
					className="min-h-11 shrink-0 px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
				>
					<SendHorizontal aria-hidden="true" />
					{t('ai.scoped.followup.submit')}
				</Button>
			</div>
		</form>
	)
}

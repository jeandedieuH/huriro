import { type FormEvent, type ReactNode, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

export const CURATED_ICONS = [
	'📘',
	'📝',
	'✨',
	'🚀',
	'🧭',
	'⚙️',
	'📐',
	'🧪',
	'📊',
	'💡',
	'🎯',
	'🛡️',
	'🔐',
	'📌',
	'🗂️',
	'🏗️',
	'⚡',
	'🌿',
	'🔥',
	'💬',
	'📋',
	'🎨',
	'🧩',
	'📈',
	'🌍',
	'🤝',
	'🧠',
	'📚',
	'✅',
	'🎉',
	'🛠️',
	'🌟'
] as const

export interface IconPickerLabels {
	readonly label: string
	readonly remove: string
	readonly customPlaceholder: string
	readonly save: string
}

export interface IconPickerPanelProps {
	readonly icon: string | null
	readonly onSelect: (icon: string | null) => void
	readonly labels: IconPickerLabels
}

/**
 * Picker body (curated grid + custom emoji + remove). Exported separately so it can
 * live in a popover or a dialog.
 */
export function IconPickerPanel({ icon, onSelect, labels }: IconPickerPanelProps) {
	const [customDraft, setCustomDraft] = useState('')

	function applyIcon(nextIcon: string | null) {
		onSelect(nextIcon)
		setCustomDraft('')
	}

	function handleCustomSubmit(ev: FormEvent) {
		ev.preventDefault()
		ev.stopPropagation()
		const cleaned = Array.from(customDraft.trim()).slice(0, 4).join('')
		if (!cleaned) return
		applyIcon(cleaned)
	}

	return (
		<>
			<div className="flex items-center justify-between gap-2">
				<span className="text-xs font-medium text-muted-foreground">{labels.label}</span>
				{icon ? (
					<Button
						type="button"
						size="sm"
						tone="ghost"
						className="h-6 px-2 text-xs text-muted-foreground hover:text-destructive"
						onClick={() => applyIcon(null)}
					>
						{labels.remove}
					</Button>
				) : null}
			</div>

			<form onSubmit={handleCustomSubmit} className="flex items-center gap-1.5">
				<Input
					aria-label={labels.customPlaceholder}
					value={customDraft}
					onChange={(ev) => setCustomDraft(ev.target.value)}
					placeholder={labels.customPlaceholder}
					className="h-7 flex-1 text-xs"
				/>
				<Button type="submit" size="sm" tone="outline" className="h-7 px-2 text-xs">
					{labels.save}
				</Button>
			</form>

			<div className="grid grid-cols-8 gap-1">
				{CURATED_ICONS.map((emoji) => (
					<button
						key={emoji}
						type="button"
						aria-label={emoji}
						onClick={() => applyIcon(emoji)}
						className={cn(
							'flex size-7 items-center justify-center rounded-md text-base transition-colors hover:bg-accent',
							icon === emoji && 'bg-accent ring-1 ring-primary/50'
						)}
					>
						{emoji}
					</button>
				))}
			</div>
		</>
	)
}

export interface IconPickerProps {
	readonly icon: string | null
	readonly disabled?: boolean | undefined
	readonly onSelect: (icon: string | null) => void
	readonly trigger: ReactNode
	readonly labels: IconPickerLabels
	readonly contentClassName?: string | undefined
}

export function IconPicker({
	icon,
	disabled = false,
	onSelect,
	trigger,
	labels,
	contentClassName
}: IconPickerProps) {
	const [open, setOpen] = useState(false)

	if (disabled) return <>{trigger}</>

	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger asChild>{trigger}</PopoverTrigger>
			<PopoverContent
				align="start"
				aria-label={labels.label}
				className={cn('w-72 space-y-2.5 p-3', contentClassName)}
			>
				<IconPickerPanel
					icon={icon}
					labels={labels}
					onSelect={(nextIcon) => {
						onSelect(nextIcon)
						setOpen(false)
					}}
				/>
			</PopoverContent>
		</Popover>
	)
}

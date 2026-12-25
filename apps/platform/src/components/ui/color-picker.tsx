import { Check, ChevronDown } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

export const COLOR_TOKENS = [
	'neutral',
	'primary',
	'danger',
	'orange',
	'warning',
	'success',
	'teal',
	'info',
	'violet',
	'pink'
] as const

export type ColorToken = (typeof COLOR_TOKENS)[number]

const COLOR_SWATCH_CLASS: Record<ColorToken, string> = {
	neutral: 'bg-muted-foreground/60',
	primary: 'bg-primary',
	danger: 'bg-destructive',
	orange: 'bg-(--orange)',
	warning: 'bg-(--warning)',
	success: 'bg-(--success)',
	teal: 'bg-(--teal)',
	info: 'bg-(--info)',
	violet: 'bg-(--violet)',
	pink: 'bg-(--pink)'
}

const COLOR_CHIP_CLASS: Record<ColorToken, string> = {
	neutral: 'border-border/70 bg-surface-2/70 text-muted-foreground',
	primary: 'border-primary/25 bg-primary/10 text-foreground',
	danger: 'border-destructive/25 bg-destructive/10 text-foreground',
	orange: 'border-(--orange)/25 bg-(--orange)/10 text-foreground',
	warning: 'border-(--warning)/25 bg-(--warning)/10 text-foreground',
	success: 'border-(--success)/25 bg-(--success)/10 text-foreground',
	teal: 'border-(--teal)/25 bg-(--teal)/10 text-foreground',
	info: 'border-(--info)/25 bg-(--info)/10 text-foreground',
	violet: 'border-(--violet)/25 bg-(--violet)/10 text-foreground',
	pink: 'border-(--pink)/25 bg-(--pink)/10 text-foreground'
}

export function isColorToken(value: string): value is ColorToken {
	return (COLOR_TOKENS as readonly string[]).includes(value)
}

export function colorTokenSwatchClass(value: string): string {
	return isColorToken(value) ? COLOR_SWATCH_CLASS[value] : 'bg-muted-foreground/40'
}

export function colorTokenChipClass(value: string): string {
	return isColorToken(value) ? COLOR_CHIP_CLASS[value] : COLOR_CHIP_CLASS.neutral
}

export function ColorSwatch({ value, className }: { readonly value: string; readonly className?: string }) {
	return (
		<span
			aria-hidden
			className={cn(
				'inline-block size-3.5 shrink-0 rounded-full border border-border/60 shadow-(--shadow-1)',
				colorTokenSwatchClass(value),
				className
			)}
		/>
	)
}

export interface ColorPickerLabels {
	readonly label: string
	readonly options: Readonly<Record<string, string>>
}

export interface ColorPickerPanelProps {
	readonly value: string
	readonly onSelect: (value: string) => void
	readonly labels: ColorPickerLabels
}

/**
 * Picker body (semantic token swatches). Exported separately so it can live in a
 * popover or a dialog.
 */
export function ColorPickerPanel({ value, onSelect, labels }: ColorPickerPanelProps) {
	const selectedLabel = labels.options[value] ?? value

	return (
		<div className="space-y-3">
			<div className="flex items-center justify-between gap-2">
				<span className="text-xs font-medium text-muted-foreground">{labels.label}</span>
				<span className="inline-flex items-center gap-1.5 rounded-md border border-border/70 bg-surface-2/60 px-2 py-0.5 text-[11px] font-medium text-foreground">
					<ColorSwatch value={value} className="size-2.5" />
					{selectedLabel}
				</span>
			</div>
			<div className="grid grid-cols-5 justify-items-center gap-1.5">
				{COLOR_TOKENS.map((token) => {
					const selected = value === token
					const optionLabel = labels.options[token] ?? token
					return (
						<button
							key={token}
							type="button"
							aria-label={optionLabel}
							aria-pressed={selected}
							title={optionLabel}
							onClick={() => onSelect(token)}
							className={cn(
								'group relative flex size-8 items-center justify-center rounded-lg outline-none transition-[background-color,transform,box-shadow] duration-(--motion-duration-fast) hover:bg-accent active:scale-95 focus-visible:ring-2 focus-visible:ring-ring',
								selected && 'bg-accent ring-2 ring-ring/60'
							)}
						>
							<span
								className={cn(
									'size-5 rounded-full border border-border/60 shadow-(--shadow-1) transition-transform duration-(--motion-duration-fast) group-hover:scale-110',
									colorTokenSwatchClass(token)
								)}
							/>
							{selected ? (
								<span className="absolute -right-0.5 -bottom-0.5 flex size-3.5 items-center justify-center rounded-full border border-border bg-background text-foreground shadow-(--shadow-1)">
									<Check className="size-2.5" strokeWidth={3} aria-hidden />
								</span>
							) : null}
						</button>
					)
				})}
			</div>
		</div>
	)
}

export interface ColorPickerProps {
	readonly value: string
	readonly onSelect: (value: string) => void
	readonly labels: ColorPickerLabels
	readonly disabled?: boolean | undefined
	readonly id?: string | undefined
	readonly trigger?: ReactNode
	readonly className?: string | undefined
	readonly contentClassName?: string | undefined
}

export function ColorPicker({
	value,
	onSelect,
	labels,
	disabled = false,
	id,
	trigger,
	className,
	contentClassName
}: ColorPickerProps) {
	const [open, setOpen] = useState(false)
	const currentLabel = labels.options[value] ?? value

	if (disabled && trigger) return <>{trigger}</>

	const defaultTrigger = (
		<Button
			id={id}
			type="button"
			tone="outline"
			disabled={disabled}
			aria-label={`${labels.label}: ${currentLabel}`}
			className={cn('h-9 w-full justify-start gap-2 px-3 font-normal', className)}
		>
			<ColorSwatch value={value} />
			<span className="min-w-0 flex-1 truncate text-left text-sm">{currentLabel}</span>
			<ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
		</Button>
	)

	if (disabled) return defaultTrigger

	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger asChild>{trigger ?? defaultTrigger}</PopoverTrigger>
			<PopoverContent align="start" aria-label={labels.label} className={cn('w-60 p-3', contentClassName)}>
				<ColorPickerPanel
					value={value}
					labels={labels}
					onSelect={(nextValue) => {
						onSelect(nextValue)
						setOpen(false)
					}}
				/>
			</PopoverContent>
		</Popover>
	)
}

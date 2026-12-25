import type { DocCoverGradient } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { Check, ChevronDown, Image as ImageIcon, Shuffle } from 'lucide-react'
import { type ReactNode, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import {
	COVER_CATEGORIES,
	COVER_PRESET_IDS,
	COVER_PRESETS,
	type CoverCategory,
	getCoverPreset,
	getCoverStyle,
	isCoverPresetId,
	pickRandomCoverPreset
} from './cover-presets'

export {
	COVER_CATEGORIES,
	COVER_PRESET_IDS,
	COVER_PRESETS,
	type CoverCategory,
	getCoverPreset,
	getCoverStyle,
	isCoverPresetId,
	pickRandomCoverPreset
}

export interface CoverPickerLabels {
	readonly label: string
	readonly remove: string
	readonly none?: string | undefined
	readonly allCategory?: string | undefined
	readonly random?: string | undefined
}

export interface CoverPickerPanelProps {
	readonly value: string | null
	readonly onSelect: (cover: DocCoverGradient | null) => void
	readonly labels?: CoverPickerLabels | undefined
}

/**
 * Picker body (category tabs + visual swatch cards + shuffle + remove).
 * Exported separately so it can live in a popover or a dialog.
 */
export function CoverPickerPanel({ value, onSelect, labels }: CoverPickerPanelProps) {
	const [activeCategory, setActiveCategory] = useState<CoverCategory | 'all'>('all')

	const titleLabel = labels?.label ?? t('docs.cover.choose')
	const removeLabel = labels?.remove ?? t('docs.cover.remove')
	const allLabel = labels?.allCategory ?? t('cover.picker.all')
	const randomLabel = labels?.random ?? t('cover.picker.random')

	const filteredPresets = useMemo(
		() =>
			activeCategory === 'all'
				? COVER_PRESETS
				: COVER_PRESETS.filter((preset) => preset.category === activeCategory),
		[activeCategory]
	)

	const activePreset = getCoverPreset(value)

	return (
		<div className="space-y-2.5">
			<div className="flex items-center justify-between gap-2">
				<span className="text-xs font-medium text-muted-foreground">{titleLabel}</span>
				<div className="flex items-center gap-1">
					<Button
						type="button"
						size="icon"
						tone="ghost"
						aria-label={randomLabel}
						title={randomLabel}
						className="size-6 text-muted-foreground hover:text-foreground"
						onClick={() => onSelect(pickRandomCoverPreset(value))}
					>
						<Shuffle className="size-3.5" aria-hidden />
					</Button>
					{activePreset ? (
						<Button
							type="button"
							size="sm"
							tone="ghost"
							className="h-6 px-2 text-xs text-muted-foreground hover:text-destructive"
							onClick={() => onSelect(null)}
						>
							{removeLabel}
						</Button>
					) : null}
				</div>
			</div>

			<fieldset className="flex flex-wrap items-center gap-1 border-0 p-0">
				<legend className="sr-only">{titleLabel}</legend>
				<button
					type="button"
					aria-pressed={activeCategory === 'all'}
					onClick={() => setActiveCategory('all')}
					className={cn(
						'rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
						activeCategory === 'all'
							? 'bg-accent text-foreground'
							: 'text-muted-foreground hover:bg-accent/50 hover:text-foreground'
					)}
				>
					{allLabel}
				</button>
				{COVER_CATEGORIES.map((cat) => (
					<button
						key={cat.id}
						type="button"
						aria-pressed={activeCategory === cat.id}
						onClick={() => setActiveCategory(cat.id)}
						className={cn(
							'rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
							activeCategory === cat.id
								? 'bg-accent text-foreground'
								: 'text-muted-foreground hover:bg-accent/50 hover:text-foreground'
						)}
					>
						{t(cat.labelKey)}
					</button>
				))}
			</fieldset>

			<div className="grid max-h-60 grid-cols-3 gap-1.5 overflow-y-auto pr-1">
				{filteredPresets.map((preset) => {
					const selected = activePreset?.id === preset.id
					const presetLabel = t(preset.labelKey)
					return (
						<button
							key={preset.id}
							type="button"
							aria-label={presetLabel}
							aria-pressed={selected}
							onClick={() => onSelect(preset.id)}
							className={cn(
								'group relative flex flex-col gap-1 rounded-lg border p-1 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
								selected
									? 'border-primary bg-accent/60 ring-1 ring-primary/40'
									: 'border-border/60 hover:border-border hover:bg-accent/40'
							)}
						>
							<span className="relative h-11 w-full overflow-hidden rounded-md border border-border/40">
								<span
									aria-hidden
									className="block size-full transition-transform duration-(--motion-duration-fast) group-hover:scale-105"
									style={getCoverStyle(preset.id)}
								/>
								{selected ? (
									<span className="absolute top-1 right-1 flex size-4 items-center justify-center rounded-full border border-border bg-background text-foreground shadow-(--shadow-1)">
										<Check className="size-2.5" strokeWidth={3} aria-hidden />
									</span>
								) : null}
							</span>
							<span className="truncate px-0.5 text-[11px] font-medium text-foreground">{presetLabel}</span>
						</button>
					)
				})}
			</div>
		</div>
	)
}

export interface CoverPickerProps {
	readonly value: string | null
	readonly onSelect: (cover: DocCoverGradient | null) => void
	readonly disabled?: boolean | undefined
	readonly id?: string | undefined
	readonly ariaLabel?: string | undefined
	readonly labels?: CoverPickerLabels | undefined
	readonly trigger?: ReactNode
	readonly align?: 'start' | 'center' | 'end' | undefined
	readonly className?: string | undefined
	readonly contentClassName?: string | undefined
	readonly open?: boolean | undefined
	readonly onOpenChange?: ((open: boolean) => void) | undefined
}

export function CoverPicker({
	value,
	onSelect,
	disabled = false,
	id,
	ariaLabel,
	labels,
	trigger,
	align = 'start',
	className,
	contentClassName,
	open: controlledOpen,
	onOpenChange: controlledOnOpenChange
}: CoverPickerProps) {
	const [internalOpen, setInternalOpen] = useState(false)
	const open = controlledOpen ?? internalOpen
	const setOpen = controlledOnOpenChange ?? setInternalOpen

	const titleLabel = labels?.label ?? t('docs.cover.choose')
	const noneLabel = labels?.none ?? t('cover.picker.none')
	const activePreset = getCoverPreset(value)

	if (disabled && trigger) return <>{trigger}</>

	const defaultTrigger = (
		<Button
			id={id}
			type="button"
			tone="outline"
			disabled={disabled}
			aria-label={ariaLabel ?? titleLabel}
			className={cn('h-9 w-full justify-start gap-2 px-3 font-normal', className)}
		>
			{activePreset ? (
				<>
					<span
						aria-hidden
						className="h-5 w-8 shrink-0 rounded-sm border border-border/50"
						style={getCoverStyle(activePreset.id)}
					/>
					<span className="min-w-0 flex-1 truncate text-left text-sm text-foreground">
						{t(activePreset.labelKey)}
					</span>
				</>
			) : (
				<>
					<ImageIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
					<span className="min-w-0 flex-1 truncate text-left text-sm text-muted-foreground">{noneLabel}</span>
				</>
			)}
			<ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
		</Button>
	)

	if (disabled) return defaultTrigger

	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger asChild>{trigger ?? defaultTrigger}</PopoverTrigger>
			<PopoverContent
				align={align}
				aria-label={titleLabel}
				className={cn(
					'w-80 rounded-xl border-border/90 bg-popover/98 p-3 shadow-(--shadow-3) backdrop-blur-md',
					contentClassName
				)}
			>
				<CoverPickerPanel
					value={value}
					labels={labels}
					onSelect={(nextCover) => {
						onSelect(nextCover)
						setOpen(false)
					}}
				/>
			</PopoverContent>
		</Popover>
	)
}

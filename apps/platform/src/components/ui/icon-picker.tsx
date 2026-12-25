import { t } from '@huriro/i18n'
import { Search, Shuffle, X } from 'lucide-react'
import { type FormEvent, type ReactNode, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import {
	CURATED_ICONS,
	filterIconCatalog,
	ICON_CATALOG,
	ICON_CATEGORIES,
	type IconCatalogEntry,
	type IconCategoryId,
	pickRandomIcon
} from './icon-catalog'

export { CURATED_ICONS, ICON_CATALOG, ICON_CATEGORIES, type IconCatalogEntry, type IconCategoryId }

export interface IconPickerLabels {
	readonly label: string
	readonly remove: string
	readonly customPlaceholder: string
	readonly save: string
	readonly searchPlaceholder?: string | undefined
	readonly allCategory?: string | undefined
	readonly random?: string | undefined
	readonly noResults?: string | undefined
}

export interface IconPickerPanelProps {
	readonly icon: string | null
	readonly onSelect: (icon: string | null) => void
	readonly labels: IconPickerLabels
}

function IconButton({
	entry,
	selected,
	onPick
}: {
	readonly entry: IconCatalogEntry
	readonly selected: boolean
	readonly onPick: (emoji: string) => void
}) {
	return (
		<button
			type="button"
			aria-label={entry.emoji}
			aria-pressed={selected}
			title={entry.name}
			onClick={() => onPick(entry.emoji)}
			className={cn(
				'flex size-8 items-center justify-center rounded-md text-base transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
				selected && 'bg-accent ring-1 ring-primary/60'
			)}
		>
			<span aria-hidden>{entry.emoji}</span>
		</button>
	)
}

/**
 * Picker body: searchable, categorized icon grid + random shuffle + custom emoji + remove.
 * Exported separately so it can live in a popover or a dialog.
 */
export function IconPickerPanel({ icon, onSelect, labels }: IconPickerPanelProps) {
	const [customDraft, setCustomDraft] = useState('')
	const [searchQuery, setSearchQuery] = useState('')
	const [activeCategory, setActiveCategory] = useState<IconCategoryId | 'all'>('all')

	const searchPlaceholder = labels.searchPlaceholder ?? t('icon-picker.search-placeholder')
	const allLabel = labels.allCategory ?? t('icon-picker.all')
	const randomLabel = labels.random ?? t('icon-picker.random')
	const noResultsLabel = labels.noResults ?? t('icon-picker.no-results')

	const filteredEntries = useMemo(
		() => filterIconCatalog(searchQuery, activeCategory),
		[searchQuery, activeCategory]
	)

	const groupedEntries = useMemo(() => {
		if (activeCategory !== 'all' || searchQuery.trim().length > 0) return null
		return ICON_CATEGORIES.map((cat) => ({
			category: cat,
			entries: filteredEntries.filter((entry) => entry.category === cat.id)
		})).filter((group) => group.entries.length > 0)
	}, [activeCategory, filteredEntries, searchQuery])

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
		<div className="space-y-2.5">
			<div className="flex items-center justify-between gap-2">
				<span className="text-xs font-medium text-muted-foreground">{labels.label}</span>
				<div className="flex items-center gap-1">
					<Button
						type="button"
						size="icon"
						tone="ghost"
						aria-label={randomLabel}
						title={randomLabel}
						className="size-6 text-muted-foreground hover:text-foreground"
						onClick={() => applyIcon(pickRandomIcon(icon))}
					>
						<Shuffle className="size-3.5" aria-hidden />
					</Button>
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
			</div>

			<div className="relative flex items-center">
				<Search className="pointer-events-none absolute left-2 size-3.5 text-muted-foreground" aria-hidden />
				<Input
					aria-label={searchPlaceholder}
					value={searchQuery}
					onChange={(ev) => setSearchQuery(ev.target.value)}
					placeholder={searchPlaceholder}
					className="h-7 pl-7 pr-7 text-xs"
				/>
				{searchQuery ? (
					<button
						type="button"
						aria-label={t('common.clear')}
						onClick={() => setSearchQuery('')}
						className="absolute right-1.5 flex size-4 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground"
					>
						<X className="size-3" aria-hidden />
					</button>
				) : null}
			</div>

			<fieldset className="flex flex-wrap items-center gap-1 border-0 p-0">
				<legend className="sr-only">{labels.label}</legend>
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
				{ICON_CATEGORIES.map((cat) => (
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

			<div className="max-h-56 overflow-y-auto pr-1">
				{filteredEntries.length === 0 ? (
					<p className="py-6 text-center text-xs text-muted-foreground">{noResultsLabel}</p>
				) : groupedEntries ? (
					<div className="space-y-2.5">
						{groupedEntries.map(({ category, entries }) => (
							<div key={category.id} className="space-y-1">
								<p className="px-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
									{t(category.labelKey)}
								</p>
								<div className="grid grid-cols-8 gap-1">
									{entries.map((entry) => (
										<IconButton
											key={entry.emoji}
											entry={entry}
											selected={icon === entry.emoji}
											onPick={applyIcon}
										/>
									))}
								</div>
							</div>
						))}
					</div>
				) : (
					<div className="grid grid-cols-8 gap-1">
						{filteredEntries.map((entry) => (
							<IconButton
								key={entry.emoji}
								entry={entry}
								selected={icon === entry.emoji}
								onPick={applyIcon}
							/>
						))}
					</div>
				)}
			</div>

			<form
				onSubmit={handleCustomSubmit}
				className="flex items-center gap-1.5 border-t border-border/60 pt-2"
			>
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
		</div>
	)
}

export interface IconPickerProps {
	readonly icon: string | null
	readonly disabled?: boolean | undefined
	readonly onSelect: (icon: string | null) => void
	readonly trigger: ReactNode
	readonly labels: IconPickerLabels
	readonly align?: 'start' | 'center' | 'end' | undefined
	readonly contentClassName?: string | undefined
}

export function IconPicker({
	icon,
	disabled = false,
	onSelect,
	trigger,
	labels,
	align = 'start',
	contentClassName
}: IconPickerProps) {
	const [open, setOpen] = useState(false)

	if (disabled) return <>{trigger}</>

	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger asChild>{trigger}</PopoverTrigger>
			<PopoverContent align={align} aria-label={labels.label} className={cn('w-80 p-3', contentClassName)}>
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

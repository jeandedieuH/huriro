import { type KeyboardEvent, useCallback, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

export interface SelectOption {
	readonly value: string
	readonly label: string
	readonly disabled?: boolean | undefined
}

export interface SelectProps {
	readonly value: string
	readonly options: readonly SelectOption[]
	readonly onValueChange: (value: string) => void
	readonly ariaLabel?: string | undefined
	readonly id?: string | undefined
	readonly disabled?: boolean | undefined
	readonly placeholder?: string | undefined
	readonly className?: string | undefined
}

/**
 * Resolve the next enabled option index for keyboard navigation without
 * landing on disabled entries. Returns `-1` when no enabled options exist.
 */
export function findNextEnabledOptionIndex(
	options: readonly SelectOption[],
	currentIndex: number,
	direction: 'next' | 'prev' | 'first' | 'last'
): number {
	const count = options.length
	if (count === 0) return -1

	if (direction === 'first') {
		return options.findIndex((option) => !option.disabled)
	}
	if (direction === 'last') {
		for (let i = count - 1; i >= 0; i -= 1) {
			if (!options[i]?.disabled) return i
		}
		return -1
	}

	const step = direction === 'next' ? 1 : -1
	const start = currentIndex < 0 || currentIndex >= count ? (direction === 'next' ? -1 : 0) : currentIndex
	for (let offset = 1; offset <= count; offset += 1) {
		const idx = (start + step * offset + count * 2) % count
		if (!options[idx]?.disabled) return idx
	}
	return -1
}

interface MenuCoords {
	readonly top?: number | undefined
	readonly bottom?: number | undefined
	readonly left: number
	readonly minWidth: number
	readonly maxHeight: number
}

const MENU_GAP_PX = 6
const VIEWPORT_PADDING_PX = 8
const FLIP_THRESHOLD_PX = 180
const MAX_MENU_HEIGHT_PX = 240

/**
 * Accessible custom combobox + portaled floating listbox replacing Electron's
 * native OS `<select>` popup so Desktop Settings matches Huriro's Radix Select
 * aesthetic without pulling `@huriro/ui` into `apps/desktop`.
 */
export function Select({
	value,
	options,
	onValueChange,
	ariaLabel,
	id,
	disabled = false,
	placeholder = 'Select…',
	className = ''
}: SelectProps) {
	const listboxId = useId()
	const triggerRef = useRef<HTMLButtonElement | null>(null)
	const listboxRef = useRef<HTMLDivElement | null>(null)
	const optionRefs = useRef<Array<HTMLButtonElement | null>>([])
	const [open, setOpen] = useState(false)
	const [highlightedIndex, setHighlightedIndex] = useState(-1)
	const [coords, setCoords] = useState<MenuCoords | null>(null)

	const selectedIndex = options.findIndex((option) => option.value === value)
	const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : undefined

	const updatePosition = useCallback(() => {
		const trigger = triggerRef.current
		if (!trigger) return
		const rect = trigger.getBoundingClientRect()
		const spaceBelow = window.innerHeight - rect.bottom - VIEWPORT_PADDING_PX - MENU_GAP_PX
		const spaceAbove = rect.top - VIEWPORT_PADDING_PX - MENU_GAP_PX
		const shouldFlip = spaceBelow < FLIP_THRESHOLD_PX && spaceAbove > spaceBelow
		const availableHeight = shouldFlip ? spaceAbove : spaceBelow

		setCoords({
			...(shouldFlip
				? { bottom: Math.max(VIEWPORT_PADDING_PX, window.innerHeight - rect.top + MENU_GAP_PX) }
				: { top: Math.max(VIEWPORT_PADDING_PX, rect.bottom + MENU_GAP_PX) }),
			left: Math.max(
				VIEWPORT_PADDING_PX,
				Math.min(rect.left, window.innerWidth - rect.width - VIEWPORT_PADDING_PX)
			),
			minWidth: rect.width,
			maxHeight: Math.max(120, Math.min(MAX_MENU_HEIGHT_PX, availableHeight))
		})
	}, [])

	const closeMenu = useCallback((returnFocus: boolean) => {
		setOpen(false)
		setHighlightedIndex(-1)
		if (returnFocus) {
			triggerRef.current?.focus()
		}
	}, [])

	const openMenu = useCallback(
		(initialDirection?: 'first' | 'last') => {
			if (disabled || options.length === 0) return
			updatePosition()
			let nextHighlight = selectedIndex >= 0 && !options[selectedIndex]?.disabled ? selectedIndex : -1
			if (initialDirection) {
				nextHighlight = findNextEnabledOptionIndex(options, -1, initialDirection)
			} else if (nextHighlight === -1) {
				nextHighlight = findNextEnabledOptionIndex(options, -1, 'first')
			}
			setHighlightedIndex(nextHighlight)
			setOpen(true)
		},
		[disabled, options, selectedIndex, updatePosition]
	)

	const commitIndex = useCallback(
		(index: number) => {
			const option = options[index]
			if (!option || option.disabled) return
			onValueChange(option.value)
			closeMenu(true)
		},
		[closeMenu, onValueChange, options]
	)

	useEffect(() => {
		if (!open) return
		function handlePointerDown(event: MouseEvent) {
			const target = event.target as Node | null
			if (!target) return
			if (triggerRef.current?.contains(target) || listboxRef.current?.contains(target)) return
			closeMenu(false)
		}
		function handleViewportChange(event: Event) {
			// Allow scrolling inside the listbox itself when option lists overflow.
			if (
				event.type === 'scroll' &&
				event.target instanceof Node &&
				listboxRef.current?.contains(event.target)
			) {
				return
			}
			closeMenu(false)
		}
		document.addEventListener('mousedown', handlePointerDown)
		window.addEventListener('resize', handleViewportChange)
		window.addEventListener('scroll', handleViewportChange, true)
		return () => {
			document.removeEventListener('mousedown', handlePointerDown)
			window.removeEventListener('resize', handleViewportChange)
			window.removeEventListener('scroll', handleViewportChange, true)
		}
	}, [closeMenu, open])

	useEffect(() => {
		if (!open || highlightedIndex < 0) return
		optionRefs.current[highlightedIndex]?.scrollIntoView?.({ block: 'nearest' })
	}, [highlightedIndex, open])

	function handleTriggerKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
		if (disabled) return
		if (!open) {
			if (event.key === 'Enter' || event.key === ' ') {
				event.preventDefault()
				openMenu()
			} else if (event.key === 'ArrowDown') {
				event.preventDefault()
				openMenu('first')
			} else if (event.key === 'ArrowUp') {
				event.preventDefault()
				openMenu('last')
			}
			return
		}

		if (event.key === 'Escape') {
			event.preventDefault()
			closeMenu(true)
		} else if (event.key === 'Tab') {
			closeMenu(false)
		} else if (event.key === 'ArrowDown') {
			event.preventDefault()
			setHighlightedIndex((prev) => findNextEnabledOptionIndex(options, prev, 'next'))
		} else if (event.key === 'ArrowUp') {
			event.preventDefault()
			setHighlightedIndex((prev) => findNextEnabledOptionIndex(options, prev, 'prev'))
		} else if (event.key === 'Home') {
			event.preventDefault()
			setHighlightedIndex(findNextEnabledOptionIndex(options, -1, 'first'))
		} else if (event.key === 'End') {
			event.preventDefault()
			setHighlightedIndex(findNextEnabledOptionIndex(options, -1, 'last'))
		} else if (event.key === 'Enter' || event.key === ' ') {
			event.preventDefault()
			if (highlightedIndex >= 0) commitIndex(highlightedIndex)
			else closeMenu(true)
		}
	}

	const activeDescendant = open && highlightedIndex >= 0 ? `${listboxId}-opt-${highlightedIndex}` : undefined

	return (
		<>
			<button
				ref={triggerRef}
				type="button"
				role="combobox"
				id={id}
				aria-label={ariaLabel}
				aria-expanded={open}
				aria-haspopup="listbox"
				aria-controls={listboxId}
				aria-activedescendant={activeDescendant}
				disabled={disabled}
				onClick={() => (open ? closeMenu(true) : openMenu())}
				onKeyDown={handleTriggerKeyDown}
				className={`group inline-flex h-8 min-w-36 cursor-pointer items-center justify-between gap-2 rounded-lg border border-input bg-background px-2.5 py-1 text-xs font-medium text-foreground shadow-(--shadow-1) transition-[border-color,background-color,box-shadow,transform] duration-(--motion-duration-fast) hover:border-foreground/25 hover:bg-surface-2/60 active:scale-[0.985] focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25 disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100 ${
					open ? 'border-ring ring-2 ring-ring/25' : ''
				} ${className}`}
			>
				<span className={`min-w-0 truncate ${selectedOption ? '' : 'text-muted-foreground'}`}>
					{selectedOption ? selectedOption.label : placeholder}
				</span>
				<svg
					viewBox="0 0 16 16"
					fill="none"
					aria-hidden="true"
					className={`size-3.5 shrink-0 text-muted-foreground transition-[transform,color] duration-(--motion-duration-fast) group-hover:text-foreground ${
						open ? 'rotate-180 text-foreground' : ''
					}`}
				>
					<path
						d="M4 6L8 10L12 6"
						stroke="currentColor"
						strokeWidth={1.75}
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
				</svg>
			</button>

			{open && coords && typeof document !== 'undefined'
				? createPortal(
						<div
							ref={listboxRef}
							id={listboxId}
							role="listbox"
							aria-label={ariaLabel}
							style={{
								top: coords.top,
								bottom: coords.bottom,
								left: coords.left,
								minWidth: coords.minWidth,
								maxHeight: coords.maxHeight
							}}
							className="huriro-desktop-popover fixed z-(--z-popover) space-y-0.5 overflow-y-auto rounded-xl border border-border/80 bg-popover/95 p-1.5 text-popover-foreground shadow-(--shadow-3) ring-1 ring-foreground/5 backdrop-blur-md dark:ring-white/8"
						>
							{options.map((option, index) => {
								const isSelected = option.value === value
								const isHighlighted = index === highlightedIndex
								return (
									<button
										key={option.value}
										ref={(el) => {
											optionRefs.current[index] = el
										}}
										id={`${listboxId}-opt-${index}`}
										type="button"
										role="option"
										aria-selected={isSelected}
										aria-disabled={option.disabled || undefined}
										disabled={option.disabled}
										tabIndex={-1}
										onMouseEnter={() => {
											if (!option.disabled) setHighlightedIndex(index)
										}}
										onClick={() => commitIndex(index)}
										className={`relative flex w-full cursor-pointer select-none items-center rounded-lg py-1.5 pr-8 pl-2.5 text-left text-xs outline-none transition-colors duration-(--motion-duration-fast) disabled:pointer-events-none disabled:opacity-45 ${
											isHighlighted ? 'bg-accent text-accent-foreground' : 'text-popover-foreground'
										} ${isSelected ? 'font-medium text-foreground' : ''}`}
									>
										<span className="min-w-0 flex-1 truncate">{option.label}</span>
										{isSelected ? (
											<svg
												viewBox="0 0 16 16"
												fill="none"
												aria-hidden="true"
												className="absolute right-2.5 size-3.5 text-primary"
											>
												<path
													d="M3.5 8.5L6.5 11.5L12.5 4.5"
													stroke="currentColor"
													strokeWidth={2.25}
													strokeLinecap="round"
													strokeLinejoin="round"
												/>
											</svg>
										) : null}
									</button>
								)
							})}
						</div>,
						document.body
					)
				: null}
		</>
	)
}

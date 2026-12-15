import { Button } from '@huriro/ui/button'
import { cn } from '@huriro/ui/cn'
import { Popover, PopoverContent, PopoverTrigger } from '@huriro/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@huriro/ui/select'
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { type KeyboardEvent, useMemo, useRef, useState } from 'react'
import {
	addDays,
	addMonths,
	buildCalendarMonthGrid,
	type CalendarDayCell,
	compareIsoDates,
	formatDisplayDate,
	formatFullAccessibleDate,
	formatIsoDate,
	getTodayIso,
	MONTH_LABELS,
	parseIsoDate,
	SHORT_MONTH_LABELS,
	WEEKDAY_LABELS
} from './date-picker-utils'

export interface DatePreset {
	readonly label: string
	readonly value: string
}

export interface DatePickerProps {
	readonly id?: string | undefined
	readonly name?: string | undefined
	readonly ariaLabel?: string | undefined
	readonly value: string
	readonly onChange: (value: string) => void
	readonly placeholder?: string | undefined
	readonly disabled?: boolean | undefined
	readonly invalid?: boolean | undefined
	readonly clearable?: boolean | undefined
	readonly size?: 'default' | 'sm' | undefined
	readonly minDate?: string | undefined
	readonly maxDate?: string | undefined
	readonly presets?: readonly DatePreset[] | undefined
	readonly className?: string | undefined
	readonly contentClassName?: string | undefined
}

const TRIGGER_SIZE_CLASSES = {
	default: 'h-9 px-3 py-1.5 text-sm',
	sm: 'h-8 px-2.5 py-1 text-xs'
} as const

function isIsoOutsideRange(iso: string, minDate: string | undefined, maxDate: string | undefined): boolean {
	if (minDate && compareIsoDates(iso, minDate) < 0) return true
	if (maxDate && compareIsoDates(iso, maxDate) > 0) return true
	return false
}

function getInitialDisplayMonth(
	selectedDate: Date | undefined,
	minDate: string | undefined,
	maxDate: string | undefined
): Date {
	if (selectedDate) {
		return new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1)
	}
	const todayIso = getTodayIso()
	if (minDate && compareIsoDates(todayIso, minDate) < 0) {
		const minParsed = parseIsoDate(minDate)
		if (minParsed) return new Date(minParsed.getFullYear(), minParsed.getMonth(), 1)
	}
	if (maxDate && compareIsoDates(todayIso, maxDate) > 0) {
		const maxParsed = parseIsoDate(maxDate)
		if (maxParsed) return new Date(maxParsed.getFullYear(), maxParsed.getMonth(), 1)
	}
	const now = new Date()
	return new Date(now.getFullYear(), now.getMonth(), 1)
}

function resolveFocusableIso(
	targetMonth: Date,
	selectedDate: Date | undefined,
	todayIso: string,
	minDate: string | undefined,
	maxDate: string | undefined
): string {
	if (selectedDate) {
		const selectedIso = formatIsoDate(selectedDate)
		if (
			selectedDate.getFullYear() === targetMonth.getFullYear() &&
			selectedDate.getMonth() === targetMonth.getMonth() &&
			!isIsoOutsideRange(selectedIso, minDate, maxDate)
		) {
			return selectedIso
		}
	}
	const todayParsed = parseIsoDate(todayIso)
	if (
		todayParsed &&
		todayParsed.getFullYear() === targetMonth.getFullYear() &&
		todayParsed.getMonth() === targetMonth.getMonth() &&
		!isIsoOutsideRange(todayIso, minDate, maxDate)
	) {
		return todayIso
	}
	const monthCells = buildCalendarMonthGrid(targetMonth.getFullYear(), targetMonth.getMonth(), todayIso)
	const firstEnabled = monthCells.find(
		(cell) => cell.inCurrentMonth && !isIsoOutsideRange(cell.iso, minDate, maxDate)
	)
	return firstEnabled?.iso ?? formatIsoDate(targetMonth)
}

export function DatePicker({
	id,
	name,
	ariaLabel,
	value,
	onChange,
	placeholder = 'Select date',
	disabled,
	invalid,
	clearable = true,
	size = 'default',
	minDate,
	maxDate,
	presets,
	className,
	contentClassName
}: DatePickerProps) {
	const [open, setOpen] = useState(false)
	const selectedDate = useMemo(() => parseIsoDate(value), [value])
	const todayIso = getTodayIso()

	const [displayMonth, setDisplayMonth] = useState<Date>(() =>
		getInitialDisplayMonth(selectedDate, minDate, maxDate)
	)
	const [focusedIso, setFocusedIso] = useState<string>(() =>
		selectedDate ? formatIsoDate(selectedDate) : todayIso
	)

	const dayButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map())

	const displayYear = displayMonth.getFullYear()
	const displayMonthIndex = displayMonth.getMonth()

	const cells = useMemo(
		() => buildCalendarMonthGrid(displayYear, displayMonthIndex, todayIso),
		[displayYear, displayMonthIndex, todayIso]
	)

	const weeks = useMemo(() => {
		const rows: CalendarDayCell[][] = []
		for (let i = 0; i < cells.length; i += 7) {
			rows.push(cells.slice(i, i + 7))
		}
		return rows
	}, [cells])

	const yearOptions = useMemo(() => {
		const currentYear = new Date().getFullYear()
		let minYear = currentYear - 5
		let maxYear = currentYear + 10
		const minParsed = minDate ? parseIsoDate(minDate) : undefined
		const maxParsed = maxDate ? parseIsoDate(maxDate) : undefined
		if (minParsed) minYear = Math.min(minYear, minParsed.getFullYear())
		if (maxParsed) maxYear = Math.max(maxYear, maxParsed.getFullYear())
		if (selectedDate) {
			minYear = Math.min(minYear, selectedDate.getFullYear())
			maxYear = Math.max(maxYear, selectedDate.getFullYear())
		}
		minYear = Math.min(minYear, displayYear)
		maxYear = Math.max(maxYear, displayYear)

		const years: number[] = []
		for (let y = minYear; y <= maxYear; y++) {
			years.push(y)
		}
		return years
	}, [displayYear, minDate, maxDate, selectedDate])

	const isPrevMonthDisabled = useMemo(() => {
		if (!minDate) return false
		const prevMonthLastDay = new Date(displayYear, displayMonthIndex, 0)
		return compareIsoDates(formatIsoDate(prevMonthLastDay), minDate) < 0
	}, [displayYear, displayMonthIndex, minDate])

	const isNextMonthDisabled = useMemo(() => {
		if (!maxDate) return false
		const nextMonthFirstDay = new Date(displayYear, displayMonthIndex + 1, 1)
		return compareIsoDates(formatIsoDate(nextMonthFirstDay), maxDate) > 0
	}, [displayYear, displayMonthIndex, maxDate])

	const isTodayDisabled = isIsoOutsideRange(todayIso, minDate, maxDate)
	const displayLabel = selectedDate ? formatDisplayDate(selectedDate) : ''

	function handleOpenChange(nextOpen: boolean) {
		if (nextOpen) {
			const initialMonth = getInitialDisplayMonth(selectedDate, minDate, maxDate)
			setDisplayMonth(initialMonth)
			setFocusedIso(resolveFocusableIso(initialMonth, selectedDate, todayIso, minDate, maxDate))
		}
		setOpen(nextOpen)
	}

	function selectIsoDate(iso: string) {
		if (isIsoOutsideRange(iso, minDate, maxDate)) return
		onChange(iso)
		setOpen(false)
	}

	function clearSelection() {
		onChange('')
		setOpen(false)
	}

	function navigateToMonth(nextMonth: Date) {
		setDisplayMonth(new Date(nextMonth.getFullYear(), nextMonth.getMonth(), 1))
	}

	function moveKeyboardFocus(targetDate: Date) {
		const targetIso = formatIsoDate(targetDate)
		if (isIsoOutsideRange(targetIso, minDate, maxDate)) return

		const needsMonthChange =
			targetDate.getFullYear() !== displayYear || targetDate.getMonth() !== displayMonthIndex
		if (needsMonthChange) {
			navigateToMonth(targetDate)
		}
		setFocusedIso(targetIso)
		// Defer focus one frame when switching months so the newly rendered cell button exists in the DOM.
		if (needsMonthChange) {
			requestAnimationFrame(() => {
				dayButtonRefs.current.get(targetIso)?.focus()
			})
		} else {
			dayButtonRefs.current.get(targetIso)?.focus()
		}
	}

	function handleDayKeyDown(event: KeyboardEvent<HTMLButtonElement>, cellDate: Date) {
		let nextDate: Date | undefined
		switch (event.key) {
			case 'ArrowLeft':
				nextDate = addDays(cellDate, -1)
				break
			case 'ArrowRight':
				nextDate = addDays(cellDate, 1)
				break
			case 'ArrowUp':
				nextDate = addDays(cellDate, -7)
				break
			case 'ArrowDown':
				nextDate = addDays(cellDate, 7)
				break
			case 'Home':
				nextDate = addDays(cellDate, -cellDate.getDay())
				break
			case 'End':
				nextDate = addDays(cellDate, 6 - cellDate.getDay())
				break
			case 'PageUp':
				nextDate = addMonths(cellDate, event.shiftKey ? -12 : -1)
				break
			case 'PageDown':
				nextDate = addMonths(cellDate, event.shiftKey ? 12 : 1)
				break
			default:
				return
		}
		event.preventDefault()
		moveKeyboardFocus(nextDate)
	}

	function preventOutsideCloseForSelectPortal(event: Event) {
		const target = event.target as HTMLElement | null
		if (target?.closest('[data-date-picker-select="true"]')) {
			event.preventDefault()
		}
	}

	const activeTabStopIso = useMemo(() => {
		const focusedIsVisible = cells.some(
			(cell) => cell.iso === focusedIso && !isIsoOutsideRange(cell.iso, minDate, maxDate)
		)
		if (focusedIsVisible) return focusedIso
		return resolveFocusableIso(displayMonth, selectedDate, todayIso, minDate, maxDate)
	}, [cells, focusedIso, minDate, maxDate, displayMonth, selectedDate, todayIso])

	return (
		<Popover open={open} onOpenChange={handleOpenChange}>
			{name ? <input type="hidden" name={name} value={value} /> : null}
			<PopoverTrigger asChild>
				<Button
					id={id}
					type="button"
					tone="outline"
					disabled={disabled}
					aria-label={ariaLabel}
					aria-invalid={invalid || undefined}
					className={cn(
						'group flex w-full cursor-pointer items-center justify-between gap-2 rounded-md border border-input bg-background font-normal shadow-(--shadow-1)',
						'transition-[border-color,background-color,box-shadow,transform] duration-(--motion-duration-fast)',
						'hover:border-foreground/25 hover:bg-surface-2/60 active:scale-[0.985] disabled:active:scale-100',
						'focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20',
						'data-[state=open]:border-ring data-[state=open]:ring-2 data-[state=open]:ring-ring/20',
						'disabled:cursor-not-allowed disabled:opacity-50',
						!selectedDate && 'text-muted-foreground',
						invalid && 'border-destructive focus-visible:border-destructive',
						TRIGGER_SIZE_CLASSES[size],
						className
					)}
				>
					<CalendarDays
						className={cn(
							'shrink-0 transition-colors duration-(--motion-duration-fast)',
							size === 'sm' ? 'size-3.5' : 'size-4',
							selectedDate
								? 'text-foreground'
								: 'text-muted-foreground group-hover:text-foreground group-data-[state=open]:text-foreground'
						)}
						aria-hidden
					/>
					<span className="tnum min-w-0 flex-1 truncate text-left">{displayLabel || placeholder}</span>
					<ChevronDown
						className={cn(
							'size-4 shrink-0 text-muted-foreground transition-[transform,color] duration-(--motion-duration-fast)',
							'group-hover:text-foreground group-data-[state=open]:rotate-180 group-data-[state=open]:text-foreground'
						)}
						aria-hidden
					/>
				</Button>
			</PopoverTrigger>

			<PopoverContent
				align="start"
				sideOffset={6}
				collisionPadding={8}
				aria-label={ariaLabel ?? 'Choose date'}
				onOpenAutoFocus={(event) => {
					const button = dayButtonRefs.current.get(activeTabStopIso)
					if (button) {
						event.preventDefault()
						button.focus()
					}
				}}
				onPointerDownOutside={preventOutsideCloseForSelectPortal}
				onFocusOutside={preventOutsideCloseForSelectPortal}
				className={cn(
					'w-[292px] overflow-hidden rounded-xl border border-border/80 bg-popover/95 p-0 text-popover-foreground shadow-(--shadow-3) ring-1 ring-foreground/5 backdrop-blur-md dark:ring-white/8',
					contentClassName
				)}
			>
				{presets && presets.length > 0 ? (
					<fieldset
						className="m-0 flex flex-wrap items-center gap-1.5 border-0 border-b border-border/70 bg-surface-2/50 px-3 py-2"
						aria-label="Quick date presets"
					>
						{presets.map((preset) => {
							const isActive = preset.value === value
							const isPresetDisabled = isIsoOutsideRange(preset.value, minDate, maxDate)
							return (
								<button
									key={preset.label}
									type="button"
									disabled={isPresetDisabled}
									onClick={() => selectIsoDate(preset.value)}
									className={cn(
										'tnum inline-flex h-6 cursor-pointer items-center rounded-md border px-2 text-[11px] font-medium transition-[background-color,border-color,color,transform] duration-(--motion-duration-fast)',
										'active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40',
										isActive
											? 'border-primary/40 bg-primary/10 text-primary'
											: 'border-border/80 bg-background/80 text-muted-foreground hover:border-foreground/25 hover:bg-accent hover:text-foreground'
									)}
								>
									{preset.label}
								</button>
							)
						})}
					</fieldset>
				) : null}

				<div className="p-3">
					<div className="mb-2.5 flex items-center justify-between gap-1">
						<Button
							type="button"
							tone="ghost"
							size="icon"
							aria-label="Previous month"
							disabled={isPrevMonthDisabled}
							onClick={() => navigateToMonth(new Date(displayYear, displayMonthIndex - 1, 1))}
							className="size-7 rounded-lg text-muted-foreground transition-[background-color,color,transform] duration-(--motion-duration-fast) hover:bg-accent hover:text-foreground active:scale-95"
						>
							<ChevronLeft className="size-4" aria-hidden />
						</Button>

						<div className="flex items-center gap-1">
							<Select
								value={String(displayMonthIndex)}
								onValueChange={(next) => navigateToMonth(new Date(displayYear, Number.parseInt(next, 10), 1))}
							>
								<SelectTrigger
									size="sm"
									aria-label="Choose month"
									className="h-7 w-auto gap-1 rounded-lg border-transparent bg-transparent px-2 text-xs font-semibold shadow-none hover:border-transparent hover:bg-accent"
								>
									<SelectValue>{SHORT_MONTH_LABELS[displayMonthIndex]}</SelectValue>
								</SelectTrigger>
								<SelectContent data-date-picker-select="true" className="min-w-32">
									{MONTH_LABELS.map((monthName, idx) => (
										<SelectItem key={monthName} value={String(idx)} className="text-xs">
											{monthName}
										</SelectItem>
									))}
								</SelectContent>
							</Select>

							<Select
								value={String(displayYear)}
								onValueChange={(next) =>
									navigateToMonth(new Date(Number.parseInt(next, 10), displayMonthIndex, 1))
								}
							>
								<SelectTrigger
									size="sm"
									aria-label="Choose year"
									className="tnum h-7 w-auto gap-1 rounded-lg border-transparent bg-transparent px-2 text-xs font-semibold shadow-none hover:border-transparent hover:bg-accent"
								>
									<SelectValue />
								</SelectTrigger>
								<SelectContent data-date-picker-select="true" className="min-w-24">
									{yearOptions.map((yr) => (
										<SelectItem key={yr} value={String(yr)} className="tnum text-xs">
											{yr}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>

						<Button
							type="button"
							tone="ghost"
							size="icon"
							aria-label="Next month"
							disabled={isNextMonthDisabled}
							onClick={() => navigateToMonth(new Date(displayYear, displayMonthIndex + 1, 1))}
							className="size-7 rounded-lg text-muted-foreground transition-[background-color,color,transform] duration-(--motion-duration-fast) hover:bg-accent hover:text-foreground active:scale-95"
						>
							<ChevronRight className="size-4" aria-hidden />
						</Button>
					</div>

					<table
						aria-label={`${MONTH_LABELS[displayMonthIndex]} ${displayYear}`}
						className="w-full border-collapse"
					>
						<thead>
							<tr className="grid grid-cols-7">
								{WEEKDAY_LABELS.map((day) => (
									<th
										key={day}
										scope="col"
										className="pb-1.5 text-center text-[11px] font-medium text-muted-foreground select-none"
									>
										{day}
									</th>
								))}
							</tr>
						</thead>
						<tbody className="grid gap-1">
							{weeks.map((week) => (
								<tr key={week[0]?.iso} className="grid grid-cols-7 gap-0.5">
									{week.map((cell) => {
										const isSelected = Boolean(selectedDate && formatIsoDate(selectedDate) === cell.iso)
										const isCellDisabled = isIsoOutsideRange(cell.iso, minDate, maxDate)
										const isTabStop = cell.iso === activeTabStopIso

										return (
											<td key={cell.iso} className="p-0 text-center">
												<button
													ref={(node) => {
														if (node) dayButtonRefs.current.set(cell.iso, node)
														else dayButtonRefs.current.delete(cell.iso)
													}}
													type="button"
													disabled={isCellDisabled}
													tabIndex={isTabStop ? 0 : -1}
													aria-label={formatFullAccessibleDate(cell.date)}
													aria-pressed={isSelected}
													aria-current={cell.isToday ? 'date' : undefined}
													onClick={() => selectIsoDate(cell.iso)}
													onKeyDown={(event) => handleDayKeyDown(event, cell.date)}
													onFocus={() => setFocusedIso(cell.iso)}
													className={cn(
														'tnum relative inline-flex size-9 w-full cursor-pointer flex-col items-center justify-center rounded-lg text-[13px] leading-none select-none',
														'transition-[background-color,color,transform] duration-(--motion-duration-fast)',
														'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
														'active:scale-[0.94] disabled:pointer-events-none disabled:opacity-35',
														isSelected
															? 'bg-primary font-semibold text-primary-foreground shadow-(--shadow-1) hover:bg-primary/90'
															: cell.isToday
																? 'bg-primary/10 font-semibold text-primary hover:bg-primary/15'
																: cell.inCurrentMonth
																	? 'text-foreground hover:bg-accent hover:text-accent-foreground'
																	: 'text-muted-foreground/45 hover:bg-accent/60 hover:text-muted-foreground'
													)}
												>
													<span>{cell.dayNumber}</span>
													{cell.isToday && !isSelected ? (
														<span aria-hidden className="mt-0.5 size-1 rounded-full bg-primary" />
													) : null}
												</button>
											</td>
										)
									})}
								</tr>
							))}
						</tbody>
					</table>
				</div>

				<div className="flex items-center justify-between gap-2 border-t border-border/70 bg-surface-2/40 px-3 py-2">
					{clearable ? (
						<Button
							type="button"
							tone="ghost"
							size="sm"
							disabled={!selectedDate}
							onClick={clearSelection}
							className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
						>
							Clear
						</Button>
					) : (
						<span />
					)}
					<Button
						type="button"
						tone="ghost"
						size="sm"
						disabled={isTodayDisabled}
						onClick={() => selectIsoDate(todayIso)}
						className="h-7 px-2 text-xs font-medium text-primary hover:bg-primary/10 hover:text-primary"
					>
						Today
					</Button>
				</div>
			</PopoverContent>
		</Popover>
	)
}

import { t } from '@huriro/i18n'
import { CalendarClock, ChevronDown } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import { formatDatePickerValue, parseDatePickerValue } from '@/components/ui/date-picker'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { HOUR_OPTIONS, MINUTE_OPTIONS } from '@/components/ui/time-picker'
import { cn } from '@/lib/utils'

const ISO_DATE_TIME_PATTERN = /^(\d{4})-(\d{2})-(\d{2})[T ]([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d(?:\.\d+)?)?$/

export function parseDateTimePickerValue(value: string): Date | undefined {
	const match = ISO_DATE_TIME_PATTERN.exec(value.trim())
	if (!match) return undefined
	const date = parseDatePickerValue(`${match[1]}-${match[2]}-${match[3]}`)
	if (!date) return undefined
	date.setHours(Number(match[4]), Number(match[5]), 0, 0)
	return date
}

export function formatDateTimePickerValue(date: Date): string {
	const hours = String(date.getHours()).padStart(2, '0')
	const minutes = String(date.getMinutes()).padStart(2, '0')
	return `${formatDatePickerValue(date)}T${hours}:${minutes}`
}

export interface DateTimePickerProps {
	readonly id?: string | undefined
	readonly name?: string | undefined
	readonly ariaLabel?: string | undefined
	readonly value: string
	readonly onChange: (value: string) => void
	readonly placeholder?: string | undefined
	readonly disabled?: boolean | undefined
	readonly invalid?: boolean | undefined
	readonly clearable?: boolean | undefined
	readonly className?: string | undefined
	readonly contentClassName?: string | undefined
	readonly startMonth?: Date | undefined
	readonly endMonth?: Date | undefined
}

export function DateTimePicker({
	id,
	name,
	ariaLabel,
	value,
	onChange,
	placeholder,
	disabled,
	invalid,
	clearable = true,
	className,
	contentClassName,
	startMonth,
	endMonth
}: DateTimePickerProps) {
	const [open, setOpen] = useState(false)
	const selected = useMemo(() => parseDateTimePickerValue(value), [value])
	const displayValue = useMemo(
		() =>
			selected
				? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(selected)
				: '',
		[selected]
	)
	const navigationMonths = useMemo(() => {
		const currentYear = new Date().getFullYear()
		return {
			start: startMonth ?? new Date(currentYear - 5, 0, 1),
			end: endMonth ?? new Date(currentYear + 10, 11, 31)
		}
	}, [startMonth, endMonth])

	function updateDate(date: Date) {
		const base = selected ?? new Date()
		onChange(
			formatDateTimePickerValue(
				new Date(date.getFullYear(), date.getMonth(), date.getDate(), base.getHours(), base.getMinutes())
			)
		)
	}

	function updateTime(part: 'hour' | 'minute', next: string) {
		const base = selected ? new Date(selected.getTime()) : new Date()
		if (part === 'hour') base.setHours(Number(next))
		else base.setMinutes(Number(next))
		onChange(formatDateTimePickerValue(base))
	}

	function selectNow() {
		onChange(formatDateTimePickerValue(new Date()))
		setOpen(false)
	}

	function clearSelection() {
		onChange('')
		setOpen(false)
	}

	return (
		<Popover open={open} onOpenChange={setOpen}>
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
						'h-8 w-full justify-start gap-2 px-2.5 text-xs font-normal shadow-(--shadow-1)',
						!selected && 'text-muted-foreground',
						invalid && 'border-destructive focus-visible:border-destructive',
						className
					)}
				>
					<CalendarClock className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
					<span className="min-w-0 flex-1 truncate text-left">
						{displayValue || placeholder || t('common.date-time-picker.placeholder')}
					</span>
					<ChevronDown
						className={cn(
							'size-3.5 shrink-0 text-muted-foreground transition-transform duration-(--motion-duration-fast)',
							open && 'rotate-180'
						)}
						aria-hidden
					/>
				</Button>
			</PopoverTrigger>
			<PopoverContent
				align="start"
				sideOffset={6}
				aria-label={t('common.date-time-picker.dialog-label')}
				className={cn('w-auto overflow-hidden rounded-xl p-0', contentClassName)}
			>
				<Calendar
					mode="single"
					autoFocus
					{...(selected ? { selected, defaultMonth: selected } : {})}
					startMonth={navigationMonths.start}
					endMonth={navigationMonths.end}
					onSelect={(date) => {
						if (!date) {
							onChange('')
							return
						}
						updateDate(date)
					}}
					className="border-0 bg-transparent"
				/>
				<div className="flex items-center justify-center gap-1.5 border-t border-border/80 px-3 py-2">
					<Select
						value={selected ? String(selected.getHours()).padStart(2, '0') : ''}
						onValueChange={(next) => updateTime('hour', next)}
					>
						<SelectTrigger aria-label={t('common.time-picker.hour')} className="h-8 w-20 text-xs">
							<SelectValue placeholder={t('common.time-picker.hour-placeholder')} />
						</SelectTrigger>
						<SelectContent>
							{HOUR_OPTIONS.map((hour) => (
								<SelectItem key={hour} value={hour}>
									{hour}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
					<span className="text-sm text-muted-foreground" aria-hidden>
						:
					</span>
					<Select
						value={selected ? String(selected.getMinutes()).padStart(2, '0') : ''}
						onValueChange={(next) => updateTime('minute', next)}
					>
						<SelectTrigger aria-label={t('common.time-picker.minute')} className="h-8 w-20 text-xs">
							<SelectValue placeholder={t('common.time-picker.minute-placeholder')} />
						</SelectTrigger>
						<SelectContent>
							{MINUTE_OPTIONS.map((minute) => (
								<SelectItem key={minute} value={minute}>
									{minute}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				</div>
				<div className="flex items-center justify-between border-t border-border/80 px-2 py-1.5">
					{clearable ? (
						<Button
							type="button"
							tone="ghost"
							size="sm"
							className="h-7 px-2 text-xs"
							disabled={!selected}
							onClick={clearSelection}
						>
							{t('common.date-picker.clear')}
						</Button>
					) : null}
					<Button
						type="button"
						tone="ghost"
						size="sm"
						className={cn('h-7 px-2 text-xs', !clearable && 'ml-auto')}
						onClick={selectNow}
					>
						{t('common.time-picker.now')}
					</Button>
				</div>
			</PopoverContent>
		</Popover>
	)
}

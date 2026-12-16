import { t } from '@huriro/i18n'
import { ChevronDown, Clock } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'

const ISO_TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/

export const HOUR_OPTIONS = Array.from({ length: 24 }, (_, hour) => String(hour).padStart(2, '0'))
export const MINUTE_OPTIONS = Array.from({ length: 60 }, (_, minute) => String(minute).padStart(2, '0'))

export function formatTimeDisplay(hours: number, minutes: number): string {
	return new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).format(
		new Date(2000, 0, 1, hours, minutes)
	)
}

export function parseTimePickerValue(value: string): { hours: number; minutes: number } | undefined {
	const match = ISO_TIME_PATTERN.exec(value.trim())
	if (!match) return undefined
	return { hours: Number(match[1]), minutes: Number(match[2]) }
}

export function formatTimePickerValue(hours: number, minutes: number): string {
	return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

export interface TimePickerProps {
	readonly id?: string | undefined
	readonly ariaLabel?: string | undefined
	readonly value: string
	readonly onChange: (value: string) => void
	readonly placeholder?: string | undefined
	readonly disabled?: boolean | undefined
	readonly invalid?: boolean | undefined
	readonly clearable?: boolean | undefined
	readonly className?: string | undefined
	readonly contentClassName?: string | undefined
}

export function TimePicker({
	id,
	ariaLabel,
	value,
	onChange,
	placeholder,
	disabled,
	invalid,
	clearable = false,
	className,
	contentClassName
}: TimePickerProps) {
	const [open, setOpen] = useState(false)
	const parsed = useMemo(() => parseTimePickerValue(value), [value])
	const display = parsed ? formatTimeDisplay(parsed.hours, parsed.minutes) : ''

	function setPart(part: 'hour' | 'minute', next: string) {
		const base = parsed ?? { hours: 0, minutes: 0 }
		const hours = part === 'hour' ? Number(next) : base.hours
		const minutes = part === 'minute' ? Number(next) : base.minutes
		onChange(formatTimePickerValue(hours, minutes))
	}

	function selectNow() {
		const now = new Date()
		onChange(formatTimePickerValue(now.getHours(), now.getMinutes()))
		setOpen(false)
	}

	function clearSelection() {
		onChange('')
		setOpen(false)
	}

	return (
		<Popover open={open} onOpenChange={setOpen}>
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
						!parsed && 'text-muted-foreground',
						invalid && 'border-destructive focus-visible:border-destructive',
						className
					)}
				>
					<Clock className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
					<span className="min-w-0 flex-1 truncate text-left">
						{display || placeholder || t('common.time-picker.placeholder')}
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
				aria-label={t('common.time-picker.dialog-label')}
				className={cn('w-auto overflow-hidden rounded-xl p-0', contentClassName)}
			>
				<div className="flex items-center justify-center gap-1.5 px-3 py-3">
					<Select
						value={parsed ? String(parsed.hours).padStart(2, '0') : ''}
						onValueChange={(next) => setPart('hour', next)}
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
						value={parsed ? String(parsed.minutes).padStart(2, '0') : ''}
						onValueChange={(next) => setPart('minute', next)}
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
							disabled={!parsed}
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

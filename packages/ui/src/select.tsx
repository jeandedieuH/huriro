import * as SelectPrimitive from '@radix-ui/react-select'
import { Check, ChevronDown, ChevronUp } from 'lucide-react'
import { cn } from './cn'

export const Select = SelectPrimitive.Root
export const SelectGroup = SelectPrimitive.Group
export const SelectValue = SelectPrimitive.Value

export interface SelectTriggerProps extends SelectPrimitive.SelectTriggerProps {
	size?: 'default' | 'sm'
}

const triggerSizeClasses = {
	default: 'h-9 px-3 py-1.5 text-sm',
	sm: 'h-8 px-2.5 py-1 text-xs'
} as const

export function SelectTrigger({ className, children, size = 'default', ...props }: SelectTriggerProps) {
	return (
		<SelectPrimitive.Trigger
			className={cn(
				'group flex w-full cursor-pointer items-center justify-between gap-2 rounded-md border border-input bg-background shadow-(--shadow-1)',
				'transition-[border-color,background-color,box-shadow,transform] duration-(--motion-duration-fast)',
				'hover:border-foreground/25 hover:bg-surface-2/60 active:scale-[0.985] disabled:active:scale-100',
				// Radix sets data-placeholder on the trigger when no value is selected (not native :placeholder).
				'data-placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20',
				'data-[state=open]:border-ring data-[state=open]:ring-2 data-[state=open]:ring-ring/20',
				'disabled:cursor-not-allowed disabled:opacity-50 [&>span]:min-w-0 [&>span]:truncate',
				triggerSizeClasses[size],
				className
			)}
			{...props}
		>
			{children}
			<SelectPrimitive.Icon asChild>
				<ChevronDown
					className="size-4 shrink-0 text-muted-foreground transition-[transform,color] duration-(--motion-duration-fast) group-hover:text-foreground group-data-[state=open]:rotate-180 group-data-[state=open]:text-foreground"
					aria-hidden
				/>
			</SelectPrimitive.Icon>
		</SelectPrimitive.Trigger>
	)
}

export function SelectScrollUpButton({ className, ...props }: SelectPrimitive.SelectScrollUpButtonProps) {
	return (
		<SelectPrimitive.ScrollUpButton
			className={cn(
				'flex cursor-default items-center justify-center bg-popover/95 py-1 text-muted-foreground transition-colors hover:text-foreground',
				className
			)}
			{...props}
		>
			<ChevronUp className="size-3.5" aria-hidden />
		</SelectPrimitive.ScrollUpButton>
	)
}

export function SelectScrollDownButton({ className, ...props }: SelectPrimitive.SelectScrollDownButtonProps) {
	return (
		<SelectPrimitive.ScrollDownButton
			className={cn(
				'flex cursor-default items-center justify-center bg-popover/95 py-1 text-muted-foreground transition-colors hover:text-foreground',
				className
			)}
			{...props}
		>
			<ChevronDown className="size-3.5" aria-hidden />
		</SelectPrimitive.ScrollDownButton>
	)
}

/**
 * Floating listbox surface. Uses concentric radii (rounded-xl container with
 * p-1.5 viewport and rounded-lg items), collisionPadding so it stays clear of
 * viewport edges, and `huriro-popover` origin-aware motion.
 */
export function SelectContent({
	className,
	children,
	position = 'popper',
	sideOffset = 6,
	collisionPadding = 8,
	...props
}: SelectPrimitive.SelectContentProps) {
	return (
		<SelectPrimitive.Portal>
			<SelectPrimitive.Content
				position={position}
				sideOffset={sideOffset}
				collisionPadding={collisionPadding}
				className={cn(
					'huriro-popover relative z-(--z-popover) overflow-hidden rounded-xl border border-border/80 bg-popover/95 text-popover-foreground shadow-(--shadow-3) ring-1 ring-foreground/5 outline-none backdrop-blur-md dark:ring-white/8',
					'max-h-[min(20rem,var(--radix-select-content-available-height,20rem))] min-w-[max(8rem,var(--radix-select-trigger-width,8rem))]',
					className
				)}
				{...props}
			>
				<SelectScrollUpButton />
				<SelectPrimitive.Viewport
					className={cn(
						'space-y-0.5 p-1.5',
						position === 'popper' && 'w-full min-w-(--radix-select-trigger-width)'
					)}
				>
					{children}
				</SelectPrimitive.Viewport>
				<SelectScrollDownButton />
			</SelectPrimitive.Content>
		</SelectPrimitive.Portal>
	)
}

export function SelectLabel({ className, ...props }: SelectPrimitive.SelectLabelProps) {
	return (
		<SelectPrimitive.Label
			className={cn(
				'px-2.5 py-1.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase',
				className
			)}
			{...props}
		/>
	)
}

export function SelectItem({ className, children, ...props }: SelectPrimitive.SelectItemProps) {
	return (
		<SelectPrimitive.Item
			className={cn(
				'relative flex w-full cursor-pointer select-none items-center gap-2 rounded-lg py-1.5 pr-8 pl-2.5 text-sm outline-none transition-colors duration-(--motion-duration-fast)',
				'focus-visible:outline-none data-highlighted:bg-accent data-highlighted:text-accent-foreground focus:bg-accent focus:text-accent-foreground',
				'data-[state=checked]:font-medium data-[state=checked]:text-foreground data-disabled:pointer-events-none data-disabled:opacity-50',
				className
			)}
			{...props}
		>
			<SelectPrimitive.ItemText className="min-w-0 flex-1 truncate">{children}</SelectPrimitive.ItemText>
			<span className="absolute right-2.5 flex size-4 items-center justify-center">
				<SelectPrimitive.ItemIndicator>
					<Check className="size-3.5 stroke-[2.5] text-primary" aria-hidden />
				</SelectPrimitive.ItemIndicator>
			</span>
		</SelectPrimitive.Item>
	)
}

export function SelectSeparator({ className, ...props }: SelectPrimitive.SelectSeparatorProps) {
	return <SelectPrimitive.Separator className={cn('-mx-1.5 my-1 h-px bg-border/80', className)} {...props} />
}

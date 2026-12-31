import * as SelectPrimitive from '@radix-ui/react-select'
import { Check, ChevronDown, ChevronUp } from 'lucide-react'
import { cn } from '@/lib/utils'

export const Select = SelectPrimitive.Root
export const SelectGroup = SelectPrimitive.Group
export const SelectValue = SelectPrimitive.Value

export function SelectTrigger({ className, children, ...props }: SelectPrimitive.SelectTriggerProps) {
	return (
		<SelectPrimitive.Trigger
			className={cn(
				'group flex h-9 w-full min-w-0 items-center justify-between gap-2 rounded-md border border-input bg-background px-3 py-1.5 text-sm shadow-(--shadow-1)',
				'placeholder:text-muted-foreground focus-visible:border-ring data-[state=open]:border-ring disabled:cursor-not-allowed disabled:opacity-50',
				'[&>span]:min-w-0 [&>span]:truncate',
				className
			)}
			{...props}
		>
			{children}
			<SelectPrimitive.Icon asChild>
				<ChevronDown
					className="size-4 shrink-0 text-muted-foreground transition-transform duration-(--motion-duration-fast) group-data-[state=open]:rotate-180"
					aria-hidden
				/>
			</SelectPrimitive.Icon>
		</SelectPrimitive.Trigger>
	)
}

export function SelectScrollUpButton({ className, ...props }: SelectPrimitive.SelectScrollUpButtonProps) {
	return (
		<SelectPrimitive.ScrollUpButton
			className={cn('flex cursor-default items-center justify-center py-1 text-muted-foreground', className)}
			{...props}
		>
			<ChevronUp className="size-3.5" aria-hidden />
		</SelectPrimitive.ScrollUpButton>
	)
}

export function SelectScrollDownButton({ className, ...props }: SelectPrimitive.SelectScrollDownButtonProps) {
	return (
		<SelectPrimitive.ScrollDownButton
			className={cn('flex cursor-default items-center justify-center py-1 text-muted-foreground', className)}
			{...props}
		>
			<ChevronDown className="size-3.5" aria-hidden />
		</SelectPrimitive.ScrollDownButton>
	)
}

/**
 * Floating listbox surface. Shares the Popover visual language (xl radius,
 * elevated shadow, translucent blurred surface) and its `huriro-popover`
 * origin-aware scale/fade motion — Radix positions the outer wrapper, so the
 * keyframe transform on this inner element never fights popper placement.
 */
export function SelectContent({
	className,
	children,
	position = 'popper',
	sideOffset = 4,
	...props
}: SelectPrimitive.SelectContentProps) {
	return (
		<SelectPrimitive.Portal>
			<SelectPrimitive.Content
				position={position}
				sideOffset={sideOffset}
				className={cn(
					'huriro-popover relative z-(--z-popover) overflow-hidden rounded-xl border border-border/90 bg-popover/95 text-popover-foreground shadow-(--shadow-3) backdrop-blur-md',
					// Popper exposes collision-aware geometry vars; the max() fallbacks
					// keep item-aligned mode at the previous fixed footprint.
					'max-h-[min(20rem,var(--radix-select-content-available-height,20rem))] min-w-[max(8rem,var(--radix-select-trigger-width,8rem))]',
					className
				)}
				{...props}
			>
				<SelectScrollUpButton />
				<SelectPrimitive.Viewport className="p-1">{children}</SelectPrimitive.Viewport>
				<SelectScrollDownButton />
			</SelectPrimitive.Content>
		</SelectPrimitive.Portal>
	)
}

export function SelectLabel({ className, ...props }: SelectPrimitive.SelectLabelProps) {
	return (
		<SelectPrimitive.Label
			className={cn('px-2 py-1.5 text-xs font-semibold text-muted-foreground', className)}
			{...props}
		/>
	)
}

export function SelectItem({ className, children, ...props }: SelectPrimitive.SelectItemProps) {
	return (
		<SelectPrimitive.Item
			className={cn(
				'relative flex w-full cursor-default select-none items-center gap-2 rounded-md py-1.5 pr-8 pl-2 text-sm outline-none transition-colors',
				'focus:bg-accent focus:text-accent-foreground data-disabled:pointer-events-none data-disabled:opacity-50',
				className
			)}
			{...props}
		>
			{/* flex-1 + truncate keeps long labels on one line without pushing the check indicator out. */}
			<SelectPrimitive.ItemText className="min-w-0 flex-1 truncate">{children}</SelectPrimitive.ItemText>
			<span className="absolute right-2 flex size-4 items-center justify-center">
				<SelectPrimitive.ItemIndicator>
					<Check className="size-4" aria-hidden />
				</SelectPrimitive.ItemIndicator>
			</span>
		</SelectPrimitive.Item>
	)
}

export function SelectSeparator({ className, ...props }: SelectPrimitive.SelectSeparatorProps) {
	return <SelectPrimitive.Separator className={cn('-mx-1 my-1 h-px bg-border', className)} {...props} />
}

import * as ToggleGroupPrimitive from '@radix-ui/react-toggle-group'
import { cn } from './cn'

export function ToggleGroup({ className, ...props }: ToggleGroupPrimitive.ToggleGroupSingleProps) {
	return (
		<ToggleGroupPrimitive.Root
			className={cn('inline-flex items-center justify-center gap-0.5 rounded-md bg-muted p-1', className)}
			{...props}
		/>
	)
}

export function ToggleGroupItem({ className, ...props }: ToggleGroupPrimitive.ToggleGroupItemProps) {
	return (
		<ToggleGroupPrimitive.Item
			className={cn(
				'inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-sm px-3 py-1 text-sm font-medium text-muted-foreground transition-all duration-(--motion-duration-fast)',
				'data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-(--shadow-1)',
				'disabled:pointer-events-none disabled:opacity-50',
				className
			)}
			{...props}
		/>
	)
}

import { Command as CommandPrimitive } from 'cmdk'
import { Search } from 'lucide-react'
import type { ComponentProps, HTMLAttributes, ReactNode } from 'react'
import { cn } from './cn'
import { Dialog, DialogContent } from './dialog'

export function Command({ className, ...props }: ComponentProps<typeof CommandPrimitive>) {
	return (
		<CommandPrimitive
			className={cn(
				'flex h-full w-full flex-col overflow-hidden rounded-lg bg-popover text-popover-foreground',
				className
			)}
			{...props}
		/>
	)
}

export interface CommandDialogProps extends ComponentProps<typeof Dialog> {
	closeLabel?: string
	children?: ReactNode
}

export function CommandDialog({ children, closeLabel = 'Close', ...props }: CommandDialogProps) {
	return (
		<Dialog {...props}>
			<DialogContent closeLabel={closeLabel} className="overflow-hidden p-0">
				<Command className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground">
					{children}
				</Command>
			</DialogContent>
		</Dialog>
	)
}

export function CommandInput({ className, ...props }: ComponentProps<typeof CommandPrimitive.Input>) {
	return (
		<div className="flex items-center gap-2 border-b border-border px-3" cmdk-input-wrapper="">
			<Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
			<CommandPrimitive.Input
				className={cn(
					'flex h-11 w-full rounded-md bg-transparent py-3 text-sm outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50',
					className
				)}
				{...props}
			/>
		</div>
	)
}

export function CommandList({ className, ...props }: ComponentProps<typeof CommandPrimitive.List>) {
	return (
		<CommandPrimitive.List
			className={cn('max-h-80 scroll-py-1 overflow-x-hidden overflow-y-auto', className)}
			{...props}
		/>
	)
}

export function CommandEmpty({ className, ...props }: ComponentProps<typeof CommandPrimitive.Empty>) {
	return (
		<CommandPrimitive.Empty
			className={cn('py-6 text-center text-sm text-muted-foreground', className)}
			{...props}
		/>
	)
}

export function CommandGroup({ className, ...props }: ComponentProps<typeof CommandPrimitive.Group>) {
	return (
		<CommandPrimitive.Group
			className={cn(
				'overflow-hidden p-1 text-foreground [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground',
				className
			)}
			{...props}
		/>
	)
}

export function CommandSeparator({ className, ...props }: ComponentProps<typeof CommandPrimitive.Separator>) {
	return <CommandPrimitive.Separator className={cn('-mx-1 h-px bg-border', className)} {...props} />
}

export function CommandItem({ className, ...props }: ComponentProps<typeof CommandPrimitive.Item>) {
	return (
		<CommandPrimitive.Item
			className={cn(
				'relative flex cursor-default select-none items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none',
				'data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground',
				'data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50',
				'[&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground',
				className
			)}
			{...props}
		/>
	)
}

export function CommandShortcut({ className, ...props }: HTMLAttributes<HTMLSpanElement>) {
	return (
		<span className={cn('ms-auto text-xs tracking-widest text-muted-foreground', className)} {...props} />
	)
}

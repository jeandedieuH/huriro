import * as NavigationMenuPrimitive from '@radix-ui/react-navigation-menu'
import { ChevronDown } from 'lucide-react'
import type { ComponentProps } from 'react'
import { cn } from './cn'

export function NavigationMenu({
	className,
	children,
	...props
}: NavigationMenuPrimitive.NavigationMenuProps) {
	return (
		<NavigationMenuPrimitive.Root className={cn('relative z-(--z-sticky)', className)} {...props}>
			{children}
			<NavigationMenuViewport />
		</NavigationMenuPrimitive.Root>
	)
}

export function NavigationMenuList({ className, ...props }: NavigationMenuPrimitive.NavigationMenuListProps) {
	return (
		<NavigationMenuPrimitive.List className={cn('flex list-none items-center gap-1', className)} {...props} />
	)
}

export const NavigationMenuItem = NavigationMenuPrimitive.Item

export function NavigationMenuTrigger({
	className,
	children,
	...props
}: NavigationMenuPrimitive.NavigationMenuTriggerProps) {
	return (
		<NavigationMenuPrimitive.Trigger
			className={cn(
				'group inline-flex h-9 items-center justify-center gap-1 rounded-md px-3 py-2 text-sm font-medium text-muted-foreground transition-colors duration-(--motion-duration-fast) hover:bg-accent hover:text-accent-foreground data-[state=open]:bg-accent data-[state=open]:text-accent-foreground',
				className
			)}
			{...props}
		>
			{children}
			<ChevronDown
				className="size-3.5 transition-transform duration-(--motion-duration-base) group-data-[state=open]:rotate-180"
				aria-hidden
			/>
		</NavigationMenuPrimitive.Trigger>
	)
}

export function NavigationMenuContent({
	className,
	...props
}: NavigationMenuPrimitive.NavigationMenuContentProps) {
	return (
		<NavigationMenuPrimitive.Content
			className={cn(
				'absolute start-0 top-0 w-auto data-[motion=from-start]:animate-none data-[motion=to-start]:animate-none',
				className
			)}
			{...props}
		/>
	)
}

export function NavigationMenuViewport({
	className,
	...props
}: NavigationMenuPrimitive.NavigationMenuViewportProps) {
	return (
		<div className="absolute start-0 top-full flex justify-start">
			<NavigationMenuPrimitive.Viewport
				className={cn(
					// Radix measures the open content and exposes the size ONLY as CSS
					// vars on this element — wiring them here is what gives the viewport
					// its dimensions. Without this the absolutely-positioned content
					// contributes no intrinsic size and the viewport collapses to 0×0.
					'h-(--radix-navigation-menu-viewport-height) w-(--radix-navigation-menu-viewport-width)',
					'transition-[width,height] duration-(--motion-duration-base)',
					'relative mt-2 overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-(--shadow-3)',
					'origin-top data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-none',
					className
				)}
				{...props}
			/>
		</div>
	)
}

export function NavigationMenuLink({ className, ...props }: NavigationMenuPrimitive.NavigationMenuLinkProps) {
	return (
		<NavigationMenuPrimitive.Link
			className={cn(
				'block rounded-md px-3 py-2 text-sm transition-colors duration-(--motion-duration-fast) hover:bg-accent hover:text-accent-foreground',
				className
			)}
			{...props}
		/>
	)
}

// Simple standalone link styled like a trigger — for items without a dropdown.
export function NavigationMenuPlainLink({ className, ...props }: ComponentProps<'a'>) {
	return (
		<a
			className={cn(
				'inline-flex h-9 items-center justify-center rounded-md px-3 py-2 text-sm font-medium text-muted-foreground transition-colors duration-(--motion-duration-fast) hover:bg-accent hover:text-accent-foreground',
				className
			)}
			{...props}
		/>
	)
}

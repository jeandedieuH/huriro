import * as SheetPrimitive from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import type { HTMLAttributes } from 'react'
import { cn } from './cn'

// Side sheet built on the Radix dialog primitive (focus trap, scroll lock, Esc).
export const Sheet = SheetPrimitive.Root
export const SheetTrigger = SheetPrimitive.Trigger
export const SheetClose = SheetPrimitive.Close
export const SheetPortal = SheetPrimitive.Portal

export function SheetOverlay({ className, ...props }: SheetPrimitive.DialogOverlayProps) {
	return (
		<SheetPrimitive.Overlay
			className={cn('fixed inset-0 z-(--z-modal) bg-background/80 backdrop-blur-xs', className)}
			{...props}
		/>
	)
}

export interface SheetContentProps extends SheetPrimitive.DialogContentProps {
	side?: 'left' | 'right'
	/** Accessible label for the close button — pass a localized string from the app. */
	closeLabel?: string
}

const sideClasses = {
	left: 'inset-y-0 left-0 h-full w-4/5 max-w-sm border-r',
	right: 'inset-y-0 right-0 h-full w-4/5 max-w-sm border-l'
} as const

export function SheetContent({
	className,
	children,
	side = 'right',
	closeLabel = 'Close',
	...props
}: SheetContentProps) {
	return (
		<SheetPortal>
			<SheetOverlay />
			<SheetPrimitive.Content
				className={cn(
					'fixed z-(--z-modal) flex flex-col bg-background text-foreground shadow-(--shadow-3)',
					sideClasses[side],
					className
				)}
				{...props}
			>
				{children}
				<SheetPrimitive.Close
					aria-label={closeLabel}
					className="absolute top-4 right-4 rounded-sm p-1 text-muted-foreground hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
				>
					<X className="size-4" aria-hidden />
				</SheetPrimitive.Close>
			</SheetPrimitive.Content>
		</SheetPortal>
	)
}

export function SheetHeader({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
	return <div className={cn('flex flex-col gap-1.5 p-4', className)} {...props} />
}

export function SheetTitle({ className, ...props }: SheetPrimitive.DialogTitleProps) {
	return <SheetPrimitive.Title className={cn('text-lg font-semibold', className)} {...props} />
}

export function SheetDescription({ className, ...props }: SheetPrimitive.DialogDescriptionProps) {
	return <SheetPrimitive.Description className={cn('text-sm text-muted-foreground', className)} {...props} />
}

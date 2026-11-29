import * as AccordionPrimitive from '@radix-ui/react-accordion'
import { ChevronDown } from 'lucide-react'
import { cn } from './cn'

export const Accordion = AccordionPrimitive.Root

export function AccordionItem({ className, ...props }: AccordionPrimitive.AccordionItemProps) {
	return <AccordionPrimitive.Item className={cn('border-b border-border', className)} {...props} />
}

export function AccordionTrigger({
	className,
	children,
	...props
}: AccordionPrimitive.AccordionTriggerProps) {
	return (
		<AccordionPrimitive.Header className="flex">
			<AccordionPrimitive.Trigger
				className={cn(
					'flex flex-1 items-center justify-between py-4 text-start text-sm font-medium transition-colors duration-(--motion-duration-fast) hover:text-primary [&[data-state=open]>svg]:rotate-180',
					className
				)}
				{...props}
			>
				{children}
				<ChevronDown
					className="size-4 shrink-0 text-muted-foreground transition-transform duration-(--motion-duration-base)"
					aria-hidden
				/>
			</AccordionPrimitive.Trigger>
		</AccordionPrimitive.Header>
	)
}

export function AccordionContent({
	className,
	children,
	...props
}: AccordionPrimitive.AccordionContentProps) {
	return (
		<AccordionPrimitive.Content
			className="overflow-hidden text-sm data-[state=closed]:animate-none data-[state=open]:animate-none"
			{...props}
		>
			<div className={cn('pb-4 pt-0 text-muted-foreground', className)}>{children}</div>
		</AccordionPrimitive.Content>
	)
}

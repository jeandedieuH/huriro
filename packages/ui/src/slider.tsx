import * as SliderPrimitive from '@radix-ui/react-slider'
import { cn } from './cn'

export function Slider({ className, ...props }: SliderPrimitive.SliderProps) {
	// Radix only reads aria-label on the thumb — lift it off the root so the
	// input always has an accessible name (axe aria-input-field-name)
	const ariaLabel = props['aria-label']
	return (
		<SliderPrimitive.Root
			className={cn('relative flex w-full touch-none select-none items-center', className)}
			{...props}
			aria-label={undefined}
		>
			<SliderPrimitive.Track className="relative h-1.5 w-full grow overflow-hidden rounded-full bg-muted">
				<SliderPrimitive.Range className="absolute h-full bg-primary" />
			</SliderPrimitive.Track>
			{(props.value ?? props.defaultValue ?? [0]).map((_, i) => (
				<SliderPrimitive.Thumb
					// biome-ignore lint/suspicious/noArrayIndexKey: thumb count is stable per slider instance
					key={i}
					className="block size-4 rounded-full border-2 border-primary bg-background shadow-(--shadow-1) transition-transform duration-(--motion-duration-fast) hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
					aria-label={ariaLabel}
				/>
			))}
		</SliderPrimitive.Root>
	)
}

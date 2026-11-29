import { cn } from '@/lib/utils'

/**
 * Aurora glow (§4.6): 2–3 static radial gradients in brand hues, blurred.
 * Rendered once, never animated — decoration only, content never depends on it.
 */
export function AuroraGlow({ className }: { readonly className?: string }) {
	return (
		<div aria-hidden className={cn('pointer-events-none absolute inset-0 overflow-hidden', className)}>
			<div
				className="absolute left-1/2 top-1/2 size-[42rem] -translate-x-1/2 -translate-y-1/3 rounded-full opacity-70 blur-3xl"
				style={{ background: 'radial-gradient(closest-side, var(--color-glow-brand), transparent)' }}
			/>
			<div
				className="absolute left-1/4 top-2/3 size-96 rounded-full opacity-40 blur-3xl"
				style={{ background: 'radial-gradient(closest-side, var(--color-glow-brand), transparent)' }}
			/>
		</div>
	)
}

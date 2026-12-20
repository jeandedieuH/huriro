import type { InputHTMLAttributes } from 'react'

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {}

/**
 * Styled native checkbox matching Huriro's shadcn/Radix visual language while
 * keeping native `<input type="checkbox">` semantics for labels, Space toggling,
 * accessibility, and DOM selectors inside the lightweight Electron shell.
 */
export function Checkbox({ className = '', ...props }: CheckboxProps) {
	return (
		<span className={`relative inline-flex size-4 shrink-0 items-center justify-center ${className}`}>
			<input
				type="checkbox"
				className="peer size-4 cursor-pointer appearance-none rounded-[5px] border border-input bg-background shadow-(--shadow-1) transition-[border-color,background-color,box-shadow,transform] duration-(--motion-duration-fast) hover:border-foreground/30 hover:bg-surface-2/60 checked:border-primary checked:bg-primary checked:hover:border-primary/90 checked:hover:bg-primary/90 focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100"
				{...props}
			/>
			<svg
				viewBox="0 0 16 16"
				fill="none"
				aria-hidden="true"
				className="pointer-events-none absolute size-3 scale-75 text-primary-foreground opacity-0 transition-[opacity,transform] duration-(--motion-duration-fast) peer-checked:scale-100 peer-checked:opacity-100"
			>
				<path
					d="M3.5 8.5L6.5 11.5L12.5 4.5"
					stroke="currentColor"
					strokeWidth={2.25}
					strokeLinecap="round"
					strokeLinejoin="round"
				/>
			</svg>
		</span>
	)
}

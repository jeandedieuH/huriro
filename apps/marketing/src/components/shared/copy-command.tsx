import { mt } from '@huriro/i18n/marketing'
import { Check, Copy, Terminal } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { INSTALL_COMMAND } from '@/content/site'
import { cn } from '@/lib/utils'

export interface CopyCommandProps {
	readonly className?: string
}

/**
 * Mono-styled button that copies the real self-host install command (§6.1):
 * copy icon morphs to a check on success, plus an aria-live "Copied" for AT.
 */
export function CopyCommand({ className }: CopyCommandProps) {
	const [copied, setCopied] = useState(false)
	const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

	useEffect(() => {
		return () => {
			if (timeoutRef.current) clearTimeout(timeoutRef.current)
		}
	}, [])

	const copy = useCallback(async () => {
		try {
			await navigator.clipboard.writeText(INSTALL_COMMAND)
		} catch {
			// clipboard can be denied — the command is visible so nothing is lost
		}
		setCopied(true)
		if (timeoutRef.current) clearTimeout(timeoutRef.current)
		timeoutRef.current = setTimeout(() => setCopied(false), 2000)
	}, [])

	return (
		<span className={cn('inline-flex max-w-full items-center', className)}>
			<button
				type="button"
				onClick={copy}
				className="inline-flex h-10 max-w-full items-center gap-2 whitespace-nowrap rounded-md border border-hairline bg-muted px-4 font-mono text-xs text-muted-foreground transition-colors duration-(--motion-duration-fast) hover:bg-accent hover:text-accent-foreground"
			>
				<Terminal className="size-3.5 shrink-0" aria-hidden />
				{/* Teaser only — the real command lands on the clipboard. In narrow
				    containers (mega menu column) it truncates instead of wrapping. */}
				<span className="hidden min-w-0 truncate sm:inline">$ curl -fsSL get.huriro.xyz …</span>
				<span className="sm:hidden">{mt('cta.copy-install')}</span>
				<span className="relative inline-flex size-3.5 shrink-0 items-center justify-center">
					<Copy
						className={cn(
							'absolute size-3.5 transition-all duration-(--motion-duration-fast)',
							copied ? 'scale-50 opacity-0' : 'scale-100 opacity-100'
						)}
						aria-hidden
					/>
					<Check
						className={cn(
							'absolute size-3.5 text-success transition-all duration-(--motion-duration-fast)',
							copied ? 'scale-100 opacity-100' : 'scale-50 opacity-0'
						)}
						aria-hidden
					/>
				</span>
				<span className="sr-only">{mt('cta.copy-install')}</span>
			</button>
			<span aria-live="polite" className="sr-only">
				{copied ? mt('cta.copied') : ''}
			</span>
		</span>
	)
}

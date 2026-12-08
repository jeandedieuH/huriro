import { t } from '@huriro/i18n'
import { boardToSvg, listGhostProposals } from '@huriro/whiteboard'
import { AlertTriangle, Sparkles } from 'lucide-react'
import { useMemo } from 'react'
import type * as Y from 'yjs'

export interface SvgFallbackProps {
	readonly ydoc: Y.Doc
	readonly revision: number
	readonly dark: boolean
	readonly bannerText?: string | undefined
}

/** Read-only SVG fallback rendered when WebGL2 is unavailable or context recovery fails (Q25). */
export function SvgFallback({ ydoc, revision, dark, bannerText }: SvgFallbackProps) {
	const svgMarkup = useMemo(() => {
		void revision
		return boardToSvg(ydoc, { dark })
	}, [dark, revision, ydoc])

	const ghostCount = useMemo(() => {
		void revision
		return listGhostProposals(ydoc).length
	}, [revision, ydoc])

	return (
		<div className="relative flex h-full w-full flex-col overflow-hidden bg-background">
			<div
				role="status"
				className="flex items-center justify-between gap-2 border-b border-border bg-muted/80 px-4 py-2 text-xs text-foreground"
			>
				<div className="flex items-center gap-2">
					<AlertTriangle className="size-4 shrink-0 text-(--warning)" aria-hidden />
					<span>{bannerText ?? t('whiteboard.webgl-fallback-banner')}</span>
				</div>
				{ghostCount > 0 ? (
					<span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
						<Sparkles className="size-3" aria-hidden />
						<span>{t('whiteboard.ghost.pending-count', { count: ghostCount })}</span>
					</span>
				) : null}
			</div>
			<div
				className="min-h-0 flex-1 overflow-auto p-4"
				// SVG generated strictly by @huriro/whiteboard's XML-escaped boardToSvg
				// biome-ignore lint/security/noDangerouslySetInnerHtml: deterministic XML-escaped SVG generated in @huriro/whiteboard
				dangerouslySetInnerHTML={{ __html: svgMarkup }}
			/>
		</div>
	)
}

import { t } from '@huriro/i18n'
import { boardToSvg } from '@huriro/whiteboard'
import { AlertTriangle } from 'lucide-react'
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

	return (
		<div className="relative flex h-full w-full flex-col overflow-hidden bg-background">
			<div
				role="status"
				className="flex items-center gap-2 border-b border-border bg-muted/80 px-4 py-2 text-xs text-foreground"
			>
				<AlertTriangle className="size-4 shrink-0 text-(--warning)" aria-hidden />
				<span>{bannerText ?? t('whiteboard.webgl-fallback-banner')}</span>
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

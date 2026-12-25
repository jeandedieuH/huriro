import { type BoardTemplateDef, renderBoardTemplatePreviewSvg } from '@huriro/whiteboard'
import { useMemo } from 'react'
import { cn } from '@/lib/utils'
import { useUiStore } from '@/stores/ui-store'

export interface BoardTemplateThumbnailProps {
	readonly template: BoardTemplateDef
	readonly size?: 'sm' | 'lg'
	readonly className?: string
}

/**
 * Live theme-aware SVG preview for a built-in whiteboard template.
 * Uses the browser-safe `renderBoardTemplatePreviewSvg` helper (no Node Buffer).
 */
export function BoardTemplateThumbnail({ template, size = 'sm', className }: BoardTemplateThumbnailProps) {
	const theme = useUiStore((s) => s.theme)
	const dark = theme === 'dark'

	const dataUri = useMemo(() => {
		const svg = renderBoardTemplatePreviewSvg(template, { dark })
		return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
	}, [template, dark])

	return (
		<div
			className={cn(
				'relative w-full overflow-hidden rounded-lg border border-border/70 bg-card shadow-xs',
				size === 'lg' ? 'h-52' : 'h-32',
				className
			)}
		>
			<img
				src={dataUri}
				alt={`${template.name} whiteboard preview`}
				loading="lazy"
				className="size-full object-contain"
			/>
		</div>
	)
}

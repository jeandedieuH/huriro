import { MermaidBlockExtension, type MermaidViewMode } from '@huriro/editor'
import { t } from '@huriro/i18n'
import { type NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { nodeViewBlockAttrs } from './node-view-attrs'

function detectDarkTheme(): boolean {
	return typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
}

function MermaidNodeView(props: NodeViewProps) {
	const code = String(props.node.attrs['code'] ?? '')
	const alt = String(props.node.attrs['alt'] ?? 'Architecture diagram')
	const persistedModeAttr = props.node.attrs['viewMode']
	const persistedMode: MermaidViewMode =
		persistedModeAttr === 'code' || persistedModeAttr === 'diagram' ? persistedModeAttr : 'split'
	const [localReadOnlyMode, setLocalReadOnlyMode] = useState<MermaidViewMode | null>(null)
	const viewMode = props.editor.isEditable ? persistedMode : (localReadOnlyMode ?? persistedMode)

	const [svgHtml, setSvgHtml] = useState('')
	const [renderError, setRenderError] = useState<string | null>(null)
	const [isDark, setIsDark] = useState(detectDarkTheme)
	const hasRenderedOnceRef = useRef(false)

	useEffect(() => {
		if (typeof MutationObserver === 'undefined' || typeof document === 'undefined') return
		const observer = new MutationObserver(() => {
			setIsDark(detectDarkTheme())
		})
		observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
		return () => observer.disconnect()
	}, [])

	useEffect(() => {
		let cancelled = false
		const delay = hasRenderedOnceRef.current ? 180 : 0
		const timer = window.setTimeout(() => {
			void (async () => {
				const mod = await import('./mermaid-renderer')
				const res = await mod.renderMermaidSvg(code, isDark ? 'dark' : 'neutral')
				if (cancelled) return
				hasRenderedOnceRef.current = true
				if (res.ok) {
					setRenderError(null)
					setSvgHtml(res.svg)
				} else {
					setRenderError(res.error)
					setSvgHtml('')
				}
			})()
		}, delay)
		return () => {
			cancelled = true
			window.clearTimeout(timer)
		}
	}, [code, isDark])

	const modes: readonly { readonly id: MermaidViewMode; readonly label: string }[] = [
		{ id: 'diagram', label: t('docs.mermaid.preview') },
		{ id: 'split', label: t('docs.mermaid.split') },
		{ id: 'code', label: t('docs.mermaid.code') }
	]

	function exportSvg() {
		if (!svgHtml) return
		const blob = new Blob([svgHtml], { type: 'image/svg+xml;charset=utf-8' })
		const href = URL.createObjectURL(blob)
		const anchor = document.createElement('a')
		anchor.href = href
		anchor.download = `${alt || 'mermaid-diagram'}.svg`
		anchor.click()
		URL.revokeObjectURL(href)
	}

	return (
		<NodeViewWrapper
			{...nodeViewBlockAttrs(props.node)}
			data-mermaid-block="true"
			contentEditable={false}
			className="my-4 rounded-xl border border-border/80 bg-card/80 p-3.5"
		>
			<div className="mb-2 flex flex-wrap items-center justify-between gap-2">
				<fieldset className="m-0 flex items-center gap-1 border-0 p-0" aria-label="Mermaid view mode">
					{modes.map((m) => (
						<Button
							key={m.id}
							type="button"
							size="sm"
							tone={viewMode === m.id ? 'secondary' : 'ghost'}
							className="h-6 px-2 text-xs"
							onClick={() => {
								if (props.editor.isEditable) {
									props.updateAttributes({ viewMode: m.id })
								} else {
									setLocalReadOnlyMode(m.id)
								}
							}}
						>
							{m.label}
						</Button>
					))}
				</fieldset>
				<Button
					type="button"
					size="sm"
					tone="outline"
					className="h-6 px-2 text-xs"
					disabled={!svgHtml}
					onClick={exportSvg}
				>
					{t('docs.mermaid.export-svg')}
				</Button>
				{props.editor.isEditable ? (
					<Input
						aria-label={t('docs.mermaid.alt-placeholder')}
						value={alt}
						onChange={(ev) => props.updateAttributes({ alt: ev.target.value })}
						placeholder={t('docs.mermaid.alt-placeholder')}
						className="h-7 max-w-xs text-xs"
					/>
				) : null}
			</div>

			<div className={viewMode === 'split' ? 'grid gap-3 md:grid-cols-2' : 'space-y-3'}>
				{viewMode !== 'diagram' ? (
					<Textarea
						aria-label={t('docs.slash.mermaid')}
						value={code}
						readOnly={!props.editor.isEditable}
						onChange={(ev) => props.updateAttributes({ code: ev.target.value })}
						rows={6}
						className="min-h-36 font-mono text-xs"
					/>
				) : null}

				{viewMode !== 'code' ? (
					<figure
						aria-label={alt}
						className="flex min-h-36 items-center justify-center overflow-x-auto rounded-md border border-border/70 bg-background p-2"
					>
						{renderError ? (
							<p role="alert" className="text-xs text-destructive">
								{renderError}
							</p>
						) : (
							<div
								ref={(el) => {
									if (!el) return
									if (el.innerHTML !== svgHtml) el.innerHTML = svgHtml
									const svg = el.querySelector('svg')
									if (!svg) return
									const label = alt.trim() || t('docs.mermaid.alt-placeholder')
									if (svg.getAttribute('aria-label') !== label) svg.setAttribute('aria-label', label)
								}}
								className="max-w-full"
							/>
						)}
					</figure>
				) : null}
			</div>
		</NodeViewWrapper>
	)
}

export const MermaidBlockNodeViewExtension = MermaidBlockExtension.extend({
	addNodeView() {
		return ReactNodeViewRenderer(MermaidNodeView)
	}
})

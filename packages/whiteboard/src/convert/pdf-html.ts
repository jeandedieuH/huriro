import type * as Y from 'yjs'
import { sortElementsInReadingOrder } from '../geometry/order'
import { listBoardElements } from '../schema/board-doc'
import { boardToSvg } from './svg'

export interface BoardToPdfHtmlOptions {
	readonly title: string
	readonly dark?: boolean | undefined
	readonly autoPrint?: boolean | undefined
	readonly cardLabelResolver?: ((entityType: string, entityId: string) => string | null) | undefined
	readonly imageUrlResolver?: ((fileId: string) => string | null) | undefined
}

function escapeHtml(text: string): string {
	return text
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;')
}

/**
 * Render a standalone print-ready HTML document with one frame per page
 * (or one full-board page when no frames exist, whiteboard-plan §11).
 */
export function boardToPdfHtml(doc: Y.Doc, opts: BoardToPdfHtmlOptions): string {
	const dark = opts.dark ?? false
	const allElements = listBoardElements(doc)
	const ordered = sortElementsInReadingOrder(allElements)
	const frames = ordered.filter((el): el is Extract<typeof el, { type: 'frame' }> => el.type === 'frame')

	const pagesHtml =
		frames.length > 0
			? frames
					.map((frame, index) => {
						const svg = boardToSvg(doc, {
							dark,
							scope: 'frame',
							frameId: frame.id,
							cardLabelResolver: opts.cardLabelResolver,
							imageUrlResolver: opts.imageUrlResolver
						})
						const isLast = index === frames.length - 1
						return `<section class="board-page${isLast ? ' last-page' : ''}">
  <header class="page-header">
    <span class="board-title">${escapeHtml(opts.title)}</span>
    <span class="frame-title">${escapeHtml(frame.title || `Frame ${index + 1}`)} (${index + 1}/${frames.length})</span>
  </header>
  <div class="svg-stage">${svg}</div>
</section>`
					})
					.join('\n')
			: `<section class="board-page last-page">
  <header class="page-header">
    <span class="board-title">${escapeHtml(opts.title)}</span>
    <span class="frame-title">Full board</span>
  </header>
  <div class="svg-stage">${boardToSvg(doc, {
		dark,
		scope: 'all',
		cardLabelResolver: opts.cardLabelResolver,
		imageUrlResolver: opts.imageUrlResolver
	})}</div>
</section>`

	const bg = dark ? '#0f172a' : '#f8fafc'
	const fg = dark ? '#f8fafc' : '#0f172a'
	const border = dark ? '#334155' : '#cbd5e1'
	const muted = dark ? '#94a3b8' : '#475569'
	const printScript = opts.autoPrint
		? '<script>window.addEventListener("load",function(){setTimeout(function(){window.print();},120);});</script>'
		: ''

	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(opts.title)} — Whiteboard Export</title>
<style>
  @page { size: landscape; margin: 12mm; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: ${bg}; color: ${fg}; font-family: system-ui, -apple-system, sans-serif; }
  .board-page {
    display: flex;
    flex-direction: column;
    min-height: 92vh;
    padding: 16px 20px;
    break-after: page;
    page-break-after: always;
  }
  .board-page.last-page { break-after: auto; page-break-after: auto; }
  .page-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-bottom: 10px;
    margin-bottom: 12px;
    border-bottom: 1px solid ${border};
    font-size: 13px;
  }
  .board-title { font-weight: 600; }
  .frame-title { color: ${muted}; }
  .svg-stage {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
  }
  .svg-stage svg { max-width: 100%; max-height: 82vh; width: 100%; height: auto; }
  @media print {
    .board-page { min-height: auto; height: 100%; padding: 0; }
    .svg-stage svg { max-height: calc(100vh - 48px); }
  }
</style>
</head>
<body>
${pagesHtml}
${printScript}
</body>
</html>`
}

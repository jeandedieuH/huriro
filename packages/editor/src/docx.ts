/**
 * Pure-TS OOXML (.docx) generator for Huriro collaborative documents.
 * Returns a map of archive paths -> XML UTF-8 strings ready for `fflate.zipSync`.
 * Zero DOM, fs, or network dependencies.
 */
import type { ProseMirrorNodeJson } from './markdown'
import { isSafeUrl } from './sanitize'

export interface DocxExportOptions {
	readonly title: string
	readonly subtitle?: string | undefined
	readonly doc: Record<string, unknown>
	readonly resolveSyncedBlock?: ((syncedBlockId: string) => Record<string, unknown> | null) | undefined
	readonly resolveLinkedView?:
		| ((
				sourceType: string,
				sourceId: string,
				viewId?: string
		  ) => {
				readonly title?: string | undefined
				readonly headers: readonly string[]
				readonly rows: readonly (readonly string[])[]
		  } | null)
		| undefined
}

interface DocxBuildContext {
	readonly opts: DocxExportOptions
	readonly relationships: Array<{ readonly id: string; readonly target: string }>
	readonly visitedSyncedBlocks: Set<string>
}

function escapeXml(raw: string): string {
	// Strip XML 1.0 illegal control characters before escaping entities.
	// biome-ignore lint/suspicious/noControlCharactersInRegex: XML 1.0 disallows these bytes
	const cleaned = raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
	return cleaned
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&apos;')
}

function addHyperlink(ctx: DocxBuildContext, url: string): string | null {
	if (!isSafeUrl(url) || !/^https?:|^mailto:/i.test(url)) return null
	const id = `rId${ctx.relationships.length + 3}` // rId1 = styles, rId2 = numbering
	ctx.relationships.push({ id, target: url })
	return id
}

function buildRun(
	text: string,
	props?: {
		readonly bold?: boolean | undefined
		readonly italic?: boolean | undefined
		readonly strike?: boolean | undefined
		readonly code?: boolean | undefined
		readonly color?: string | undefined
	}
): string {
	const rPr: string[] = []
	if (props?.bold) rPr.push('<w:b/>')
	if (props?.italic) rPr.push('<w:i/>')
	if (props?.strike) rPr.push('<w:strike/>')
	if (props?.code) {
		rPr.push('<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>')
		rPr.push('<w:shd w:val="clear" w:color="auto" w:fill="F4F4F5"/>')
	}
	if (props?.color) {
		rPr.push(`<w:color w:val="${props.color}"/>`)
	}
	const rPrXml = rPr.length > 0 ? `<w:rPr>${rPr.join('')}</w:rPr>` : ''
	return `<w:r>${rPrXml}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`
}

function renderInlineXml(nodes: readonly ProseMirrorNodeJson[] | undefined, ctx: DocxBuildContext): string {
	if (!nodes || nodes.length === 0) return ''
	const out: string[] = []
	for (const node of nodes) {
		if (node.type === 'hardBreak') {
			out.push('<w:r><w:br/></w:r>')
			continue
		}
		if (node.type === 'mathInline') {
			out.push(buildRun(String(node.attrs?.['latex'] ?? ''), { code: true }))
			continue
		}
		if (node.type === 'entityMention') {
			const rawEntityType = String(node.attrs?.['entityType'] ?? 'person')
			const entityType = rawEntityType === 'issue' ? 'task' : rawEntityType
			const label = String(node.attrs?.['label'] ?? '')
			const prefix = entityType === 'person' ? '@' : entityType === 'task' ? '#' : ''
			out.push(buildRun(`${prefix}${label}`, { bold: true, color: '2563EB' }))
			continue
		}
		if (node.type === 'image') {
			const alt = String(node.attrs?.['alt'] ?? '') || 'Image'
			const src = String(node.attrs?.['src'] ?? '')
			out.push(
				buildRun(`[Image: ${alt}${isSafeUrl(src) ? ` (${src})` : ''}]`, { italic: true, color: '52525B' })
			)
			continue
		}
		if (node.type !== 'text') continue

		const marks = node.marks ?? []
		if (marks.some((m) => m.type === 'suggestionDelete')) continue
		const text = node.text ?? ''
		const linkMark = marks.find((m) => m.type === 'link')
		const href = linkMark ? String(linkMark.attrs?.['href'] ?? '') : ''
		const rId = href ? addHyperlink(ctx, href) : null
		const runXml = buildRun(text, {
			bold: marks.some((m) => m.type === 'bold'),
			italic: marks.some((m) => m.type === 'italic'),
			strike: marks.some((m) => m.type === 'strike'),
			code: marks.some((m) => m.type === 'code'),
			color: rId ? '2563EB' : undefined
		})
		out.push(rId ? `<w:hyperlink r:id="${rId}">${runXml}</w:hyperlink>` : runXml)
	}
	return out.join('')
}

function paragraphXml(innerXml: string, pPrInner = ''): string {
	const pPr = pPrInner ? `<w:pPr>${pPrInner}</w:pPr>` : ''
	return `<w:p>${pPr}${innerXml}</w:p>`
}

function buildTableXml(headers: readonly string[], rows: readonly (readonly string[])[]): string {
	const tblPr =
		'<w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>' +
		'<w:top w:val="single" w:sz="4" w:space="0" w:color="D4D4D8"/>' +
		'<w:left w:val="single" w:sz="4" w:space="0" w:color="D4D4D8"/>' +
		'<w:bottom w:val="single" w:sz="4" w:space="0" w:color="D4D4D8"/>' +
		'<w:right w:val="single" w:sz="4" w:space="0" w:color="D4D4D8"/>' +
		'<w:insideH w:val="single" w:sz="4" w:space="0" w:color="D4D4D8"/>' +
		'<w:insideV w:val="single" w:sz="4" w:space="0" w:color="D4D4D8"/>' +
		'</w:tblBorders></w:tblPr>'
	const headerRow = `<w:tr>${headers
		.map(
			(h) =>
				`<w:tc><w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="F4F4F5"/></w:tcPr>${paragraphXml(
					buildRun(h, { bold: true })
				)}</w:tc>`
		)
		.join('')}</w:tr>`
	const bodyRows = rows
		.map(
			(row) => `<w:tr>${row.map((cell) => `<w:tc>${paragraphXml(buildRun(cell))}</w:tc>`).join('')}</w:tr>`
		)
		.join('')
	return `<w:tbl>${tblPr}${headerRow}${bodyRows}</w:tbl>`
}

function renderBlocksXml(
	nodes: readonly ProseMirrorNodeJson[] | undefined,
	ctx: DocxBuildContext,
	extraPPr = ''
): string {
	if (!nodes || nodes.length === 0) return ''
	const parts: string[] = []

	for (const node of nodes) {
		switch (node.type) {
			case 'heading': {
				const level = Math.max(1, Math.min(6, Number(node.attrs?.['level'] ?? 1)))
				parts.push(
					paragraphXml(renderInlineXml(node.content, ctx), `<w:pStyle w:val="Heading${level}"/>${extraPPr}`)
				)
				break
			}
			case 'paragraph': {
				parts.push(paragraphXml(renderInlineXml(node.content, ctx), extraPPr))
				break
			}
			case 'codeBlock': {
				const code = (node.content ?? []).map((c) => c.text ?? '').join('')
				const lines = code.split('\n')
				for (const line of lines) {
					parts.push(
						paragraphXml(
							buildRun(line, { code: true }),
							'<w:shd w:val="clear" w:color="auto" w:fill="F4F4F5"/><w:ind w:left="240"/>'
						)
					)
				}
				break
			}
			case 'blockquote':
			case 'callout': {
				const borderColor =
					node.type === 'callout'
						? node.attrs?.['tone'] === 'danger'
							? 'EF4444'
							: node.attrs?.['tone'] === 'warning'
								? 'F59E0B'
								: node.attrs?.['tone'] === 'success'
									? '22C55E'
									: '3B82F6'
						: '71717A'
				const pPr = `<w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="${borderColor}"/></w:pBdr><w:ind w:left="360"/>`
				const inner = renderBlocksXml(node.content, ctx, pPr)
				if (inner) parts.push(inner)
				break
			}
			case 'toggle':
			case 'toggleHeading': {
				const summary = String(node.attrs?.['summary'] ?? 'Details')
				parts.push(paragraphXml(buildRun(summary, { bold: true })))
				parts.push(renderBlocksXml(node.content, ctx, '<w:ind w:left="240"/>'))
				break
			}
			case 'columns':
			case 'column': {
				parts.push(renderBlocksXml(node.content, ctx, extraPPr))
				break
			}
			case 'bulletList': {
				for (const item of node.content ?? []) {
					parts.push(
						renderBlocksXml(item.content, ctx, '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>')
					)
				}
				break
			}
			case 'orderedList': {
				for (const item of node.content ?? []) {
					parts.push(
						renderBlocksXml(item.content, ctx, '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr>')
					)
				}
				break
			}
			case 'taskList': {
				for (const item of node.content ?? []) {
					const prefix = item.attrs?.['checked'] === true ? '☑ ' : '☐ '
					const firstChild = item.content?.[0]
					if (firstChild?.type === 'paragraph') {
						parts.push(paragraphXml(`${buildRun(prefix)}${renderInlineXml(firstChild.content, ctx)}`))
						if (item.content && item.content.length > 1) {
							parts.push(renderBlocksXml(item.content.slice(1), ctx, '<w:ind w:left="360"/>'))
						}
					} else {
						parts.push(paragraphXml(buildRun(prefix)))
						parts.push(renderBlocksXml(item.content, ctx, '<w:ind w:left="360"/>'))
					}
				}
				break
			}
			case 'table': {
				const tableRows = node.content ?? []
				if (tableRows.length === 0) break
				const tblPr =
					'<w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>' +
					'<w:top w:val="single" w:sz="4" w:space="0" w:color="D4D4D8"/>' +
					'<w:left w:val="single" w:sz="4" w:space="0" w:color="D4D4D8"/>' +
					'<w:bottom w:val="single" w:sz="4" w:space="0" w:color="D4D4D8"/>' +
					'<w:right w:val="single" w:sz="4" w:space="0" w:color="D4D4D8"/>' +
					'<w:insideH w:val="single" w:sz="4" w:space="0" w:color="D4D4D8"/>' +
					'<w:insideV w:val="single" w:sz="4" w:space="0" w:color="D4D4D8"/>' +
					'</w:tblBorders></w:tblPr>'
				const rowsXml = tableRows
					.map((row) => {
						const cellsXml = (row.content ?? [])
							.map((cell) => {
								const isHeader = cell.type === 'tableHeader'
								const tcPr = isHeader
									? '<w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="F4F4F5"/></w:tcPr>'
									: ''
								const inner = renderBlocksXml(cell.content, ctx) || paragraphXml('')
								return `<w:tc>${tcPr}${inner}</w:tc>`
							})
							.join('')
						return `<w:tr>${cellsXml}</w:tr>`
					})
					.join('')
				parts.push(`<w:tbl>${tblPr}${rowsXml}</w:tbl>`)
				break
			}
			case 'horizontalRule': {
				parts.push(
					paragraphXml(
						'',
						'<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="D4D4D8"/></w:pBdr>'
					)
				)
				break
			}
			case 'mermaidBlock': {
				const code = String(node.attrs?.['code'] ?? '')
				parts.push(
					paragraphXml(
						buildRun(`[Mermaid Diagram: ${String(node.attrs?.['alt'] ?? 'Diagram')}]`, {
							italic: true,
							color: '52525B'
						})
					)
				)
				parts.push(
					paragraphXml(
						buildRun(code, { code: true }),
						'<w:shd w:val="clear" w:color="auto" w:fill="F4F4F5"/>'
					)
				)
				break
			}
			case 'mathBlock': {
				parts.push(paragraphXml(buildRun(String(node.attrs?.['latex'] ?? ''), { code: true })))
				break
			}
			case 'bookmarkCard':
			case 'embed': {
				const url = String(node.attrs?.['url'] ?? '')
				const title = String(node.attrs?.['title'] ?? '') || url || 'Attachment'
				const rId = url ? addHyperlink(ctx, url) : null
				const run = buildRun(title, { bold: true, color: rId ? '2563EB' : undefined })
				parts.push(paragraphXml(rId ? `<w:hyperlink r:id="${rId}">${run}</w:hyperlink>` : run))
				break
			}
			case 'syncedBlock': {
				const syncedBlockId = String(node.attrs?.['syncedBlockId'] ?? '')
				if (syncedBlockId && ctx.opts.resolveSyncedBlock && !ctx.visitedSyncedBlocks.has(syncedBlockId)) {
					ctx.visitedSyncedBlocks.add(syncedBlockId)
					try {
						const resolved = ctx.opts.resolveSyncedBlock(syncedBlockId)
						const content = Array.isArray(resolved?.['content'])
							? (resolved['content'] as ProseMirrorNodeJson[])
							: null
						if (content && content.length > 0) {
							parts.push(renderBlocksXml(content, ctx, extraPPr))
							break
						}
					} finally {
						ctx.visitedSyncedBlocks.delete(syncedBlockId)
					}
				}
				const fallback = String(node.attrs?.['fallbackText'] ?? node.attrs?.['title'] ?? 'Synced block')
				parts.push(paragraphXml(buildRun(fallback, { italic: true })))
				break
			}
			case 'whiteboardEmbed': {
				parts.push(paragraphXml(buildRun('[Embedded whiteboard]', { italic: true, color: '52525B' })))
				break
			}
			case 'linkedViewBlock': {
				const sourceType = String(node.attrs?.['sourceType'] ?? 'database')
				const sourceId = String(node.attrs?.['sourceId'] ?? '')
				const viewId = String(node.attrs?.['viewId'] ?? '') || undefined
				const resolved = sourceId ? ctx.opts.resolveLinkedView?.(sourceType, sourceId, viewId) : null
				if (resolved && resolved.headers.length > 0) {
					if (resolved.title) parts.push(paragraphXml(buildRun(resolved.title, { bold: true })))
					parts.push(buildTableXml(resolved.headers, resolved.rows))
				} else {
					parts.push(paragraphXml(buildRun('[Linked database view]', { italic: true, color: '52525B' })))
				}
				break
			}
			case 'referenceBlock': {
				const idf = String(node.attrs?.['identifier'] ?? '')
				const title = String(node.attrs?.['title'] ?? '')
				parts.push(paragraphXml(buildRun(idf ? `${idf} — ${title}` : title, { italic: true })))
				break
			}
			default:
				break
		}
	}

	return parts.join('')
}

/**
 * Generate the XML parts for a standards-compliant Word `.docx` package.
 */
export function proseMirrorJsonToDocxParts(opts: DocxExportOptions): Record<string, string> {
	const ctx: DocxBuildContext = {
		opts,
		relationships: [],
		visitedSyncedBlocks: new Set()
	}

	const content = Array.isArray(opts.doc['content']) ? (opts.doc['content'] as ProseMirrorNodeJson[]) : []
	const titleXml = paragraphXml(buildRun(opts.title), '<w:pStyle w:val="Title"/>')
	const subtitleXml = opts.subtitle
		? paragraphXml(buildRun(opts.subtitle, { color: '52525B' }), '<w:pStyle w:val="Subtitle"/>')
		: ''
	const bodyXml = renderBlocksXml(content, ctx) || paragraphXml('')

	const documentXml =
		'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
		'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
		'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
		`<w:body>${titleXml}${subtitleXml}${bodyXml}` +
		'<w:sectPr><w:pgSz w:w="12240" w:h="15840"/>' +
		'<w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="1080" w:header="720" w:footer="720" w:gutter="0"/>' +
		'</w:sectPr></w:body></w:document>'

	const hyperlinkRels = ctx.relationships
		.map(
			(rel) =>
				`<Relationship Id="${rel.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${escapeXml(rel.target)}" TargetMode="External"/>`
		)
		.join('')

	const docRelsXml =
		'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
		'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
		'<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
		'<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>' +
		hyperlinkRels +
		'</Relationships>'

	const stylesXml =
		'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
		'<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
		'<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults>' +
		'<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:style>' +
		'<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:pPr><w:spacing w:after="200"/></w:pPr><w:rPr><w:b/><w:sz w:val="48"/></w:rPr></w:style>' +
		'<w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/><w:pPr><w:spacing w:after="240"/></w:pPr><w:rPr><w:sz w:val="24"/></w:rPr></w:style>' +
		'<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:spacing w:before="280" w:after="120"/></w:pPr><w:rPr><w:b/><w:sz w:val="36"/></w:rPr></w:style>' +
		'<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:pPr><w:spacing w:before="240" w:after="100"/></w:pPr><w:rPr><w:b/><w:sz w:val="30"/></w:rPr></w:style>' +
		'<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:pPr><w:spacing w:before="200" w:after="80"/></w:pPr><w:rPr><w:b/><w:sz w:val="26"/></w:rPr></w:style>' +
		'<w:style w:type="paragraph" w:styleId="Heading4"><w:name w:val="heading 4"/><w:pPr><w:spacing w:before="160" w:after="60"/></w:pPr><w:rPr><w:b/><w:sz w:val="24"/></w:rPr></w:style>' +
		'<w:style w:type="paragraph" w:styleId="Heading5"><w:name w:val="heading 5"/><w:pPr><w:spacing w:before="140" w:after="60"/></w:pPr><w:rPr><w:b/><w:sz w:val="22"/></w:rPr></w:style>' +
		'<w:style w:type="paragraph" w:styleId="Heading6"><w:name w:val="heading 6"/><w:pPr><w:spacing w:before="120" w:after="60"/></w:pPr><w:rPr><w:b/><w:sz w:val="20"/></w:rPr></w:style>' +
		'</w:styles>'

	const numberingXml =
		'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
		'<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
		'<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum>' +
		'<w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum>' +
		'<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>' +
		'<w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>' +
		'</w:numbering>'

	const contentTypesXml =
		'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
		'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
		'<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
		'<Default Extension="xml" ContentType="application/xml"/>' +
		'<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
		'<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
		'<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>' +
		'</Types>'

	const rootRelsXml =
		'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
		'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
		'<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
		'</Relationships>'

	return {
		'[Content_Types].xml': contentTypesXml,
		'_rels/.rels': rootRelsXml,
		'word/document.xml': documentXml,
		'word/styles.xml': stylesXml,
		'word/numbering.xml': numberingXml,
		'word/_rels/document.xml.rels': docRelsXml
	}
}

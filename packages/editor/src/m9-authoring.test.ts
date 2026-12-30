import { describe, expect, test } from 'bun:test'
import { EditorState, NodeSelection, TextSelection, type Transaction } from '@tiptap/pm/state'
import * as Y from 'yjs'
import {
	applyAllSuggestionsDecisionToYDoc,
	applySuggestionDecisionToYDoc,
	BlockStyleExtension,
	BookmarkCardExtension,
	ColumnsExtension,
	createHeadlessProseMirrorSchema,
	encodeTextAnchor,
	extractDocumentContent,
	extractSuggestionsFromYDoc,
	flattenOrphanedSuggestions,
	markdownToProseMirrorJson,
	normalizeColumnWidths,
	type ProseMirrorNodeJson,
	proposeSuggestionOnYDoc,
	proseMirrorJsonToDocxParts,
	proseMirrorJsonToMarkdown,
	proseMirrorJsonToSafeHtml,
	prosemirrorJsonToYDoc,
	renderStandaloneHtmlDocument,
	resolveTextAnchor,
	sanitizeHtml,
	TableUpgradesExtension,
	ydocToMarkdown,
	ydocToProseMirrorJson
} from './index'

describe('@huriro/editor M9 authoring schema & blocks', () => {
	test('registers all M9 nodes and marks in headless ProseMirror schema', () => {
		const schema = createHeadlessProseMirrorSchema()
		for (const nodeName of [
			'columns',
			'column',
			'syncedBlock',
			'toggleHeading',
			'mermaidBlock',
			'mathInline',
			'mathBlock',
			'tocBlock',
			'bookmarkCard',
			'buttonBlock'
		]) {
			expect(schema.nodes[nodeName], `missing node ${nodeName}`).toBeDefined()
		}
		for (const markName of ['suggestionInsert', 'suggestionDelete']) {
			expect(schema.marks[markName], `missing mark ${markName}`).toBeDefined()
		}
		expect(schema.nodes['paragraph']?.spec.attrs?.['textTone']).toBeDefined()
		expect(schema.nodes['paragraph']?.spec.attrs?.['bgTone']).toBeDefined()
		expect(schema.nodes['tableCell']?.spec.attrs?.['backgroundTone']).toBeDefined()
		expect(schema.nodes['tableHeader']?.spec.attrs?.['backgroundTone']).toBeDefined()
	})

	test('normalizes column widths within bounds and sums to 100', () => {
		const two = normalizeColumnWidths(2)
		expect(two).toEqual([50, 50])
		const three = normalizeColumnWidths(3, [5, 10, 85])
		expect(three.every((w) => w >= 15)).toBe(true)
		expect(three.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 1)
	})

	test('round-trips mermaid and math blocks cleanly through Markdown', () => {
		const md = [
			'# Math & Diagrams',
			'',
			'Inline formula $E = mc^2$ works inside text.',
			'',
			'$$',
			'\\sum_{i=1}^{n} x_i',
			'$$',
			'',
			'```mermaid',
			'flowchart TD',
			'  A --> B',
			'```'
		].join('\n')

		const json = markdownToProseMirrorJson(md, 'm9-md')
		expect(json.content.some((n) => n.type === 'mathBlock')).toBe(true)
		expect(json.content.some((n) => n.type === 'mermaidBlock')).toBe(true)
		const para = json.content.find((n) => n.type === 'paragraph')
		expect(para?.content?.some((n) => n.type === 'mathInline')).toBe(true)

		const exported = proseMirrorJsonToMarkdown(json)
		expect(exported).toContain('$E = mc^2$')
		expect(exported).toContain('```mermaid')
		expect(exported).toContain('$$')
	})

	test('parses inline math containing LaTeX escapes and Markdown punctuation without breaking', () => {
		const md = [
			'- **4-Tier Cosmetic Grading Rubric:**',
			'  - **Premium (A+):** Flawless appearance, $\\ge 90\\%$ OEM battery.',
			'  - **Excellent (A):** invisible at $\\ge 20\\text{ cm}$; $\\ge 80\\%$ battery.',
			'',
			'Subscripts $a_i + b_i = c * d$, sets $\\{x \\in \\mathbb{R} \\mid x < 10\\}$, and price $\\text{cost} = \\$100$.',
			'',
			'> [!NOTE] Target SLA $\\ge 99.9\\%$ uptime.',
			'',
			'Currency $5 and $10, range $5-$10, escaped \\$100 and \\$200, and code `$HOME` and `$PATH` stay plain text.',
			'',
			'Mixed currency $5-$10 with ($\\ge 80\\%$) and CJK 当$x > 0$时.'
		].join('\n')

		const json = markdownToProseMirrorJson(md, 'm9-math-escapes')

		function collectMathInline(nodes: readonly ProseMirrorNodeJson[] | undefined): string[] {
			if (!nodes) return []
			const found: string[] = []
			for (const node of nodes) {
				if (node.type === 'mathInline') {
					found.push(String(node.attrs?.['latex'] ?? ''))
				}
				if (node.content) {
					found.push(...collectMathInline(node.content))
				}
			}
			return found
		}

		expect(collectMathInline(json.content)).toEqual([
			'\\ge 90\\%',
			'\\ge 20\\text{ cm}',
			'\\ge 80\\%',
			'a_i + b_i = c * d',
			'\\{x \\in \\mathbb{R} \\mid x < 10\\}',
			'\\text{cost} = \\$100',
			'\\ge 99.9\\%',
			'\\ge 80\\%',
			'x > 0'
		])

		const exported = proseMirrorJsonToMarkdown(json)
		expect(exported).toContain('$\\ge 90\\%$')
		expect(exported).toContain('$\\ge 80\\%$')
		expect(exported).toContain('$a_i + b_i = c * d$')
		expect(exported).toContain('$\\text{cost} = \\$100$')
		expect(exported).toContain('Currency $5 and $10')
		expect(exported).toContain('range $5-$10')
		expect(exported).toContain('`$HOME`')
	})

	test('extracts toggleHeading, backlinks, and syncedBlockIds from Y.Doc', () => {
		const ydoc = prosemirrorJsonToYDoc({
			type: 'doc',
			content: [
				{
					type: 'toggleHeading',
					attrs: { level: 2, summary: 'Runbook Section', open: true, blockId: 'th-1' },
					content: [
						{
							type: 'paragraph',
							attrs: { blockId: 'p-1' },
							content: [
								{ type: 'text', text: 'See ' },
								{
									type: 'text',
									text: 'API Spec',
									marks: [{ type: 'link', attrs: { href: '/docs/api-spec#block-1' } }]
								}
							]
						}
					]
				},
				{
					type: 'syncedBlock',
					attrs: {
						syncedBlockId: '0190a0b1-0000-7000-8000-000000000099',
						title: 'Disclaimer',
						fallbackText: 'Internal only'
					}
				}
			]
		})
		const extracted = extractDocumentContent(ydoc)
		expect(extracted.headings).toHaveLength(1)
		expect(extracted.headings[0]?.text).toBe('Runbook Section')
		expect(extracted.headings[0]?.level).toBe(2)
		expect(extracted.referencedLinks).toContainEqual({
			targetType: 'doc',
			targetRef: 'api-spec',
			by: 'slug'
		})
		expect(extracted.syncedBlockIds).toEqual(['0190a0b1-0000-7000-8000-000000000099'])
	})
	test('moves a block cleanly with BlockStyleExtension.moveBlock while preserving blockIds', () => {
		const schema = createHeadlessProseMirrorSchema()
		const doc = schema.nodeFromJSON({
			type: 'doc',
			content: [
				{
					type: 'paragraph',
					attrs: { blockId: 'blk-1' },
					content: [{ type: 'text', text: 'First block' }]
				},
				{
					type: 'paragraph',
					attrs: { blockId: 'blk-2' },
					content: [{ type: 'text', text: 'Second block' }]
				},
				{
					type: 'paragraph',
					attrs: { blockId: 'blk-3' },
					content: [{ type: 'text', text: 'Third block' }]
				}
			]
		})
		let state = EditorState.create({ doc, schema })
		const commands = BlockStyleExtension.config.addCommands?.call({
			name: 'blockStyle',
			options: {},
			storage: {},
			editor: {} as never,
			type: null as never,
			parent: undefined
		})
		const moveBlock = commands?.moveBlock
		expect(moveBlock).toBeDefined()
		if (!moveBlock) return

		// Move first block (pos 0) after third block (end of doc)
		const firstPos = 0
		const docEnd = state.doc.content.size
		const movedDown = moveBlock(
			firstPos,
			docEnd
		)({
			state,
			dispatch: (tr: Transaction) => {
				state = state.apply(tr)
			}
		} as never)
		expect(movedDown).toBe(true)
		expect(state.doc.child(0).attrs['blockId']).toBe('blk-2')
		expect(state.doc.child(1).attrs['blockId']).toBe('blk-3')
		expect(state.doc.child(2).attrs['blockId']).toBe('blk-1')

		// Move third block back to top (pos 0)
		const thirdPos = state.doc.child(0).nodeSize + state.doc.child(1).nodeSize
		const movedUp = moveBlock(
			thirdPos,
			0
		)({
			state,
			dispatch: (tr: Transaction) => {
				state = state.apply(tr)
			}
		} as never)
		expect(movedUp).toBe(true)
		expect(state.doc.child(0).attrs['blockId']).toBe('blk-1')
		expect(state.doc.child(1).attrs['blockId']).toBe('blk-2')
		expect(state.doc.child(2).attrs['blockId']).toBe('blk-3')
	})
})

describe('@huriro/editor Suggestion Mode (ADR-0027)', () => {
	function createTwoParagraphSuggestionDoc(firstText = 'alpha repeat', secondText = 'chosen repeat') {
		return prosemirrorJsonToYDoc({
			type: 'doc',
			content: [
				{
					type: 'paragraph',
					attrs: { blockId: 'blk-1' },
					content: [{ type: 'text', text: firstText }]
				},
				{
					type: 'paragraph',
					attrs: { blockId: 'blk-2' },
					content: [{ type: 'text', text: secondText }]
				}
			]
		})
	}

	test('proposes, extracts, accepts, rejects, and recovers orphaned suggestions on Y.Doc', () => {
		const ydoc = prosemirrorJsonToYDoc({
			type: 'doc',
			content: [
				{
					type: 'paragraph',
					attrs: { blockId: 'blk-1' },
					content: [{ type: 'text', text: 'The quick brown fox jumps.' }]
				}
			]
		})

		const r1 = proposeSuggestionOnYDoc(ydoc, {
			kind: 'replace',
			anchorBlockId: 'blk-1',
			targetText: 'brown',
			replacementText: 'red',
			authorType: 'user',
			authorId: '0190a0b1-0000-7000-8000-000000000001',
			groupId: 'grp-1'
		})
		expect(r1.applied).toBe(true)

		// Markdown export skips pending deletion marks.
		expect(ydocToMarkdown(ydoc)).toContain('The quick red fox jumps.')
		expect(ydocToMarkdown(ydoc)).not.toContain('brownred')

		const summaries = extractSuggestionsFromYDoc(ydoc)
		expect(summaries).toHaveLength(1)
		expect(summaries[0]).toMatchObject({
			groupId: 'grp-1',
			kind: 'replace',
			beforeText: 'brown',
			afterText: 'red',
			anchorBlockId: 'blk-1'
		})

		// Reject restores original text cleanly.
		expect(applySuggestionDecisionToYDoc(ydoc, 'grp-1', 'reject')).toBe(true)
		expect(extractSuggestionsFromYDoc(ydoc)).toHaveLength(0)
		expect(ydocToMarkdown(ydoc)).toBe('The quick brown fox jumps.')

		// Propose again and accept.
		proposeSuggestionOnYDoc(ydoc, {
			kind: 'replace',
			targetText: 'quick',
			replacementText: 'swift',
			authorType: 'agent',
			authorId: '0190a0b1-0000-7000-8000-000000000002',
			groupId: 'grp-2'
		})
		proposeSuggestionOnYDoc(ydoc, {
			kind: 'insert',
			replacementText: 'Always.',
			authorType: 'user',
			authorId: '0190a0b1-0000-7000-8000-000000000001',
			groupId: 'grp-3'
		})
		expect(extractSuggestionsFromYDoc(ydoc)).toHaveLength(2)
		expect(applyAllSuggestionsDecisionToYDoc(ydoc, 'accept')).toBe(true)
		expect(extractSuggestionsFromYDoc(ydoc)).toHaveLength(0)
		expect(ydocToMarkdown(ydoc)).toBe('The swift brown fox jumps. Always.')

		// Orphaned suggestion mark (missing groupId/authorId) flattens cleanly.
		const frag = ydoc.getXmlFragment('default')
		const para = frag.get(0) as Y.XmlElement
		const xmlText = para.get(0) as Y.XmlText
		xmlText.format(0, 3, { suggestionInsert: { suggestionId: '', groupId: '', authorId: '' } })
		expect(flattenOrphanedSuggestions(ydoc)).toBeGreaterThan(0)
	})

	test('applies a target that is unique inside the requested block even when repeated elsewhere', () => {
		const ydoc = createTwoParagraphSuggestionDoc()
		const result = proposeSuggestionOnYDoc(ydoc, {
			kind: 'replace',
			anchorBlockId: 'blk-2',
			targetText: 'repeat',
			replacementText: 'once',
			authorType: 'agent',
			authorId: '0190a0b1-0000-7000-8000-000000000002',
			groupId: 'grp-unique-scope'
		})

		expect(result).toMatchObject({ applied: true, groupId: 'grp-unique-scope', anchorBlockId: 'blk-2' })
		expect(ydocToMarkdown(ydoc)).toBe('alpha repeat\n\nchosen once')
		expect(extractSuggestionsFromYDoc(ydoc)[0]).toMatchObject({
			kind: 'replace',
			beforeText: 'repeat',
			afterText: 'once',
			anchorBlockId: 'blk-2'
		})
	})

	test('applies an insert immediately after a unique supplied target', () => {
		const ydoc = createTwoParagraphSuggestionDoc('alpha target omega', 'other text')
		const result = proposeSuggestionOnYDoc(ydoc, {
			kind: 'insert',
			anchorBlockId: 'blk-1',
			targetText: 'target',
			replacementText: ' plus',
			authorType: 'agent',
			authorId: '0190a0b1-0000-7000-8000-000000000002',
			groupId: 'grp-insert-targeted'
		})

		expect(result).toMatchObject({ applied: true, anchorBlockId: 'blk-1' })
		expect(ydocToMarkdown(ydoc)).toBe('alpha target plus omega\n\nother text')
		expect(extractSuggestionsFromYDoc(ydoc)[0]).toMatchObject({
			kind: 'insert',
			afterText: ' plus',
			anchorBlockId: 'blk-1'
		})
	})

	test('does not apply when the target repeats within one scoped text leaf', () => {
		const ydoc = createTwoParagraphSuggestionDoc('repeat and repeat', 'no target here')
		const before = ydocToMarkdown(ydoc)
		const result = proposeSuggestionOnYDoc(ydoc, {
			kind: 'delete',
			anchorBlockId: 'blk-1',
			targetText: 'repeat',
			authorType: 'agent',
			authorId: '0190a0b1-0000-7000-8000-000000000002',
			groupId: 'grp-duplicate-leaf'
		})

		expect(result.applied).toBe(false)
		expect(ydocToMarkdown(ydoc)).toBe(before)
		expect(extractSuggestionsFromYDoc(ydoc)).toHaveLength(0)
	})

	test('does not apply when the target repeats across document leaves', () => {
		const ydoc = createTwoParagraphSuggestionDoc()
		const before = ydocToMarkdown(ydoc)
		const result = proposeSuggestionOnYDoc(ydoc, {
			kind: 'replace',
			targetText: 'repeat',
			replacementText: 'once',
			authorType: 'agent',
			authorId: '0190a0b1-0000-7000-8000-000000000002',
			groupId: 'grp-duplicate-document'
		})

		expect(result.applied).toBe(false)
		expect(ydocToMarkdown(ydoc)).toBe(before)
		expect(extractSuggestionsFromYDoc(ydoc)).toHaveLength(0)
	})

	test('does not choose a first match when duplicates are split across inline leaves of the anchored block', () => {
		const ydoc = prosemirrorJsonToYDoc({
			type: 'doc',
			content: [
				{
					type: 'paragraph',
					attrs: { blockId: 'blk-split' },
					content: [
						{ type: 'text', text: 'repeat ' },
						{
							type: 'entityMention',
							attrs: { entityType: 'person', entityId: 'u-1', label: 'Ada' }
						},
						{ type: 'text', text: 'repeat' }
					]
				}
			]
		})
		const before = ydocToMarkdown(ydoc)
		const result = proposeSuggestionOnYDoc(ydoc, {
			kind: 'delete',
			anchorBlockId: 'blk-split',
			targetText: 'repeat',
			authorType: 'agent',
			authorId: '0190a0b1-0000-7000-8000-000000000002',
			groupId: 'grp-duplicate-inline-leaves'
		})

		expect(result.applied).toBe(false)
		expect(ydocToMarkdown(ydoc)).toBe(before)
		expect(extractSuggestionsFromYDoc(ydoc)).toHaveLength(0)
	})

	test.each([
		{ kind: 'delete', replacementText: undefined },
		{ kind: 'replace', replacementText: 'inserted' },
		{ kind: 'insert', replacementText: 'inserted' }
	] as const)(
		'does not apply or append when a supplied $kind target is missing',
		({ kind, replacementText }) => {
			const ydoc = createTwoParagraphSuggestionDoc()
			const before = ydocToMarkdown(ydoc)
			const result = proposeSuggestionOnYDoc(ydoc, {
				kind,
				anchorBlockId: 'blk-2',
				targetText: 'absent',
				replacementText,
				authorType: 'agent',
				authorId: '0190a0b1-0000-7000-8000-000000000002',
				groupId: `grp-missing-${kind}`
			})

			expect(result.applied).toBe(false)
			expect(ydocToMarkdown(ydoc)).toBe(before)
			expect(extractSuggestionsFromYDoc(ydoc)).toHaveLength(0)
		}
	)

	test('does not fall back to document leaves when the requested anchor block is missing', () => {
		const ydoc = createTwoParagraphSuggestionDoc()
		const before = ydocToMarkdown(ydoc)

		const insertResult = proposeSuggestionOnYDoc(ydoc, {
			kind: 'insert',
			anchorBlockId: 'blk-missing',
			replacementText: 'appended',
			authorType: 'agent',
			authorId: '0190a0b1-0000-7000-8000-000000000002',
			groupId: 'grp-missing-anchor-insert'
		})
		const replaceResult = proposeSuggestionOnYDoc(ydoc, {
			kind: 'replace',
			anchorBlockId: 'blk-missing',
			targetText: 'repeat',
			replacementText: 'once',
			authorType: 'agent',
			authorId: '0190a0b1-0000-7000-8000-000000000002',
			groupId: 'grp-missing-anchor-replace'
		})
		const emptyAnchorResult = proposeSuggestionOnYDoc(ydoc, {
			kind: 'insert',
			anchorBlockId: '',
			replacementText: 'appended',
			authorType: 'agent',
			authorId: '0190a0b1-0000-7000-8000-000000000002',
			groupId: 'grp-empty-anchor-insert'
		})

		expect(insertResult.applied).toBe(false)
		expect(replaceResult.applied).toBe(false)
		expect(emptyAnchorResult.applied).toBe(false)
		expect(ydocToMarkdown(ydoc)).toBe(before)
		expect(extractSuggestionsFromYDoc(ydoc)).toHaveLength(0)
	})

	test('still appends an insert to the end of the scoped block when targetText is omitted', () => {
		const ydoc = createTwoParagraphSuggestionDoc('first block', 'second block')
		const result = proposeSuggestionOnYDoc(ydoc, {
			kind: 'insert',
			anchorBlockId: 'blk-2',
			replacementText: 'tail',
			authorType: 'user',
			authorId: '0190a0b1-0000-7000-8000-000000000001',
			groupId: 'grp-append-scoped'
		})

		expect(result).toMatchObject({ applied: true, anchorBlockId: 'blk-2' })
		expect(ydocToMarkdown(ydoc)).toBe('first block\n\nsecond block tail')
	})

	test('keeps unanchored omitted-target inserts appending to the end of the document', () => {
		const ydoc = createTwoParagraphSuggestionDoc('first block', 'second block')
		const result = proposeSuggestionOnYDoc(ydoc, {
			kind: 'insert',
			replacementText: 'tail',
			authorType: 'user',
			authorId: '0190a0b1-0000-7000-8000-000000000001',
			groupId: 'grp-append-document'
		})

		expect(result).toMatchObject({ applied: true, anchorBlockId: 'blk-2' })
		expect(ydocToMarkdown(ydoc)).toBe('first block\n\nsecond block tail')
	})

	test('uses all document leaves for an unanchored unique target', () => {
		const ydoc = createTwoParagraphSuggestionDoc('alpha unique', 'chosen repeat')
		const result = proposeSuggestionOnYDoc(ydoc, {
			kind: 'replace',
			targetText: 'unique',
			replacementText: 'once',
			authorType: 'agent',
			authorId: '0190a0b1-0000-7000-8000-000000000002',
			groupId: 'grp-unique-document'
		})

		expect(result).toMatchObject({ applied: true, anchorBlockId: 'blk-1' })
		expect(ydocToMarkdown(ydoc)).toBe('alpha once\n\nchosen repeat')
	})

	test('does not treat an empty supplied target as an omitted insert target', () => {
		const ydoc = createTwoParagraphSuggestionDoc('first block', 'second block')
		const before = ydocToMarkdown(ydoc)
		const result = proposeSuggestionOnYDoc(ydoc, {
			kind: 'insert',
			anchorBlockId: 'blk-2',
			targetText: '',
			replacementText: 'tail',
			authorType: 'agent',
			authorId: '0190a0b1-0000-7000-8000-000000000002',
			groupId: 'grp-empty-target'
		})

		expect(result.applied).toBe(false)
		expect(ydocToMarkdown(ydoc)).toBe(before)
		expect(extractSuggestionsFromYDoc(ydoc)).toHaveLength(0)
	})

	test('10-editor randomized concurrent Yjs fuzz test converges on columns, synced blocks & suggestions (Gate G9)', () => {
		const initialDoc = prosemirrorJsonToYDoc({
			type: 'doc',
			content: [
				{
					type: 'columns',
					attrs: { widths: [50, 50], blockId: 'cols-1' },
					content: [
						{
							type: 'column',
							content: [
								{
									type: 'paragraph',
									attrs: { blockId: 'col-p-0' },
									content: [{ type: 'text', text: 'Left column baseline text.' }]
								}
							]
						},
						{
							type: 'column',
							content: [
								{
									type: 'paragraph',
									attrs: { blockId: 'col-p-1' },
									content: [{ type: 'text', text: 'Right column baseline text.' }]
								}
							]
						}
					]
				},
				{
					type: 'syncedBlock',
					attrs: {
						syncedBlockId: '0190a0b1-0000-7000-8000-000000000077',
						title: 'Shared Header',
						fallbackText: 'Shared Header',
						blockId: 'sync-1'
					}
				},
				{
					type: 'paragraph',
					attrs: { blockId: 'shared-p' },
					content: [{ type: 'text', text: 'Paragraph zero for concurrent suggestion fuzzing.' }]
				}
			]
		})
		const seedUpdate = Y.encodeStateAsUpdate(initialDoc)

		const peers = Array.from({ length: 10 }, (_, idx) => {
			const doc = new Y.Doc()
			Y.applyUpdate(doc, seedUpdate)
			return { idx, doc }
		})

		// Deterministic PRNG so CI is 100% reproducible while exercising scrambled concurrency.
		let seed = 0x51a7f911
		const rand = () => {
			seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
			return seed / 0x100000000
		}

		for (let round = 0; round < 20; round++) {
			for (const peer of peers) {
				const roll = rand()
				if (roll < 0.35) {
					proposeSuggestionOnYDoc(peer.doc, {
						kind: 'insert',
						anchorBlockId: peer.idx % 2 === 0 ? 'col-p-0' : 'shared-p',
						replacementText: `[p${peer.idx}r${round}]`,
						authorType: 'user',
						authorId: `0190a0b1-0000-7000-8000-00000000000${peer.idx}`,
						groupId: `fuzz-g-${peer.idx}-${round}`
					})
				} else if (roll < 0.6) {
					peer.doc.transact(() => {
						const frag = peer.doc.getXmlFragment('default')
						const cols = frag.get(0) as Y.XmlElement
						;(cols.setAttribute as unknown as (key: string, val: unknown) => void)(
							'widths',
							peer.idx % 2 === 0 ? [45, 55] : [55, 45]
						)
						const col = cols.get(peer.idx % 2) as Y.XmlElement
						const para = col.get(0) as Y.XmlElement
						const xmlText = para.get(0) as Y.XmlText
						xmlText.insert(0, `*`)
					}, `peer:${peer.idx}`)
				} else if (roll < 0.8) {
					const active = extractSuggestionsFromYDoc(peer.doc)
					const target = active.length > 0 ? active[Math.floor(rand() * active.length)] : undefined
					if (target) {
						applySuggestionDecisionToYDoc(peer.doc, target.groupId, rand() > 0.5 ? 'accept' : 'reject')
					}
				} else {
					peer.doc.transact(() => {
						const frag = peer.doc.getXmlFragment('default')
						const syncEl = frag.get(1) as Y.XmlElement
						syncEl.setAttribute('fallbackText', `Shared Header v${round}`)
					}, `peer:${peer.idx}`)
				}
			}

			// Exchange updates in randomized peer order.
			const order = [...peers].sort(() => rand() - 0.5)
			for (let i = 0; i < order.length; i++) {
				const from = order[i]
				const to = order[(i + 1) % order.length]
				if (from && to) {
					Y.applyUpdate(to.doc, Y.encodeStateAsUpdate(from.doc))
				}
			}
		}

		// Final full gossip round to merge every update across all 10 peers.
		for (const src of peers) {
			const upd = Y.encodeStateAsUpdate(src.doc)
			for (const dst of peers) {
				if (src !== dst) Y.applyUpdate(dst.doc, upd)
			}
		}

		const firstPeer = peers[0]
		if (!firstPeer) throw new Error('expected at least one peer')
		const canonicalJson = ydocToProseMirrorJson(firstPeer.doc)
		const canonicalSuggestions = extractSuggestionsFromYDoc(firstPeer.doc)
		for (const peer of peers.slice(1)) {
			expect(ydocToProseMirrorJson(peer.doc)).toEqual(canonicalJson)
			expect(extractSuggestionsFromYDoc(peer.doc)).toEqual(canonicalSuggestions)
		}
	})
})

describe('@huriro/editor HTML export & XSS fuzz corpus (Gate G9)', () => {
	const XSS_CORPUS = [
		'<script>alert(1)</script>',
		'<scr<script>ipt>alert(1)</scr</script>ipt>',
		'<img src=x onerror=alert(1)>',
		'<img src="java&#x09;script:alert(1)">',
		'<svg><script>alert(1)</script></svg>',
		'<svg onload=alert(1)>',
		'<math><mi xlink:href="javascript:alert(1)">x</mi></math>',
		'<iframe srcdoc="<script>alert(1)</script>"></iframe>',
		'<object data="data:text/html,<script>alert(1)</script>"></object>',
		'<embed src="javascript:alert(1)">',
		'<a href="javascript:alert(1)">bad</a>',
		'<a href="JaVaScRiPt:alert(1)">bad</a>',
		'<a href="&#0000106avascript:alert(1)">bad</a>',
		'<a href="vbscript:msgbox(1)">bad</a>',
		'<a href="data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==">bad</a>',
		'<p style="width:expression(alert(1))">css</p>',
		'<ins data-suggestion-insert="true" onclick="alert(1)">ok</ins>',
		'<del data-suggestion-delete="true" onmouseover="alert(1)">old</del>',
		'<details open ontoggle="alert(1)"><summary>s</summary><script>x</script></details>',
		'<noscript><img src="x" onerror="alert(1)"></noscript>',
		'<template><script>alert(1)</script></template>',
		'<style>@import "https://evil.test/x.css";</style>'
	]

	test.each(XSS_CORPUS)('sanitizes XSS payload %s in HTML and standalone output', (payload) => {
		const cleaned = sanitizeHtml(payload)
		expect(cleaned).not.toMatch(/<script/i)
		expect(cleaned).not.toMatch(/<svg/i)
		expect(cleaned).not.toMatch(/<math/i)
		expect(cleaned).not.toMatch(/<iframe/i)
		expect(cleaned).not.toMatch(/<object/i)
		expect(cleaned).not.toMatch(/<embed/i)
		expect(cleaned).not.toMatch(/<style/i)
		expect(cleaned).not.toMatch(/on[a-z]+\s*=/i)
		expect(cleaned).not.toMatch(/javascript:/i)
		expect(cleaned).not.toMatch(/vbscript:/i)
		expect(cleaned).not.toMatch(/data:text\/html/i)
		expect(cleaned).not.toMatch(/expression\(/i)

		const standalone = renderStandaloneHtmlDocument({
			title: 'Public Doc',
			html: payload,
			allowSearchIndexing: false
		})
		expect(standalone).toContain('noindex, nofollow')
		expect(standalone).not.toContain('<script>')
		expect(standalone).not.toMatch(/onerror|onload|onclick|ontoggle|onmouseover/i)
		const withUnsafeTitle = renderStandaloneHtmlDocument({
			title: '<script>alert(1)</script>',
			html: '<p>Safe</p>'
		})
		expect(withUnsafeTitle).not.toContain('<script>')
		expect(withUnsafeTitle).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')

		// Whiteboard exports opt into trusted core-generated SVG; default sanitization still strips it.
		const boardHtml =
			'<div class="whiteboard-export"><svg xmlns="http://www.w3.org/2000/svg"><rect/></svg></div>'
		expect(renderStandaloneHtmlDocument({ title: 'Board', html: boardHtml })).not.toContain('<svg')
		expect(renderStandaloneHtmlDocument({ title: 'Board', html: boardHtml, trustedHtml: true })).toContain(
			'<svg'
		)
	})

	test('serializes ProseMirror doc with M9 blocks into sanitized HTML', () => {
		const html = proseMirrorJsonToSafeHtml({
			type: 'doc',
			content: [
				{
					type: 'heading',
					attrs: { level: 1, blockId: 'h1-1' },
					content: [{ type: 'text', text: 'Title' }]
				},
				{
					type: 'bookmarkCard',
					attrs: { url: 'javascript:alert(1)', title: 'Evil' }
				},
				{
					type: 'bookmarkCard',
					attrs: { url: 'https://huriro.xyz', title: 'Huriro' }
				}
			]
		})
		expect(html).toContain('id="block-h1-1"')
		expect(html).toContain('https://huriro.xyz')
		expect(html).not.toContain('javascript:')
	})
})

describe('@huriro/editor inline-embed offset accuracy', () => {
	// Paragraphs mixing entity mentions / inline math with text used to break
	// every index-based feature because String(xmlText) drops embeds entirely
	// while Yjs counts each embed as one character.

	function mentionDocJson() {
		return {
			type: 'doc',
			content: [
				{
					type: 'paragraph',
					attrs: { blockId: 'blk-m' },
					content: [
						{ type: 'text', text: 'Hello ' },
						{
							type: 'entityMention',
							attrs: { entityType: 'person', entityId: 'u-1', label: 'Ada' }
						},
						{ type: 'text', text: ' the quick brown fox' }
					]
				}
			]
		}
	}

	test('proposeSuggestionOnYDoc locates target text after an inline embed', () => {
		const ydoc = prosemirrorJsonToYDoc(mentionDocJson() as never)
		const result = proposeSuggestionOnYDoc(ydoc, {
			kind: 'replace',
			anchorBlockId: 'blk-m',
			targetText: 'brown',
			replacementText: 'red',
			authorType: 'user',
			authorId: '0190a0b1-0000-7000-8000-000000000001',
			groupId: 'grp-m'
		})
		expect(result.applied).toBe(true)
		const summaries = extractSuggestionsFromYDoc(ydoc)
		expect(summaries).toHaveLength(1)
		expect(summaries[0]).toMatchObject({ beforeText: 'brown', afterText: 'red' })
		// Rejecting restores the exact original text — no drift around the embed.
		expect(applySuggestionDecisionToYDoc(ydoc, 'grp-m', 'reject')).toBe(true)
		const md = ydocToMarkdown(ydoc)
		expect(md).toContain('the quick brown fox')
		expect(md).not.toContain('red')
	})

	test('encodeTextAnchor + resolveTextAnchor round-trip across inline embeds', () => {
		const ydoc = prosemirrorJsonToYDoc(mentionDocJson() as never)
		// Y.XmlText coordinates: 'Hello ' (6) + mention embed (1 char) + ' the ' (5) = 12
		const start = 12
		const end = start + 'quick'.length
		const anchor = encodeTextAnchor(ydoc, start, end)
		expect(anchor).not.toBeNull()
		if (!anchor) return
		expect(anchor.anchorQuote).toBe('quick')

		const resolved = resolveTextAnchor(ydoc, anchor.anchorFrom, anchor.anchorTo)
		expect(resolved.status).toBe('attached')
		if (resolved.status === 'attached') {
			expect(resolved.text).toBe('quick')
		}
		ydoc.destroy()
	})
})

describe('@huriro/editor rich HTML, Markdown, redaction & DOCX exports', () => {
	test('renders uploaded embeds, remapped images, synced blocks, whiteboard SVG splice, linked views, code highlight, spans, tasks, and TOC', () => {
		const fileId = '0190a0b1-0000-7000-8000-000000000055'
		const syncId = '0190a0b1-0000-7000-8000-000000000066'
		const wbId = '0190a0b1-0000-7000-8000-000000000077'
		const dbId = '0190a0b1-0000-7000-8000-000000000088'
		const secretId = '0190a0b1-0000-7000-8000-000000000099'

		const doc = {
			type: 'doc',
			content: [
				{ type: 'tocBlock' },
				{
					type: 'codeBlock',
					attrs: { language: 'ts' },
					content: [{ type: 'text', text: 'const x = 1' }]
				},
				{
					type: 'taskList',
					content: [
						{
							type: 'taskItem',
							attrs: { checked: true },
							content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Ship it' }] }]
						}
					]
				},
				{
					type: 'table',
					content: [
						{
							type: 'tableRow',
							content: [
								{
									type: 'tableHeader',
									attrs: { colspan: 2, rowspan: 1, textAlign: 'center' },
									content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Merged Header' }] }]
								}
							]
						}
					]
				},
				{
					type: 'paragraph',
					content: [
						{ type: 'image', attrs: { src: `/api/v1/files/${fileId}/download`, alt: 'Banner' } },
						{
							type: 'entityMention',
							attrs: { entityType: 'task', entityId: secretId, label: 'Secret Task' }
						}
					]
				},
				{
					type: 'embed',
					attrs: { url: '', fileId, kind: 'image', title: 'Shot.png' }
				},
				{
					type: 'embed',
					attrs: { url: '', fileId, kind: 'video', title: 'Demo.mp4' }
				},
				{
					type: 'embed',
					attrs: { url: '', fileId, kind: 'audio', title: 'Clip.mp3' }
				},
				{
					type: 'embed',
					attrs: { url: '', fileId, kind: 'pdf', title: 'Spec.pdf' }
				},
				{
					type: 'syncedBlock',
					attrs: { syncedBlockId: syncId, title: 'Shared', fallbackText: 'Fallback' }
				},
				{
					type: 'whiteboardEmbed',
					attrs: { pageId: wbId }
				},
				{
					type: 'linkedViewBlock',
					attrs: { sourceType: 'database', sourceId: dbId }
				},
				{
					type: 'referenceBlock',
					attrs: { entityType: 'task', entityId: secretId, identifier: 'SEC-1', title: 'Internal Bug' }
				}
			]
		}

		// Public mode redacts private entities/linked views and splices trusted SVG post-sanitize.
		const publicHtml = proseMirrorJsonToSafeHtml(doc, {
			publicMode: true,
			headings: [{ blockId: 'h1', level: 2, text: 'Overview' }],
			resolveFileUrl: (id) => `/assets/${id}`,
			resolveSyncedBlock: (id) =>
				id === syncId
					? {
							type: 'doc',
							content: [
								{
									type: 'paragraph',
									content: [{ type: 'text', text: 'Synced live text' }]
								},
								// Self-reference cycle must not infinite-loop.
								{ type: 'syncedBlock', attrs: { syncedBlockId: syncId, fallbackText: 'Loop' } }
							]
						}
					: null,
			resolveWhiteboardEmbed: () => ({
				title: 'Arch',
				svg: '<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>'
			})
		})

		expect(publicHtml).toContain('<nav data-toc="true"')
		expect(publicHtml).toContain('href="#block-h1"')
		expect(publicHtml).toContain('class="language-ts"')
		expect(publicHtml).toContain('hljs-keyword')
		expect(publicHtml).toContain('data-type="taskList"')
		expect(publicHtml).toContain('data-checked="true"')
		expect(publicHtml).toContain('colspan="2"')
		expect(publicHtml).toContain('align="center"')
		expect(publicHtml).toContain(`<img src="/assets/${fileId}" alt="Banner">`)
		expect(publicHtml).toContain(`<video controls="" preload="metadata" src="/assets/${fileId}"></video>`)
		expect(publicHtml).toContain(`<audio controls="" preload="metadata" src="/assets/${fileId}"></audio>`)
		expect(publicHtml).toContain('Synced live text')
		expect(publicHtml).toContain('<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>')
		expect(publicHtml).toContain('Linked view (private)')
		expect(publicHtml).toContain('Private task')
		expect(publicHtml).toContain('Private item')
		expect(publicHtml).not.toContain(secretId)
		expect(publicHtml).not.toContain('Secret Task')
		expect(publicHtml).not.toContain('Internal Bug')
		expect(publicHtml).not.toContain('data-entity-id=')

		// Raw user <svg> inside paragraph text must still be stripped/escaped.
		const hostile = proseMirrorJsonToSafeHtml({
			type: 'doc',
			content: [{ type: 'paragraph', content: [{ type: 'text', text: '<svg onload=alert(1)>' }] }]
		})
		expect(hostile).not.toContain('<svg')

		// Authenticated mode renders linkedViewBlock table.
		const authHtml = proseMirrorJsonToSafeHtml(doc, {
			publicMode: false,
			resolveLinkedView: () => ({
				title: 'Roadmap',
				headers: ['Title', 'Status'],
				rows: [['Launch', 'Done']]
			})
		})
		expect(authHtml).toContain('<table><thead><tr><th>Title</th><th>Status</th></tr></thead>')
		expect(authHtml).toContain('<td>Launch</td>')

		// Markdown serializer handles fileId embeds, synced blocks, linked views, and public redaction.
		const publicMd = proseMirrorJsonToMarkdown(doc, {
			publicMode: true,
			resolveFileUrl: (id) => `assets/${id}`,
			resolveSyncedBlock: () => ({
				type: 'doc',
				content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Synced live text' }] }]
			})
		})
		expect(publicMd).toContain(`![Banner](assets/${fileId})`)
		expect(publicMd).toContain(`![Shot.png](assets/${fileId})`)
		expect(publicMd).toContain('Synced live text')
		expect(publicMd).toContain('Linked view (private)')
		expect(publicMd).not.toContain(secretId)
		expect(publicMd).not.toContain('Internal Bug')

		// Standalone HTML honors printAuto without inline scripts and includes dark-mode CSS.
		const standalone = renderStandaloneHtmlDocument({
			title: 'Standalone <Test>',
			html: publicHtml,
			printAuto: true,
			trustedHtml: true
		})
		expect(standalone).toContain('data-print-auto="true"')
		expect(standalone).toContain('name="huriro-print-auto" content="true"')
		expect(standalone).toContain('@media (prefers-color-scheme: dark)')
		expect(standalone).toContain('@media print')
		expect(standalone).not.toContain('<script')
	})

	test('proseMirrorJsonToDocxParts emits valid OOXML parts with escaped XML', () => {
		const parts = proseMirrorJsonToDocxParts({
			title: 'Q4 Plan & <Review>',
			subtitle: 'Draft',
			doc: {
				type: 'doc',
				content: [
					{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Goals' }] },
					{
						type: 'paragraph',
						content: [
							{ type: 'text', text: 'Read ', marks: [{ type: 'bold' }] },
							{
								type: 'text',
								text: 'docs',
								marks: [{ type: 'link', attrs: { href: 'https://huriro.xyz' } }]
							}
						]
					},
					{
						type: 'bulletList',
						content: [
							{
								type: 'listItem',
								content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Item 1' }] }]
							}
						]
					},
					{
						type: 'table',
						content: [
							{
								type: 'tableRow',
								content: [
									{
										type: 'tableHeader',
										content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Col A' }] }]
									}
								]
							}
						]
					}
				]
			}
		})

		expect(Object.keys(parts).sort()).toEqual([
			'[Content_Types].xml',
			'_rels/.rels',
			'word/_rels/document.xml.rels',
			'word/document.xml',
			'word/numbering.xml',
			'word/styles.xml'
		])
		expect(parts['word/document.xml']).toContain('Q4 Plan &amp; &lt;Review&gt;')
		expect(parts['word/document.xml']).toContain('Heading2')
		expect(parts['word/document.xml']).toContain('<w:b/>')
		expect(parts['word/document.xml']).toContain('<w:hyperlink r:id="rId3">')
		expect(parts['word/document.xml']).toContain('<w:tbl>')
		expect(parts['word/_rels/document.xml.rels']).toContain('Target="https://huriro.xyz"')
	})
})

describe('@huriro/editor production block hardening (columns, bookmarks, atom ops, tables)', () => {
	type CommandFactory = (...args: never[]) => (props: unknown) => boolean

	function getExtensionCommands<T extends { config: { addCommands?: unknown } }>(
		ext: T,
		name: string
	): Record<string, CommandFactory> {
		const fn = ext.config.addCommands as
			| ((this: Record<string, unknown>) => Record<string, CommandFactory>)
			| undefined
		const cmds = fn?.call({
			name,
			options: {},
			storage: {},
			editor: {} as never,
			type: null as never,
			parent: undefined
		})
		if (!cmds) throw new Error(`Missing commands for ${name}`)
		return cmds
	}

	function invokeCmd(
		cmds: Record<string, CommandFactory>,
		cmdName: string,
		props: unknown,
		...args: unknown[]
	): boolean {
		const factory = cmds[cmdName]
		if (!factory) throw new Error(`Missing command ${cmdName}`)
		return factory(...(args as never[]))(props)
	}

	test('setColumns replaces blank paragraph, preserves existing text, resizes instead of nesting, and merges content when shrinking', () => {
		const schema = createHeadlessProseMirrorSchema()
		const cmds = getExtensionCommands(ColumnsExtension, 'columns')
		const run = (state: EditorState, cmdName: string, ...args: unknown[]) => {
			let next = state
			const ok = invokeCmd(
				cmds,
				cmdName,
				{
					state,
					dispatch: (tr: Transaction) => {
						next = state.apply(tr)
					}
				},
				...args
			)
			return { ok, state: next }
		}

		// 1. Blank paragraph -> cleanly replaced with 2-column layout (no stray empty paragraph).
		let state = EditorState.create({
			schema,
			doc: schema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph' }] })
		})
		state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 1)))
		let res = run(state, 'setColumns', 2)
		expect(res.ok).toBe(true)
		state = res.state
		expect(state.doc.childCount).toBe(1)
		expect(state.doc.child(0).type.name).toBe('columns')
		expect(state.doc.child(0).childCount).toBe(2)
		expect(state.doc.child(0).attrs['widths']).toEqual([50, 50])

		// 2. Calling setColumns(3) inside existing columns resizes rather than nesting.
		res = run(state, 'setColumns', 3)
		expect(res.ok).toBe(true)
		state = res.state
		expect(state.doc.childCount).toBe(1)
		expect(state.doc.child(0).childCount).toBe(3)

		// Put text into column 3, then shrink to 2 columns — content must merge into column 2.
		const colsNode = state.doc.child(0)
		const col3TextPos = 1 + colsNode.child(0).nodeSize + colsNode.child(1).nodeSize + 2
		state = state.apply(state.tr.insertText('Keep me', col3TextPos))
		res = run(state, 'removeColumn')
		expect(res.ok).toBe(true)
		state = res.state
		expect(state.doc.child(0).childCount).toBe(2)
		expect(state.doc.child(0).child(1).textContent).toContain('Keep me')

		// 3. exitColumns creates a trailing paragraph after columns.
		res = run(state, 'exitColumns')
		expect(res.ok).toBe(true)
		state = res.state
		expect(state.doc.childCount).toBe(2)
		expect(state.doc.child(1).type.name).toBe('paragraph')

		// 4. Calling setColumns(2) on a non-empty paragraph moves its content into column 1.
		let nonEmpty = EditorState.create({
			schema,
			doc: schema.nodeFromJSON({
				type: 'doc',
				content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Existing copy' }] }]
			})
		})
		nonEmpty = nonEmpty.apply(nonEmpty.tr.setSelection(TextSelection.create(nonEmpty.doc, 2)))
		res = run(nonEmpty, 'setColumns', 2)
		expect(res.ok).toBe(true)
		expect(res.state.doc.child(0).type.name).toBe('columns')
		expect(res.state.doc.child(0).child(0).textContent).toBe('Existing copy')
		expect(res.state.doc.child(0).childCount).toBe(2)
	})

	test('BookmarkCardExtension allows empty URL for interactive insertion while rejecting unsafe schemes', () => {
		const cmds = getExtensionCommands(BookmarkCardExtension, 'bookmarkCard')
		const inserted: unknown[] = []
		const fakeProps = {
			commands: {
				insertContent: (payload: unknown) => {
					inserted.push(payload)
					return true
				}
			}
		}

		expect(invokeCmd(cmds, 'insertBookmarkCard', fakeProps, { url: '' })).toBe(true)
		expect(inserted).toHaveLength(1)

		expect(invokeCmd(cmds, 'insertBookmarkCard', fakeProps, { url: 'javascript:alert(1)' })).toBe(false)
		expect(inserted).toHaveLength(1)
	})

	test('BlockStyleExtension deletes, duplicates, and moves atom blocks and columns blocks cleanly', () => {
		const schema = createHeadlessProseMirrorSchema()
		const cmds = getExtensionCommands(BlockStyleExtension, 'blockStyle')
		let state = EditorState.create({
			schema,
			doc: schema.nodeFromJSON({
				type: 'doc',
				content: [
					{ type: 'paragraph', content: [{ type: 'text', text: 'Top' }] },
					{
						type: 'columns',
						attrs: { widths: [50, 50] },
						content: [
							{
								type: 'column',
								content: [{ type: 'paragraph', content: [{ type: 'text', text: 'L' }] }]
							},
							{
								type: 'column',
								content: [{ type: 'paragraph', content: [{ type: 'text', text: 'R' }] }]
							}
						]
					},
					{ type: 'bookmarkCard', attrs: { url: 'https://example.com', title: 'Ex' } }
				]
			})
		})
		const dispatch = (tr: Transaction) => {
			state = state.apply(tr)
		}

		// Delete the entire columns block by position (pos = top paragraph size).
		const colsPos = state.doc.child(0).nodeSize
		expect(invokeCmd(cmds, 'deleteBlockAt', { state, dispatch }, colsPos)).toBe(true)
		expect(state.doc.childCount).toBe(2)
		expect(state.doc.child(1).type.name).toBe('bookmarkCard')

		// NodeSelection on atom block supports moveCurrentBlockUp & deleteCurrentBlock.
		const bookmarkPos = state.doc.child(0).nodeSize
		state = state.apply(state.tr.setSelection(NodeSelection.create(state.doc, bookmarkPos)))
		expect(invokeCmd(cmds, 'moveCurrentBlockUp', { state, dispatch })).toBe(true)
		expect(state.doc.child(0).type.name).toBe('bookmarkCard')
		expect(state.selection instanceof NodeSelection).toBe(true)

		expect(invokeCmd(cmds, 'deleteCurrentBlock', { state, dispatch })).toBe(true)
		expect(state.doc.childCount).toBe(1)
		expect(state.doc.child(0).textContent).toBe('Top')
	})

	test('TableUpgradesExtension preserves selection in moved row and moved column across consecutive moves', () => {
		const schema = createHeadlessProseMirrorSchema()
		const cmds = getExtensionCommands(TableUpgradesExtension, 'tableUpgrades')
		let state = EditorState.create({
			schema,
			doc: schema.nodeFromJSON({
				type: 'doc',
				content: [
					{
						type: 'table',
						content: [
							{
								type: 'tableRow',
								content: [
									{
										type: 'tableCell',
										content: [{ type: 'paragraph', content: [{ type: 'text', text: 'R1C1' }] }]
									},
									{
										type: 'tableCell',
										content: [{ type: 'paragraph', content: [{ type: 'text', text: 'R1C2' }] }]
									},
									{
										type: 'tableCell',
										content: [{ type: 'paragraph', content: [{ type: 'text', text: 'R1C3' }] }]
									}
								]
							},
							{
								type: 'tableRow',
								content: [
									{
										type: 'tableCell',
										content: [{ type: 'paragraph', content: [{ type: 'text', text: 'R2C1' }] }]
									},
									{
										type: 'tableCell',
										content: [{ type: 'paragraph', content: [{ type: 'text', text: 'R2C2' }] }]
									},
									{
										type: 'tableCell',
										content: [{ type: 'paragraph', content: [{ type: 'text', text: 'R2C3' }] }]
									}
								]
							},
							{
								type: 'tableRow',
								content: [
									{
										type: 'tableCell',
										content: [{ type: 'paragraph', content: [{ type: 'text', text: 'R3C1' }] }]
									},
									{
										type: 'tableCell',
										content: [{ type: 'paragraph', content: [{ type: 'text', text: 'R3C2' }] }]
									},
									{
										type: 'tableCell',
										content: [{ type: 'paragraph', content: [{ type: 'text', text: 'R3C3' }] }]
									}
								]
							}
						]
					}
				]
			})
		})
		const dispatch = (tr: Transaction) => {
			state = state.apply(tr)
		}
		// Place cursor in R1C1.
		state = state.apply(state.tr.setSelection(TextSelection.near(state.doc.resolve(4))))
		// Move row 1 down twice -> R1 should end up as row 3.
		expect(invokeCmd(cmds, 'moveCurrentTableRow', { state, dispatch }, 1)).toBe(true)
		expect(invokeCmd(cmds, 'moveCurrentTableRow', { state, dispatch }, 1)).toBe(true)
		expect(state.doc.child(0).child(2).child(0).textContent).toBe('R1C1')

		// Move col 1 right twice -> C1 should end up as col 3.
		expect(invokeCmd(cmds, 'moveCurrentTableColumn', { state, dispatch }, 1)).toBe(true)
		expect(invokeCmd(cmds, 'moveCurrentTableColumn', { state, dispatch }, 1)).toBe(true)
		expect(state.doc.child(0).child(2).child(2).textContent).toBe('R1C1')
	})
})

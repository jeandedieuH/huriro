import { describe, expect, test } from 'bun:test'
import { ydocToMarkdown } from '../markdown'
import { extractDocumentContent, prosemirrorJsonToYDoc } from '../yjs-utils'
import { BUILTIN_DOC_TEMPLATES, getBuiltinDocTemplate } from './index'

describe('built-in doc templates', () => {
	test('contains blank + 24 unique rich structured templates', () => {
		expect(BUILTIN_DOC_TEMPLATES.length).toBe(25)
		const ids = new Set(BUILTIN_DOC_TEMPLATES.map((t) => t.id))
		expect(ids.size).toBe(BUILTIN_DOC_TEMPLATES.length)
		for (const legacyId of [
			'blank',
			'rfc',
			'meeting-notes',
			'incident-postmortem',
			'product-spec',
			'runbook'
		]) {
			expect(getBuiltinDocTemplate(legacyId)).not.toBeNull()
		}
	})

	test('every template builds valid ProseMirror JSON → Y.Doc → Markdown with and without sample content', () => {
		for (const tpl of BUILTIN_DOC_TEMPLATES) {
			for (const includeSampleContent of [true, false]) {
				const docJson = tpl.buildDocument({ includeSampleContent })
				expect(docJson.type).toBe('doc')
				expect(Array.isArray(docJson.content)).toBe(true)
				expect(docJson.content.length).toBeGreaterThan(0)

				const ydoc = prosemirrorJsonToYDoc(docJson as unknown as Record<string, unknown>)
				try {
					const extracted = extractDocumentContent(ydoc)
					if (tpl.id !== 'blank') {
						expect(extracted.plainText.length).toBeGreaterThan(0)
						expect(extracted.headings.length).toBeGreaterThan(0)
					}
					const md = ydocToMarkdown(ydoc)
					expect(typeof md).toBe('string')
				} finally {
					ydoc.destroy()
				}
			}
		}
	})

	test('supports injecting live whiteboard and database embeds for starter kits', () => {
		const prd = getBuiltinDocTemplate('product-spec')!
		const docJson = prd.buildDocument({
			includeSampleContent: true,
			embeds: {
				whiteboardPageId: '00000000-0000-7000-8000-000000000001',
				whiteboardTitle: 'User Journey Map',
				databaseId: '00000000-0000-7000-8000-000000000002',
				databaseViewId: '00000000-0000-7000-8000-000000000003',
				databaseTitle: 'Product Roadmap'
			}
		})
		const ydoc = prosemirrorJsonToYDoc(docJson as unknown as Record<string, unknown>)
		try {
			const extracted = extractDocumentContent(ydoc)
			expect(
				extracted.referencedLinks.some((l) => l.targetRef === '00000000-0000-7000-8000-000000000001')
			).toBe(true)
		} finally {
			ydoc.destroy()
		}
	})
})

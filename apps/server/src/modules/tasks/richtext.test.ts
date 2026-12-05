import { describe, expect, test } from 'bun:test'
import { plainTextToProseMirrorDocument } from '@huriro/editor'
import { resolveIssueDescriptionWrite } from './richtext'

const richDoc = {
	type: 'doc',
	content: [
		{
			type: 'paragraph',
			content: [
				{ type: 'text', text: 'Rich ' },
				{ type: 'text', text: 'description', marks: [{ type: 'bold' }] }
			]
		}
	]
}

describe('resolveIssueDescriptionWrite', () => {
	test('uses the rich document as source of truth and derives plain text', () => {
		const resolved = resolveIssueDescriptionWrite({
			description: richDoc,
			descriptionText: 'stale client text'
		})
		expect(resolved.descriptionText).toBe('Rich description')
		expect(resolved.description).toMatchObject({ type: 'doc' })
	})

	test('rejects malformed rich documents instead of persisting arbitrary JSON', () => {
		expect(() =>
			resolveIssueDescriptionWrite({
				description: { type: 'doc', content: [{ type: 'bogus' }] }
			})
		).toThrow(/valid rich-text document/)
	})

	test('keeps legacy text-only writes text-only when no rich document exists', () => {
		const resolved = resolveIssueDescriptionWrite({ descriptionText: 'plain notes' })
		expect(resolved).toEqual({ description: null, descriptionText: 'plain notes' })
	})

	test('replaces an existing rich document when a text-only client edits it', () => {
		const resolved = resolveIssueDescriptionWrite(
			{ descriptionText: 'edited externally' },
			{ description: richDoc, descriptionText: 'Rich description' }
		)
		expect(resolved.descriptionText).toBe('edited externally')
		expect(resolved.description).toEqual(plainTextToProseMirrorDocument('edited externally'))
	})

	test('rejects oversized rich documents even when no text field is supplied', () => {
		const oversized = {
			type: 'doc',
			content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x'.repeat(50_001) }] }]
		}
		expect(() => resolveIssueDescriptionWrite({ description: oversized })).toThrow(/too large/)
	})

	test('explicit null clears both representations', () => {
		const resolved = resolveIssueDescriptionWrite(
			{ description: null, descriptionText: 'ignored' },
			{ description: richDoc, descriptionText: 'Rich description' }
		)
		expect(resolved).toEqual({ description: null, descriptionText: '' })
	})
})

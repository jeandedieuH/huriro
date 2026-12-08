import { describe, expect, test } from 'bun:test'
import {
	acceptGhostProposal,
	applyBoardOps,
	applyBoardTemplate,
	BOARD_MAX_ELEMENTS,
	BOARD_SIZE_MAX_BYTES,
	boardToMarkdownOutline,
	boardToPdfHtml,
	boardToSvg,
	createEmptyBoardYDoc,
	discardGhostProposal,
	extractBoardText,
	isBoardYDoc,
	isElementEffectivelyLocked,
	listBoardElements,
	listGhostProposals,
	renderBoardThumbnailSvg,
	replaceBoardContent,
	toggleFrameLock,
	writeGhostProposal
} from '@huriro/whiteboard'
import * as Y from 'yjs'
import { HttpError } from '../../api/error'
import { assertWithinBoardLimits, isBoardCommentOrphaned } from './service-whiteboards'

describe('docs whiteboards W1 server guards & persistence helpers', () => {
	test('assertWithinBoardLimits enforces 40 MB max byte size and 50k element limit', () => {
		const small = new Uint8Array(128)
		expect(() => assertWithinBoardLimits(small, 10)).not.toThrow()

		const tooManyEls = () => assertWithinBoardLimits(small, BOARD_MAX_ELEMENTS + 1)
		expect(tooManyEls).toThrow(HttpError)
		try {
			tooManyEls()
		} catch (err) {
			expect(err).toBeInstanceOf(HttpError)
			expect((err as HttpError).code).toBe('board_element_limit')
			expect((err as HttpError).status).toBe(422)
		}

		// Simulate oversized byteLength without allocating 40 MB
		const fakeTooBig = { byteLength: BOARD_SIZE_MAX_BYTES + 1 } as unknown as Uint8Array
		expect(() => assertWithinBoardLimits(fakeTooBig, 1)).toThrow(HttpError)
		try {
			assertWithinBoardLimits(fakeTooBig, 1)
		} catch (err) {
			expect(err).toBeInstanceOf(HttpError)
			expect((err as HttpError).code).toBe('board_too_large')
			expect((err as HttpError).status).toBe(413)
		}
	})

	test('board persistence extracts searchable text, generates SVG thumbnail, and restores snapshots', () => {
		const doc = createEmptyBoardYDoc({ background: 'dots' })
		expect(isBoardYDoc(doc)).toBe(true)

		applyBoardOps(doc, [
			{
				op: 'create',
				element: { id: 'f1', type: 'frame', x: 0, y: 0, w: 600, h: 400, title: 'Roadmap' }
			},
			{
				op: 'create',
				element: { id: 's1', type: 'sticky', x: 30, y: 50, w: 200, h: 200, parentId: 'f1' },
				text: 'Launch W1 Core'
			}
		])

		const extracted = extractBoardText(doc)
		expect(extracted.headings.map((h) => h.text)).toEqual(['Roadmap'])
		expect(extracted.plainText).toContain('Launch W1 Core')

		const previewSvg = renderBoardThumbnailSvg(doc)
		expect(previewSvg.startsWith('<svg')).toBe(true)
		expect(previewSvg).not.toContain('Launch W1 Core')

		const snapshot = Y.encodeStateAsUpdate(doc)
		applyBoardOps(doc, [{ op: 'delete', ids: ['s1'] }])
		expect(extractBoardText(doc).plainText).not.toContain('Launch W1 Core')

		replaceBoardContent(doc, snapshot, 'huriro:restore')
		expect(extractBoardText(doc).plainText).toContain('Launch W1 Core')
		doc.destroy()
	})

	test('W2 built-in templates, board comment orphan sync, frame lock, and SVG export', () => {
		const doc = createEmptyBoardYDoc()
		const created = applyBoardTemplate(doc, 'flowchart')
		expect(created.length).toBeGreaterThan(5)
		expect(extractBoardText(doc).plainText).toContain('Validate Input')

		const elements = listBoardElements(doc)
		const frame = elements.find((el) => el.type === 'frame')!
		const child = elements.find((el) => el.parentId === frame.id)!
		expect(isBoardCommentOrphaned(doc, child.id)).toBe(false)
		expect(isBoardCommentOrphaned(doc, null)).toBe(false)

		toggleFrameLock(doc, frame.id, true)
		const byId = new Map(listBoardElements(doc).map((el) => [el.id, el]))
		expect(isElementEffectivelyLocked(byId.get(child.id)!, byId)).toBe(true)

		applyBoardOps(doc, [{ op: 'delete', ids: [child.id] }])
		expect(isBoardCommentOrphaned(doc, child.id)).toBe(true)

		const svg = boardToSvg(doc, { dark: false })
		expect(svg).toContain('<svg')
		expect(svg).toContain('[Locked]')
		doc.destroy()
	})

	test('W3 SVG card visibility resolver never renders private entity metadata or ids', () => {
		const doc = createEmptyBoardYDoc()
		const secretIssueId = '018f7c9e-0000-7000-8000-000000000099'
		applyBoardOps(doc, [
			{
				op: 'create',
				element: {
					id: 'card1',
					type: 'entity_card',
					entityType: 'issue',
					entityId: secretIssueId,
					x: 0,
					y: 0,
					w: 240,
					h: 120
				}
			}
		])

		const denied = boardToSvg(doc, { cardLabelResolver: () => null })
		expect(denied).toContain('Private item')
		expect(denied).not.toContain(secretIssueId)
		expect(denied).not.toContain('Secret private issue title')

		const visible = boardToSvg(doc, {
			cardLabelResolver: (entityType, entityId) =>
				entityType === 'issue' && entityId === secretIssueId ? 'Visible issue title' : null
		})
		expect(visible).toContain('Visible issue title')
		expect(visible).not.toContain(secretIssueId)
		doc.destroy()
	})

	test('W5 PDF-HTML, ghost accept/discard, and Markdown outline preserve visibility rules', () => {
		const doc = createEmptyBoardYDoc()
		const secretId = '018f7c9e-0000-7000-8000-000000000123'
		applyBoardOps(doc, [
			{ op: 'create', element: { id: 'f1', type: 'frame', x: 0, y: 0, w: 400, h: 300, title: 'Sprint 1' } },
			{
				op: 'create',
				element: {
					id: 'c1',
					type: 'entity_card',
					parentId: 'f1',
					entityType: 'issue',
					entityId: secretId,
					x: 20,
					y: 40,
					w: 200,
					h: 100
				}
			}
		])
		const pdfHtml = boardToPdfHtml(doc, {
			title: 'Board PDF',
			cardLabelResolver: () => null
		})
		expect(pdfHtml).toContain('Sprint 1 (1/1)')
		expect(pdfHtml).toContain('Private item')
		expect(pdfHtml).not.toContain(secretId)

		const outline = boardToMarkdownOutline(doc, { title: 'Board PDF' })
		expect(outline).toContain('## Frame: Sprint 1')
		expect(outline).toContain('[Entity card (issue)]')

		writeGhostProposal(doc, {
			id: 'p1',
			kind: 'propose',
			summary: 'Add note',
			ops: [{ op: 'create', element: { id: 's1', type: 'sticky', x: 10, y: 10 }, text: 'Follow-up' }],
			createdBy: 'agent',
			createdAt: 1
		})
		expect(listGhostProposals(doc).length).toBe(1)
		expect(acceptGhostProposal(doc, 'p1').accepted).toBe(true)
		expect(listBoardElements(doc).some((e) => e.id === 's1')).toBe(true)
		writeGhostProposal(doc, {
			id: 'p2',
			kind: 'propose',
			summary: 'Discard note',
			ops: [{ op: 'create', element: { id: 's2', type: 'sticky', x: 20, y: 20 }, text: 'Nope' }],
			createdBy: 'agent',
			createdAt: 2
		})
		expect(discardGhostProposal(doc, 'p2')).toBe(true)
		expect(listBoardElements(doc).some((e) => e.id === 's2')).toBe(false)
		doc.destroy()
	})
})

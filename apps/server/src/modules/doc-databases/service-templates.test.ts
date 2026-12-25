import { describe, expect, test } from 'bun:test'
import { BUILTIN_STARTER_KITS, getBuiltinDatabaseTemplate } from '@huriro/domain'
import { getBuiltinDocTemplate } from '@huriro/editor'
import { getBuiltinBoardTemplate } from '@huriro/whiteboard'

describe('starter kits cross-surface integrity', () => {
	test('every starter kit resolves to valid Doc, Whiteboard, and Database templates', () => {
		expect(BUILTIN_STARTER_KITS.length).toBe(16)
		for (const kit of BUILTIN_STARTER_KITS) {
			const docTpl = getBuiltinDocTemplate(kit.docTemplateId)
			const boardTpl = getBuiltinBoardTemplate(kit.boardTemplateId)
			const dbTpl = getBuiltinDatabaseTemplate(kit.databaseTemplateId)
			expect(docTpl).not.toBeNull()
			expect(boardTpl).not.toBeNull()
			expect(dbTpl).not.toBeNull()
		}
	})
})

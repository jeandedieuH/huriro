import { describe, expect, it } from 'bun:test'
import { join } from 'node:path'
import { resolveUniqueDownloadPath, sanitizeDownloadFilename } from './downloads-policy'

describe('sanitizeDownloadFilename', () => {
	it('strips directory paths, control chars, reserved chars, and leading dots', () => {
		expect(sanitizeDownloadFilename('../../etc/passwd')).toBe('passwd')
		expect(sanitizeDownloadFilename('C:\\temp\\report:final?.pdf')).toBe('report_final_.pdf')
		expect(sanitizeDownloadFilename('..hidden\u0000.txt')).toBe('hidden.txt')
		expect(sanitizeDownloadFilename('   ')).toBe('download')
	})

	it('caps long names while preserving extension', () => {
		const longName = `${'a'.repeat(240)}.pdf`
		const safe = sanitizeDownloadFilename(longName)
		expect(safe.length).toBeLessThanOrEqual(180)
		expect(safe.endsWith('.pdf')).toBe(true)
	})
})

describe('resolveUniqueDownloadPath', () => {
	it('appends numeric suffixes until free', () => {
		const taken = new Set([join('/downloads', 'report.pdf'), join('/downloads', 'report (1).pdf')])
		expect(resolveUniqueDownloadPath('/downloads', 'report.pdf', (p) => taken.has(p))).toBe(
			join('/downloads', 'report (2).pdf')
		)
	})
})

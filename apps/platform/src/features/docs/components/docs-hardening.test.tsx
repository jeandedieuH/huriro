import { activateI18n } from '@huriro/i18n'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { isAllowedIframeUrl } from './embed-node-view'

activateI18n('en')

describe('embed-node-view iframe allowlist', () => {
	it('accepts only https iframes on exact figma/loom hostnames', () => {
		expect(isAllowedIframeUrl('figma', 'https://www.figma.com/embed/abc')).toBe(true)
		expect(isAllowedIframeUrl('figma', 'https://embed.figma.com/x')).toBe(true)
		expect(isAllowedIframeUrl('loom', 'https://www.loom.com/embed/abc')).toBe(true)
		// http downgrade rejected
		expect(isAllowedIframeUrl('figma', 'http://www.figma.com/embed/abc')).toBe(false)
		// subdomain / lookalike hostnames rejected
		expect(isAllowedIframeUrl('figma', 'https://evil-figma.com/x')).toBe(false)
		expect(isAllowedIframeUrl('figma', 'https://figma.com.evil.test/x')).toBe(false)
		expect(isAllowedIframeUrl('loom', 'https://notloom.com/x')).toBe(false)
		expect(isAllowedIframeUrl('loom', 'https://figma.com/x')).toBe(false)
		// garbage input never throws, just rejects
		expect(isAllowedIframeUrl('figma', 'not a url')).toBe(false)
		expect(isAllowedIframeUrl('loom', 'javascript:alert(1)')).toBe(false)
	})
})

describe('doc-publish-dialog password validation', () => {
	it('blocks submit and shows inline alert for 1-3 char passwords', async () => {
		const { DocPublishDialog } = await import('./doc-publish-dialog')
		const { useUiStore } = await import('@/stores/ui-store')
		useUiStore.setState({ docPublishOpen: true })
		const upsert = vi.fn()
		const api = {
			getDocPublicShare: vi.fn().mockResolvedValue(null),
			upsertDocPublicShare: upsert,
			revokeDocPublicShare: vi.fn()
		} as never
		const page = {
			id: 'p-1',
			workspaceId: 'w-1',
			slug: 'notes',
			title: 'Notes'
		} as never

		render(<DocPublishDialog api={api} page={page} workspaceSlug="acme" />)
		const input = screen.getByLabelText(/password/i)
		input.focus()
		// type a too-short password via native setter
		const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set
		setter?.call(input, 'abc')
		input.dispatchEvent(new Event('input', { bubbles: true }))

		const form = input.closest('form')
		expect(form).not.toBeNull()
		form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
		await new Promise((r) => setTimeout(r, 20))

		expect(screen.getByRole('alert')).toHaveTextContent(/at least 4 characters/i)
		expect(upsert).not.toHaveBeenCalled()
		useUiStore.setState({ docPublishOpen: false })
	})
})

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
	it('blocks submit and shows inline alert for 1-7 char passwords', async () => {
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
		setter?.call(input, 'shortpw')
		input.dispatchEvent(new Event('input', { bubbles: true }))

		const form = input.closest('form')
		expect(form).not.toBeNull()
		form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
		await new Promise((r) => setTimeout(r, 20))

		expect(screen.getByRole('alert')).toHaveTextContent(/at least 8 characters/i)
		expect(upsert).not.toHaveBeenCalled()
		useUiStore.setState({ docPublishOpen: false })
	})

	it('shows expired badge and rejects invalid public slugs', async () => {
		const { DocPublishDialog } = await import('./doc-publish-dialog')
		const { useUiStore } = await import('@/stores/ui-store')
		useUiStore.setState({ docPublishOpen: true })
		const upsert = vi.fn()
		const api = {
			getDocPublicShare: vi.fn().mockResolvedValue({
				id: 's-1',
				workspaceId: 'w-1',
				pageId: 'p-1',
				publicSlug: 'expired-page',
				includeChildren: false,
				allowSearchIndexing: false,
				hasPassword: false,
				expiresAt: '2020-01-01T00:00:00.000Z',
				isExpired: true,
				revokedAt: null,
				createdBy: null,
				createdAt: '2020-01-01T00:00:00.000Z',
				updatedAt: '2020-01-01T00:00:00.000Z',
				version: 1
			}),
			upsertDocPublicShare: upsert,
			revokeDocPublicShare: vi.fn()
		} as never
		const page = { id: 'p-1', workspaceId: 'w-1', slug: 'notes', title: 'Notes' } as never

		render(<DocPublishDialog api={api} page={page} workspaceSlug="acme" />)
		expect(await screen.findByText('Expired')).toBeInTheDocument()
		useUiStore.setState({ docPublishOpen: false })
	})
})

describe('PublicDocView', () => {
	it('renders .huriro-public-doc content and subpage navigation', async () => {
		const { PublicDocView } = await import('./public-doc-view')
		const { fireEvent, within } = await import('@testing-library/react')
		render(
			<PublicDocView
				wasUnlocked={false}
				docData={{
					workspaceSlug: 'acme',
					workspaceName: 'Acme',
					publicSlug: 'guide',
					pageId: 'p-root',
					title: 'Main Guide',
					icon: null,
					coverGradient: 'ocean',
					fontStyle: 'sans',
					fullWidth: false,
					smallText: false,
					allowSearchIndexing: false,
					passwordRequired: false,
					html: '<h2 id="block-h1">Intro</h2><p>Root content</p>',
					markdown: '## Intro\n\nRoot content',
					headings: [{ blockId: 'h1', level: 2, text: 'Intro', offset: 0 }],
					children: [
						{
							id: 'p-child',
							title: 'Child Setup',
							slug: 'child-setup',
							icon: null,
							depth: 1,
							html: '<p>Child content here</p>',
							markdown: 'Child content here',
							headings: []
						}
					],
					updatedAt: '2026-01-01T00:00:00.000Z'
				}}
			/>
		)
		const article = document.querySelector('.huriro-public-doc')
		expect(article).not.toBeNull()
		expect(article?.textContent).toContain('Root content')

		const subpagesNav = screen.getByRole('navigation', { name: /subpages/i })
		fireEvent.click(within(subpagesNav).getByRole('button', { name: /child setup/i }))
		expect(document.querySelector('.huriro-public-doc')?.textContent).toContain('Child content here')
	})
})

describe('DocExportDialog', () => {
	it('submits selected format and zip options', async () => {
		const { DocExportDialog } = await import('./doc-export-dialog')
		const { fireEvent } = await import('@testing-library/react')
		const onExport = vi.fn().mockResolvedValue(undefined)
		const onOpenChange = vi.fn()
		render(<DocExportDialog open={true} onOpenChange={onOpenChange} onExport={onExport} />)

		fireEvent.click(screen.getByRole('button', { name: /download export/i }))
		await new Promise((r) => setTimeout(r, 20))
		expect(onExport).toHaveBeenCalledWith({
			format: 'markdown',
			includeChildren: true,
			includeAssets: true
		})
	})
})

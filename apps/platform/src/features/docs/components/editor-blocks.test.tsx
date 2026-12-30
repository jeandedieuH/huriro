import { createHuriroExtensions } from '@huriro/editor'
import { activateI18n } from '@huriro/i18n'
import { MemoryReplicaStorage, SyncProvider } from '@huriro/sync-client'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Editor } from '@tiptap/core'
import { EditorContent } from '@tiptap/react'
import { describe, expect, it, vi } from 'vitest'
import { createPreviewWorkspace } from '@/lib/preview-workspace'
import { expectNoViolations } from '@/lib/test-setup'
import { WorkspaceProvider } from '@/lib/workspace'
import { createBookmarkNodeViewExtension, normalizeBookmarkUrl } from './bookmark-node-view'
import { createButtonNodeViewExtension } from './button-node-view'
import { CalloutNodeViewExtension } from './callout-node-view'
import { CodeBlockNodeViewExtension } from './code-block-node-view'
import { createEmbedNodeViewExtension, kindFromUrl, toProviderIframeSrc } from './embed-node-view'
import { createLinkedViewNodeViewExtension } from './linked-view-node-view'
import { MathBlockNodeViewExtension, MathInlineNodeViewExtension } from './math-node-view'
import { MermaidBlockNodeViewExtension } from './mermaid-node-view'
import { getSlashItems } from './slash-items'
import { createSyncedBlockNodeViewExtension } from './synced-block-node-view'
import { TocBlockNodeViewExtension } from './toc-node-view'
import { createWhiteboardEmbedNodeViewExtension } from './whiteboard-embed-node-view'

activateI18n('en')

function renderTestEditor(editable = true) {
	const editor = new Editor({
		editable,
		extensions: createHuriroExtensions({ collaborative: false }),
		content: '<p></p>'
	})
	const rendered = render(<EditorContent editor={editor} />)
	return { editor, ...rendered }
}

function findSlashItem(id: string) {
	const item = getSlashItems().find((entry) => entry.id === id)
	if (!item) throw new Error(`Slash item ${id} not found`)
	return item
}

describe('editor blocks', () => {
	it('inserts every slash menu block across basic, lists, layout & media, and advanced categories', async () => {
		const boot = await createPreviewWorkspace(new MemoryReplicaStorage())
		const page = boot.engine.collections.docPages.toArray[0]
		if (!page) throw new Error('Expected seed page')

		const expectedNodeType: Record<string, string> = {
			h1: 'heading',
			h2: 'heading',
			h3: 'heading',
			quote: 'blockquote',
			callout: 'callout',
			hr: 'horizontalRule',
			bullet: 'bulletList',
			ordered: 'orderedList',
			task: 'taskList',
			toggle: 'toggle',
			'toggle-h1': 'toggleHeading',
			'toggle-h2': 'toggleHeading',
			'toggle-h3': 'toggleHeading',
			col2: 'columns',
			col3: 'columns',
			col4: 'columns',
			table: 'table',
			'media-embed': 'embed',
			whiteboard: 'whiteboardEmbed',
			bookmark: 'bookmarkCard',
			code: 'codeBlock',
			mermaid: 'mermaidBlock',
			math: 'mathBlock',
			toc: 'tocBlock',
			button: 'buttonBlock',
			'linked-database-view': 'linkedViewBlock',
			'synced-block': 'syncedBlock'
		}

		const editor = new Editor({
			extensions: createHuriroExtensions({
				collaborative: false,
				nodeViewOverrides: [
					CalloutNodeViewExtension,
					CodeBlockNodeViewExtension,
					MermaidBlockNodeViewExtension,
					MathBlockNodeViewExtension,
					MathInlineNodeViewExtension,
					TocBlockNodeViewExtension,
					createBookmarkNodeViewExtension(boot.api),
					createEmbedNodeViewExtension(boot.api),
					createWhiteboardEmbedNodeViewExtension(boot.api, page.id),
					createButtonNodeViewExtension({ api: boot.api, pageId: page.id }),
					createLinkedViewNodeViewExtension({ pageId: page.id }),
					createSyncedBlockNodeViewExtension({
						api: boot.api,
						workspaceId: page.workspaceId,
						pageId: page.id,
						isPreview: true,
						userDisplayName: boot.userDisplayName
					})
				]
			}),
			content: '<p></p>'
		})

		const { unmount } = render(
			<SyncProvider engine={boot.engine}>
				<WorkspaceProvider boot={boot}>
					<EditorContent editor={editor} />
				</WorkspaceProvider>
			</SyncProvider>
		)

		try {
			for (const item of getSlashItems()) {
				const expected = expectedNodeType[item.id]
				expect(expected, `Unmapped slash item ${item.id}`).toBeDefined()
				await act(async () => {
					editor.commands.setContent('<p></p>')
					editor.commands.setTextSelection(1)
					item.apply(editor)
				})
				const types = (editor.getJSON().content ?? []).map((n) => n.type)
				expect(types, `Slash item "${item.id}" failed to insert "${expected}"`).toContain(expected)
			}
		} finally {
			unmount()
			editor.destroy()
			boot.engine.dispose()
		}
	})

	it('inserts bullet and numbered lists that render real list markers', async () => {
		const { editor, unmount } = renderTestEditor()
		try {
			await act(async () => {
				findSlashItem('bullet').apply(editor)
			})
			expect(editor.getJSON().content?.[0]?.type).toBe('bulletList')
			expect(document.querySelector('.ProseMirror ul li')).not.toBeNull()

			await act(async () => {
				editor.commands.setContent('<p></p>')
			})
			await act(async () => {
				findSlashItem('ordered').apply(editor)
			})
			expect(editor.getJSON().content?.[0]?.type).toBe('orderedList')
			expect(document.querySelector('.ProseMirror ol li')).not.toBeNull()
		} finally {
			unmount()
			editor.destroy()
		}
	})

	it('renders 2 columns with minmax fr grid, accurate non-runaway resize drag, keyboard resize, and toolbar actions', async () => {
		const { editor, container, unmount } = renderTestEditor()
		try {
			await act(async () => {
				findSlashItem('col2').apply(editor)
			})

			const columnsEl = container.querySelector('[data-columns="true"]') as HTMLElement | null
			const gridEl = container.querySelector('[data-columns-grid="true"]') as HTMLElement | null
			expect(columnsEl).not.toBeNull()
			expect(gridEl).not.toBeNull()
			expect(columnsEl?.getAttribute('data-block-id')).toBeTruthy()
			expect(gridEl?.style.gridTemplateColumns).toMatch(/^minmax\(0(?:px)?, 50fr\) minmax\(0(?:px)?, 50fr\)$/)
			expect(container.querySelectorAll('[data-column="true"]').length).toBe(2)

			// Mock grid width to 600px and drag the resize handle +60px (+10%) across multiple
			// mousemove frames — widths must settle at [60, 40], NOT compound to [85, 15].
			if (gridEl) {
				vi.spyOn(gridEl, 'getBoundingClientRect').mockReturnValue({
					width: 600,
					height: 100,
					top: 0,
					left: 0,
					right: 600,
					bottom: 100,
					x: 0,
					y: 0,
					toJSON: () => ({})
				})
			}
			const handle = screen.getByRole('separator', { name: 'Resize column 1 and 2' })
			await act(async () => {
				fireEvent.mouseDown(handle, { clientX: 300 })
				fireEvent.mouseMove(window, { clientX: 320 })
				fireEvent.mouseMove(window, { clientX: 340 })
				fireEvent.mouseMove(window, { clientX: 360 })
				fireEvent.mouseUp(window)
			})
			expect(editor.getJSON().content?.[0]?.attrs?.['widths']).toEqual([60, 40])
			expect(gridEl?.style.gridTemplateColumns).toMatch(/^minmax\(0(?:px)?, 60fr\) minmax\(0(?:px)?, 40fr\)$/)

			// Keyboard ArrowLeft adjusts by -5% without destroying the focused separator node.
			handle.focus()
			await act(async () => {
				fireEvent.keyDown(handle, { key: 'ArrowLeft' })
			})
			expect(editor.getJSON().content?.[0]?.attrs?.['widths']).toEqual([55, 45])
			expect(document.activeElement).toBe(handle)

			// Toolbar: equalize, add column (2 -> 3), remove column (3 -> 2), unwrap.
			await act(async () => {
				fireEvent.click(screen.getByRole('button', { name: 'Equalize columns' }))
			})
			expect(editor.getJSON().content?.[0]?.attrs?.['widths']).toEqual([50, 50])

			await act(async () => {
				fireEvent.click(screen.getByRole('button', { name: 'Add column' }))
			})
			expect(container.querySelectorAll('[data-column="true"]').length).toBe(3)
			expect(container.querySelectorAll('[data-column-resize-handle]').length).toBe(2)

			await act(async () => {
				fireEvent.click(screen.getByRole('button', { name: 'Remove column' }))
			})
			expect(container.querySelectorAll('[data-column="true"]').length).toBe(2)

			await expectNoViolations(columnsEl as Element)

			await act(async () => {
				fireEvent.click(screen.getByRole('button', { name: 'Unwrap columns' }))
			})
			expect(editor.getJSON().content?.[0]?.type).toBe('paragraph')
		} finally {
			unmount()
			editor.destroy()
		}
	})

	it('inserts bookmark from slash menu, normalizes bare hostnames, and falls back when unfurl fails', async () => {
		expect(normalizeBookmarkUrl('example.com')).toBe('https://example.com/')
		expect(normalizeBookmarkUrl('javascript:alert(1)')).toBeNull()

		const failingApi = {
			unfurlBookmark: vi.fn().mockRejectedValue(new Error('Network offline'))
		} as never
		const editor = new Editor({
			extensions: createHuriroExtensions({
				collaborative: false,
				nodeViewOverrides: [createBookmarkNodeViewExtension(failingApi)]
			}),
			content: '<p></p>'
		})
		const { container, unmount } = render(<EditorContent editor={editor} />)
		try {
			await act(async () => {
				findSlashItem('bookmark').apply(editor)
			})
			expect(editor.getJSON().content?.some((n) => n.type === 'bookmarkCard')).toBe(true)

			const input = await screen.findByLabelText('Paste URL (https://…)')
			await act(async () => {
				fireEvent.change(input, { target: { value: 'huriro.xyz' } })
			})
			await act(async () => {
				fireEvent.click(screen.getByRole('button', { name: 'Embed card' }))
			})

			await waitFor(() => {
				const link = container.querySelector('[data-bookmark="true"] a') as HTMLAnchorElement | null
				expect(link).not.toBeNull()
				expect(link?.getAttribute('href')).toBe('https://huriro.xyz/')
			})
		} finally {
			unmount()
			editor.destroy()
		}
	})

	it('auto-detects image and Loom/Figma URLs in media embed inserted via slash menu', async () => {
		expect(kindFromUrl('https://cdn.example.com/hero.png')).toBe('image')
		expect(kindFromUrl('https://www.loom.com/share/abc123')).toBe('loom')
		expect(toProviderIframeSrc('loom', 'https://www.loom.com/share/abc123')).toBe(
			'https://www.loom.com/embed/abc123'
		)
		expect(toProviderIframeSrc('figma', 'https://www.figma.com/design/abc/Spec')).toBe(
			'https://www.figma.com/embed?embed_host=share&url=https%3A%2F%2Fwww.figma.com%2Fdesign%2Fabc%2FSpec'
		)

		const api = {} as never
		const editor = new Editor({
			extensions: createHuriroExtensions({
				collaborative: false,
				nodeViewOverrides: [createEmbedNodeViewExtension(api)]
			}),
			content: '<p></p>'
		})
		const { container, unmount } = render(<EditorContent editor={editor} />)
		try {
			await act(async () => {
				findSlashItem('media-embed').apply(editor)
			})
			const urlInput = await screen.findByLabelText('Embed URL')
			await act(async () => {
				fireEvent.change(urlInput, { target: { value: 'https://cdn.example.com/photo.webp' } })
			})
			await act(async () => {
				fireEvent.click(screen.getByRole('button', { name: 'Insert embed' }))
			})
			await waitFor(() => {
				const img = container.querySelector('[data-embed="true"] img')
				expect(img).not.toBeNull()
				expect(img?.getAttribute('src')).toBe('https://cdn.example.com/photo.webp')
			})
		} finally {
			unmount()
			editor.destroy()
		}
	})

	it('renders a collapsible toggle whose arrow flips open state, syncs blockId, and hides content', async () => {
		const { editor, unmount } = renderTestEditor()
		try {
			await act(async () => {
				findSlashItem('toggle').apply(editor)
			})

			const toggleNode = editor.getJSON().content?.[0]
			expect(toggleNode?.type).toBe('toggle')
			expect(toggleNode?.attrs?.['open']).toBe(true)

			const toggleDom = document.querySelector('[data-toggle]')
			const arrow = screen.getByRole('button', { name: 'Toggle collapsible section' })
			const content = toggleDom?.querySelector('[data-toggle-content]')
			expect(toggleDom).not.toBeNull()
			expect(toggleDom?.getAttribute('data-block-id')).toBeTruthy()
			expect(content).not.toBeNull()

			// Arrow click collapses the block — data-open flips and content hides.
			await act(async () => {
				fireEvent.click(arrow)
			})
			expect(editor.getJSON().content?.[0]?.attrs?.['open']).toBe(false)
			expect(toggleDom?.getAttribute('data-open')).toBe('false')
			expect(arrow.getAttribute('aria-expanded')).toBe('false')
			expect((content as HTMLElement).hidden).toBe(true)

			// Click again reopens it.
			await act(async () => {
				fireEvent.click(arrow)
			})
			expect(editor.getJSON().content?.[0]?.attrs?.['open']).toBe(true)
			expect((content as HTMLElement).hidden).toBe(false)

			await expectNoViolations(toggleDom as Element)
		} finally {
			unmount()
			editor.destroy()
		}
	})

	it('updates the toggle summary via its header input', async () => {
		const { editor, unmount } = renderTestEditor()
		try {
			await act(async () => {
				findSlashItem('toggle').apply(editor)
			})

			const summaryInput = screen.getByLabelText('Collapsible section title')
			await act(async () => {
				fireEvent.change(summaryInput, { target: { value: 'Release notes' } })
			})
			expect(editor.getJSON().content?.[0]?.attrs?.['summary']).toBe('Release notes')
		} finally {
			unmount()
			editor.destroy()
		}
	})

	it('does not collapse a toggle in a read-only editor', async () => {
		const { editor, unmount } = renderTestEditor(false)
		try {
			await act(async () => {
				editor.commands.setContent({
					type: 'doc',
					content: [
						{ type: 'toggle', attrs: { summary: 'Details', open: true }, content: [{ type: 'paragraph' }] }
					]
				})
			})

			const arrow = screen.getByRole('button', { name: 'Toggle collapsible section' })
			await act(async () => {
				fireEvent.click(arrow)
			})
			expect(editor.getJSON().content?.[0]?.attrs?.['open']).toBe(true)
		} finally {
			unmount()
			editor.destroy()
		}
	})

	it('renders embedded whiteboard with sticky note, frame, and banner text uncropped', async () => {
		const boot = await createPreviewWorkspace(new MemoryReplicaStorage())
		const board = await boot.api.createWhiteboard({
			title: 'Campaign Brainstorm',
			templateId: 'affinity-map',
			includeSampleContent: true
		})

		const exportSpy = vi.spyOn(boot.api, 'exportBoardSvg')
		const editor = new Editor({
			extensions: createHuriroExtensions({
				collaborative: false,
				nodeViewOverrides: [createWhiteboardEmbedNodeViewExtension(boot.api)]
			}),
			content: {
				type: 'doc',
				content: [{ type: 'whiteboardEmbed', attrs: { pageId: board.id, frameId: '' } }]
			}
		})

		const { container, unmount } = render(
			<SyncProvider engine={boot.engine}>
				<WorkspaceProvider boot={boot}>
					<EditorContent editor={editor} />
				</WorkspaceProvider>
			</SyncProvider>
		)

		try {
			await waitFor(() => {
				const img = container.querySelector('[data-whiteboard-embed="true"] img')
				expect(img).not.toBeNull()
			})

			expect(exportSpy).toHaveBeenCalledWith(board.id, { dark: false })
			const img = container.querySelector('[data-whiteboard-embed="true"] img') as HTMLImageElement
			expect(img.className).toContain('object-contain')
			expect(img.className).not.toContain('object-cover')

			const decodedSvg = decodeURIComponent(img.src.replace('data:image/svg+xml;charset=utf-8,', ''))
			expect(decodedSvg).toContain('Brainstorm &amp; Affinity Map')
			expect(decodedSvg).toContain('Inbox (Unsorted)')
			expect(decodedSvg).toContain('Add sample dates to DBs')
			expect(decodedSvg).toContain('Show formula tooltips')
			expect(decodedSvg).toContain('Interactive empty states')
			expect(decodedSvg).toContain('Lazy-load gallery chunk')
		} finally {
			unmount()
			editor.destroy()
		}
	})
})

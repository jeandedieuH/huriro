import { activateI18n } from '@huriro/i18n'
import { MemoryReplicaStorage, SyncProvider } from '@huriro/sync-client'
import { act, render, screen } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as Y from 'yjs'
import { createPreviewWorkspace } from '@/lib/preview-workspace'
import { WorkspaceProvider } from '@/lib/workspace'
import { EditorShell } from './editor-shell'

activateI18n('en')

const providerMock = vi.hoisted(() => ({
	providerInstances: [] as { destroy: ReturnType<typeof vi.fn> }[],
	websocketInstances: [] as {
		connect: ReturnType<typeof vi.fn>
		destroy: ReturnType<typeof vi.fn>
	}[]
}))

vi.mock('@hocuspocus/provider', () => {
	class FakeAwareness {
		private readonly listeners = new Map<string, Set<() => void>>()
		private localState: Record<string, unknown> | null = {}
		private readonly states = new Map<number, Record<string, unknown> | null>()

		on(event: string, listener: () => void) {
			let listeners = this.listeners.get(event)
			if (!listeners) {
				listeners = new Set()
				this.listeners.set(event, listeners)
			}
			listeners.add(listener)
		}

		off(event: string, listener: () => void) {
			this.listeners.get(event)?.delete(listener)
		}

		getStates() {
			return this.states
		}

		getLocalState() {
			return this.localState
		}

		setLocalState(state: Record<string, unknown> | null) {
			this.localState = state
		}

		setLocalStateField(field: string, value: unknown) {
			this.localState = { ...(this.localState ?? {}), [field]: value }
		}

		destroy() {
			this.listeners.clear()
		}
	}

	class FakeHocuspocusProviderWebsocket {
		connect = vi.fn()
		destroy = vi.fn()

		constructor() {
			providerMock.websocketInstances.push(this as never)
		}
	}

	class FakeHocuspocusProvider {
		configuration: { document: Y.Doc }
		awareness: FakeAwareness
		attach = vi.fn()
		destroy = vi.fn()

		constructor(configuration: { document: Y.Doc }) {
			this.configuration = configuration
			this.awareness = new FakeAwareness()
			providerMock.providerInstances.push(this as never)
		}
	}

	return {
		HocuspocusProvider: FakeHocuspocusProvider,
		HocuspocusProviderWebsocket: FakeHocuspocusProviderWebsocket
	}
})

async function flushProviderAndEditorEffects() {
	await act(async () => {
		await new Promise((resolve) => setTimeout(resolve, 10))
	})
}

describe('EditorShell collaboration lifecycle', () => {
	beforeEach(() => {
		providerMock.providerInstances.length = 0
		providerMock.websocketInstances.length = 0
	})

	// Deferred ydoc.destroy() timers scheduled by a previous test's unmount
	// must fire before the next test starts, or they pollute destroy spies.
	afterEach(async () => {
		await act(async () => {
			await new Promise((resolve) => setTimeout(resolve, 10))
		})
	})

	it('survives the provider-triggered editor recreation without using a destroyed editor', async () => {
		const boot = await createPreviewWorkspace(new MemoryReplicaStorage())
		try {
			const page = boot.engine.collections.docPages.toArray[0]
			expect(page).toBeDefined()
			if (!page) return
			const detail = await boot.api.getDocBySlug(page.slug)

			const view = render(
				<SyncProvider engine={boot.engine}>
					<WorkspaceProvider boot={boot}>
						<EditorShell
							detail={detail}
							api={boot.api}
							isPreview={false}
							userDisplayName={boot.userDisplayName}
							currentUserId={boot.currentUserId}
							pages={[page]}
							onUpdateTitle={async () => {}}
							onToggleFavorite={async () => {}}
							onExportMarkdown={async () => {}}
							onSplitPage={async () => {}}
							onStartAnchoredComment={() => {}}
							onHeadingsChange={() => {}}
						/>
					</WorkspaceProvider>
				</SyncProvider>
			)

			try {
				await flushProviderAndEditorEffects()
				await flushProviderAndEditorEffects()

				expect(providerMock.providerInstances).toHaveLength(1)
				expect(providerMock.websocketInstances[0]?.connect).toHaveBeenCalled()
				expect(screen.getByLabelText(detail.page.title)).toBeInTheDocument()
				expect(view.container.querySelector('.ProseMirror')).toBeInTheDocument()
			} finally {
				view.unmount()
			}
		} finally {
			boot.engine.dispose()
		}
	})

	it('syncs editable + aria-label through effects without recreating the editor', async () => {
		const boot = await createPreviewWorkspace(new MemoryReplicaStorage())
		try {
			const page = boot.engine.collections.docPages.toArray[0]
			expect(page).toBeDefined()
			if (!page) return
			const detail = await boot.api.getDocBySlug(page.slug)

			const renderShell = (nextDetail: typeof detail) => (
				<SyncProvider engine={boot.engine}>
					<WorkspaceProvider boot={boot}>
						<EditorShell
							detail={nextDetail}
							api={boot.api}
							isPreview={false}
							userDisplayName={boot.userDisplayName}
							currentUserId={boot.currentUserId}
							pages={[page]}
							onUpdateTitle={async () => {}}
							onToggleFavorite={async () => {}}
							onExportMarkdown={async () => {}}
							onSplitPage={async () => {}}
							onStartAnchoredComment={() => {}}
							onHeadingsChange={() => {}}
						/>
					</WorkspaceProvider>
				</SyncProvider>
			)

			const view = render(renderShell(detail))
			try {
				await flushProviderAndEditorEffects()
				await flushProviderAndEditorEffects()

				const initialDom = view.container.querySelector('.ProseMirror')
				expect(initialDom).toBeInTheDocument()

				// Lock the page + rename: the editor instance must survive and only
				// editable/aria-label sync through passive effects.
				const lockedDetail = {
					...detail,
					page: { ...detail.page, isLocked: true, title: 'Renamed Title' }
				}
				view.rerender(renderShell(lockedDetail))
				await flushProviderAndEditorEffects()

				const afterDom = view.container.querySelector('.ProseMirror')
				expect(afterDom).toBe(initialDom)
				expect(afterDom?.getAttribute('contenteditable')).toBe('false')
				expect(afterDom?.getAttribute('aria-label')).toBe('Renamed Title')
			} finally {
				view.unmount()
			}
		} finally {
			boot.engine.dispose()
		}
	})

	it('survives React StrictMode mount-cleanup-remount without losing the Y.Doc', async () => {
		const boot = await createPreviewWorkspace(new MemoryReplicaStorage())
		try {
			const page = boot.engine.collections.docPages.toArray[0]
			expect(page).toBeDefined()
			if (!page) return
			const detail = await boot.api.getDocBySlug(page.slug)

			const view = render(
				<StrictMode>
					<SyncProvider engine={boot.engine}>
						<WorkspaceProvider boot={boot}>
							<EditorShell
								detail={detail}
								api={boot.api}
								isPreview={false}
								userDisplayName={boot.userDisplayName}
								currentUserId={boot.currentUserId}
								pages={[page]}
								onUpdateTitle={async () => {}}
								onToggleFavorite={async () => {}}
								onExportMarkdown={async () => {}}
								onSplitPage={async () => {}}
								onStartAnchoredComment={() => {}}
								onHeadingsChange={() => {}}
							/>
						</WorkspaceProvider>
					</SyncProvider>
				</StrictMode>
			)

			// Y.Doc exposes no public `destroyed` flag, so spy on the prototype:
			// with the deferred teardown, StrictMode's cleanup→remount cycle must
			// cancel every scheduled destroy before it fires.
			const destroySpy = vi.spyOn(Y.Doc.prototype, 'destroy')
			try {
				await flushProviderAndEditorEffects()
				// Let any mis-scheduled destroy timers fire: with the deferred
				// teardown the StrictMode remount must have cancelled them.
				await act(async () => {
					await new Promise((resolve) => setTimeout(resolve, 50))
				})

				expect(providerMock.providerInstances.length).toBeGreaterThanOrEqual(1)
				expect(destroySpy).not.toHaveBeenCalled()
				expect(view.container.querySelector('.ProseMirror')).toBeInTheDocument()
			} finally {
				view.unmount()
				destroySpy.mockRestore()
			}
		} finally {
			boot.engine.dispose()
		}
	})
})

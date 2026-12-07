import type { Rect, StrokePoint } from '@huriro/whiteboard'
import type * as Y from 'yjs'
import type { BoardPeer } from '../collab/use-board-provider'
import type { BoardCamera } from '../stores/use-board-store'

export interface BoardThemeColors {
	readonly dark: boolean
	readonly canvasBg: string
	readonly dotColor: string
	readonly surfaceFill: string
	readonly borderStroke: string
	readonly textPrimary: string
	readonly accent: string
}

export interface InteractionOverlayState {
	readonly selectedIds: readonly string[]
	readonly marquee: Rect | null
	readonly liveStroke: {
		readonly tool: 'pen' | 'highlighter'
		readonly color: string
		readonly width: number
		readonly points: readonly StrokePoint[]
	} | null
	readonly editingElementId: string | null
}

export interface BoardRenderer {
	mount(container: HTMLElement, ydoc: Y.Doc): Promise<void>
	setCamera(camera: BoardCamera): void
	setTheme(theme: BoardThemeColors): void
	setInteraction(state: InteractionOverlayState): void
	setPeers(peers: readonly BoardPeer[]): void
	invalidateAll(): void
	destroy(): void
}

/** Resolve board palette values from the active document CSS design tokens. */
export function resolveBoardThemeColors(): BoardThemeColors {
	if (typeof document === 'undefined') {
		return {
			dark: false,
			canvasBg: '#f8fafc',
			dotColor: '#cbd5e1',
			surfaceFill: '#ffffff',
			borderStroke: '#334155',
			textPrimary: '#0f172a',
			accent: '#2563eb'
		}
	}
	const root = document.documentElement
	const dark = root.classList.contains('dark')
	const styles = getComputedStyle(root)
	const readToken = (name: string, fallback: string) => styles.getPropertyValue(name).trim() || fallback
	return {
		dark,
		canvasBg: readToken('--background', dark ? '#0b0f17' : '#f8fafc'),
		dotColor: readToken('--border', dark ? '#334155' : '#cbd5e1'),
		surfaceFill: readToken('--card', dark ? '#111827' : '#ffffff'),
		borderStroke: readToken('--foreground', dark ? '#e2e8f0' : '#1e293b'),
		textPrimary: readToken('--foreground', dark ? '#f8fafc' : '#0f172a'),
		accent: readToken('--primary', '#2563eb')
	}
}

export function hasWebGL2Support(): boolean {
	if (typeof document === 'undefined') return false
	try {
		const canvas = document.createElement('canvas')
		return Boolean(canvas.getContext('webgl2'))
	} catch {
		return false
	}
}

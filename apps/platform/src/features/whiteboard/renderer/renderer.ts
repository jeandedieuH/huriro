import type { BoardConnectorRoute, BoardElementStyle, BoardShapeKind } from '@huriro/contracts'
import type { BoardOpsPreviewState, Point, Rect, SnapGuide, StrokePoint } from '@huriro/whiteboard'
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

export interface LocalBoardReaction {
	readonly id: string
	readonly emoji: string
	readonly x: number
	readonly y: number
	readonly at: number
}

export interface TransientTransform {
	readonly x: number
	readonly y: number
	readonly w?: number | undefined
	readonly h?: number | undefined
	readonly rotation?: number | undefined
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
	readonly snapGuides: readonly SnapGuide[]
	readonly hoveredAnchor: { readonly elementId: string; readonly point: Point } | null
	readonly draftConnector: {
		readonly start: Point
		readonly end: Point
		readonly route: BoardConnectorRoute
		readonly startEnd?:
			| { readonly elementId?: string | undefined; readonly anchor?: Point | undefined }
			| undefined
		readonly endEnd?:
			| { readonly elementId?: string | undefined; readonly anchor?: Point | undefined }
			| undefined
	} | null
	readonly localLaser: readonly (readonly [number, number])[] | null
	readonly localReactions: readonly LocalBoardReaction[]
	readonly hoveredElementId?: string | null | undefined
	readonly dropTargetFrameId?: string | null | undefined
	readonly erasingIds?: readonly string[] | undefined
	readonly eraserTrail?: readonly (readonly [number, number])[] | null | undefined
	readonly draftShape?: {
		readonly kind: 'shape' | 'frame'
		readonly shape?: BoardShapeKind | undefined
		readonly rect: Rect
		readonly style?: BoardElementStyle | undefined
	} | null
	readonly activeRotation?: {
		readonly elementId: string
		readonly angle: number
		readonly center: Point
	} | null
	readonly quickConnectElementId?: string | null | undefined
}

export interface PngExportOptions {
	readonly scope: 'all' | 'selection' | 'frame'
	readonly selectedIds?: readonly string[] | undefined
	readonly frameId?: string | undefined
	readonly scale: 1 | 2 | 4
	readonly transparent: boolean
}

export interface BoardRenderer {
	mount(container: HTMLElement, ydoc: Y.Doc): Promise<void>
	setCamera(camera: BoardCamera): void
	setTheme(theme: BoardThemeColors): void
	setInteraction(state: InteractionOverlayState): void
	setTransientTransforms(transforms: ReadonlyMap<string, TransientTransform> | null): void
	setPeers(peers: readonly BoardPeer[]): void
	/**
	 * Private scoped-AI preview overlay. The state is computed in local scratch
	 * memory only — it is never written into the shared Yjs ghost layer, so
	 * collaborators never see unapplied previews. Pass null to clear it.
	 */
	setLocalPreview(preview: BoardOpsPreviewState | null): void
	exportPng(opts: PngExportOptions): Promise<Blob | null>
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

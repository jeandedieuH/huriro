import type { BoardArrowhead, BoardConnectorRoute, BoardShapeKind } from '@huriro/contracts'
import { create } from 'zustand'

export type BoardTool =
	| 'select'
	| 'hand'
	| 'shape'
	| 'sticky'
	| 'text'
	| 'connector'
	| 'frame'
	| 'pen'
	| 'highlighter'
	| 'laser'
	| 'eraser'
	| 'comment'

export interface BoardCamera {
	readonly x: number
	readonly y: number
	readonly zoom: number
}

export interface BoardPaletteCallbacks {
	readonly zoomToFit?: (() => void) | undefined
	readonly zoomToSelection?: (() => void) | undefined
	readonly openTemplates?: (() => void) | undefined
	readonly openExport?: (() => void) | undefined
}

interface BoardStoreState {
	readonly isBoardActive: boolean
	readonly tool: BoardTool
	readonly shapeKind: BoardShapeKind
	readonly shapeFill: string
	readonly shapeStroke: string
	readonly shapeStrokeWidth: number
	readonly colorToken: string
	readonly penColor: string
	readonly penWidth: number
	readonly highlighterColor: string
	readonly highlighterWidth: number
	readonly connectorRoute: BoardConnectorRoute
	readonly connectorStartArrow: BoardArrowhead
	readonly connectorEndArrow: BoardArrowhead
	readonly snapEnabled: boolean
	readonly followingClientId: number | null
	readonly showMinimap: boolean
	readonly showOutline: boolean
	readonly showComments: boolean
	readonly showVoting: boolean
	readonly showInspector: boolean
	readonly showAiPanel: boolean
	readonly templatesOpen: boolean
	readonly exportOpen: boolean
	readonly importOpen: boolean
	readonly shortcutsOpen: boolean
	readonly liveAnnouncement: string
	readonly camera: BoardCamera
	readonly selectedIds: readonly string[]
	readonly editingElementId: string | null
	readonly isReadOnly: boolean
	readonly paletteCallbacks: BoardPaletteCallbacks
	setIsBoardActive: (active: boolean) => void
	setTool: (tool: BoardTool) => void
	setShapeKind: (shapeKind: BoardShapeKind) => void
	setShapeFill: (fill: string) => void
	setShapeStroke: (stroke: string) => void
	setShapeStrokeWidth: (width: number) => void
	setColorToken: (colorToken: string) => void
	setPenColor: (penColor: string) => void
	setPenWidth: (penWidth: number) => void
	setHighlighterColor: (color: string) => void
	setHighlighterWidth: (width: number) => void
	setConnectorRoute: (route: BoardConnectorRoute) => void
	setConnectorStartArrow: (arrow: BoardArrowhead) => void
	setConnectorEndArrow: (arrow: BoardArrowhead) => void
	setSnapEnabled: (enabled: boolean) => void
	setFollowingClientId: (clientId: number | null) => void
	setShowMinimap: (show: boolean) => void
	setShowOutline: (show: boolean) => void
	setShowComments: (show: boolean) => void
	setShowVoting: (show: boolean) => void
	setShowInspector: (show: boolean) => void
	setShowAiPanel: (show: boolean) => void
	setTemplatesOpen: (open: boolean) => void
	setExportOpen: (open: boolean) => void
	setImportOpen: (open: boolean) => void
	setShortcutsOpen: (open: boolean) => void
	announce: (msg: string) => void
	setCamera: (camera: BoardCamera | ((prev: BoardCamera) => BoardCamera)) => void
	zoomBy: (factor: number, anchorScreen?: { readonly x: number; readonly y: number }) => void
	zoomTo: (zoom: number, anchorScreen?: { readonly x: number; readonly y: number }) => void
	resetCamera: () => void
	setSelectedIds: (ids: readonly string[]) => void
	setEditingElementId: (id: string | null) => void
	setIsReadOnly: (readOnly: boolean) => void
	setPaletteCallbacks: (cbs: BoardPaletteCallbacks) => void
	resetForPage: (readOnly: boolean) => void
}

const MIN_ZOOM = 0.1
const MAX_ZOOM = 4

export function clampZoom(zoom: number): number {
	return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom))
}

export const useBoardStore = create<BoardStoreState>((set) => ({
	isBoardActive: false,
	tool: 'select',
	shapeKind: 'rectangle',
	shapeFill: '',
	shapeStroke: '',
	shapeStrokeWidth: 2,
	colorToken: 'sticky-yellow',
	penColor: '#111827',
	penWidth: 4,
	highlighterColor: '#fde047',
	highlighterWidth: 18,
	connectorRoute: 'elbow',
	connectorStartArrow: 'none',
	connectorEndArrow: 'arrow',
	snapEnabled: true,
	followingClientId: null,
	showMinimap: true,
	showOutline: false,
	showComments: false,
	showVoting: false,
	showInspector: false,
	showAiPanel: false,
	templatesOpen: false,
	exportOpen: false,
	importOpen: false,
	shortcutsOpen: false,
	liveAnnouncement: '',
	camera: { x: 0, y: 0, zoom: 1 },
	selectedIds: [],
	editingElementId: null,
	isReadOnly: false,
	paletteCallbacks: {},
	setIsBoardActive: (isBoardActive) => set({ isBoardActive }),
	setTool: (tool) => set({ tool }),
	setShapeKind: (shapeKind) => set({ shapeKind }),
	setShapeFill: (shapeFill) => set({ shapeFill }),
	setShapeStroke: (shapeStroke) => set({ shapeStroke }),
	setShapeStrokeWidth: (shapeStrokeWidth) => set({ shapeStrokeWidth }),
	setColorToken: (colorToken) => set({ colorToken }),
	setPenColor: (penColor) => set({ penColor }),
	setPenWidth: (penWidth) => set({ penWidth }),
	setHighlighterColor: (highlighterColor) => set({ highlighterColor }),
	setHighlighterWidth: (highlighterWidth) => set({ highlighterWidth }),
	setConnectorRoute: (connectorRoute) => set({ connectorRoute }),
	setConnectorStartArrow: (connectorStartArrow) => set({ connectorStartArrow }),
	setConnectorEndArrow: (connectorEndArrow) => set({ connectorEndArrow }),
	setSnapEnabled: (snapEnabled) => set({ snapEnabled }),
	setFollowingClientId: (followingClientId) => set({ followingClientId }),
	setShowMinimap: (showMinimap) => set({ showMinimap }),
	setShowOutline: (showOutline) => set({ showOutline }),
	setShowComments: (showComments) =>
		set((state) => ({
			showComments,
			showVoting: showComments ? false : state.showVoting
		})),
	setShowVoting: (showVoting) =>
		set((state) => ({
			showVoting,
			showComments: showVoting ? false : state.showComments
		})),
	setShowInspector: (showInspector) => set({ showInspector }),
	setShowAiPanel: (showAiPanel) => set({ showAiPanel }),
	setTemplatesOpen: (templatesOpen) => set({ templatesOpen }),
	setExportOpen: (exportOpen) => set({ exportOpen }),
	setImportOpen: (importOpen) => set({ importOpen }),
	setShortcutsOpen: (shortcutsOpen) => set({ shortcutsOpen }),
	announce: (liveAnnouncement) => set({ liveAnnouncement }),
	setCamera: (camera) =>
		set((state) => ({
			camera: typeof camera === 'function' ? camera(state.camera) : camera
		})),
	zoomBy: (factor, anchorScreen) =>
		set((state) => {
			const nextZoom = clampZoom(state.camera.zoom * factor)
			if (!anchorScreen) {
				return { camera: { ...state.camera, zoom: nextZoom } }
			}
			const worldX = (anchorScreen.x - state.camera.x) / state.camera.zoom
			const worldY = (anchorScreen.y - state.camera.y) / state.camera.zoom
			return {
				camera: {
					x: anchorScreen.x - worldX * nextZoom,
					y: anchorScreen.y - worldY * nextZoom,
					zoom: nextZoom
				}
			}
		}),
	zoomTo: (zoom, anchorScreen) =>
		set((state) => {
			const nextZoom = clampZoom(zoom)
			if (!anchorScreen) {
				return { camera: { ...state.camera, zoom: nextZoom } }
			}
			const worldX = (anchorScreen.x - state.camera.x) / state.camera.zoom
			const worldY = (anchorScreen.y - state.camera.y) / state.camera.zoom
			return {
				camera: {
					x: anchorScreen.x - worldX * nextZoom,
					y: anchorScreen.y - worldY * nextZoom,
					zoom: nextZoom
				}
			}
		}),
	resetCamera: () => set({ camera: { x: 0, y: 0, zoom: 1 } }),
	setSelectedIds: (selectedIds) => set({ selectedIds }),
	setEditingElementId: (editingElementId) => set({ editingElementId }),
	setIsReadOnly: (isReadOnly) => set({ isReadOnly }),
	setPaletteCallbacks: (paletteCallbacks) => set({ paletteCallbacks }),
	resetForPage: (isReadOnly) =>
		set({
			tool: 'select',
			followingClientId: null,
			showVoting: false,
			showAiPanel: false,
			templatesOpen: false,
			exportOpen: false,
			importOpen: false,
			shortcutsOpen: false,
			camera: { x: 0, y: 0, zoom: 1 },
			selectedIds: [],
			editingElementId: null,
			isReadOnly
		})
}))

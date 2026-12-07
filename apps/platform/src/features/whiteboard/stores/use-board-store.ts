import type { BoardShapeKind } from '@huriro/contracts'
import { create } from 'zustand'

export type BoardTool = 'select' | 'hand' | 'shape' | 'sticky' | 'text' | 'pen' | 'eraser'

export interface BoardCamera {
	readonly x: number
	readonly y: number
	readonly zoom: number
}

interface BoardStoreState {
	readonly tool: BoardTool
	readonly shapeKind: BoardShapeKind
	readonly colorToken: string
	readonly penColor: string
	readonly penWidth: number
	readonly camera: BoardCamera
	readonly selectedIds: readonly string[]
	readonly editingElementId: string | null
	readonly isReadOnly: boolean
	setTool: (tool: BoardTool) => void
	setShapeKind: (shapeKind: BoardShapeKind) => void
	setColorToken: (colorToken: string) => void
	setPenColor: (penColor: string) => void
	setPenWidth: (penWidth: number) => void
	setCamera: (camera: BoardCamera | ((prev: BoardCamera) => BoardCamera)) => void
	zoomBy: (factor: number, anchorScreen?: { readonly x: number; readonly y: number }) => void
	resetCamera: () => void
	setSelectedIds: (ids: readonly string[]) => void
	setEditingElementId: (id: string | null) => void
	setIsReadOnly: (readOnly: boolean) => void
	resetForPage: (readOnly: boolean) => void
}

const MIN_ZOOM = 0.1
const MAX_ZOOM = 4

export function clampZoom(zoom: number): number {
	return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom))
}

export const useBoardStore = create<BoardStoreState>((set) => ({
	tool: 'select',
	shapeKind: 'rectangle',
	colorToken: 'sticky-yellow',
	penColor: '#111827',
	penWidth: 4,
	camera: { x: 0, y: 0, zoom: 1 },
	selectedIds: [],
	editingElementId: null,
	isReadOnly: false,
	setTool: (tool) => set({ tool }),
	setShapeKind: (shapeKind) => set({ shapeKind }),
	setColorToken: (colorToken) => set({ colorToken }),
	setPenColor: (penColor) => set({ penColor }),
	setPenWidth: (penWidth) => set({ penWidth }),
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
	resetCamera: () => set({ camera: { x: 0, y: 0, zoom: 1 } }),
	setSelectedIds: (selectedIds) => set({ selectedIds }),
	setEditingElementId: (editingElementId) => set({ editingElementId }),
	setIsReadOnly: (isReadOnly) => set({ isReadOnly }),
	resetForPage: (isReadOnly) =>
		set({
			tool: 'select',
			camera: { x: 0, y: 0, zoom: 1 },
			selectedIds: [],
			editingElementId: null,
			isReadOnly
		})
}))

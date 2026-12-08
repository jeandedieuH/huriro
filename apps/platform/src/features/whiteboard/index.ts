import { lazy } from 'react'

export const WhiteboardScreen = lazy(() => import('./board-screen').then((m) => ({ default: m.BoardScreen })))
export const WhiteboardPublicViewer = lazy(() =>
	import('./public-viewer').then((m) => ({ default: m.WhiteboardPublicViewer }))
)

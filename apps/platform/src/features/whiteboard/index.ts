import { lazy } from 'react'

export const WhiteboardScreen = lazy(() => import('./board-screen').then((m) => ({ default: m.BoardScreen })))

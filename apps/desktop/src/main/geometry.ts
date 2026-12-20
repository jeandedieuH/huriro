/**
 * Window geometry clamping & persistence (desktop-app-plan.md §3.1).
 *
 * Kept Electron-free so display clamping, disconnected-monitor recovery, and
 * corrupt-file fallback are unit-tested directly against a temp directory.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export interface WindowBounds {
	readonly x?: number | undefined
	readonly y?: number | undefined
	readonly width: number
	readonly height: number
}

export interface SavedWindowGeometry {
	readonly bounds: WindowBounds
	readonly isMaximized: boolean
	readonly isFullScreen: boolean
}

export interface DisplayWorkArea {
	readonly x: number
	readonly y: number
	readonly width: number
	readonly height: number
}

export const DEFAULT_WINDOW_BOUNDS: WindowBounds = {
	width: 1280,
	height: 800
}

export const MIN_WINDOW_WIDTH = 960
export const MIN_WINDOW_HEIGHT = 600

/** Require at least 100×60px visible on a connected display before restoring position. */
const MIN_VISIBLE_WIDTH = 100
const MIN_VISIBLE_HEIGHT = 60

function isFiniteNumber(value: unknown): value is number {
	return typeof value === 'number' && Number.isFinite(value)
}

interface Rect {
	readonly x: number
	readonly y: number
	readonly width: number
	readonly height: number
}

function overlapArea(bounds: Rect, area: DisplayWorkArea): { w: number; h: number } {
	const left = Math.max(bounds.x, area.x)
	const right = Math.min(bounds.x + bounds.width, area.x + area.width)
	const top = Math.max(bounds.y, area.y)
	const bottom = Math.min(bounds.y + bounds.height, area.y + area.height)
	return { w: Math.max(0, right - left), h: Math.max(0, bottom - top) }
}

/**
 * Clamp saved window bounds so they respect minimum dimensions and remain
 * reachable on a currently connected display work area.
 */
export function clampWindowBounds(bounds: WindowBounds, displays: readonly DisplayWorkArea[]): WindowBounds {
	const primary = displays[0]
	const maxWidth = primary ? Math.max(1, primary.width) : Number.POSITIVE_INFINITY
	const maxHeight = primary ? Math.max(1, primary.height) : Number.POSITIVE_INFINITY

	const minW = Math.min(MIN_WINDOW_WIDTH, maxWidth)
	const minH = Math.min(MIN_WINDOW_HEIGHT, maxHeight)

	const rawWidth = isFiniteNumber(bounds.width) ? bounds.width : DEFAULT_WINDOW_BOUNDS.width
	const rawHeight = isFiniteNumber(bounds.height) ? bounds.height : DEFAULT_WINDOW_BOUNDS.height

	const width = Math.round(Math.min(Math.max(rawWidth, minW), maxWidth))
	const height = Math.round(Math.min(Math.max(rawHeight, minH), maxHeight))

	if (!primary) {
		return { width, height }
	}

	if (isFiniteNumber(bounds.x) && isFiniteNumber(bounds.y)) {
		const candidate: Rect = {
			x: Math.round(bounds.x),
			y: Math.round(bounds.y),
			width,
			height
		}
		const matchingDisplay = displays.find((area) => {
			const overlap = overlapArea(candidate, area)
			return overlap.w >= MIN_VISIBLE_WIDTH && overlap.h >= MIN_VISIBLE_HEIGHT
		})
		if (matchingDisplay) {
			// If the window is larger than the matched monitor, shrink it to fit that monitor.
			const fittedW = Math.min(candidate.width, matchingDisplay.width)
			const fittedH = Math.min(candidate.height, matchingDisplay.height)
			const maxX = matchingDisplay.x + matchingDisplay.width - fittedW
			const maxY = matchingDisplay.y + matchingDisplay.height - fittedH
			// Keep existing position when already inside; pull back only if overflowing past top/left.
			if (candidate.width <= matchingDisplay.width && candidate.height <= matchingDisplay.height) {
				return candidate
			}
			return {
				x: Math.round(Math.min(Math.max(candidate.x, matchingDisplay.x), maxX)),
				y: Math.round(Math.min(Math.max(candidate.y, matchingDisplay.y), maxY)),
				width: fittedW,
				height: fittedH
			}
		}
	}

	// Off-screen or missing coordinates: center on the primary display.
	return {
		x: Math.round(primary.x + (primary.width - width) / 2),
		y: Math.round(primary.y + (primary.height - height) / 2),
		width,
		height
	}
}

interface GeometryFile {
	version: 1
	windows: Record<string, SavedWindowGeometry>
}

function isSavedGeometry(value: unknown): value is SavedWindowGeometry {
	if (!value || typeof value !== 'object') return false
	const record = value as Record<string, unknown>
	const bounds = record['bounds']
	if (!bounds || typeof bounds !== 'object') return false
	const b = bounds as Record<string, unknown>
	const validPos =
		(b['x'] === undefined || isFiniteNumber(b['x'])) && (b['y'] === undefined || isFiniteNumber(b['y']))
	return (
		validPos &&
		isFiniteNumber(b['width']) &&
		isFiniteNumber(b['height']) &&
		typeof record['isMaximized'] === 'boolean' &&
		typeof record['isFullScreen'] === 'boolean'
	)
}

export interface GeometryStore {
	get(key: string): SavedWindowGeometry | null
	save(key: string, geometry: SavedWindowGeometry): void
}

/** Atomic JSON store for per-window geometry (`userData/window-state.json`). */
export function createGeometryStore(filePath: string): GeometryStore {
	function load(): GeometryFile {
		let raw: string
		try {
			raw = readFileSync(filePath, 'utf8')
		} catch {
			return { version: 1, windows: {} }
		}
		try {
			const parsed: unknown = JSON.parse(raw)
			if (!parsed || typeof parsed !== 'object') return { version: 1, windows: {} }
			const obj = parsed as Record<string, unknown>
			if (obj['version'] !== 1 || !obj['windows'] || typeof obj['windows'] !== 'object') {
				return { version: 1, windows: {} }
			}
			const windows: Record<string, SavedWindowGeometry> = {}
			for (const [key, value] of Object.entries(obj['windows'] as Record<string, unknown>)) {
				if (isSavedGeometry(value)) windows[key] = value
			}
			return { version: 1, windows }
		} catch {
			return { version: 1, windows: {} }
		}
	}

	let state = load()

	function persist(): void {
		mkdirSync(dirname(filePath), { recursive: true })
		const tmp = `${filePath}.tmp`
		writeFileSync(tmp, `${JSON.stringify(state, null, '\t')}\n`, { encoding: 'utf8', mode: 0o600 })
		renameSync(tmp, filePath)
	}

	return {
		get: (key) => state.windows[key] ?? null,
		save(key, geometry) {
			state = {
				version: 1,
				windows: {
					...state.windows,
					[key]: {
						bounds: {
							...(isFiniteNumber(geometry.bounds.x) ? { x: Math.round(geometry.bounds.x) } : {}),
							...(isFiniteNumber(geometry.bounds.y) ? { y: Math.round(geometry.bounds.y) } : {}),
							width: Math.round(geometry.bounds.width),
							height: Math.round(geometry.bounds.height)
						},
						isMaximized: geometry.isMaximized,
						isFullScreen: geometry.isFullScreen
					}
				}
			}
			persist()
		}
	}
}

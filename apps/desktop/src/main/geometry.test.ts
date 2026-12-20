import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
	clampWindowBounds,
	createGeometryStore,
	type DisplayWorkArea,
	MIN_WINDOW_HEIGHT,
	MIN_WINDOW_WIDTH
} from './geometry'

const PRIMARY: DisplayWorkArea = { x: 0, y: 0, width: 1920, height: 1080 }
const SECONDARY: DisplayWorkArea = { x: 1920, y: 0, width: 1440, height: 900 }

let dir: string
let filePath: string

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'huriro-geometry-'))
	filePath = join(dir, 'window-state.json')
})

afterEach(() => {
	rmSync(dir, { recursive: true, force: true })
})

describe('clampWindowBounds', () => {
	it('preserves valid coordinates on a connected display', () => {
		expect(clampWindowBounds({ x: 200, y: 120, width: 1280, height: 800 }, [PRIMARY, SECONDARY])).toEqual({
			x: 200,
			y: 120,
			width: 1280,
			height: 800
		})
	})

	it('preserves valid coordinates on a secondary display', () => {
		expect(clampWindowBounds({ x: 2000, y: 60, width: 1200, height: 760 }, [PRIMARY, SECONDARY])).toEqual({
			x: 2000,
			y: 60,
			width: 1200,
			height: 760
		})
	})

	it('recenters windows left on a disconnected monitor', () => {
		expect(clampWindowBounds({ x: 2500, y: 100, width: 1280, height: 800 }, [PRIMARY])).toEqual({
			x: 320,
			y: 140,
			width: 1280,
			height: 800
		})
	})

	it('clamps oversized windows to the primary display work area', () => {
		const laptop: DisplayWorkArea = { x: 0, y: 0, width: 1366, height: 768 }
		expect(clampWindowBounds({ x: 50, y: 50, width: 2200, height: 1400 }, [laptop])).toEqual({
			x: 50,
			y: 50,
			width: 1366,
			height: 768
		})
	})

	it('enforces minimum width and height', () => {
		const clamped = clampWindowBounds({ x: 10, y: 10, width: 320, height: 240 }, [PRIMARY])
		expect(clamped.width).toBe(MIN_WINDOW_WIDTH)
		expect(clamped.height).toBe(MIN_WINDOW_HEIGHT)
	})
})

describe('createGeometryStore', () => {
	it('returns null when missing and persists geometry across reloads', () => {
		const first = createGeometryStore(filePath)
		expect(first.get('main')).toBeNull()

		first.save('main', {
			bounds: { x: 100, y: 80, width: 1280, height: 820 },
			isMaximized: true,
			isFullScreen: false
		})

		const second = createGeometryStore(filePath)
		expect(second.get('main')).toEqual({
			bounds: { x: 100, y: 80, width: 1280, height: 820 },
			isMaximized: true,
			isFullScreen: false
		})
	})

	it('falls back safely when window-state.json is corrupt', () => {
		writeFileSync(filePath, '{corrupt')
		const store = createGeometryStore(filePath)
		expect(store.get('main')).toBeNull()
	})
})

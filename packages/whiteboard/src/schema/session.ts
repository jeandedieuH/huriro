import * as Y from 'yjs'
import { getBoardSessionMap } from './board-doc'

/** Shared live timer payload stored under the board `session` root. */
export interface BoardTimerState {
	readonly startedAt: number
	readonly durationMs: number
	readonly by: string
	readonly pausedAt: number | null
}

export interface BoardViewportState {
	readonly x: number
	readonly y: number
	readonly zoom: number
	readonly width?: number | undefined
	readonly height?: number | undefined
}

/** One-shot facilitator summon payload; clients clear it after they converge. */
export interface BoardSummonState {
	readonly userId: string
	readonly viewport: BoardViewportState
	readonly at: number
}

/**
 * Re-project a peer's screen-space viewport onto a viewer's canvas size so the
 * shared world center stays framed across mismatched monitors and split panes.
 */
export function projectViewportForViewer(
	remote: BoardViewportState,
	localSize: { readonly width: number; readonly height: number },
	clampZoom: (zoom: number) => number = (z) => Math.max(0.1, Math.min(4, z))
): { readonly x: number; readonly y: number; readonly zoom: number } {
	if (
		typeof remote.width === 'number' &&
		Number.isFinite(remote.width) &&
		remote.width > 0 &&
		typeof remote.height === 'number' &&
		Number.isFinite(remote.height) &&
		remote.height > 0 &&
		Number.isFinite(localSize.width) &&
		localSize.width > 0 &&
		Number.isFinite(localSize.height) &&
		localSize.height > 0
	) {
		const worldCx = (remote.width / 2 - remote.x) / remote.zoom
		const worldCy = (remote.height / 2 - remote.y) / remote.zoom
		const rawScale = Math.min(localSize.width / remote.width, localSize.height / remote.height)
		const scaleFactor = Math.max(0.5, Math.min(1.5, rawScale))
		const nextZoom = clampZoom(remote.zoom * scaleFactor)
		return {
			x: localSize.width / 2 - worldCx * nextZoom,
			y: localSize.height / 2 - worldCy * nextZoom,
			zoom: nextZoom
		}
	}
	return { x: remote.x, y: remote.y, zoom: clampZoom(remote.zoom) }
}

const TIMER_KEY = 'timer'
const SUMMON_KEY = 'summon'

function finiteNumber(value: unknown): number | null {
	return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function validObject(value: unknown): Record<string, unknown> | null {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return null
	if (value instanceof Y.Map) return null
	return value as Record<string, unknown>
}

export function readBoardTimer(doc: Y.Doc): BoardTimerState | null {
	const raw = validObject(getBoardSessionMap(doc).get(TIMER_KEY))
	if (!raw) return null
	const startedAt = finiteNumber(raw['startedAt'])
	const durationMs = finiteNumber(raw['durationMs'])
	const by = raw['by']
	const pausedAtRaw = raw['pausedAt']
	if (startedAt === null || durationMs === null || durationMs <= 0 || typeof by !== 'string' || !by) {
		return null
	}
	const pausedAt = pausedAtRaw === null || pausedAtRaw === undefined ? null : finiteNumber(pausedAtRaw)
	if (pausedAtRaw !== null && pausedAtRaw !== undefined && pausedAt === null) return null
	return { startedAt, durationMs, by, pausedAt }
}

function writeTimer(doc: Y.Doc, timer: BoardTimerState | null, origin: string): void {
	doc.transact(() => {
		const session = getBoardSessionMap(doc)
		if (!timer) {
			session.delete(TIMER_KEY)
			return
		}
		session.set(TIMER_KEY, { ...timer })
	}, origin)
}

export function startBoardTimer(
	doc: Y.Doc,
	input: { readonly durationMs: number; readonly by: string; readonly now: number },
	origin = 'huriro:timer'
): void {
	if (!input.by || !Number.isFinite(input.durationMs) || input.durationMs <= 0 || !Number.isFinite(input.now))
		return
	writeTimer(
		doc,
		{
			startedAt: input.now,
			durationMs: Math.floor(input.durationMs),
			by: input.by,
			pausedAt: null
		},
		origin
	)
}

export function pauseBoardTimer(doc: Y.Doc, now: number, origin = 'huriro:timer'): void {
	const timer = readBoardTimer(doc)
	if (!timer || timer.pausedAt !== null || !Number.isFinite(now)) return
	writeTimer(doc, { ...timer, pausedAt: now }, origin)
}

export function resumeBoardTimer(doc: Y.Doc, now: number, origin = 'huriro:timer'): void {
	const timer = readBoardTimer(doc)
	if (!timer || timer.pausedAt === null || !Number.isFinite(now)) return
	const pausedFor = Math.max(0, now - timer.pausedAt)
	writeTimer(doc, { ...timer, startedAt: timer.startedAt + pausedFor, pausedAt: null }, origin)
}

export function clearBoardTimer(doc: Y.Doc, origin = 'huriro:timer'): void {
	writeTimer(doc, null, origin)
}

/** Milliseconds remaining at `now`; negative values mean the timer has overrun. */
export function boardTimerRemainingMs(timer: BoardTimerState, now: number): number {
	const effectiveNow = timer.pausedAt ?? now
	return timer.durationMs - Math.max(0, effectiveNow - timer.startedAt)
}

export function readBoardSummon(doc: Y.Doc): BoardSummonState | null {
	const raw = validObject(getBoardSessionMap(doc).get(SUMMON_KEY))
	if (!raw) return null
	const viewport = validObject(raw['viewport'])
	const x = viewport ? finiteNumber(viewport['x']) : null
	const y = viewport ? finiteNumber(viewport['y']) : null
	const zoom = viewport ? finiteNumber(viewport['zoom']) : null
	const widthRaw = viewport ? viewport['width'] : undefined
	const heightRaw = viewport ? viewport['height'] : undefined
	const width = widthRaw !== undefined ? finiteNumber(widthRaw) : null
	const height = heightRaw !== undefined ? finiteNumber(heightRaw) : null
	const at = finiteNumber(raw['at'])
	const userId = raw['userId']
	if (
		x === null ||
		y === null ||
		zoom === null ||
		zoom <= 0 ||
		at === null ||
		typeof userId !== 'string' ||
		!userId
	) {
		return null
	}
	return {
		userId,
		viewport: {
			x,
			y,
			zoom,
			...(width !== null && width > 0 ? { width } : {}),
			...(height !== null && height > 0 ? { height } : {})
		},
		at
	}
}

export function writeBoardSummon(doc: Y.Doc, summon: BoardSummonState, origin = 'huriro:summon'): void {
	if (!summon.userId || summon.viewport.zoom <= 0) return
	const width =
		summon.viewport.width !== undefined && Number.isFinite(summon.viewport.width) && summon.viewport.width > 0
			? summon.viewport.width
			: undefined
	const height =
		summon.viewport.height !== undefined &&
		Number.isFinite(summon.viewport.height) &&
		summon.viewport.height > 0
			? summon.viewport.height
			: undefined
	doc.transact(() => {
		getBoardSessionMap(doc).set(SUMMON_KEY, {
			userId: summon.userId,
			viewport: {
				x: summon.viewport.x,
				y: summon.viewport.y,
				zoom: summon.viewport.zoom,
				...(width !== undefined ? { width } : {}),
				...(height !== undefined ? { height } : {})
			},
			at: summon.at
		})
	}, origin)
}

export function clearBoardSummon(doc: Y.Doc, origin = 'huriro:summon'): void {
	doc.transact(() => {
		getBoardSessionMap(doc).delete(SUMMON_KEY)
	}, origin)
}

import { getStroke } from 'perfect-freehand'

export type StrokePoint = readonly [x: number, y: number, pressure: number]

// Coordinates are quantized to 0.1 px units to keep delta varints compact while preserving smoothness.
const COORD_SCALE = 10
const PRESSURE_SCALE = 255

function encodeZigZag(n: number): number {
	return n >= 0 ? n * 2 : -n * 2 - 1
}

function decodeZigZag(u: number): number {
	return u % 2 === 0 ? u / 2 : -(u + 1) / 2
}

function writeVarUint(out: number[], value: number): void {
	let v = Math.max(0, Math.floor(value))
	while (v >= 0x80) {
		out.push((v & 0x7f) | 0x80)
		v = Math.floor(v / 128)
	}
	out.push(v & 0x7f)
}

function readVarUint(bytes: Uint8Array, state: { offset: number }): number {
	let result = 0
	let shift = 1
	while (state.offset < bytes.length) {
		const b = bytes[state.offset++]!
		result += (b & 0x7f) * shift
		if ((b & 0x80) === 0) return result
		shift *= 128
	}
	return result
}

/**
 * Delta-encode `(x, y, pressure)` stroke samples into a compact `Uint8Array`.
 * Written once when a freehand stroke finishes so Y.Doc history stays small.
 */
export function encodeStrokePoints(points: readonly StrokePoint[]): Uint8Array {
	const out: number[] = []
	writeVarUint(out, points.length)
	let prevX = 0
	let prevY = 0
	let prevP = 0
	for (const [x, y, pressure] of points) {
		const qx = Math.round(x * COORD_SCALE)
		const qy = Math.round(y * COORD_SCALE)
		const qp = Math.max(0, Math.min(PRESSURE_SCALE, Math.round(pressure * PRESSURE_SCALE)))
		writeVarUint(out, encodeZigZag(qx - prevX))
		writeVarUint(out, encodeZigZag(qy - prevY))
		writeVarUint(out, encodeZigZag(qp - prevP))
		prevX = qx
		prevY = qy
		prevP = qp
	}
	return new Uint8Array(out)
}

/** Decode delta-encoded stroke bytes back into `(x, y, pressure)` tuples. */
export function decodeStrokePoints(bytes: Uint8Array): StrokePoint[] {
	if (bytes.byteLength === 0) return []
	const state = { offset: 0 }
	const count = readVarUint(bytes, state)
	const points: StrokePoint[] = []
	let prevX = 0
	let prevY = 0
	let prevP = 0
	for (let i = 0; i < count && state.offset < bytes.length; i++) {
		prevX += decodeZigZag(readVarUint(bytes, state))
		prevY += decodeZigZag(readVarUint(bytes, state))
		prevP += decodeZigZag(readVarUint(bytes, state))
		points.push([prevX / COORD_SCALE, prevY / COORD_SCALE, Math.max(0, Math.min(1, prevP / PRESSURE_SCALE))])
	}
	return points
}

export interface StrokeOutlineOptions {
	readonly size?: number | undefined
	readonly thinning?: number | undefined
	readonly smoothing?: number | undefined
	readonly streamline?: number | undefined
	readonly simulatePressure?: boolean | undefined
	readonly isHighlighter?: boolean | undefined
}

/** Generate a smooth closed polygon outline `[x, y][]` via `perfect-freehand`. */
export function computeStrokeOutline(
	points: readonly StrokePoint[],
	options: StrokeOutlineOptions = {}
): [number, number][] {
	if (points.length === 0) return []
	const isHighlighter = options.isHighlighter ?? false
	const raw = getStroke(
		points.map(([x, y, p]) => [x, y, p]),
		{
			size: options.size ?? 4,
			thinning: options.thinning ?? (isHighlighter ? 0 : 0.45),
			smoothing: options.smoothing ?? 0.5,
			streamline: options.streamline ?? 0.5,
			simulatePressure: options.simulatePressure ?? true
		}
	)
	return raw.map((pt) => [pt[0] ?? 0, pt[1] ?? 0])
}

/** Compute the bounding box `{ minX, minY, maxX, maxY }` of a list of stroke points. */
export function computeStrokeBounds(points: readonly StrokePoint[]): {
	readonly minX: number
	readonly minY: number
	readonly maxX: number
	readonly maxY: number
} {
	if (points.length === 0) {
		return { minX: 0, minY: 0, maxX: 0, maxY: 0 }
	}
	let minX = Number.POSITIVE_INFINITY
	let minY = Number.POSITIVE_INFINITY
	let maxX = Number.NEGATIVE_INFINITY
	let maxY = Number.NEGATIVE_INFINITY
	for (const [x, y] of points) {
		if (x < minX) minX = x
		if (y < minY) minY = y
		if (x > maxX) maxX = x
		if (y > maxY) maxY = y
	}
	return { minX, minY, maxX, maxY }
}

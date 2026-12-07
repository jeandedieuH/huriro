/**
 * Whiteboard performance benchmark harness (whiteboard-plan §16):
 * Seeds 5k, 20k, and 50k element boards and measures spatial-index build,
 * viewport culling query, and hit-test frame-time percentiles (p50/p95).
 *
 * Run: `bun apps/platform/e2e/whiteboard-bench.ts`
 */
import { generateKeyBetween } from '@huriro/domain'
import {
	BoardSpatialIndex,
	createElement,
	createEmptyBoardYDoc,
	hitTestPoint,
	listBoardElements
} from '@huriro/whiteboard'

function percentile(sorted: readonly number[], p: number): number {
	if (sorted.length === 0) return 0
	const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))
	return sorted[idx]!
}

function runScaleBenchmark(count: number) {
	const doc = createEmptyBoardYDoc()
	const cols = Math.ceil(Math.sqrt(count))
	const tSeedStart = performance.now()
	doc.transact(() => {
		let z: string | null = null
		for (let i = 0; i < count; i++) {
			const col = i % cols
			const row = Math.floor(i / cols)
			z = generateKeyBetween(z, null)
			createElement(doc, {
				id: `el-${i}`,
				z,
				type: i % 3 === 0 ? 'sticky' : 'shape',
				x: col * 240,
				y: row * 180,
				w: 200,
				h: 140
			})
		}
	})
	const seedMs = performance.now() - tSeedStart

	const tListStart = performance.now()
	const elements = listBoardElements(doc)
	const spatial = new BoardSpatialIndex()
	spatial.load(elements)
	const indexMs = performance.now() - tListStart

	// Simulate 120 pan/zoom frames across the board
	const frameTimes: number[] = []
	for (let frame = 0; frame < 120; frame++) {
		const t0 = performance.now()
		const camX = (frame * 130) % (cols * 240)
		const camY = (frame * 90) % (cols * 180)
		const visible = spatial.queryViewport({ x: camX, y: camY, w: 1440, h: 900 })
		if (frame % 10 === 0 && visible.length > 0) {
			hitTestPoint(elements.slice(0, 200), camX + 100, camY + 100)
		}
		frameTimes.push(performance.now() - t0)
	}
	frameTimes.sort((a, b) => a - b)
	doc.destroy()

	return {
		count,
		seedMs: Number(seedMs.toFixed(1)),
		indexMs: Number(indexMs.toFixed(1)),
		p50FrameMs: Number(percentile(frameTimes, 50).toFixed(3)),
		p95FrameMs: Number(percentile(frameTimes, 95).toFixed(3)),
		budget60FpsOk: percentile(frameTimes, 95) < 16.6
	}
}

const results = [5_000, 20_000, 50_000].map(runScaleBenchmark)
console.log(JSON.stringify({ benchmark: 'whiteboard-core', results }, null, 2))

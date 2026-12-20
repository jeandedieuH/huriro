/**
 * Reproducible micro-benchmark for the V2-P6 companion launcher spike.
 *
 * Spins up an in-process mock Huriro REST server on loopback, executes
 * capture task + capture note + search + approval status round-trips, and
 * reports latency and RSS / heap memory against the < 25 MB target.
 *
 * Usage:
 *   bun spikes/companion-launcher/src/bench.ts
 */
import { createCompanionClient } from './client'
import { createInMemorySecretStore } from './keychain'
import { dispatchCommand, readMemoryMetrics } from './launcher'

const IDLE_RAM_TARGET_MB = 25

function startMockServer() {
	return Bun.serve({
		hostname: '127.0.0.1',
		port: 0,
		async fetch(req) {
			const url = new URL(req.url)
			if (url.pathname.startsWith('/api/v1/agent/tools/')) {
				const tool = url.pathname.slice('/api/v1/agent/tools/'.length)
				return Response.json({
					status: 'executed',
					data: { tool, ok: true },
					markdown: `ok:${tool}`
				})
			}
			return Response.json({ code: 'not_found' }, { status: 404 })
		}
	})
}

async function main(): Promise<void> {
	const baseline = readMemoryMetrics()
	const server = startMockServer()
	try {
		const origin = `http://127.0.0.1:${server.port}`
		const client = createCompanionClient({ serverUrl: origin, workspaceId: 'ws-bench' })
		const store = createInMemorySecretStore()
		await store.set(`${origin}::ws-bench`, 'hrk_bench123_secretvalue')

		const commands: ReadonlyArray<readonly string[]> = [
			['capture', 'task', 'Follow up on desktop v2 QA'],
			['capture', 'note', 'Meeting summary notes'],
			['search', 'hibernation policy'],
			['approval', 'appr-0001']
		]

		const startMs = performance.now()
		const results: Array<{ command: string; exitCode: number; elapsedMs: number }> = []
		for (const cmd of commands) {
			const t0 = performance.now()
			const outcome = await dispatchCommand(cmd, { client, store })
			results.push({
				command: cmd.join(' '),
				exitCode: outcome.exitCode,
				elapsedMs: Number((performance.now() - t0).toFixed(2))
			})
		}
		const totalMs = Number((performance.now() - startMs).toFixed(2))
		const after = readMemoryMetrics()

		const report = {
			targetRssMb: IDLE_RAM_TARGET_MB,
			baseline,
			after,
			meetsRssTarget: after.rssMb < IDLE_RAM_TARGET_MB,
			totalDispatchMs: totalMs,
			commands: results
		}
		process.stdout.write(`${JSON.stringify(report, null, '\t')}\n`)
	} finally {
		server.stop(true)
	}
}

await main()

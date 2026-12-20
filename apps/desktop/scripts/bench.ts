/**
 * Cold-start & idle RAM benchmark for Huriro Desktop (desktop-app-plan.md §8.1, §18.2).
 *
 * Budgets:
 *   - Cold start to interactive: <= 1500 ms (warm partition cache)
 *   - Idle RAM:                  <= 1.4x an equivalent Chromium tab
 *
 * Usage:
 *   bun --cwd apps/desktop run bench
 *   bun --cwd apps/desktop run bench -- --runs=3 --compare-chromium --json --strict
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from '@playwright/test'
import { launchDesktopApp, startMockHuriroServer, waitForWebContents } from '../e2e/helpers'
import { serverIdForOrigin } from '../src/main/servers'

const COLD_START_BUDGET_MS = 1500
const IDLE_RAM_RATIO_BUDGET = 1.4
const IDLE_SETTLE_MS = 2000

function parseArgs(argv: readonly string[]): {
	runs: number
	compareChromium: boolean
	json: boolean
	strict: boolean
} {
	let runs = 3
	let compareChromium = false
	let json = false
	let strict = false
	for (const arg of argv) {
		if (arg.startsWith('--runs=')) {
			const parsed = Number.parseInt(arg.slice('--runs='.length), 10)
			if (Number.isFinite(parsed) && parsed > 0) runs = parsed
		} else if (arg === '--compare-chromium') {
			compareChromium = true
		} else if (arg === '--json') {
			json = true
		} else if (arg === '--strict') {
			strict = true
		}
	}
	return { runs, compareChromium, json, strict }
}

function median(values: readonly number[]): number {
	const sorted = [...values].sort((a, b) => a - b)
	const mid = Math.floor(sorted.length / 2)
	if (sorted.length % 2 === 1) return sorted[mid] ?? 0
	return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2
}

async function sampleElectronWorkingSetMb(
	electronApp: Awaited<ReturnType<typeof launchDesktopApp>>['app']
): Promise<number> {
	const totalKb = await electronApp.evaluate(({ app }) => {
		const metrics = app.getAppMetrics()
		return metrics.reduce((sum, proc) => sum + (proc.memory?.workingSetSize ?? 0), 0)
	})
	return Number((totalKb / 1024).toFixed(1))
}

async function measureSingleRun(
	userDataDir: string,
	origin: string
): Promise<{
	coldStartMs: number
	idleRamMb: number
}> {
	const startedAt = performance.now()
	const desktop = await launchDesktopApp({
		userDataDir,
		keepUserDataOnClose: true,
		env: { HURIRO_DESKTOP_DEV_SERVER_URL: origin }
	})
	try {
		await waitForWebContents(desktop.app, { origin }, 20_000)
		const coldStartMs = Math.round(performance.now() - startedAt)
		await new Promise((resolve) => setTimeout(resolve, IDLE_SETTLE_MS))
		const idleRamMb = await sampleElectronWorkingSetMb(desktop.app)
		return { coldStartMs, idleRamMb }
	} finally {
		await desktop.close()
	}
}

async function measureChromiumTabMb(origin: string): Promise<number | null> {
	try {
		const browser = await chromium.launch({ headless: true })
		try {
			const page = await browser.newPage()
			await page.goto(origin, { waitUntil: 'domcontentloaded' })
			await new Promise((resolve) => setTimeout(resolve, IDLE_SETTLE_MS))
			const cdp = await page.context().newCDPSession(page)
			const metrics = (await cdp.send('Performance.getMetrics')) as {
				metrics: Array<{ name: string; value: number }>
			}
			const jsHeap = metrics.metrics.find((m) => m.name === 'JSHeapUsedSize')?.value ?? 0
			return Number((jsHeap / (1024 * 1024)).toFixed(1))
		} finally {
			await browser.close()
		}
	} catch {
		return null
	}
}

async function main(): Promise<void> {
	const options = parseArgs(process.argv.slice(2))
	const benchUrl = process.env['HURIRO_DESKTOP_BENCH_URL']
	const mockServer = benchUrl ? null : await startMockHuriroServer('Benchmark Server')
	const origin = benchUrl ? new URL(benchUrl).origin : (mockServer?.origin ?? '')

	const userDataDir = mkdtempSync(join(tmpdir(), 'huriro-desktop-bench-'))
	const serverId = serverIdForOrigin(origin)
	writeFileSync(
		join(userDataDir, 'servers.json'),
		JSON.stringify(
			{
				version: 1,
				activeServerId: serverId,
				servers: [
					{
						id: serverId,
						label: 'Benchmark Target',
						origin,
						isCloud: false,
						lastUsedAt: new Date().toISOString()
					}
				]
			},
			null,
			'\t'
		),
		'utf8'
	)

	try {
		// Warm-up launch populates Chromium's persistent partition cache.
		if (!options.json) {
			console.log(`Warming up partition cache against ${origin}…`)
		}
		await measureSingleRun(userDataDir, origin)

		const samples: Array<{ coldStartMs: number; idleRamMb: number }> = []
		for (let i = 0; i < options.runs; i++) {
			const sample = await measureSingleRun(userDataDir, origin)
			samples.push(sample)
			if (!options.json) {
				console.log(
					`  run ${i + 1}/${options.runs}: coldStart=${sample.coldStartMs}ms  idleRAM=${sample.idleRamMb}MB`
				)
			}
		}

		const medianColdStartMs = Math.round(median(samples.map((s) => s.coldStartMs)))
		const medianIdleRamMb = Number(median(samples.map((s) => s.idleRamMb)).toFixed(1))
		const chromiumHeapMb = options.compareChromium ? await measureChromiumTabMb(origin) : null
		const ramRatio =
			chromiumHeapMb && chromiumHeapMb > 0 ? Number((medianIdleRamMb / chromiumHeapMb).toFixed(2)) : null

		const coldStartPass = medianColdStartMs <= COLD_START_BUDGET_MS
		const ramRatioPass = ramRatio === null ? true : ramRatio <= IDLE_RAM_RATIO_BUDGET

		const report = {
			origin,
			runs: options.runs,
			samples,
			medianColdStartMs,
			coldStartBudgetMs: COLD_START_BUDGET_MS,
			coldStartPass,
			medianIdleRamMb,
			chromiumHeapMb,
			ramRatio,
			ramRatioBudget: IDLE_RAM_RATIO_BUDGET,
			ramRatioPass
		}

		if (options.json) {
			console.log(JSON.stringify(report, null, 2))
		} else {
			console.log('\nHuriro Desktop Benchmark Summary (§8.1 / §18.2)')
			console.log(
				`  Cold start (median): ${medianColdStartMs} ms  (budget <= ${COLD_START_BUDGET_MS} ms) [${coldStartPass ? 'PASS' : 'OVER'}]`
			)
			console.log(`  Idle RAM (median):   ${medianIdleRamMb} MB (all Electron processes workingSetSize)`)
			if (options.compareChromium) {
				if (chromiumHeapMb === null) {
					console.log('  Chromium baseline:   skipped (Playwright Chromium not installed)')
				} else {
					console.log(
						`  Chromium JS heap:    ${chromiumHeapMb} MB  (ratio=${ramRatio}x, budget <= ${IDLE_RAM_RATIO_BUDGET}x; note: full process working set vs JS heap)`
					)
				}
			}
		}

		if (options.strict && (!coldStartPass || !ramRatioPass)) {
			process.exit(1)
		}
	} finally {
		rmSync(userDataDir, { recursive: true, force: true })
		await mockServer?.close()
	}
}

await main()

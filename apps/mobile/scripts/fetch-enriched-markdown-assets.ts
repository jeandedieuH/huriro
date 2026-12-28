import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'

export type TargetPlatform = 'android' | 'ios' | 'all'

export interface CliOptions {
	readonly ifEas: boolean
	readonly force: boolean
	readonly platform: TargetPlatform | undefined
}

export interface EnrichedMarkdownFlags {
	readonly enableCodeHighlight: boolean
	readonly enableMath: boolean
}

export interface VendorTask {
	readonly label: string
	readonly scriptPath: string
	readonly args: readonly string[]
	readonly requiredPaths: readonly string[]
	readonly requiredTools?: readonly string[]
}

const VALID_PLATFORMS = new Set<string>(['android', 'ios', 'all'])
const LOG_PREFIX = '[enriched-markdown-assets]'

/** Parse CLI flags for the mobile native-asset fetcher. */
export function parseArgs(argv: readonly string[]): CliOptions {
	let ifEas = false
	let force = false
	let platform: TargetPlatform | undefined

	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i]
		if (arg === '--if-eas') {
			ifEas = true
		} else if (arg === '--force') {
			force = true
		} else if (arg === '--platform') {
			const value = argv[++i]
			if (!value || !VALID_PLATFORMS.has(value)) {
				throw new Error(
					`${LOG_PREFIX} Invalid --platform value "${value ?? ''}". Expected android, ios, or all.`
				)
			}
			platform = value as TargetPlatform
		} else {
			throw new Error(`${LOG_PREFIX} Unknown flag: ${arg}`)
		}
	}

	return { ifEas, force, platform }
}

/**
 * Decide which platform assets to fetch, or return `null` when `--if-eas` is
 * set outside an EAS build so server/web/CI installs stay fast and keep
 * third-party install scripts blocked (§19.6).
 */
export function resolveTargetPlatform({
	cliPlatform,
	ifEas,
	env
}: {
	readonly cliPlatform: TargetPlatform | undefined
	readonly ifEas: boolean
	readonly env: Readonly<Record<string, string | undefined>>
}): TargetPlatform | null {
	if (ifEas && env['EAS_BUILD'] !== 'true') {
		return null
	}
	if (cliPlatform) {
		return cliPlatform
	}
	const easPlatform = env['EAS_BUILD_PLATFORM']
	if (easPlatform === 'android' || easPlatform === 'ios') {
		return easPlatform
	}
	return 'all'
}

/**
 * Mirror `android/build.gradle` and `ReactNativeEnrichedMarkdown.podspec`:
 * both features default to enabled unless explicitly set to `false` in
 * `apps/mobile/package.json`.
 */
export function readEnrichedMarkdownFlags(pkgJson: Readonly<Record<string, unknown>>): EnrichedMarkdownFlags {
	const raw = pkgJson['enriched-markdown']
	const config = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
	return {
		enableCodeHighlight: config['enableCodeHighlight'] !== false,
		enableMath: config['enableMath'] !== false
	}
}

/**
 * Build the exact upstream vendoring commands for the resolved package root.
 * RaTeX XCFramework is Apple-only (Android math comes from Maven
 * `io.github.erweixin:ratex-android`), so Android builds and non-macOS `--platform all`
 * runs skip that download (Windows/Linux cannot run CocoaPods and Windows lacks `unzip`).
 */
export function buildVendorTasks({
	pkgRoot,
	platform,
	flags,
	force = false,
	hostPlatform = process.platform
}: {
	readonly pkgRoot: string
	readonly platform: TargetPlatform
	readonly flags: EnrichedMarkdownFlags
	readonly force?: boolean
	readonly hostPlatform?: NodeJS.Platform
}): VendorTask[] {
	const tasks: VendorTask[] = []
	const forceArgs = force ? ['--force'] : []

	if (flags.enableCodeHighlight) {
		const vendorDir = join(pkgRoot, 'cpp/highlight/vendor')
		tasks.push({
			label: 'tree-sitter grammars',
			scriptPath: join(pkgRoot, 'vendor-grammars.mjs'),
			args: [
				'--from-npm',
				'--vendor-dir',
				vendorDir,
				'--manifest',
				join(pkgRoot, 'cpp/highlight/grammar-versions.json'),
				...forceArgs
			],
			requiredPaths: [join(vendorDir, 'grammars/.stamp')],
			requiredTools: ['tar']
		})
	}

	const shouldFetchRatex =
		flags.enableMath && (platform === 'ios' || (platform === 'all' && hostPlatform === 'darwin'))
	if (shouldFetchRatex) {
		const iosVendor = join(pkgRoot, 'ios/vendor')
		tasks.push({
			label: 'RaTeX iOS XCFramework',
			scriptPath: join(pkgRoot, 'vendor-ratex.mjs'),
			args: ['--manifest', join(pkgRoot, 'ratex-version.json'), '--output', iosVendor, ...forceArgs],
			requiredPaths: [join(iosVendor, '.stamp'), join(iosVendor, 'RaTeX.xcframework/Info.plist')],
			requiredTools: ['tar', 'unzip']
		})
	}

	return tasks
}

function assertToolAvailable(tool: string, label: string): void {
	const probe = spawnSync(tool, tool === 'unzip' ? ['-v'] : ['--version'], { stdio: 'ignore' })
	if (probe.error && (probe.error as NodeJS.ErrnoException).code === 'ENOENT') {
		const hint =
			tool === 'unzip'
				? ' Install `unzip` (or add Git for Windows `usr/bin` to PATH), or run iOS builds on macOS/EAS.'
				: ''
		throw new Error(`${LOG_PREFIX} Required command "${tool}" was not found on PATH for ${label}.${hint}`)
	}
}

function runVendorScript(scriptPath: string, args: readonly string[]): void {
	// Prefer Node to match upstream postinstall semantics; fall back to Bun if Node isn't on PATH.
	let result = spawnSync('node', [scriptPath, ...args], { stdio: 'inherit' })
	if (result.error && (result.error as NodeJS.ErrnoException).code === 'ENOENT') {
		result = spawnSync(process.execPath, [scriptPath, ...args], { stdio: 'inherit' })
	}
	if (result.error) {
		throw result.error
	}
	if (result.status !== 0) {
		throw new Error(`${LOG_PREFIX} ${scriptPath} exited with status ${result.status ?? 'unknown'}.`)
	}
}

function main(): void {
	const options = parseArgs(process.argv.slice(2))
	const targetPlatform = resolveTargetPlatform({
		cliPlatform: options.platform,
		ifEas: options.ifEas,
		env: process.env
	})
	if (!targetPlatform) {
		return
	}

	const mobileDir = resolve(import.meta.dirname, '..')
	const mobilePkgPath = join(mobileDir, 'package.json')
	const mobilePkg = JSON.parse(readFileSync(mobilePkgPath, 'utf8')) as Record<string, unknown>
	const flags = readEnrichedMarkdownFlags(mobilePkg)

	// Resolve from apps/mobile/package.json so Bun's isolated .bun/ store picks
	// the exact copy linked into the mobile app even if multiple peer hashes exist.
	const mobileRequire = createRequire(mobilePkgPath)
	const pkgRoot = dirname(mobileRequire.resolve('react-native-enriched-markdown/package.json'))
	const tasks = buildVendorTasks({
		pkgRoot,
		platform: targetPlatform,
		flags,
		force: options.force
	})

	if (flags.enableMath && targetPlatform === 'all' && process.platform !== 'darwin') {
		console.log(
			`${LOG_PREFIX} Skipping RaTeX iOS XCFramework on ${process.platform} (Apple-only; Android uses Maven ratex-android).`
		)
	}

	if (tasks.length === 0) {
		console.log(`${LOG_PREFIX} No native assets enabled for platform "${targetPlatform}".`)
		return
	}

	console.log(`${LOG_PREFIX} Ensuring assets for platform "${targetPlatform}" in ${pkgRoot}`)
	for (const task of tasks) {
		if (!existsSync(task.scriptPath)) {
			throw new Error(`${LOG_PREFIX} Missing upstream script for ${task.label}: ${task.scriptPath}`)
		}
		// Fail fast before downloading large archives when upstream extractor tools are missing.
		const alreadyPresent =
			!options.force && task.requiredPaths.every((requiredPath) => existsSync(requiredPath))
		if (!alreadyPresent) {
			for (const tool of task.requiredTools ?? []) {
				assertToolAvailable(tool, task.label)
			}
		}
		console.log(`${LOG_PREFIX} Restoring ${task.label}...`)
		runVendorScript(task.scriptPath, task.args)

		// Upstream postinstall.mjs swallows failures and exits 0; verify stamps
		// explicitly here so EAS fails fast instead of inside Gradle or pod install.
		for (const requiredPath of task.requiredPaths) {
			if (!existsSync(requiredPath)) {
				throw new Error(`${LOG_PREFIX} ${task.label} completed without expected artifact: ${requiredPath}`)
			}
		}
	}
	console.log(`${LOG_PREFIX} Native assets ready.`)
}

if (import.meta.main) {
	main()
}

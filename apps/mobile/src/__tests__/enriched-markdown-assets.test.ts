import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import {
	buildVendorTasks,
	parseArgs,
	readEnrichedMarkdownFlags,
	resolveTargetPlatform
} from '../../scripts/fetch-enriched-markdown-assets'

const mobileRoot = resolve(import.meta.dirname, '../..')
const repoRoot = resolve(mobileRoot, '../..')

describe('fetch-enriched-markdown-assets', () => {
	test('parseArgs handles --if-eas, --force, and --platform', () => {
		expect(parseArgs([])).toEqual({ ifEas: false, force: false, platform: undefined })
		expect(parseArgs(['--if-eas', '--force', '--platform', 'android'])).toEqual({
			ifEas: true,
			force: true,
			platform: 'android'
		})
		expect(() => parseArgs(['--platform', 'web'])).toThrow(/Invalid --platform/)
		expect(() => parseArgs(['--unknown'])).toThrow(/Unknown flag/)
	})

	test('resolveTargetPlatform skips non-EAS installs when --if-eas is set', () => {
		expect(resolveTargetPlatform({ cliPlatform: undefined, ifEas: true, env: { CI: 'true' } })).toBeNull()
		expect(
			resolveTargetPlatform({
				cliPlatform: undefined,
				ifEas: true,
				env: { EAS_BUILD: 'true', EAS_BUILD_PLATFORM: 'android' }
			})
		).toBe('android')
		expect(
			resolveTargetPlatform({
				cliPlatform: undefined,
				ifEas: true,
				env: { EAS_BUILD: 'true', EAS_BUILD_PLATFORM: 'ios' }
			})
		).toBe('ios')
		expect(
			resolveTargetPlatform({
				cliPlatform: undefined,
				ifEas: true,
				env: { EAS_BUILD: 'true' }
			})
		).toBe('all')
		expect(
			resolveTargetPlatform({
				cliPlatform: 'ios',
				ifEas: false,
				env: { EAS_BUILD_PLATFORM: 'android' }
			})
		).toBe('ios')
	})

	test('readEnrichedMarkdownFlags defaults both features to true and honors explicit false', () => {
		expect(readEnrichedMarkdownFlags({})).toEqual({
			enableCodeHighlight: true,
			enableMath: true
		})
		expect(
			readEnrichedMarkdownFlags({
				'enriched-markdown': { enableCodeHighlight: false, enableMath: true }
			})
		).toEqual({
			enableCodeHighlight: false,
			enableMath: true
		})
	})

	test('buildVendorTasks skips iOS-only RaTeX XCFramework on Android and non-macOS all runs', () => {
		const pkgRoot = '/tmp/pkg'
		const androidTasks = buildVendorTasks({
			pkgRoot,
			platform: 'android',
			flags: { enableCodeHighlight: true, enableMath: true },
			hostPlatform: 'darwin'
		})
		expect(androidTasks.map((t) => t.label)).toEqual(['tree-sitter grammars'])
		expect(androidTasks[0]?.args).toContain('--from-npm')
		expect(androidTasks[0]?.requiredPaths).toEqual([join(pkgRoot, 'cpp/highlight/vendor/grammars/.stamp')])

		const winAllTasks = buildVendorTasks({
			pkgRoot,
			platform: 'all',
			flags: { enableCodeHighlight: true, enableMath: true },
			hostPlatform: 'win32'
		})
		expect(winAllTasks.map((t) => t.label)).toEqual(['tree-sitter grammars'])

		const macAllTasks = buildVendorTasks({
			pkgRoot,
			platform: 'all',
			flags: { enableCodeHighlight: true, enableMath: true },
			hostPlatform: 'darwin'
		})
		expect(macAllTasks.map((t) => t.label)).toEqual(['tree-sitter grammars', 'RaTeX iOS XCFramework'])

		const iosTasks = buildVendorTasks({
			pkgRoot,
			platform: 'ios',
			flags: { enableCodeHighlight: true, enableMath: true },
			force: true,
			hostPlatform: 'win32'
		})
		expect(iosTasks.map((t) => t.label)).toEqual(['tree-sitter grammars', 'RaTeX iOS XCFramework'])
		expect(iosTasks[0]?.args).toContain('--force')
		expect(iosTasks[1]?.args).toContain('--force')
		expect(iosTasks[1]?.requiredTools).toEqual(['tar', 'unzip'])
		expect(iosTasks[1]?.requiredPaths).toEqual([
			join(pkgRoot, 'ios/vendor/.stamp'),
			join(pkgRoot, 'ios/vendor/RaTeX.xcframework/Info.plist')
		])

		expect(
			buildVendorTasks({
				pkgRoot,
				platform: 'all',
				flags: { enableCodeHighlight: false, enableMath: false },
				hostPlatform: 'darwin'
			})
		).toEqual([])
	})

	test('keeps apps/mobile/package.json as the sole enriched-markdown config block without global trustedDependencies', () => {
		const rootPkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8')) as Record<
			string,
			unknown
		>
		const mobilePkg = JSON.parse(readFileSync(join(mobileRoot, 'package.json'), 'utf8')) as {
			scripts?: Record<string, string>
			'enriched-markdown'?: { enableCodeHighlight?: boolean; enableMath?: boolean }
		}
		const rootScripts = (rootPkg['scripts'] ?? {}) as Record<string, string>
		const trusted = rootPkg['trustedDependencies']

		expect(rootPkg['enriched-markdown']).toBeUndefined()
		expect(Array.isArray(trusted) && trusted.includes('react-native-enriched-markdown')).toBe(false)
		expect(rootScripts['postinstall']).toContain('fetch-enriched-markdown-assets.ts --if-eas')
		expect(mobilePkg['enriched-markdown']).toEqual({
			enableCodeHighlight: true,
			enableMath: true
		})
		expect(mobilePkg.scripts?.['prebuild-a']).toContain('--platform android')
		expect(mobilePkg.scripts?.['prebuild-i']).toContain('--platform ios')
		expect(mobilePkg.scripts?.['prebuild-all']).toContain('--platform all')
	})
})

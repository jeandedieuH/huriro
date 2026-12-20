import { describe, expect, it } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { HURIRO_ELECTRON_FUSES } from './fuses'

const require = createRequire(import.meta.url)
const ROOT = join(import.meta.dir, '../..')

describe('desktop packaging configuration', () => {
	it('after-pack.cjs fuse config matches HURIRO_ELECTRON_FUSES exactly', () => {
		const afterPack = require(join(ROOT, 'scripts/after-pack.cjs')) as {
			HURIRO_FUSES_CONFIG: Record<string, unknown>
			resolvePackagedBinaryPath: (ctx: {
				appOutDir: string
				electronPlatformName: string
				packager: { appInfo: { productFilename: string }; executableName?: string }
			}) => string
		}

		expect(afterPack.HURIRO_FUSES_CONFIG).toEqual(HURIRO_ELECTRON_FUSES)

		expect(
			afterPack.resolvePackagedBinaryPath({
				appOutDir: '/out/mac-arm64',
				electronPlatformName: 'darwin',
				packager: { appInfo: { productFilename: 'Huriro' } }
			})
		).toBe(join('/out/mac-arm64', 'Huriro.app', 'Contents', 'MacOS', 'Huriro'))

		expect(
			afterPack.resolvePackagedBinaryPath({
				appOutDir: '/out/win-unpacked',
				electronPlatformName: 'win32',
				packager: { appInfo: { productFilename: 'Huriro' }, executableName: 'Huriro' }
			})
		).toBe(join('/out/win-unpacked', 'Huriro.exe'))

		expect(
			afterPack.resolvePackagedBinaryPath({
				appOutDir: '/out/linux-unpacked',
				electronPlatformName: 'linux',
				packager: { appInfo: { productFilename: 'Huriro' }, executableName: 'huriro' }
			})
		).toBe(join('/out/linux-unpacked', 'huriro'))
	})

	it('electron-builder.yml configures hardening, protocols, entitlements, and differential updates', () => {
		const yml = readFileSync(join(ROOT, 'electron-builder.yml'), 'utf8')
		const usageDescriptions = JSON.parse(
			readFileSync(join(ROOT, 'build/mac-usage-descriptions.json'), 'utf8')
		) as Record<string, string>

		expect(yml).toContain('appId: xyz.huriro.desktop')
		expect(yml).toContain('asar: true')
		expect(yml).toContain('afterPack: scripts/after-pack.cjs')
		expect(yml).toContain('schemes:\n      - huriro')
		expect(yml).toContain('hardenedRuntime: true')
		expect(yml).toContain('notarize: false')
		expect(yml).toContain('entitlements: build/entitlements.mac.plist')
		expect(yml).toContain('entitlementsInherit: build/entitlements.mac.inherit.plist')
		expect(yml).toContain('verifyUpdateCodeSignature: false')
		expect(yml).toContain('differentialPackage: true')
		expect(yml).toContain('x-scheme-handler/huriro')
		expect(yml).toContain('releaseType: draft')

		for (const [key, value] of Object.entries(usageDescriptions)) {
			expect(yml).toContain(`${key}: ${value}`)
		}
	})

	it('build/icons/icon.png exists with dimensions >= 512x512', () => {
		const iconPath = join(ROOT, 'build/icons/icon.png')
		expect(existsSync(iconPath)).toBe(true)
		const buf = readFileSync(iconPath)
		const width = buf.readUInt32BE(16)
		const height = buf.readUInt32BE(20)
		expect(width).toBeGreaterThanOrEqual(512)
		expect(height).toBeGreaterThanOrEqual(512)
	})
})

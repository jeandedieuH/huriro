import { describe, expect, it } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const BUILD_DIR = resolve(import.meta.dir, '..', '..', 'build')

const REQUIRED_ENTITLEMENTS = [
	'com.apple.security.cs.allow-jit',
	'com.apple.security.cs.allow-unsigned-executable-memory',
	'com.apple.security.device.audio-input',
	'com.apple.security.device.camera',
	'com.apple.security.network.client'
] as const

describe('macOS entitlements and usage descriptions', () => {
	for (const file of ['entitlements.mac.plist', 'entitlements.mac.inherit.plist'] as const) {
		it(`${file} declares required hardened-runtime & media entitlements`, () => {
			const fullPath = resolve(BUILD_DIR, file)
			expect(existsSync(fullPath)).toBe(true)
			const xml = readFileSync(fullPath, 'utf8')
			for (const key of REQUIRED_ENTITLEMENTS) {
				expect(xml).toContain(`<key>${key}</key>`)
				expect(xml).toMatch(new RegExp(`<key>${key.replaceAll('.', '\\.')}</key>\\s*<true/>`))
			}
			// Library validation must stay enabled (false for disable-library-validation).
			expect(xml).toMatch(/<key>com\.apple\.security\.cs\.disable-library-validation<\/key>\s*<false\/>/)
		})
	}

	it('mac-usage-descriptions.json defines camera, microphone, and screen capture strings', () => {
		const fullPath = resolve(BUILD_DIR, 'mac-usage-descriptions.json')
		expect(existsSync(fullPath)).toBe(true)
		const parsed = JSON.parse(readFileSync(fullPath, 'utf8')) as Record<string, unknown>
		for (const key of [
			'NSCameraUsageDescription',
			'NSMicrophoneUsageDescription',
			'NSScreenCaptureUsageDescription'
		] as const) {
			expect(typeof parsed[key]).toBe('string')
			expect((parsed[key] as string).length).toBeGreaterThan(10)
		}
	})
})

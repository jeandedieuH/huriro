import { describe, expect, it } from 'bun:test'
import { FuseV1Options, FuseVersion } from '@electron/fuses'
import { HURIRO_ELECTRON_FUSES } from './fuses'

describe('HURIRO_ELECTRON_FUSES', () => {
	it('pins all six security fuses per desktop-app-plan.md §4.1', () => {
		expect(HURIRO_ELECTRON_FUSES.version).toBe(FuseVersion.V1)
		expect(HURIRO_ELECTRON_FUSES[FuseV1Options.RunAsNode]).toBe(false)
		expect(HURIRO_ELECTRON_FUSES[FuseV1Options.EnableCookieEncryption]).toBe(true)
		expect(HURIRO_ELECTRON_FUSES[FuseV1Options.EnableNodeOptionsEnvironmentVariable]).toBe(false)
		expect(HURIRO_ELECTRON_FUSES[FuseV1Options.EnableNodeCliInspectArguments]).toBe(false)
		expect(HURIRO_ELECTRON_FUSES[FuseV1Options.EnableEmbeddedAsarIntegrityValidation]).toBe(true)
		expect(HURIRO_ELECTRON_FUSES[FuseV1Options.OnlyLoadAppFromAsar]).toBe(true)
	})
})

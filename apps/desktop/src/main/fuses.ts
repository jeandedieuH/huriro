/**
 * Electron Fuses hardening configuration (desktop-app-plan.md §4.1, ADR-0044).
 *
 * Applied at package time before code signing via `scripts/apply-fuses.ts`
 * (or the future `electron-builder` `afterPack` hook in Phase 4).
 */
import { type FuseV1Config, FuseV1Options, FuseVersion, flipFuses } from '@electron/fuses'

export const HURIRO_ELECTRON_FUSES: FuseV1Config = {
	version: FuseVersion.V1,
	[FuseV1Options.RunAsNode]: false,
	[FuseV1Options.EnableCookieEncryption]: true,
	[FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
	[FuseV1Options.EnableNodeCliInspectArguments]: false,
	[FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
	[FuseV1Options.OnlyLoadAppFromAsar]: true
}

/** Flip all Huriro security fuses on a packaged Electron binary. */
export async function applyHuriroFuses(electronBinaryPath: string): Promise<number> {
	return flipFuses(electronBinaryPath, HURIRO_ELECTRON_FUSES)
}

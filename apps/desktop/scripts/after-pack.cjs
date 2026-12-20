/**
 * electron-builder `afterPack` hook: flips all six Huriro Electron security
 * fuses before code signing / notarization (desktop-app-plan.md §4.1).
 *
 * Plain CommonJS so electron-builder loads it directly under Node without
 * requiring a separate TypeScript compilation step.
 */
const { join } = require('node:path')
const { FuseV1Options, FuseVersion, flipFuses } = require('@electron/fuses')

const HURIRO_FUSES_CONFIG = {
	version: FuseVersion.V1,
	[FuseV1Options.RunAsNode]: false,
	[FuseV1Options.EnableCookieEncryption]: true,
	[FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
	[FuseV1Options.EnableNodeCliInspectArguments]: false,
	[FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
	[FuseV1Options.OnlyLoadAppFromAsar]: true
}

/**
 * Resolve the packaged Electron executable path for the target platform.
 */
function resolvePackagedBinaryPath(context) {
	const { appOutDir, electronPlatformName, packager } = context
	const productFilename = packager.appInfo.productFilename
	const executableName = packager.executableName || productFilename

	if (electronPlatformName === 'darwin') {
		return join(appOutDir, `${productFilename}.app`, 'Contents', 'MacOS', productFilename)
	}
	if (electronPlatformName === 'win32') {
		return join(appOutDir, `${executableName}.exe`)
	}
	return join(appOutDir, executableName)
}

/** electron-builder `afterPack` entrypoint. */
async function afterPack(context) {
	const binaryPath = resolvePackagedBinaryPath(context)
	await flipFuses(binaryPath, HURIRO_FUSES_CONFIG)
}

afterPack.HURIRO_FUSES_CONFIG = HURIRO_FUSES_CONFIG
afterPack.resolvePackagedBinaryPath = resolvePackagedBinaryPath

module.exports = afterPack

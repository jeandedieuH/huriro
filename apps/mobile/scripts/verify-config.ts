import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import defineAppConfig from '../app.config'

const root = resolve(import.meta.dirname, '..')
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as { version?: string }
const cfg = defineAppConfig({})

if (cfg.scheme !== 'huriro' || cfg.ios.bundleIdentifier !== 'app.huriro.mobile') {
	throw new Error('Invalid Huriro Expo config metadata')
}
if (cfg.version !== pkg.version) {
	throw new Error(`Expo config version (${cfg.version}) does not match package.json (${pkg.version})`)
}
if (cfg.ios.associatedDomains.some((d) => d.includes('localhost') || d.includes('127.0.0.1'))) {
	throw new Error('iOS associatedDomains must never contain localhost/loopback')
}
if (cfg.ios.infoPlist.ITSAppUsesNonExemptEncryption !== false) {
	throw new Error('Missing ITSAppUsesNonExemptEncryption: false in iOS infoPlist')
}
if (!cfg.ios.infoPlist.NSFaceIDUsageDescription) {
	throw new Error('Missing NSFaceIDUsageDescription in iOS infoPlist')
}
if (cfg.ios.usesAppleSignIn !== true) {
	throw new Error('Expected ios.usesAppleSignIn: true')
}
if (!cfg.android.adaptiveIcon?.foregroundImage) {
	throw new Error('Missing android.adaptiveIcon.foregroundImage')
}
const hasProjectsFilter = cfg.android.intentFilters.some((filter) =>
	filter.data.some((d) => d.pathPrefix === '/projects')
)
if (!hasProjectsFilter) {
	throw new Error('Missing /projects pathPrefix in Android intentFilters')
}

const eas = JSON.parse(readFileSync(resolve(root, 'eas.json'), 'utf8')) as {
	build?: Record<
		string,
		{
			env?: Record<string, string>
			android?: { gradleCommand?: string }
		}
	>
}
const requiredAndroidGradleFlags = [
	'--no-parallel',
	'--max-workers=1',
	'-Pkotlin.compiler.execution.strategy=in-process'
]
for (const profile of ['development', 'preview', 'production']) {
	const entry = eas.build?.[profile]
	if (!entry) {
		throw new Error(`Missing EAS build profile: ${profile}`)
	}
	if (!entry.env?.['EXPO_PUBLIC_API_URL']) {
		throw new Error(`EAS profile "${profile}" must set EXPO_PUBLIC_API_URL`)
	}
	if (entry.env?.['EXPO_PUBLIC_SERVER_URL']) {
		throw new Error(`EAS profile "${profile}" uses deprecated EXPO_PUBLIC_SERVER_URL`)
	}
	const gradleArgs = entry.android?.gradleCommand?.split(/\s+/)
	if (!gradleArgs) {
		throw new Error(`EAS profile "${profile}" must set android.gradleCommand for the Android memory guard`)
	}
	for (const flag of requiredAndroidGradleFlags) {
		if (!gradleArgs.includes(flag)) {
			throw new Error(`EAS profile "${profile}" android.gradleCommand is missing ${flag}`)
		}
	}
}

const iconBuf = readFileSync(resolve(root, 'assets/images/icon.png'))
const pngSig = iconBuf.subarray(0, 8)
const expectedSig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
if (!pngSig.equals(expectedSig)) {
	throw new Error('assets/images/icon.png is not a valid PNG file')
}
const iconWidth = iconBuf.readUInt32BE(16)
const iconHeight = iconBuf.readUInt32BE(20)
const iconColorType = iconBuf[25]
if (iconWidth !== 1024 || iconHeight !== 1024) {
	throw new Error(`App Store icon must be 1024x1024, got ${iconWidth}x${iconHeight}`)
}
if (iconColorType !== 2) {
	throw new Error(`App Store icon must be opaque RGB (colorType=2), got colorType=${iconColorType}`)
}

console.log('apps/mobile configuration verified:', cfg.name, cfg.version)

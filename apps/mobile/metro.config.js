import { resolve } from 'node:path'
import { getDefaultConfig } from 'expo/metro-config'
import { withUniwindConfig } from 'uniwind/metro'

const projectRoot = import.meta.dirname
const monorepoRoot = resolve(projectRoot, '../..')

const config = getDefaultConfig(projectRoot)
config.watchFolders = [monorepoRoot]
config.resolver.nodeModulesPaths = [
	resolve(projectRoot, 'node_modules'),
	resolve(monorepoRoot, 'node_modules')
]

// `lib0` (transitive via yjs) ships a `react-native` export condition for `lib0/webcrypto`
// that hard-requires the abandoned `isomorphic-webcrypto` package — undeclared in lib0 and
// incompatible with Expo (needs `react-native-securerandom` native linking). Metro fails the
// whole bundle at resolution time. Redirect the bare specifier to our shim, which serves
// `getRandomValues` from the OS CSPRNG via src/lib/crypto-polyfill.ts. Native platforms only:
// web resolves lib0's `browser` condition (real WebCrypto) correctly on its own.
// Registered before `withUniwindConfig`, which chains its resolver through this one.
const lib0WebcryptoShimPath = resolve(projectRoot, 'src/lib/lib0-webcrypto-shim.ts')
const upstreamResolveRequest = config.resolver.resolveRequest
config.resolver.resolveRequest = (context, moduleName, platform) => {
	if ((platform === 'android' || platform === 'ios') && moduleName === 'lib0/webcrypto') {
		return { type: 'sourceFile', filePath: lib0WebcryptoShimPath }
	}
	if (upstreamResolveRequest) {
		return upstreamResolveRequest(context, moduleName, platform)
	}
	return context.resolveRequest(context, moduleName, platform)
}

export default withUniwindConfig(config, {
	cssEntryFile: './global.css',
	dtsFile: './src/uniwind-types.d.ts'
})

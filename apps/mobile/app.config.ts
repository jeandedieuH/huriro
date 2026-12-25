import { type ConfigPlugin, withGradleProperties, withProjectBuildGradle } from 'expo/config-plugins'
import pkg from './package.json'

export interface ExpoConfigContext {
	readonly config?: Record<string, unknown>
}

const ANDROID_GRADLE_PROPERTIES: Readonly<Record<string, string>> = {
	// Serialize Gradle tasks across modules.
	'org.gradle.workers.max': '1',
	// EAS exports `-Dorg.gradle.parallel=true` in GRADLE_OPTS; eas.json passes
	// `--no-parallel` on the CLI as well, while this covers local builds.
	'org.gradle.parallel': 'false',
	// Keep the Kotlin compiler inside the build JVM instead of holding a second
	// multi-GB Kotlin daemon alive while Skia's C++ build runs.
	'kotlin.compiler.execution.strategy': 'in-process'
}

const NATIVE_JOB_POOL_MARKER = '// @huriro/gradle-native-pool-guard'

/**
 * `org.gradle.workers.max=1` only serializes Gradle tasks. It does NOT limit
 * the compiler processes Ninja spawns inside a single `buildCMake` task, and
 * `react-native-skia` 2.14 compiles `RNSkManager.cpp` at roughly 3.8 GB RSS.
 * On the 4 vCPU / 16 GB EAS medium worker, Ninja's default parallelism still
 * exhausts memory alongside the 4 GB Gradle daemon and kills it ("Gradle
 * build daemon disappeared unexpectedly").
 *
 * CMake job pools bound Ninja's own compile/link concurrency. Skia gets 2
 * slots (it holds the single heaviest translation unit); every other Android
 * module gets 4. Both tasks and compilers now run in bounded memory.
 */
const NATIVE_JOB_POOL_GUARD = `
${NATIVE_JOB_POOL_MARKER}
gradle.beforeProject { project ->
  ['com.android.application', 'com.android.library'].each { pluginId ->
    project.pluginManager.withPlugin(pluginId) {
      def androidExt = project.extensions.findByName('android')
      if (androidExt != null) {
        def projectPath = project.projectDir.absolutePath.replace(File.separator, '/')
        def nativeJobs = projectPath.contains('/@shopify/react-native-skia/') ? 2 : 4
        androidExt.defaultConfig.externalNativeBuild.cmake.arguments(
          "-DCMAKE_JOB_POOLS=huriro_native=\${nativeJobs}",
          '-DCMAKE_JOB_POOL_COMPILE=huriro_native',
          '-DCMAKE_JOB_POOL_LINK=huriro_native'
        )
      }
    }
  }
}
`

const withAndroidGradleMemoryGuard: ConfigPlugin = (config) => {
	const withProperties = withGradleProperties(config, (gradleConfig) => {
		const keys = new Set(Object.keys(ANDROID_GRADLE_PROPERTIES))
		const properties = gradleConfig.modResults.filter(
			(item) => !(item.type === 'property' && keys.has(item.key))
		)
		for (const [key, value] of Object.entries(ANDROID_GRADLE_PROPERTIES)) {
			properties.push({ type: 'property', key, value })
		}
		gradleConfig.modResults = properties
		return gradleConfig
	})

	return withProjectBuildGradle(withProperties, (buildGradleConfig) => {
		const contents = buildGradleConfig.modResults.contents
		if (!contents.includes(NATIVE_JOB_POOL_MARKER)) {
			buildGradleConfig.modResults.contents = `${contents.trimEnd()}\n${NATIVE_JOB_POOL_GUARD}`
		}
		return buildGradleConfig
	})
}

const DEFAULT_UNIVERSAL_HOST = 'app.huriro.xyz'

function isLoopbackHost(hostname: string): boolean {
	const lower = hostname.toLowerCase()
	return lower === 'localhost' || lower === '127.0.0.1' || lower === '::1' || lower === '0.0.0.0'
}

export default function defineAppConfig({ config }: ExpoConfigContext = {}) {
	const rawApiUrl = process.env['EXPO_PUBLIC_API_URL'] ?? `https://${DEFAULT_UNIVERSAL_HOST}`
	let universalHost = DEFAULT_UNIVERSAL_HOST
	try {
		const candidate = new URL(rawApiUrl).hostname
		if (candidate && !isLoopbackHost(candidate)) {
			universalHost = candidate
		}
	} catch {
		// Fall back to canonical cloud host if unset/invalid during static config evaluation.
	}

	return {
		...config,
		name: 'Huriro',
		slug: 'huriro',
		version: pkg.version,
		scheme: 'huriro',
		orientation: 'portrait',
		icon: './assets/images/icon.png',
		userInterfaceStyle: 'automatic',
		newArchEnabled: true,
		ios: {
			supportsTablet: true,
			bundleIdentifier: 'app.huriro.mobile',
			usesAppleSignIn: true,
			associatedDomains: [`applinks:${universalHost}`],
			infoPlist: {
				ITSAppUsesNonExemptEncryption: false,
				NSCameraUsageDescription: 'Huriro uses your camera during video meetings.',
				NSMicrophoneUsageDescription: 'Huriro uses your microphone during huddles and meetings.',
				NSFaceIDUsageDescription:
					'Huriro uses Face ID to unlock your workspace and authorize sensitive agent actions.'
			},
			privacyManifests: {
				NSPrivacyAccessedAPITypes: [
					{
						NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryUserDefaults',
						NSPrivacyAccessedAPITypeReasons: ['CA92.1']
					},
					{
						NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryFileTimestamp',
						NSPrivacyAccessedAPITypeReasons: ['C617.1']
					},
					{
						NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategorySystemBootTime',
						NSPrivacyAccessedAPITypeReasons: ['35F9.1']
					},
					{
						NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryDiskSpace',
						NSPrivacyAccessedAPITypeReasons: ['E174.1']
					}
				]
			}
		},
		android: {
			package: 'app.huriro.mobile',
			adaptiveIcon: {
				foregroundImage: './assets/images/adaptive-icon.png',
				backgroundColor: '#ffffff'
			},
			permissions: [
				'android.permission.CAMERA',
				'android.permission.RECORD_AUDIO',
				'android.permission.MODIFY_AUDIO_SETTINGS',
				'android.permission.ACCESS_NETWORK_STATE',
				'android.permission.POST_NOTIFICATIONS'
			],
			intentFilters: [
				{
					action: 'VIEW',
					autoVerify: true,
					data: [
						{ scheme: 'https', host: universalHost, pathPrefix: '/inbox' },
						{ scheme: 'https', host: universalHost, pathPrefix: '/tasks' },
						{ scheme: 'https', host: universalHost, pathPrefix: '/projects' },
						{ scheme: 'https', host: universalHost, pathPrefix: '/chat' },
						{ scheme: 'https', host: universalHost, pathPrefix: '/docs' },
						{ scheme: 'https', host: universalHost, pathPrefix: '/databases' },
						{ scheme: 'https', host: universalHost, pathPrefix: '/mail' },
						{ scheme: 'https', host: universalHost, pathPrefix: '/meetings' },
						{ scheme: 'https', host: universalHost, pathPrefix: '/meet' },
						{ scheme: 'https', host: universalHost, pathPrefix: '/share' },
						{ scheme: 'https', host: universalHost, pathPrefix: '/invite' }
					],
					category: ['BROWSABLE', 'DEFAULT']
				}
			]
		},
		plugins: [
			withAndroidGradleMemoryGuard,
			'expo-router',
			'expo-sqlite',
			'expo-secure-store',
			'expo-notifications',
			'expo-apple-authentication',
			[
				'@stream-io/video-react-native-sdk',
				{
					ringing: false,
					enableScreenshare: true
				}
			],
			[
				'expo-splash-screen',
				{
					image: './assets/images/splash.png',
					resizeMode: 'cover',
					backgroundColor: '#ffffff'
				}
			]
		],
		experiments: {
			typedRoutes: true
		},
		extra: {
			apiUrl: rawApiUrl,
			eas: {
				projectId: '80e7bbcc-280c-4ed2-9a84-ca4a1c8e88b1'
			}
		}
	}
}

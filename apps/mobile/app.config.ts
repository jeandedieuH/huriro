import { type ConfigPlugin, withGradleProperties } from 'expo/config-plugins'
import pkg from './package.json'

export interface ExpoConfigContext {
	readonly config?: Record<string, unknown>
}

/**
 * EAS Build's medium Android worker sets `-Dorg.gradle.parallel=true` with 4
 * workers. When every native module (Skia, Worklets, Nitro, Screens, ...) runs
 * its CMake build for all 4 ABIs concurrently, the 16 GB worker runs out of
 * memory and the kernel kills the Gradle daemon ("Gradle build daemon
 * disappeared unexpectedly"). Serialising Gradle task execution keeps one
 * native module/ABI compiling at a time so the build fits in the worker.
 */
const withAndroidGradleMemoryGuard: ConfigPlugin = (config) =>
	withGradleProperties(config, (gradleConfig) => {
		const key = 'org.gradle.workers.max'
		const properties = gradleConfig.modResults.filter(
			(item) => !(item.type === 'property' && item.key === key)
		)
		properties.push({ type: 'property', key, value: '1' })
		gradleConfig.modResults = properties
		return gradleConfig
	})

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
				'android.permission.ACCESS_NETWORK_STATE'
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

export interface ExpoConfigContext {
	readonly config?: Record<string, unknown>
}

export default function defineAppConfig({ config }: ExpoConfigContext = {}) {
	const rawApiUrl = process.env['EXPO_PUBLIC_API_URL'] ?? 'http://localhost:3001'
	let universalHost = 'app.huriro.dev'
	try {
		universalHost = new URL(rawApiUrl).hostname || universalHost
	} catch {
		// Fall back to canonical cloud host if unset/invalid during static config evaluation.
	}

	return {
		...config,
		name: 'Huriro',
		slug: 'huriro',
		version: '1.0.0',
		scheme: 'huriro',
		orientation: 'portrait',
		icon: './assets/images/icon.png',
		userInterfaceStyle: 'automatic',
		newArchEnabled: true,
		ios: {
			supportsTablet: true,
			bundleIdentifier: 'app.huriro.mobile',
			associatedDomains: [`applinks:${universalHost}`],
			infoPlist: {
				NSCameraUsageDescription: 'Huriro uses your camera during video meetings.',
				NSMicrophoneUsageDescription: 'Huriro uses your microphone during huddles and meetings.'
			}
		},
		android: {
			package: 'app.huriro.mobile',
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
						{ scheme: 'https', host: universalHost, pathPrefix: '/issues' },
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
			'expo-router',
			'expo-sqlite',
			'expo-secure-store',
			'expo-notifications',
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

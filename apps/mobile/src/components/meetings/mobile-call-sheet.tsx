import { getPreviewCallBannerCopy, resolveAudioDeviceIdForRoute } from '@huriro/sync-client'
import type { Call, StreamVideoClient } from '@stream-io/video-react-native-sdk'
import Constants from 'expo-constants'
import {
	ChevronDown,
	Headphones,
	Mic,
	MicOff,
	PhoneOff,
	Power,
	Users,
	Video,
	VideoOff,
	Volume2
} from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useMobileRuntime } from '../../lib/runtime-context'
import { useHuriroColors } from '../../lib/theme'
import { type MobileActiveCallSession, useMobileMeetingsStore } from '../../stores/meetings-store'

function isExpoGoRuntime(): boolean {
	return Constants.executionEnvironment === 'storeClient' || Constants.appOwnership === 'expo'
}

interface LiveStreamCallBodyProps {
	readonly session: MobileActiveCallSession
	readonly onLeave: () => void
	readonly onEnd: () => void
	readonly onMinimize: () => void
}

function StreamVideoNativeBody({ session, onLeave, onEnd, onMinimize }: LiveStreamCallBodyProps) {
	const colors = useHuriroColors()
	const muted = useMobileMeetingsStore((s) => s.muted)
	const cameraOff = useMobileMeetingsStore((s) => s.cameraOff)
	const speakerOn = useMobileMeetingsStore((s) => s.speakerOn)
	const setMuted = useMobileMeetingsStore((s) => s.setMuted)
	const setCameraOff = useMobileMeetingsStore((s) => s.setCameraOff)
	const setSpeakerOn = useMobileMeetingsStore((s) => s.setSpeakerOn)

	const [sdk, setSdk] = useState<typeof import('@stream-io/video-react-native-sdk') | null>(null)
	const [client, setClient] = useState<StreamVideoClient | null>(null)
	const [call, setCall] = useState<Call | null>(null)
	const [errorText, setErrorText] = useState<string | null>(null)
	const [deviceError, setDeviceError] = useState<string | null>(null)

	useEffect(() => {
		let cancelled = false
		let joinedCall: Call | null = null

		async function connect() {
			try {
				const mod = await import('@stream-io/video-react-native-sdk')
				if (cancelled) return
				setSdk(mod)

				const streamClient = mod.StreamVideoClient.getOrCreateInstance({
					apiKey: session.apiKey,
					user: {
						id: session.userId,
						...(session.userName ? { name: session.userName } : {})
					},
					token: session.token
				})
				const c = streamClient.call(session.callType, session.callId)
				await c.join({ create: false })
				if (session.tier === 'voice') {
					await c.camera.disable().catch(() => {})
				}
				if (cancelled) {
					await c.leave().catch(() => {})
					return
				}
				joinedCall = c
				setClient(streamClient)
				setCall(c)
			} catch (err) {
				if (!cancelled) {
					setErrorText(err instanceof Error ? err.message : 'Unable to connect Stream call')
				}
			}
		}

		void connect()
		return () => {
			cancelled = true
			if (joinedCall) {
				void joinedCall.leave().catch(() => {})
			}
		}
	}, [
		session.apiKey,
		session.callId,
		session.callType,
		session.tier,
		session.token,
		session.userId,
		session.userName
	])

	async function handleToggleMic() {
		if (!call) return
		const next = !muted
		try {
			// Update local state only after the SDK confirms: a rejected toggle means nothing changed.
			await (next ? call.microphone.disable() : call.microphone.enable())
			setMuted(next)
			setDeviceError(null)
		} catch {
			setDeviceError('Microphone unavailable. Check device permissions, then retry.')
		}
	}

	async function handleToggleCamera() {
		if (session.tier === 'voice' || !call) return
		const next = !cameraOff
		try {
			await (next ? call.camera.disable() : call.camera.enable())
			setCameraOff(next)
			setDeviceError(null)
		} catch {
			setDeviceError('Camera unavailable. Check device permissions, then retry.')
		}
	}

	async function handleToggleSpeaker() {
		const next = !speakerOn
		setSpeakerOn(next)
		if (!sdk) return
		try {
			const status = await sdk.callManager.audioDevices.getStatus()
			const deviceId = resolveAudioDeviceIdForRoute(status.devices, next)
			if (deviceId) sdk.callManager.audioDevices.select(deviceId)
		} catch {
			// Ignore transient native audio route lookup errors.
		}
	}

	if (errorText) {
		return (
			<View className="flex-1 items-center justify-center p-6 gap-4">
				<Text className="text-base font-semibold text-center" style={{ color: colors.foreground }}>
					{errorText}
				</Text>
				<Pressable
					accessibilityRole="button"
					onPress={onLeave}
					className="px-5 py-3 rounded-2xl"
					style={{ backgroundColor: colors.danger }}
				>
					<Text className="text-sm font-semibold" style={{ color: '#ffffff' }}>
						Close
					</Text>
				</Pressable>
			</View>
		)
	}

	if (!sdk || !client || !call) {
		return (
			<View className="flex-1 items-center justify-center p-6 gap-3">
				<Headphones size={32} color={colors.accent} />
				<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
					Connecting to {session.title}...
				</Text>
			</View>
		)
	}

	const { StreamVideo, StreamCall, CallContent } = sdk

	return (
		<StreamVideo client={client}>
			<StreamCall call={call}>
				<View className="flex-1">
					<View className="flex-1">
						{session.tier === 'video' ? (
							<CallContent layout="spotlight" CallControls={null} onHangupCallHandler={onLeave} />
						) : (
							<View className="flex-1 items-center justify-center p-6 gap-4">
								<View
									className="h-24 w-24 rounded-full items-center justify-center border"
									style={{
										backgroundColor: `${colors.accent}18`,
										borderColor: `${colors.accent}40`
									}}
								>
									<Headphones size={38} color={colors.accent} />
								</View>
								<Text className="text-lg font-bold" style={{ color: colors.foreground }}>
									{session.title}
								</Text>
								<Text className="text-xs" style={{ color: colors.muted }}>
									Voice huddle active · Audio encrypted via Stream Edge
								</Text>
							</View>
						)}
					</View>

					{deviceError ? (
						<View
							className="px-4 py-2 border-t"
							style={{ backgroundColor: colors.surface, borderTopColor: colors.border }}
						>
							<Text className="text-xs text-center" style={{ color: colors.danger }}>
								{deviceError}
							</Text>
						</View>
					) : null}

					{/* Bottom call controls bar */}
					<View
						className="px-4 py-4 border-t flex-row items-center justify-around gap-2"
						style={{ backgroundColor: colors.surface, borderTopColor: colors.border }}
					>
						<Pressable
							accessibilityRole="button"
							accessibilityLabel={muted ? 'Unmute microphone' : 'Mute microphone'}
							onPress={() => void handleToggleMic()}
							className="h-12 w-12 rounded-full items-center justify-center border"
							style={{
								backgroundColor: muted ? `${colors.danger}18` : colors.surfaceSecondary,
								borderColor: muted ? colors.danger : colors.border
							}}
						>
							{muted ? (
								<MicOff size={20} color={colors.danger} />
							) : (
								<Mic size={20} color={colors.foreground} />
							)}
						</Pressable>

						{session.tier === 'video' ? (
							<Pressable
								accessibilityRole="button"
								accessibilityLabel={cameraOff ? 'Turn camera on' : 'Turn camera off'}
								onPress={() => void handleToggleCamera()}
								className="h-12 w-12 rounded-full items-center justify-center border"
								style={{
									backgroundColor: cameraOff ? `${colors.danger}18` : colors.surfaceSecondary,
									borderColor: cameraOff ? colors.danger : colors.border
								}}
							>
								{cameraOff ? (
									<VideoOff size={20} color={colors.danger} />
								) : (
									<Video size={20} color={colors.foreground} />
								)}
							</Pressable>
						) : null}

						<Pressable
							accessibilityRole="button"
							accessibilityLabel="Toggle audio route"
							onPress={() => void handleToggleSpeaker()}
							className="h-12 w-12 rounded-full items-center justify-center border"
							style={{
								backgroundColor: speakerOn ? `${colors.accent}18` : colors.surfaceSecondary,
								borderColor: speakerOn ? colors.accent : colors.border
							}}
						>
							<Volume2 size={20} color={speakerOn ? colors.accent : colors.foreground} />
						</Pressable>

						<Pressable
							accessibilityRole="button"
							accessibilityLabel="Minimize call"
							onPress={onMinimize}
							className="h-12 w-12 rounded-full items-center justify-center border"
							style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
						>
							<ChevronDown size={20} color={colors.foreground} />
						</Pressable>

						<Pressable
							accessibilityRole="button"
							accessibilityLabel="Leave call"
							onPress={onLeave}
							className="h-12 px-4 rounded-full flex-row items-center gap-1.5"
							style={{ backgroundColor: colors.danger }}
						>
							<PhoneOff size={18} color="#ffffff" />
							<Text className="text-xs font-bold" style={{ color: '#ffffff' }}>
								Leave
							</Text>
						</Pressable>

						{session.canManage ? (
							<Pressable
								accessibilityRole="button"
								accessibilityLabel="End meeting for all"
								onPress={onEnd}
								className="h-12 w-12 rounded-full items-center justify-center border"
								style={{ backgroundColor: `${colors.danger}18`, borderColor: colors.danger }}
							>
								<Power size={18} color={colors.danger} />
							</Pressable>
						) : null}
					</View>
				</View>
			</StreamCall>
		</StreamVideo>
	)
}

/**
 * Persistent full-screen active call sheet.
 * When `minimized` is true, stays mounted in a zero-size box so WebRTC audio stays live
 * while the user navigates tabs and uses MobileHuddleMiniBar.
 */
export function MobileCallSheet() {
	const insets = useSafeAreaInsets()
	const colors = useHuriroColors()
	const { runtime } = useMobileRuntime()
	const activeCall = useMobileMeetingsStore((s) => s.activeCall)
	const minimized = useMobileMeetingsStore((s) => s.minimized)
	const muted = useMobileMeetingsStore((s) => s.muted)
	const setMinimized = useMobileMeetingsStore((s) => s.setMinimized)
	const setMuted = useMobileMeetingsStore((s) => s.setMuted)
	const leaveActiveCall = useMobileMeetingsStore((s) => s.leaveActiveCall)
	const endActiveCall = useMobileMeetingsStore((s) => s.endActiveCall)

	if (!activeCall || !runtime) return null

	const isPreviewFallback = activeCall.isPreview || isExpoGoRuntime() || !activeCall.apiKey

	function handleLeave() {
		if (!runtime) return
		void leaveActiveCall(runtime.api)
	}

	function handleEnd() {
		if (!runtime) return
		void endActiveCall(runtime.api)
	}

	return (
		<View
			pointerEvents={minimized ? 'none' : 'auto'}
			style={
				minimized
					? { position: 'absolute', width: 0, height: 0, overflow: 'hidden', opacity: 0 }
					: [
							StyleSheet.absoluteFill,
							{
								zIndex: 90,
								backgroundColor: colors.background,
								paddingTop: insets.top,
								paddingBottom: insets.bottom
							}
						]
			}
		>
			{/* Header bar */}
			<View
				className="px-4 py-3 flex-row items-center justify-between border-b"
				style={{ borderBottomColor: colors.border, backgroundColor: colors.surface }}
			>
				<View className="flex-row items-center gap-2 flex-1">
					{activeCall.tier === 'video' ? (
						<Video size={17} color={colors.accent} />
					) : (
						<Headphones size={17} color={colors.accent} />
					)}
					<Text numberOfLines={1} className="text-sm font-bold flex-1" style={{ color: colors.foreground }}>
						{activeCall.title}
					</Text>
				</View>
				<Pressable
					accessibilityRole="button"
					accessibilityLabel="Minimize call to floating bar"
					onPress={() => setMinimized(true)}
					className="px-3 py-1.5 rounded-full border"
					style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
				>
					<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
						Minimize
					</Text>
				</Pressable>
			</View>

			{isPreviewFallback ? (
				<View className="flex-1 items-center justify-between p-6">
					<View className="flex-1 items-center justify-center gap-4">
						<View
							className="h-24 w-24 rounded-full items-center justify-center border"
							style={{
								backgroundColor: `${colors.accent}18`,
								borderColor: `${colors.accent}40`
							}}
						>
							<Users size={36} color={colors.accent} />
						</View>
						<Text className="text-lg font-bold text-center" style={{ color: colors.foreground }}>
							{activeCall.title}
						</Text>
						<Text className="text-xs text-center max-w-xs" style={{ color: colors.muted }}>
							{getPreviewCallBannerCopy(isExpoGoRuntime())}
						</Text>
					</View>

					<View className="flex-row items-center gap-3 pb-4">
						<Pressable
							accessibilityRole="button"
							onPress={() => setMuted(!muted)}
							className="h-12 w-12 rounded-full items-center justify-center border"
							style={{
								backgroundColor: muted ? `${colors.danger}18` : colors.surfaceSecondary,
								borderColor: muted ? colors.danger : colors.border
							}}
						>
							{muted ? (
								<MicOff size={20} color={colors.danger} />
							) : (
								<Mic size={20} color={colors.foreground} />
							)}
						</Pressable>
						<Pressable
							accessibilityRole="button"
							onPress={() => setMinimized(true)}
							className="h-12 px-4 rounded-full items-center justify-center border"
							style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
						>
							<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
								Minimize
							</Text>
						</Pressable>
						<Pressable
							accessibilityRole="button"
							onPress={handleLeave}
							className="h-12 px-5 rounded-full flex-row items-center gap-1.5"
							style={{ backgroundColor: colors.danger }}
						>
							<PhoneOff size={18} color="#ffffff" />
							<Text className="text-xs font-bold" style={{ color: '#ffffff' }}>
								Leave
							</Text>
						</Pressable>
					</View>
				</View>
			) : (
				<StreamVideoNativeBody
					session={activeCall}
					onLeave={handleLeave}
					onEnd={handleEnd}
					onMinimize={() => setMinimized(true)}
				/>
			)}
		</View>
	)
}

/**
 * Lazy-loaded GetStream Video runtime (`React.lazy` boundary — ADR-0039).
 * Kept strictly out of `__root__` initial shell chunks so `check:bundles` stays <= 200 KB gzip.
 */

import { t } from '@huriro/i18n'
import {
	CallingState,
	ParticipantsAudio,
	StreamCall,
	StreamVideo,
	StreamVideoClient,
	useCall,
	useCallStateHooks
} from '@stream-io/video-react-sdk'
import type { StreamCallRuntimeProps } from './stream-call-runtime-types'
import '@stream-io/video-react-sdk/dist/css/styles.css'
import { useEffect, useRef, useState } from 'react'
import {
	setDesktopCallActive,
	subscribeDesktopCallPipAction,
	updateDesktopCallPipState
} from '@/lib/desktop-bridge'
import { normalizeCallDevices } from './call-device-menus'
import { FullStageShell } from './stream-call-full-stage'
import { ParticipantGrid } from './stream-call-participants'
import {
	ConnectingCallShell,
	EndedCallShell,
	FailedCallShell,
	MiniBarShell,
	PreviewStageShell
} from './stream-call-shells'

type StreamCallInstance = ReturnType<StreamVideoClient['call']>
interface CallSession {
	readonly client: StreamVideoClient
	readonly call: StreamCallInstance
}
type ConnectionStatus = 'connecting' | 'failed' | 'connected'

function isOfflinePreview(props: StreamCallRuntimeProps): boolean {
	return props.isPreview === true || props.join.token === 'preview-token'
}

async function disposeSession(session: CallSession): Promise<void> {
	// Order matters: leave the SFU session before tearing down the websocket user.
	await session.call.leave().catch(() => {})
	await session.client.disconnectUser().catch(() => {})
}

export function StreamCallRuntime(props: StreamCallRuntimeProps) {
	const preview = isOfflinePreview(props)
	const [attempt, setAttempt] = useState(0)
	const [session, setSession] = useState<CallSession | null>(null)
	const [status, setStatus] = useState<ConnectionStatus>(preview ? 'connected' : 'connecting')
	const [restoreFocusTo] = useState<HTMLElement | null>(() =>
		typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
			? document.activeElement
			: null
	)

	// Hold OS display-sleep prevention and defer desktop auto-update restarts while in a call.
	useEffect(() => {
		setDesktopCallActive(true)
		return () => {
			setDesktopCallActive(false)
		}
	}, [])

	// biome-ignore lint/correctness/useExhaustiveDependencies: attempt intentionally recreates the SDK session on manual retry.
	useEffect(() => {
		if (preview) {
			setSession(null)
			setStatus('connected')
			return
		}

		let disposed = false
		let resources: CallSession | null = null
		let client: StreamVideoClient | null = null
		let cleanupStarted = false
		setSession(null)
		setStatus('connecting')

		async function cleanupResources() {
			if (cleanupStarted || !resources) return
			cleanupStarted = true
			await disposeSession(resources)
		}

		// StrictMode mounts, cleans up, then mounts again. Deferring construction one
		// microtask lets the first cleanup win before any SDK socket or device setup starts.
		queueMicrotask(() => {
			if (disposed) return
			void (async () => {
				try {
					if (props.join.callCid !== `${props.join.callType}:${props.join.callId}`) {
						throw new Error('Stream call identifier mismatch')
					}
					client = new StreamVideoClient({
						apiKey: props.join.apiKey,
						user: { id: props.join.userId, name: props.join.userName },
						token: props.join.token
					})
					const call = client.call(props.join.callType, props.join.callId)
					resources = { client, call }
					await call.join({ create: false })
					if (disposed) {
						await cleanupResources()
						return
					}
					setSession(resources)
					setStatus('connected')
				} catch {
					if (!resources && client) await client.disconnectUser().catch(() => {})
					await cleanupResources()
					if (!disposed) {
						setSession(null)
						setStatus('failed')
					}
				}
			})()
		})

		return () => {
			disposed = true
			setSession(null)
			void cleanupResources()
		}
	}, [
		attempt,
		preview,
		props.join.apiKey,
		props.join.callCid,
		props.join.callId,
		props.join.callType,
		props.join.token,
		props.join.userId,
		props.join.userName
	])

	function retry() {
		setAttempt((current) => current + 1)
	}

	if (preview) {
		return props.minimized ? (
			<MiniBarShell
				title={props.title}
				tier={props.join.tier}
				participantCount={1}
				statusLabel={t('meetings.status.offline-preview')}
				isOfflinePreview
				onExpand={() => props.onToggleMinimized(false)}
				onLeave={() => void props.onLeave()}
			/>
		) : (
			<PreviewStageShell {...props} restoreFocusTo={restoreFocusTo} />
		)
	}

	if (status === 'failed') {
		return (
			<FailedCallShell
				title={props.title}
				minimized={props.minimized}
				onRetry={retry}
				onLeave={() => void props.onLeave()}
			/>
		)
	}

	if (!session || status === 'connecting') {
		return (
			<ConnectingCallShell
				title={props.title}
				tier={props.join.tier}
				minimized={props.minimized}
				onExpand={() => props.onToggleMinimized(false)}
				onMinimize={() => props.onToggleMinimized(true)}
				restoreFocusTo={restoreFocusTo}
				onLeave={() => void props.onLeave()}
			/>
		)
	}

	return (
		<StreamVideo client={session.client}>
			<StreamCall call={session.call}>
				<ConnectedStreamCall {...props} restoreFocusTo={restoreFocusTo} onConnectionRetry={retry} />
			</StreamCall>
		</StreamVideo>
	)
}

function ConnectedStreamCall(props: StreamCallRuntimeProps & { readonly onConnectionRetry: () => void }) {
	const {
		useCallCallingState,
		useParticipants,
		useRemoteParticipants,
		useMicrophoneState,
		useCameraState,
		useSpeakerState,
		useScreenShareState,
		useIsAutoplayBlocked
	} = useCallStateHooks()
	const call = useCall()
	const participants = useParticipants()
	const remote = useRemoteParticipants()
	const callingState = useCallCallingState()
	const blocked = useIsAutoplayBlocked()
	const mic = useMicrophoneState({ optimisticUpdates: false })
	const camera = useCameraState({ optimisticUpdates: false })
	const speaker = useSpeakerState()
	const share = useScreenShareState({ optimisticUpdates: false })
	const [deviceError, setDeviceError] = useState<string | null>(null)
	const [deviceSwitchPending, setDeviceSwitchPending] = useState<'mic' | 'camera' | null>(null)
	const [callStartedAtMs] = useState(() => Date.now())
	const pipActionHandlersRef = useRef({
		toggleMic: () => {},
		muteMic: () => {},
		unmuteMic: () => {},
		toggleCamera: () => {},
		stopShare: () => {},
		expand: () => {},
		leave: () => {}
	})

	function microphoneFailureMessage(): string {
		return mic.isBrowserPermissionBlocked
			? t('meetings.device.mic-blocked')
			: t('meetings.device.mic-unavailable')
	}

	function cameraFailureMessage(): string {
		return camera.isBrowserPermissionBlocked
			? t('meetings.device.camera-blocked')
			: t('meetings.device.camera-unavailable')
	}

	async function toggleMic() {
		setDeviceError(null)
		try {
			await mic.microphone.toggle()
		} catch {
			setDeviceError(microphoneFailureMessage())
		}
	}

	async function toggleCamera() {
		setDeviceError(null)
		try {
			await camera.camera.toggle()
		} catch {
			setDeviceError(cameraFailureMessage())
		}
	}

	async function toggleScreenShare() {
		setDeviceError(null)
		try {
			await share.screenShare.toggle()
		} catch {
			setDeviceError(t('meetings.device.share-failed'))
		}
	}

	async function selectMicrophone(deviceId: string | undefined) {
		setDeviceError(null)
		setDeviceSwitchPending('mic')
		try {
			await mic.microphone.select(deviceId)
		} catch {
			setDeviceError(microphoneFailureMessage())
		} finally {
			setDeviceSwitchPending(null)
		}
	}

	async function selectCamera(deviceId: string | undefined) {
		setDeviceError(null)
		setDeviceSwitchPending('camera')
		try {
			await camera.camera.select(deviceId)
		} catch {
			setDeviceError(cameraFailureMessage())
		} finally {
			setDeviceSwitchPending(null)
		}
	}

	function selectSpeaker(deviceId: string) {
		setDeviceError(null)
		try {
			speaker.speaker.select(deviceId)
		} catch {
			setDeviceError(t('meetings.device.speaker-unavailable'))
		}
	}

	const microphones = normalizeCallDevices(mic.devices ?? [], 'microphone')
	const cameras = normalizeCallDevices(camera.devices ?? [], 'camera')
	const speakers = normalizeCallDevices(speaker.devices ?? [], 'speaker')

	const cameraAllowed = props.join.capabilities.allowCamera
	const permissionError =
		deviceError ??
		(mic.isBrowserPermissionBlocked
			? t('meetings.device.mic-blocked')
			: mic.error
				? t('meetings.device.mic-unavailable')
				: cameraAllowed && camera.isBrowserPermissionBlocked
					? t('meetings.device.camera-blocked')
					: cameraAllowed && camera.error
						? t('meetings.device.camera-unavailable')
						: null)
	const statusLabel =
		callingState === CallingState.JOINED
			? t('meetings.status.live')
			: callingState === CallingState.RECONNECTING ||
					callingState === CallingState.MIGRATING ||
					callingState === CallingState.OFFLINE
				? t('meetings.status.reconnecting')
				: callingState === CallingState.LEFT
					? t('meetings.status.left')
					: callingState === CallingState.RECONNECTING_FAILED
						? t('meetings.status.reconnect-failed')
						: t('meetings.status.connecting')

	const reconnectFailed = callingState === CallingState.RECONNECTING_FAILED

	// Keep the floating desktop PiP mini-call bar synchronized with GetStream state.
	const activeSpeaker = participants.find((p) => p.isSpeaking) ?? remote[0] ?? participants[0]
	const speakerName = activeSpeaker?.name?.trim() || activeSpeaker?.userId || props.title
	const isVideoCall = props.join.capabilities.allowCamera && (!camera.isMute || !share.isMute)

	pipActionHandlersRef.current = {
		toggleMic: () => {
			void toggleMic()
		},
		muteMic: () => {
			if (!mic.isMute) void toggleMic()
		},
		unmuteMic: () => {
			if (mic.isMute) void toggleMic()
		},
		toggleCamera: () => {
			if (cameraAllowed) void toggleCamera()
		},
		stopShare: () => {
			if (!share.isMute) void toggleScreenShare()
		},
		expand: () => {
			props.onToggleMinimized(false)
		},
		leave: () => {
			void props.onLeave()
		}
	}

	useEffect(() => {
		const isActive = callingState !== CallingState.LEFT
		updateDesktopCallPipState({
			active: isActive,
			title: props.title,
			mode: isVideoCall ? 'video' : 'audio',
			speakerName,
			...(activeSpeaker?.image ? { speakerAvatarUrl: activeSpeaker.image } : {}),
			startedAtMs: callStartedAtMs,
			participantCount: Math.max(1, participants.length),
			isMuted: mic.isMute,
			isCameraOn: !camera.isMute,
			isSharing: !share.isMute,
			canToggleCamera: cameraAllowed,
			statusLabel
		})
	}, [
		activeSpeaker?.image,
		callStartedAtMs,
		callingState,
		camera.isMute,
		cameraAllowed,
		isVideoCall,
		mic.isMute,
		participants.length,
		props.title,
		share.isMute,
		speakerName,
		statusLabel
	])

	useEffect(() => {
		return () => {
			updateDesktopCallPipState({
				active: false,
				title: props.title,
				mode: 'audio',
				participantCount: 0,
				isMuted: true,
				isCameraOn: false,
				isSharing: false,
				canToggleCamera: false
			})
		}
	}, [props.title])

	useEffect(() => {
		return subscribeDesktopCallPipAction((action) => {
			const handlers = pipActionHandlersRef.current
			switch (action) {
				case 'toggle-mute':
					handlers.toggleMic()
					break
				case 'mute':
					handlers.muteMic()
					break
				case 'unmute':
					handlers.unmuteMic()
					break
				case 'toggle-camera':
					handlers.toggleCamera()
					break
				case 'stop-share':
					handlers.stopShare()
					break
				case 'return-to-call':
					handlers.expand()
					break
				case 'leave-call':
					handlers.leave()
					break
			}
		})
	}, [])

	return (
		<>
			{/* Remote audio must survive minimize/expand transitions without duplicating visual tiles. */}
			<ParticipantsAudio participants={remote} />
			{callingState === CallingState.LEFT ? (
				<EndedCallShell
					title={props.title}
					minimized={props.minimized}
					onLeave={() => void props.onLeave()}
				/>
			) : reconnectFailed ? (
				<FailedCallShell
					title={props.title}
					minimized={props.minimized}
					onRetry={props.onConnectionRetry}
					onLeave={() => void props.onLeave()}
				/>
			) : props.minimized ? (
				<MiniBarShell
					title={props.title}
					tier={props.join.tier}
					participantCount={participants.length}
					statusLabel={statusLabel}
					isMuted={mic.isMute}
					isCameraOn={!camera.isMute}
					isSharing={!share.isMute}
					audioBlocked={blocked}
					micPending={mic.isTogglePending}
					cameraPending={camera.isTogglePending}
					sharePending={share.isTogglePending}
					deviceError={permissionError}
					onResumeAudio={() => call?.resumeAudio()}
					onToggleMute={() => void toggleMic()}
					onToggleCamera={props.join.capabilities.allowCamera ? () => void toggleCamera() : undefined}
					onStopShare={!share.isMute ? () => void toggleScreenShare() : undefined}
					onExpand={() => props.onToggleMinimized(false)}
					onLeave={() => void props.onLeave()}
				/>
			) : (
				<FullStageShell
					{...props}
					call={call}
					isMuted={mic.isMute}
					isCameraOn={!camera.isMute}
					isSharing={!share.isMute}
					micPending={mic.isTogglePending || deviceSwitchPending === 'mic'}
					cameraPending={camera.isTogglePending || deviceSwitchPending === 'camera'}
					sharePending={share.isTogglePending}
					microphones={microphones}
					selectedMicrophoneId={mic.selectedDevice}
					speakers={speakers}
					selectedSpeakerId={speaker.selectedDevice}
					speakerSelectionSupported={speaker.isDeviceSelectionSupported}
					cameras={cameras}
					selectedCameraId={camera.selectedDevice}
					participantCount={participants.length}
					callingStateLabel={statusLabel}
					audioBlocked={blocked}
					deviceError={permissionError}
					onToggleMic={() => void toggleMic()}
					onToggleCamera={() => void toggleCamera()}
					onToggleScreenShare={() => void toggleScreenShare()}
					onSelectMicrophone={(deviceId) => void selectMicrophone(deviceId)}
					onSelectCamera={(deviceId) => void selectCamera(deviceId)}
					onSelectSpeaker={selectSpeaker}
					onResumeAudio={() => call?.resumeAudio()}
					stageContent={
						<ParticipantGrid participants={participants} videoEnabled={props.join.capabilities.allowCamera} />
					}
				/>
			)}
		</>
	)
}

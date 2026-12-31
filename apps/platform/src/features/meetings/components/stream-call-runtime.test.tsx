import { activateI18n } from '@huriro/i18n'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { expectNoViolations } from '@/lib/test-setup'
import { StreamCallRuntime } from './stream-call-runtime'
import type { StreamCallRuntimeProps } from './stream-call-runtime-types'

activateI18n('en')

const sdk = vi.hoisted(() => {
	const state = {
		joinReject: true,
		leaveCalls: 0,
		disconnectCalls: 0,
		constructorCalls: 0,
		toggleMic: vi.fn(async () => {
			throw new Error('denied')
		}),
		toggleCamera: vi.fn(async () => undefined),
		toggleScreenShare: vi.fn(async () => undefined),
		selectMic: vi.fn(async (_deviceId: string | undefined) => undefined),
		selectCamera: vi.fn(async (_deviceId: string | undefined) => undefined),
		selectSpeaker: vi.fn((_deviceId: string) => undefined),
		sendReaction: vi.fn(async () => undefined),
		sendCustomEvent: vi.fn(async () => undefined),
		resumeAudio: vi.fn(() => undefined),
		listeners: new Map<string, Set<(event: unknown) => void>>(),
		reactionListener: null as
			| null
			| ((event: { reaction: { type: string; user?: { id?: string; name?: string } } }) => void),
		customListener: null as
			| null
			| ((event: { custom: Record<string, unknown>; user?: { id?: string; name?: string } }) => void),
		screenShareSessionIds: new Set<string>(),
		call: null as null | {
			join: ReturnType<typeof vi.fn>
			leave: ReturnType<typeof vi.fn>
			sendReaction: ReturnType<typeof vi.fn>
			sendCustomEvent: ReturnType<typeof vi.fn>
			resumeAudio: ReturnType<typeof vi.fn>
			on: ReturnType<typeof vi.fn>
		},
		hooks: {
			participants: [] as unknown[],
			remote: [] as unknown[],
			callingState: 'joining',
			blocked: true,
			micMuted: true,
			cameraMuted: true,
			screenMuted: true,
			micTogglePending: false,
			cameraTogglePending: false,
			screenTogglePending: false,
			micPermissionBlocked: false,
			cameraPermissionBlocked: false,
			micDevices: [] as MediaDeviceInfo[],
			selectedMic: undefined as string | undefined,
			cameraDevices: [] as MediaDeviceInfo[],
			selectedCamera: undefined as string | undefined,
			speakerDevices: [] as MediaDeviceInfo[],
			selectedSpeaker: '',
			speakerSelectionSupported: true
		}
	}
	return state
})

vi.mock('@stream-io/video-react-sdk', () => {
	class MockStreamVideoClient {
		constructor() {
			sdk.constructorCalls += 1
		}
		call() {
			return sdk.call
		}
		async disconnectUser() {
			sdk.disconnectCalls += 1
		}
	}
	return {
		StreamVideoClient: MockStreamVideoClient,
		StreamVideo: ({ children }: { children: React.ReactNode }) => <>{children}</>,
		StreamCall: ({ children }: { children: React.ReactNode }) => <>{children}</>,
		ParticipantView: ({
			participant,
			muteAudio,
			trackType
		}: {
			participant: { sessionId?: string }
			muteAudio?: boolean
			trackType?: string
		}) => (
			<div
				data-testid={
					trackType === 'screenShareTrack'
						? `screen-share-${participant.sessionId ?? 'unknown'}`
						: `participant-${participant.sessionId ?? 'unknown'}`
				}
				data-track-type={trackType ?? 'videoTrack'}
			>
				{muteAudio ? null : <span data-testid="participant-inline-audio" />}
			</div>
		),
		ParticipantsAudio: ({ participants }: { participants: unknown[] }) => (
			<div data-testid="participants-audio">{participants.length}</div>
		),
		hasScreenShare: (p: { sessionId?: string }) =>
			Boolean(p?.sessionId && sdk.screenShareSessionIds.has(p.sessionId)),
		hasAudio: () => true,
		useCall: () => sdk.call,
		CallingState: {
			UNKNOWN: 'unknown',
			IDLE: 'idle',
			RINGING: 'ringing',
			JOINING: 'joining',
			JOINED: 'joined',
			LEFT: 'left',
			RECONNECTING: 'reconnecting',
			MIGRATING: 'migrating',
			RECONNECTING_FAILED: 'reconnecting-failed',
			OFFLINE: 'offline'
		},
		useCallStateHooks: () => ({
			useCallCallingState: () => sdk.hooks.callingState,
			useParticipants: () => sdk.hooks.participants,
			useRemoteParticipants: () => sdk.hooks.remote,
			useMicrophoneState: () => ({
				microphone: { toggle: sdk.toggleMic, select: sdk.selectMic },
				devices: sdk.hooks.micDevices,
				selectedDevice: sdk.hooks.selectedMic,
				isMute: sdk.hooks.micMuted,
				isTogglePending: sdk.hooks.micTogglePending,
				isBrowserPermissionBlocked: sdk.hooks.micPermissionBlocked
			}),
			useCameraState: () => ({
				camera: { toggle: sdk.toggleCamera, select: sdk.selectCamera },
				devices: sdk.hooks.cameraDevices,
				selectedDevice: sdk.hooks.selectedCamera,
				isMute: sdk.hooks.cameraMuted,
				isTogglePending: sdk.hooks.cameraTogglePending,
				isBrowserPermissionBlocked: sdk.hooks.cameraPermissionBlocked
			}),
			useSpeakerState: () => ({
				speaker: { select: sdk.selectSpeaker },
				devices: sdk.hooks.speakerDevices,
				selectedDevice: sdk.hooks.selectedSpeaker,
				isDeviceSelectionSupported: sdk.hooks.speakerSelectionSupported,
				volume: 1
			}),
			useScreenShareState: () => ({
				screenShare: { toggle: sdk.toggleScreenShare },
				isMute: sdk.hooks.screenMuted,
				isTogglePending: sdk.hooks.screenTogglePending,
				isBrowserPermissionBlocked: false
			}),
			useIsAutoplayBlocked: () => sdk.hooks.blocked
		})
	}
})

function props(overrides: Partial<StreamCallRuntimeProps> = {}): StreamCallRuntimeProps {
	return {
		join: {
			meetingId: '01950000-0000-7000-8000-000000001001',
			provider: 'getstream',
			apiKey: 'stream-key',
			callType: 'huriro_video',
			callId: 'call-1',
			callCid: 'huriro_video:call-1',
			token: 'token-1',
			userId: 'user-1',
			userName: 'Ada Lovelace',
			expiresAt: new Date(Date.now() + 900_000).toISOString(),
			expiresIn: 900,
			tier: 'video',
			capabilities: {
				callType: 'huriro_video',
				allowAudio: true,
				allowCamera: true,
				allowScreenShare: true,
				allowExternalGuests: true,
				maxCameraHeight: 720,
				maxScreenShareHeight: 1080
			}
		},
		title: 'Planning call',
		minimized: false,
		isHost: false,
		onToggleMinimized: vi.fn(),
		onLeave: vi.fn(),
		...overrides
	}
}

describe('StreamCallRuntime', () => {
	beforeEach(() => {
		sdk.joinReject = true
		sdk.leaveCalls = 0
		sdk.disconnectCalls = 0
		sdk.constructorCalls = 0
		sdk.toggleMic.mockClear()
		sdk.toggleCamera.mockClear()
		sdk.selectMic.mockClear()
		sdk.selectCamera.mockClear()
		sdk.selectSpeaker.mockClear()
		sdk.sendReaction.mockClear()
		sdk.sendCustomEvent.mockClear()
		sdk.resumeAudio.mockClear()
		sdk.listeners.clear()
		sdk.screenShareSessionIds.clear()
		sdk.call = {
			join: vi.fn(async () => {
				if (sdk.joinReject) throw new Error('edge unavailable')
			}),
			leave: vi.fn(async () => {
				sdk.leaveCalls += 1
			}),
			sendReaction: sdk.sendReaction,
			sendCustomEvent: sdk.sendCustomEvent,
			resumeAudio: sdk.resumeAudio,
			on: vi.fn((event: string, listener: (payload: unknown) => void) => {
				const set = sdk.listeners.get(event) ?? new Set()
				set.add(listener)
				sdk.listeners.set(event, set)
				if (event === 'call.reaction_new') {
					sdk.reactionListener = listener as typeof sdk.reactionListener
				}
				if (event === 'custom') {
					sdk.customListener = listener as typeof sdk.customListener
				}
				return () => {
					set.delete(listener)
					if (event === 'call.reaction_new' && sdk.reactionListener === listener) {
						sdk.reactionListener = null
					}
					if (event === 'custom' && sdk.customListener === listener) {
						sdk.customListener = null
					}
				}
			})
		}
		sdk.hooks.participants = [
			{ sessionId: 'remote-1', userId: 'remote-user', name: 'Rae Remote', isSpeaking: false }
		]
		sdk.hooks.remote = sdk.hooks.participants
		sdk.hooks.callingState = 'joined'
		sdk.hooks.blocked = true
		sdk.hooks.micMuted = true
		sdk.hooks.cameraMuted = true
		sdk.hooks.screenMuted = true
		sdk.hooks.micPermissionBlocked = false
		sdk.hooks.cameraPermissionBlocked = false
		sdk.hooks.micTogglePending = false
		sdk.hooks.cameraTogglePending = false
		sdk.hooks.screenTogglePending = false
		sdk.hooks.micDevices = [
			{ deviceId: 'mic-1', kind: 'audioinput', label: 'Built-in Mic', groupId: 'g1', toJSON: () => ({}) },
			{ deviceId: 'mic-2', kind: 'audioinput', label: 'USB Podcast Mic', groupId: 'g2', toJSON: () => ({}) }
		]
		sdk.hooks.selectedMic = 'mic-1'
		sdk.hooks.cameraDevices = [
			{ deviceId: 'cam-1', kind: 'videoinput', label: 'FaceTime Camera', groupId: 'g1', toJSON: () => ({}) },
			{ deviceId: 'cam-2', kind: 'videoinput', label: 'Studio Webcam', groupId: 'g3', toJSON: () => ({}) }
		]
		sdk.hooks.selectedCamera = 'cam-1'
		sdk.hooks.speakerDevices = [
			{ deviceId: 'spk-1', kind: 'audiooutput', label: 'Desk Speakers', groupId: 'g1', toJSON: () => ({}) },
			{ deviceId: 'spk-2', kind: 'audiooutput', label: 'Headphones', groupId: 'g2', toJSON: () => ({}) }
		]
		sdk.hooks.selectedSpeaker = 'spk-1'
		sdk.hooks.speakerSelectionSupported = true
		sdk.reactionListener = null
		sdk.customListener = null
	})

	it('renders the explicit offline preview without touching the SDK', async () => {
		render(<StreamCallRuntime {...props({ isPreview: true })} />)
		expect(await screen.findByText('Offline preview')).toBeInTheDocument()
		expect(sdk.constructorCalls).toBe(0)
		expect(screen.queryByText(/Live/)).not.toBeInTheDocument()
		await expectNoViolations(document.body)
	})

	it('shows Retry after a rejected join instead of fake device state, then connects on retry', async () => {
		render(<StreamCallRuntime {...props()} />)
		expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument()
		expect(screen.queryByRole('button', { name: /Camera/ })).not.toBeInTheDocument()

		sdk.joinReject = false
		fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
		await waitFor(() => expect(screen.getByTestId('participants-audio')).toBeInTheDocument())
		expect(sdk.call?.join).toHaveBeenCalledTimes(2)
	})

	it('keeps one remote-audio sibling mounted while minimized and expanded without duplicating tiles', async () => {
		sdk.joinReject = false
		const view = render(<StreamCallRuntime {...props({ minimized: true })} />)
		const audio = await screen.findByTestId('participants-audio')
		view.rerender(<StreamCallRuntime {...props({ minimized: false })} />)
		await screen.findByTestId('participant-remote-1')
		expect(screen.getByTestId('participants-audio')).toBe(audio)
		expect(screen.getAllByTestId('participant-remote-1')).toHaveLength(1)
		expect(screen.queryByTestId('participant-inline-audio')).not.toBeInTheDocument()
		await expectNoViolations(document.body)
	})

	it('resumes blocked audio synchronously from its click and reports microphone denial accessibly', async () => {
		sdk.joinReject = false
		render(<StreamCallRuntime {...props()} />)
		fireEvent.click(await screen.findByRole('button', { name: 'Enable audio' }))
		expect(sdk.resumeAudio).toHaveBeenCalledTimes(1)

		fireEvent.click(screen.getByRole('button', { name: 'Unmute' }))
		await waitFor(() => expect(sdk.toggleMic).toHaveBeenCalled())
		expect(
			await screen.findByText('Microphone is unavailable. Check that a microphone is connected, then retry.')
		).toBeInTheDocument()
	})

	it('invokes the SDK camera control and exposes camera denial feedback accessibly', async () => {
		sdk.joinReject = false
		sdk.hooks.cameraPermissionBlocked = true
		sdk.toggleCamera.mockRejectedValueOnce(new Error('camera denied'))
		render(<StreamCallRuntime {...props()} />)
		fireEvent.click(await screen.findByRole('button', { name: 'Camera on' }))
		await waitFor(() => expect(sdk.toggleCamera).toHaveBeenCalledTimes(1))
		expect(
			await screen.findByText('Camera permission is blocked or unavailable. Check the device, then retry.')
		).toBeInTheDocument()
	})

	it('omits video controls for voice huddles', async () => {
		sdk.joinReject = false
		const base = props()
		const voice = {
			...base,
			join: {
				...base.join,
				callType: 'huriro_voice' as const,
				callCid: 'huriro_voice:call-1',
				tier: 'voice' as const,
				capabilities: { ...base.join.capabilities, callType: 'huriro_voice' as const, allowCamera: false }
			}
		}
		render(<StreamCallRuntime {...voice} />)
		await screen.findByTestId('participants-audio')
		expect(screen.queryByRole('button', { name: /Camera/ })).not.toBeInTheDocument()
	})

	it('shows actionable microphone feedback inline in the minimized bar', async () => {
		sdk.joinReject = false
		render(<StreamCallRuntime {...props({ minimized: true })} />)
		fireEvent.click(await screen.findByRole('button', { name: 'Unmute' }))
		await waitFor(() => expect(sdk.toggleMic).toHaveBeenCalledTimes(1))
		const status = await screen.findByRole('status')
		expect(status).toHaveTextContent(
			'Microphone is unavailable. Check that a microphone is connected, then retry.'
		)
	})

	it('renders LEFT as a terminal ended state without stale controls or retry', async () => {
		sdk.joinReject = false
		sdk.hooks.callingState = 'left'
		render(<StreamCallRuntime {...props()} />)
		expect(await screen.findByText('Call ended')).toBeInTheDocument()
		expect(screen.queryByRole('button', { name: 'Unmute' })).not.toBeInTheDocument()
		expect(screen.queryByRole('button', { name: /Camera/ })).not.toBeInTheDocument()
		expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
		expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument()
	})

	it('disables mini device controls while SDK operations are pending', async () => {
		sdk.joinReject = false
		sdk.hooks.micTogglePending = true
		sdk.hooks.cameraTogglePending = true
		sdk.hooks.screenTogglePending = true
		sdk.hooks.screenMuted = false
		render(<StreamCallRuntime {...props({ minimized: true })} />)
		expect(await screen.findByRole('button', { name: 'Unmute' })).toBeDisabled()
		expect(screen.getByRole('button', { name: 'Camera on' })).toBeDisabled()
		expect(screen.getByRole('button', { name: 'Stop sharing' })).toBeDisabled()
	})

	it('minimizes the expanded call with Escape', async () => {
		sdk.joinReject = false
		const onToggleMinimized = vi.fn()
		render(<StreamCallRuntime {...props({ onToggleMinimized })} />)
		await screen.findByRole('dialog')
		await new Promise((resolve) => setTimeout(resolve, 0))
		fireEvent.keyDown(document, { key: 'Escape' })
		await waitFor(() => expect(onToggleMinimized).toHaveBeenCalledWith(true))
	})

	it('shows received clap reactions without rendering arbitrary reaction content', async () => {
		sdk.joinReject = false
		render(<StreamCallRuntime {...props()} />)
		await screen.findByTestId('participants-audio')
		expect(sdk.reactionListener).toBeTypeOf('function')
		act(() => {
			sdk.reactionListener?.({ reaction: { type: 'clap' } })
		})
		expect(await screen.findByText('👏')).toBeInTheDocument()
	})

	it('disposes call and client exactly once on unmount', async () => {
		sdk.joinReject = false
		const view = render(<StreamCallRuntime {...props()} />)
		await screen.findByTestId('participants-audio')
		view.unmount()
		await waitFor(() => {
			expect(sdk.leaveCalls).toBe(1)
			expect(sdk.disconnectCalls).toBe(1)
		})
	})

	it('lets users switch microphone and speaker devices from the audio menu', async () => {
		sdk.joinReject = false
		render(<StreamCallRuntime {...props()} />)
		const audioTrigger = await screen.findByRole('button', { name: 'Audio device settings' })
		fireEvent.pointerDown(audioTrigger, { button: 0, ctrlKey: false })

		expect(await screen.findByText('Microphone')).toBeInTheDocument()
		expect(screen.getByText('Speaker')).toBeInTheDocument()
		expect(screen.getByRole('menuitem', { name: 'Built-in Mic' })).toBeInTheDocument()
		expect(screen.getByRole('menuitem', { name: 'Desk Speakers' })).toBeInTheDocument()
		await expectNoViolations(screen.getByRole('menu'))

		fireEvent.click(screen.getByRole('menuitem', { name: 'USB Podcast Mic' }))
		await waitFor(() => expect(sdk.selectMic).toHaveBeenCalledWith('mic-2'))

		fireEvent.pointerDown(audioTrigger, { button: 0, ctrlKey: false })
		fireEvent.click(await screen.findByRole('menuitem', { name: 'Headphones' }))
		expect(sdk.selectSpeaker).toHaveBeenCalledWith('spk-2')
	})

	it('lets users switch camera devices from the camera menu', async () => {
		sdk.joinReject = false
		render(<StreamCallRuntime {...props()} />)
		const cameraTrigger = await screen.findByRole('button', { name: 'Camera device settings' })
		fireEvent.pointerDown(cameraTrigger, { button: 0, ctrlKey: false })

		expect(await screen.findByText('Camera')).toBeInTheDocument()
		fireEvent.click(screen.getByRole('menuitem', { name: 'Studio Webcam' }))
		await waitFor(() => expect(sdk.selectCamera).toHaveBeenCalledWith('cam-2'))
	})

	it('omits the camera device menu for voice huddles while keeping the audio menu', async () => {
		sdk.joinReject = false
		const base = props()
		const voice = {
			...base,
			join: {
				...base.join,
				callType: 'huriro_voice' as const,
				callCid: 'huriro_voice:call-1',
				tier: 'voice' as const,
				capabilities: { ...base.join.capabilities, callType: 'huriro_voice' as const, allowCamera: false }
			}
		}
		render(<StreamCallRuntime {...voice} />)
		expect(await screen.findByRole('button', { name: 'Audio device settings' })).toBeInTheDocument()
		expect(screen.queryByRole('button', { name: 'Camera device settings' })).not.toBeInTheDocument()
	})

	it('omits the speaker section when browser output selection is unsupported', async () => {
		sdk.joinReject = false
		sdk.hooks.speakerSelectionSupported = false
		render(<StreamCallRuntime {...props()} />)
		const audioTrigger = await screen.findByRole('button', { name: 'Audio device settings' })
		fireEvent.pointerDown(audioTrigger, { button: 0, ctrlKey: false })

		expect(await screen.findByText('Microphone')).toBeInTheDocument()
		expect(screen.queryByText('Speaker')).not.toBeInTheDocument()
		expect(screen.queryByRole('menuitem', { name: 'Desk Speakers' })).not.toBeInTheDocument()
	})

	it('reports accessible error feedback when switching microphone, camera, or speaker fails', async () => {
		sdk.joinReject = false
		sdk.selectMic.mockRejectedValueOnce(new Error('mic switch failed'))
		sdk.selectCamera.mockRejectedValueOnce(new Error('camera switch failed'))
		sdk.selectSpeaker.mockImplementationOnce(() => {
			throw new Error('speaker switch failed')
		})
		render(<StreamCallRuntime {...props()} />)

		const audioTrigger = await screen.findByRole('button', { name: 'Audio device settings' })
		fireEvent.pointerDown(audioTrigger, { button: 0, ctrlKey: false })
		fireEvent.click(await screen.findByRole('menuitem', { name: 'USB Podcast Mic' }))
		expect(await screen.findByRole('status')).toHaveTextContent(
			'Microphone is unavailable. Check that a microphone is connected, then retry.'
		)

		const cameraTrigger = screen.getByRole('button', { name: 'Camera device settings' })
		fireEvent.pointerDown(cameraTrigger, { button: 0, ctrlKey: false })
		fireEvent.click(await screen.findByRole('menuitem', { name: 'Studio Webcam' }))
		expect(await screen.findByRole('status')).toHaveTextContent(
			'Camera is unavailable. Check that a camera is connected, then retry.'
		)

		fireEvent.pointerDown(audioTrigger, { button: 0, ctrlKey: false })
		fireEvent.click(await screen.findByRole('menuitem', { name: 'Headphones' }))
		expect(await screen.findByRole('status')).toHaveTextContent(
			'Audio output could not be switched. Check the device, then retry.'
		)
	})

	it('renders shared screen prominently for everyone alongside participant filmstrip', async () => {
		sdk.joinReject = false
		sdk.hooks.participants = [
			{
				sessionId: 'local-1',
				userId: 'user-1',
				name: 'Ada Lovelace',
				isSpeaking: false,
				isLocalParticipant: true
			},
			{ sessionId: 'remote-1', userId: 'remote-user', name: 'Rae Remote', isSpeaking: true }
		]
		sdk.hooks.remote = [sdk.hooks.participants[1]!]
		sdk.screenShareSessionIds.add('remote-1')

		render(<StreamCallRuntime {...props()} />)

		expect(await screen.findByTestId('screen-share-spotlight')).toBeInTheDocument()
		expect(screen.getByText('Rae Remote is sharing their screen')).toBeInTheDocument()
		expect(screen.getByTestId('screen-share-remote-1')).toHaveAttribute('data-track-type', 'screenShareTrack')
		// Camera tiles remain visible in the filmstrip alongside the spotlight.
		expect(screen.getByTestId('participant-local-1')).toBeInTheDocument()
		expect(screen.getByTestId('participant-remote-1')).toBeInTheDocument()
	})

	it('opens the whiteboard prominently for all participants when a shared session starts and closes when stopped', async () => {
		sdk.joinReject = false
		render(
			<StreamCallRuntime
				{...props({
					boardPanel: (boardArgs) => (
						<div data-testid="shared-board-content">
							<span>Board: {boardArgs.activePageId ?? 'none'}</span>
							<span>Presenter: {boardArgs.startedByName ?? 'none'}</span>
						</div>
					)
				})}
			/>
		)
		await screen.findByTestId('participants-audio')
		expect(screen.queryByTestId('shared-board-content')).not.toBeInTheDocument()

		act(() => {
			sdk.customListener?.({
				custom: {
					type: 'huriro.whiteboard.start',
					pageId: '01950000-0000-7000-8000-000000004001',
					title: 'Architecture Diagram',
					startedByUserId: 'remote-user',
					startedByName: 'Rae Remote'
				},
				user: { id: 'remote-user', name: 'Rae Remote' }
			})
		})

		expect(await screen.findByTestId('shared-board-content')).toBeInTheDocument()
		expect(screen.getByText('Board: 01950000-0000-7000-8000-000000004001')).toBeInTheDocument()
		expect(screen.getByText('Presenter: Rae Remote')).toBeInTheDocument()
		expect(screen.getByText('Rae Remote started a whiteboard session')).toBeInTheDocument()

		act(() => {
			sdk.customListener?.({
				custom: {
					type: 'huriro.whiteboard.stop',
					stoppedByUserId: 'remote-user',
					stoppedByName: 'Rae Remote'
				}
			})
		})
		await waitFor(() => expect(screen.queryByTestId('shared-board-content')).not.toBeInTheDocument())
	})

	it('provides a multi-icon reaction picker and ignores non-allowlisted reaction payloads', async () => {
		sdk.joinReject = false
		render(<StreamCallRuntime {...props()} />)
		await screen.findByTestId('participants-audio')

		fireEvent.click(screen.getByRole('button', { name: 'React' }))
		const rocketButton = await screen.findByRole('button', { name: 'Rocket' })
		fireEvent.click(rocketButton)

		await waitFor(() => expect(sdk.sendReaction).toHaveBeenCalledWith({ type: 'rocket', emoji_code: '🚀' }))
		expect(await screen.findByTestId('floating-reactions-overlay')).toHaveTextContent('🚀')

		// Untrusted reaction types never reach the DOM.
		sdk.reactionListener?.({ reaction: { type: '<script>alert(1)</script>' } })
		expect(screen.queryByText(/<script>/)).not.toBeInTheDocument()
	})

	it('supports raising and lowering hands with FIFO queue ordering and host lower-all control', async () => {
		sdk.joinReject = false
		render(<StreamCallRuntime {...props({ isHost: true })} />)
		await screen.findByTestId('participants-audio')

		fireEvent.click(screen.getByRole('button', { name: 'Raise hand' }))
		expect(sdk.sendCustomEvent).toHaveBeenCalledWith(
			expect.objectContaining({
				type: 'huriro.hand.raise',
				userId: 'user-1',
				userName: 'Ada Lovelace'
			})
		)
		expect(screen.getByRole('button', { name: 'Lower hand' })).toHaveAttribute('aria-pressed', 'true')

		// Remote participant raises hand as well.
		act(() => {
			sdk.customListener?.({
				custom: {
					type: 'huriro.hand.raise',
					userId: 'remote-user',
					userName: 'Rae Remote',
					raisedAt: Date.now() + 500
				}
			})
		})

		const queueTrigger = await screen.findByRole('button', { name: 'Raised hands' })
		expect(queueTrigger).toHaveTextContent('2 raised')
		fireEvent.click(queueTrigger)

		const lowerAllBtn = await screen.findByRole('button', { name: 'Lower all hands' })
		expect(screen.getAllByText('Rae Remote').length).toBeGreaterThanOrEqual(2)
		fireEvent.click(lowerAllBtn)
		expect(sdk.sendCustomEvent).toHaveBeenCalledWith(
			expect.objectContaining({ type: 'huriro.hand.lower_all', byUserId: 'user-1' })
		)
		await waitFor(() =>
			expect(screen.queryByRole('button', { name: 'Raised hands' })).not.toBeInTheDocument()
		)
	})

	it('shows unread chat badge and notification when closed, clears on open, and sends file attachments', async () => {
		sdk.joinReject = false
		const onSendChat = vi.fn(async (bodyText: string, attachmentFileIds?: readonly string[]) => ({
			id: '01950000-0000-7000-8000-000000009002',
			meetingId: '01950000-0000-7000-8000-000000001001',
			senderUserId: 'user-1',
			senderName: 'Ada Lovelace',
			bodyText,
			attachments: (attachmentFileIds ?? []).map((fileId) => ({
				fileId,
				filename: 'spec.pdf',
				contentType: 'application/pdf',
				byteSize: 2048,
				scanStatus: 'clean' as const,
				downloadUrl: `/api/v1/files/${fileId}/download`
			})),
			createdAt: new Date().toISOString()
		}))
		const onUploadChatFile = vi.fn(async (file: File) => ({
			id: '01950000-0000-7000-8000-000000009999',
			workspaceId: '01950000-0000-7000-8000-000000000001',
			uploadedBy: 'user-1',
			filename: file.name,
			contentType: file.type || 'application/pdf',
			declaredContentType: file.type || 'application/pdf',
			byteSize: file.size,
			checksum: 'abc',
			scanStatus: 'clean' as const,
			scanDetail: null,
			reencoded: false,
			createdAt: new Date().toISOString(),
			scannedAt: new Date().toISOString(),
			promotedAt: new Date().toISOString()
		}))

		const baseProps = props({
			isLinkedToConversation: true,
			chatMessages: [],
			onSendChat,
			onUploadChatFile
		})
		const view = render(<StreamCallRuntime {...baseProps} />)
		await screen.findByTestId('participants-audio')

		// Incoming foreign chat message while chat drawer is closed increments badge & shows toast.
		view.rerender(
			<StreamCallRuntime
				{...baseProps}
				chatMessages={[
					{
						id: '01950000-0000-7000-8000-000000009001',
						meetingId: '01950000-0000-7000-8000-000000001001',
						senderUserId: 'remote-user',
						senderName: 'Rae Remote',
						bodyText: 'Check out the slide deck',
						attachments: [],
						createdAt: new Date().toISOString()
					}
				]}
			/>
		)

		expect(await screen.findByTestId('meeting-chat-unread-badge')).toHaveTextContent('1')
		expect(screen.getByText('New message from Rae Remote')).toBeInTheDocument()

		// Opening chat clears the unread badge and shows synced-to-thread indicator.
		fireEvent.click(screen.getByRole('button', { name: /^Chat/ }))
		await waitFor(() => expect(screen.queryByTestId('meeting-chat-unread-badge')).not.toBeInTheDocument())
		expect(screen.getByText('Synced to thread')).toBeInTheDocument()

		// Attach a file and send.
		const fileInput = screen.getByLabelText('Attach file', { selector: 'input[type="file"]' })
		const pdf = new File(['hello'], 'spec.pdf', { type: 'application/pdf' })
		fireEvent.change(fileInput, { target: { files: [pdf] } })
		await waitFor(() => expect(onUploadChatFile).toHaveBeenCalledTimes(1))
		expect(await screen.findByText('spec.pdf')).toBeInTheDocument()

		fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
		await waitFor(() => expect(onSendChat).toHaveBeenCalledWith('', ['01950000-0000-7000-8000-000000009999']))
	})
})

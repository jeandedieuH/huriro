import { activateI18n } from '@huriro/i18n'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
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
		sendReaction: vi.fn(async () => undefined),
		resumeAudio: vi.fn(() => undefined),
		reactionListener: null as null | ((event: { reaction: { type: string } }) => void),
		call: null as null | {
			join: ReturnType<typeof vi.fn>
			leave: ReturnType<typeof vi.fn>
			sendReaction: ReturnType<typeof vi.fn>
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
			cameraPermissionBlocked: false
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
			muteAudio
		}: {
			participant: { sessionId?: string }
			muteAudio?: boolean
		}) => (
			<div data-testid={`participant-${participant.sessionId ?? 'unknown'}`}>
				{muteAudio ? null : <span data-testid="participant-inline-audio" />}
			</div>
		),
		ParticipantsAudio: ({ participants }: { participants: unknown[] }) => (
			<div data-testid="participants-audio">{participants.length}</div>
		),
		hasScreenShare: () => false,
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
				microphone: { toggle: sdk.toggleMic },
				isMute: sdk.hooks.micMuted,
				isTogglePending: sdk.hooks.micTogglePending,
				isBrowserPermissionBlocked: sdk.hooks.micPermissionBlocked
			}),
			useCameraState: () => ({
				camera: { toggle: sdk.toggleCamera },
				isMute: sdk.hooks.cameraMuted,
				isTogglePending: sdk.hooks.cameraTogglePending,
				isBrowserPermissionBlocked: sdk.hooks.cameraPermissionBlocked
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
		sdk.sendReaction.mockClear()
		sdk.resumeAudio.mockClear()
		sdk.call = {
			join: vi.fn(async () => {
				if (sdk.joinReject) throw new Error('edge unavailable')
			}),
			leave: vi.fn(async () => {
				sdk.leaveCalls += 1
			}),
			sendReaction: sdk.sendReaction,
			resumeAudio: sdk.resumeAudio,
			on: vi.fn((_event: string, listener: (event: { reaction: { type: string } }) => void) => {
				sdk.reactionListener = listener
				return () => {
					sdk.reactionListener = null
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
		sdk.reactionListener = null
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
		sdk.reactionListener?.({ reaction: { type: 'clap' } })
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
})

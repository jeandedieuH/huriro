import type { ChatChannelDto, ChatMessageDto, FileDto } from '@huriro/contracts'
import { activateI18n, t } from '@huriro/i18n'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { expectNoViolations } from '@/lib/test-setup'
import { MessageComposer, type MessageComposerProps } from '../message-composer'
import {
	buildClipFilename,
	buildMediaConstraints,
	clipExtensionForMime,
	DEFAULT_DEVICE_VALUE,
	extractMediaDevices,
	formatClipDuration,
	mapMediaErrorToKey,
	normalizeClipMimeType,
	readPreferredDeviceId,
	selectSupportedClipMimeType,
	writePreferredDeviceId
} from './media-clip-utils'

activateI18n('en')

const WORKSPACE_ID = '0190a0b1-0000-7000-8000-000000000001'
const USER_ID = '0190a0b1-0000-7000-8000-000000000002'

function makeFileDto(overrides: Partial<FileDto> = {}): FileDto {
	return {
		id: '0190a0b1-0000-7000-8000-000000009001',
		workspaceId: WORKSPACE_ID,
		uploadedBy: USER_ID,
		filename: 'notes.txt',
		contentType: 'text/plain',
		declaredContentType: 'text/plain',
		byteSize: 2048,
		checksum: 'abc',
		scanStatus: 'clean',
		scanDetail: null,
		reencoded: false,
		createdAt: '2026-11-28T10:00:00Z',
		scannedAt: '2026-11-28T10:00:01Z',
		promotedAt: '2026-11-28T10:00:01Z',
		...overrides
	}
}

function makeDevice(
	kind: 'videoinput' | 'audioinput' | 'audiooutput',
	deviceId: string,
	label: string
): MediaDeviceInfo {
	return {
		kind,
		deviceId,
		label,
		groupId: `group-${deviceId}`,
		toJSON: () => ({})
	} as MediaDeviceInfo
}

const DEFAULT_CAMERAS: MediaDeviceInfo[] = [
	makeDevice('videoinput', 'cam-droidcam', 'DroidCam Source 3'),
	makeDevice('videoinput', 'cam-hd', 'HD Webcam')
]

const DEFAULT_MICS: MediaDeviceInfo[] = [
	makeDevice('audioinput', 'mic-1', 'Built-in Microphone'),
	makeDevice('audioinput', 'mic-2', 'USB Studio Mic')
]

const SAMPLE_CHANNELS: ChatChannelDto[] = [
	{
		id: '0190a0b1-0000-7000-8000-000000000101',
		workspaceId: WORKSPACE_ID,
		kind: 'public',
		name: 'daily-updates',
		topic: 'Daily catchup',
		lastMsgSeq: 1,
		lastRev: 1,
		createdBy: USER_ID,
		archivedAt: null,
		createdAt: '2026-11-28T09:00:00Z',
		updatedAt: '2026-11-28T09:00:00Z',
		version: 1,
		unreadCount: 0,
		hasUnread: false,
		mentionCount: 0,
		muted: false,
		lastReadSeq: 1,
		isMember: true,
		memberCount: 2
	}
]

function renderComposer(overrides: Partial<MessageComposerProps> = {}) {
	const props: MessageComposerProps = {
		placeholder: 'Message #daily-updates',
		channelKey: 'chan-1',
		channels: SAMPLE_CHANNELS,
		members: [{ principalId: USER_ID, displayName: 'Hagena Jado', email: 'hagena@huriro.local' }],
		onSend: vi.fn().mockResolvedValue(undefined),
		onSchedule: vi.fn().mockResolvedValue(undefined),
		onUploadFile: vi.fn(async (file: File) =>
			makeFileDto({
				id: `file-${file.name}`,
				filename: file.name,
				contentType: file.type || 'application/octet-stream',
				declaredContentType: file.type || 'application/octet-stream',
				byteSize: file.size || 128
			})
		),
		onOpenPollDialog: vi.fn(),
		...overrides
	}
	return { ...render(<MessageComposer {...props} />), props }
}

interface MockTrack {
	readonly kind: 'audio' | 'video'
	enabled: boolean
	stop: ReturnType<typeof vi.fn>
	getSettings: () => { readonly deviceId: string }
}

const originalMediaDevicesDescriptor = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices')
const originalMediaRecorder = globalThis.MediaRecorder
const originalCreateObjectURL = URL.createObjectURL
const originalRevokeObjectURL = URL.revokeObjectURL

function extractRequestedDeviceId(
	constraint: boolean | MediaTrackConstraints | undefined
): string | undefined {
	if (!constraint || typeof constraint !== 'object') return undefined
	const raw = constraint.deviceId
	if (typeof raw === 'string') return raw
	if (raw && typeof raw === 'object' && 'exact' in raw && typeof raw.exact === 'string') {
		return raw.exact
	}
	return undefined
}

function installMockMediaCapture(options?: {
	readonly mimeType?: string
	readonly cameras?: readonly MediaDeviceInfo[]
	readonly microphones?: readonly MediaDeviceInfo[]
	readonly failFirstWith?: Error
}) {
	const cameras = options?.cameras ?? DEFAULT_CAMERAS
	const microphones = options?.microphones ?? DEFAULT_MICS
	const stoppedTracks: string[] = []
	const activeAudioTracks: MockTrack[] = []
	let remainingFailures = options?.failFirstWith ? 1 : 0

	const makeTrack = (kind: 'audio' | 'video', deviceId: string): MockTrack => ({
		kind,
		enabled: true,
		stop: vi.fn(() => {
			stoppedTracks.push(kind)
		}),
		getSettings: () => ({ deviceId })
	})

	const getUserMedia = vi.fn(async (constraints: MediaStreamConstraints) => {
		if (remainingFailures > 0 && options?.failFirstWith) {
			remainingFailures -= 1
			throw options.failFirstWith
		}

		const tracks: MockTrack[] = []
		if (constraints.video) {
			const requestedVideoId = extractRequestedDeviceId(constraints.video) ?? cameras[0]?.deviceId ?? 'cam-1'
			tracks.push(makeTrack('video', requestedVideoId))
		}
		if (constraints.audio) {
			const requestedAudioId =
				extractRequestedDeviceId(constraints.audio) ?? microphones[0]?.deviceId ?? 'mic-1'
			const audioTrack = makeTrack('audio', requestedAudioId)
			activeAudioTracks.push(audioTrack)
			tracks.push(audioTrack)
		}

		return {
			getTracks: () => tracks,
			getAudioTracks: () => tracks.filter((tItem) => tItem.kind === 'audio'),
			getVideoTracks: () => tracks.filter((tItem) => tItem.kind === 'video')
		} as unknown as MediaStream
	})

	const enumerateDevices = vi.fn(async () => [...cameras, ...microphones])
	const addEventListener = vi.fn()
	const removeEventListener = vi.fn()

	Object.defineProperty(navigator, 'mediaDevices', {
		configurable: true,
		value: {
			getUserMedia,
			enumerateDevices,
			addEventListener,
			removeEventListener
		}
	})

	const instances: MockRecorder[] = []
	class MockRecorder {
		static isTypeSupported = vi.fn(() => true)
		state: 'inactive' | 'recording' | 'paused' = 'inactive'
		mimeType: string
		ondataavailable: ((ev: BlobEvent) => void) | null = null
		onstop: (() => void) | null = null
		onerror: (() => void) | null = null

		constructor(_stream: MediaStream, opts?: MediaRecorderOptions) {
			this.mimeType = options?.mimeType ?? opts?.mimeType ?? 'audio/webm'
			instances.push(this)
		}

		start() {
			this.state = 'recording'
		}

		pause() {
			this.state = 'paused'
		}

		resume() {
			this.state = 'recording'
		}

		stop() {
			this.state = 'inactive'
			this.ondataavailable?.({ data: new Blob(['mock-media-bytes'], { type: this.mimeType }) } as BlobEvent)
			this.onstop?.()
		}
	}

	globalThis.MediaRecorder = MockRecorder as unknown as typeof MediaRecorder
	URL.createObjectURL = vi.fn(() => 'blob:mock-clip-url')
	URL.revokeObjectURL = vi.fn()

	return { getUserMedia, enumerateDevices, instances, stoppedTracks, activeAudioTracks }
}

afterEach(() => {
	cleanup()
	writePreferredDeviceId('videoinput', DEFAULT_DEVICE_VALUE)
	writePreferredDeviceId('audioinput', DEFAULT_DEVICE_VALUE)
	if (originalMediaDevicesDescriptor) {
		Object.defineProperty(navigator, 'mediaDevices', originalMediaDevicesDescriptor)
	} else {
		Reflect.deleteProperty(navigator, 'mediaDevices')
	}
	globalThis.MediaRecorder = originalMediaRecorder
	URL.createObjectURL = originalCreateObjectURL
	URL.revokeObjectURL = originalRevokeObjectURL
	vi.restoreAllMocks()
})

describe('media-clip-utils', () => {
	it('selects supported mime types, normalizes codecs, builds filenames, formats durations, and maps errors', () => {
		expect(selectSupportedClipMimeType('video', (m) => m === 'video/mp4')).toBe('video/mp4')
		expect(selectSupportedClipMimeType('audio', () => false)).toBe('audio/webm')
		expect(normalizeClipMimeType('audio/webm;codecs=opus', 'audio')).toBe('audio/webm')
		expect(normalizeClipMimeType('', 'video')).toBe('video/webm')
		expect(clipExtensionForMime('audio/mp4')).toBe('m4a')
		expect(clipExtensionForMime('video/mp4')).toBe('mp4')
		expect(clipExtensionForMime('audio/webm')).toBe('webm')

		const stampDate = new Date(2026, 10, 28, 9, 5, 3)
		expect(buildClipFilename('audio', 'audio/webm', stampDate)).toBe('audio-clip-20261128-090503.webm')
		expect(formatClipDuration(0)).toBe('00:00')
		expect(formatClipDuration(75)).toBe('01:15')

		expect(mapMediaErrorToKey(Object.assign(new Error('denied'), { name: 'NotAllowedError' }), 'audio')).toBe(
			'chat.clip.error.permission-audio'
		)
		expect(mapMediaErrorToKey(Object.assign(new Error('missing'), { name: 'NotFoundError' }), 'video')).toBe(
			'chat.clip.error.not-found-video'
		)
		expect(mapMediaErrorToKey(Object.assign(new Error('busy'), { name: 'NotReadableError' }), 'audio')).toBe(
			'chat.clip.error.busy'
		)
	})

	it('extracts deduplicated input devices, builds exact device constraints, and persists preferences', () => {
		const rawDevices = [
			makeDevice('videoinput', '', 'Empty Before Permission'),
			makeDevice('videoinput', DEFAULT_DEVICE_VALUE, 'Reserved Sentinel'),
			makeDevice('videoinput', 'cam-1', 'DroidCam Source 3'),
			makeDevice('videoinput', 'cam-1', 'Duplicate Cam'),
			makeDevice('videoinput', 'cam-2', '   '),
			makeDevice('audioinput', 'mic-1', 'USB Studio Mic'),
			makeDevice('audiooutput', 'spk-1', 'Speakers')
		]

		expect(extractMediaDevices(rawDevices, 'videoinput', (n) => `Camera ${n}`)).toEqual([
			{ deviceId: 'cam-1', label: 'DroidCam Source 3' },
			{ deviceId: 'cam-2', label: 'Camera 2' }
		])
		expect(extractMediaDevices(rawDevices, 'audioinput', (n) => `Mic ${n}`)).toEqual([
			{ deviceId: 'mic-1', label: 'USB Studio Mic' }
		])

		expect(buildMediaConstraints('audio')).toEqual({ audio: true })
		expect(buildMediaConstraints('audio', { audioDeviceId: 'mic-2' })).toEqual({
			audio: { deviceId: { exact: 'mic-2' } }
		})
		expect(buildMediaConstraints('video')).toEqual({ video: { facingMode: 'user' }, audio: true })
		expect(buildMediaConstraints('video', { videoDeviceId: 'cam-hd', audioDeviceId: 'mic-2' })).toEqual({
			video: { deviceId: { exact: 'cam-hd' } },
			audio: { deviceId: { exact: 'mic-2' } }
		})

		expect(readPreferredDeviceId('videoinput')).toBe(DEFAULT_DEVICE_VALUE)
		writePreferredDeviceId('videoinput', 'cam-hd')
		expect(readPreferredDeviceId('videoinput')).toBe('cam-hd')
		writePreferredDeviceId('videoinput', DEFAULT_DEVICE_VALUE)
		expect(readPreferredDeviceId('videoinput')).toBe(DEFAULT_DEVICE_VALUE)
	})
})

describe('MessageComposer', () => {
	it('stays cleared after send while the parent draft value is still stale', async () => {
		const { props } = renderComposer({ initialDraftText: 'Saved draft', onDraftChange: vi.fn() })
		const input = screen.getByPlaceholderText('Message #daily-updates') as HTMLTextAreaElement
		expect(input).toHaveValue('Saved draft')

		fireEvent.click(screen.getByRole('button', { name: t('chat.composer.send') }))
		await waitFor(() => {
			expect(props.onSend).toHaveBeenCalledWith('Saved draft', [])
		})

		// Draft deletion reaches the parent asynchronously; the composer must not hydrate the stale value back.
		await act(async () => {
			await Promise.resolve()
		})
		expect(input).toHaveValue('')
	})

	it('hydrates a late-arriving draft before the user edits the composer', async () => {
		const { props, rerender } = renderComposer()
		const input = screen.getByPlaceholderText('Message #daily-updates') as HTMLTextAreaElement

		rerender(<MessageComposer {...props} initialDraftText="Late draft" />)
		await waitFor(() => {
			expect(input).toHaveValue('Late draft')
		})
	})

	it('does not hydrate a stale draft after the user clears the composer manually', async () => {
		renderComposer({ initialDraftText: 'Saved draft', onDraftChange: vi.fn() })
		const input = screen.getByPlaceholderText('Message #daily-updates') as HTMLTextAreaElement

		fireEvent.change(input, { target: { value: '', selectionStart: 0 } })
		await act(async () => {
			await Promise.resolve()
		})
		expect(input).toHaveValue('')
	})

	it('supports formatting toggle, mention/slash autocomplete buttons, split send/schedule, and zero axe violations', async () => {
		const { container, props } = renderComposer()

		const formattingToggle = screen.getByRole('button', { name: t('chat.composer.toggle-formatting') })
		expect(formattingToggle).toHaveAttribute('aria-pressed', 'true')
		expect(screen.getByRole('button', { name: t('chat.composer.bold') })).toBeInTheDocument()

		fireEvent.click(formattingToggle)
		expect(formattingToggle).toHaveAttribute('aria-pressed', 'false')
		expect(screen.queryByRole('button', { name: t('chat.composer.bold') })).not.toBeInTheDocument()

		fireEvent.click(formattingToggle)
		expect(screen.getByRole('button', { name: t('chat.composer.bold') })).toBeInTheDocument()

		// Mention button inserts @ and opens autocomplete
		fireEvent.click(screen.getByRole('button', { name: t('chat.composer.mention') }))
		const listbox = await screen.findByRole('listbox')
		expect(within(listbox).getByRole('option', { name: /@HagenaJado/ })).toBeInTheDocument()
		fireEvent.click(within(listbox).getByRole('option', { name: /@channel/ }))

		// Slash button inserts / on a new line / fresh prompt
		const input = screen.getByPlaceholderText('Message #daily-updates') as HTMLTextAreaElement
		fireEvent.change(input, { target: { value: '', selectionStart: 0 } })
		fireEvent.click(screen.getByRole('button', { name: t('chat.composer.slash-commands') }))
		const slashListbox = await screen.findByRole('listbox')
		expect(within(slashListbox).getByRole('option', { name: /\/poll/ })).toBeInTheDocument()

		// Schedule trigger remains accessible alongside Send
		fireEvent.change(input, { target: { value: 'Daily summary ready', selectionStart: 19 } })
		fireEvent.click(screen.getByRole('button', { name: t('chat.composer.schedule') }))
		fireEvent.click(await screen.findByRole('button', { name: t('chat.schedule.1h') }))
		await waitFor(() => {
			expect(props.onSchedule).toHaveBeenCalled()
		})

		await expectNoViolations(container)
	})

	it('stages and removes uploaded files via file input and drag-and-drop cleanly', async () => {
		const { container, props } = renderComposer()

		const hiddenInput = container.querySelector('input[type="file"]') as HTMLInputElement
		expect(hiddenInput).toHaveAttribute('aria-hidden', 'true')
		const txtFile = new File(['hello'], 'notes.txt', { type: 'text/plain' })
		fireEvent.change(hiddenInput, { target: { files: [txtFile] } })

		await waitFor(() => {
			expect(screen.getByText('notes.txt')).toBeInTheDocument()
		})
		await expectNoViolations(container)

		fireEvent.click(screen.getByRole('button', { name: 'Remove notes.txt' }))
		expect(screen.queryByText('notes.txt')).not.toBeInTheDocument()

		// Drag & drop upload
		const dropZone = screen.getByRole('region', { name: 'Message #daily-updates' })
		const imgFile = new File(['png-bytes'], 'mockup.png', { type: 'image/png' })
		URL.createObjectURL = vi.fn(() => 'blob:mock-image-url')
		URL.revokeObjectURL = vi.fn()

		fireEvent.dragOver(dropZone)
		expect(screen.getByText(t('chat.composer.drop-hint'))).toBeInTheDocument()
		fireEvent.drop(dropZone, { dataTransfer: { files: [imgFile] } })

		await waitFor(() => {
			expect(screen.getByText('mockup.png')).toBeInTheDocument()
		})
		expect(props.onUploadFile).toHaveBeenCalledTimes(2)
	})

	it('previews and switches microphone, records, pauses, resumes, reviews, attaches, and sends an audio clip', async () => {
		const mock = installMockMediaCapture({ mimeType: 'audio/webm;codecs=opus' })
		const { container, props } = renderComposer()

		fireEvent.click(screen.getByRole('button', { name: t('chat.composer.record-audio') }))
		await screen.findByText(t('chat.clip.ready-audio'))
		expect(mock.getUserMedia).toHaveBeenCalledWith({ audio: true })

		const micSelect = screen.getByRole('combobox', { name: t('chat.clip.microphone-label') })
		await waitFor(() => {
			expect(micSelect).toHaveTextContent('Built-in Microphone')
		})

		fireEvent.click(micSelect)
		fireEvent.click(await screen.findByRole('option', { name: 'USB Studio Mic' }))
		await waitFor(() => {
			expect(mock.getUserMedia).toHaveBeenCalledWith({ audio: { deviceId: { exact: 'mic-2' } } })
		})
		expect(mock.stoppedTracks).toContain('audio')
		expect(readPreferredDeviceId('audioinput')).toBe('mic-2')
		await expectNoViolations(container)

		fireEvent.click(screen.getByRole('button', { name: t('chat.clip.start') }))
		await screen.findByText(t('chat.clip.recording-audio'))
		expect(screen.getByRole('combobox', { name: t('chat.clip.microphone-label') })).toBeDisabled()
		await expectNoViolations(container)

		fireEvent.click(screen.getByRole('button', { name: t('chat.clip.pause') }))
		expect(screen.getByText(t('chat.clip.paused'))).toBeInTheDocument()
		fireEvent.click(screen.getByRole('button', { name: t('chat.clip.resume') }))
		expect(screen.queryByText(t('chat.clip.paused'))).not.toBeInTheDocument()

		fireEvent.click(screen.getByRole('button', { name: t('chat.clip.stop') }))
		await screen.findByText(t('chat.clip.review-audio'))
		expect(container.querySelector('audio[controls]')).toBeInTheDocument()
		await expectNoViolations(container)

		fireEvent.click(screen.getByRole('button', { name: t('chat.clip.attach') }))
		await waitFor(() => {
			expect(props.onUploadFile).toHaveBeenCalledTimes(1)
			expect(screen.queryByText(t('chat.clip.review-audio'))).not.toBeInTheDocument()
		})
		const uploadedArg = (props.onUploadFile as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as File
		expect(uploadedArg.type).toBe('audio/webm')
		expect(container.querySelector('audio[controls]')).toBeInTheDocument()
		await expectNoViolations(container)

		fireEvent.click(screen.getByRole('button', { name: t('chat.composer.send') }))
		await waitFor(() => {
			expect(props.onSend).toHaveBeenCalledWith(t('chat.composer.sent-audio-clip'), [
				`file-${uploadedArg.name}`
			])
		})
	})

	it('opens video studio dialog, switches camera away from DroidCam, toggles mirror/mute, retakes, attaches, and sends', async () => {
		const mock = installMockMediaCapture({ mimeType: 'video/webm;codecs=vp8,opus' })
		const { baseElement, props } = renderComposer()

		fireEvent.click(screen.getByRole('button', { name: t('chat.composer.record-video') }))
		const dialog = await screen.findByRole('dialog')
		expect(within(dialog).getByText(t('chat.clip.ready-video'))).toBeInTheDocument()
		expect(mock.getUserMedia).toHaveBeenCalledWith({ video: { facingMode: 'user' }, audio: true })

		const cameraSelect = within(dialog).getByRole('combobox', { name: t('chat.clip.camera-label') })
		await waitFor(() => {
			expect(cameraSelect).toHaveTextContent('DroidCam Source 3')
		})
		await expectNoViolations(baseElement)

		// Switch away from virtual DroidCam to real HD Webcam
		fireEvent.click(cameraSelect)
		fireEvent.click(await screen.findByRole('option', { name: 'HD Webcam' }))
		await waitFor(() => {
			expect(mock.getUserMedia).toHaveBeenCalledWith({
				video: { deviceId: { exact: 'cam-hd' } },
				audio: { deviceId: { exact: 'mic-1' } }
			})
		})
		expect(readPreferredDeviceId('videoinput')).toBe('cam-hd')
		expect(within(dialog).getByRole('combobox', { name: t('chat.clip.camera-label') })).toHaveTextContent(
			'HD Webcam'
		)

		// Mirror toggle and mic mute toggle
		const mirrorBtn = within(dialog).getByRole('button', { name: t('chat.clip.mirror-off') })
		expect(mirrorBtn).toHaveAttribute('aria-pressed', 'true')
		fireEvent.click(mirrorBtn)
		expect(within(dialog).getByRole('button', { name: t('chat.clip.mirror-on') })).toHaveAttribute(
			'aria-pressed',
			'false'
		)

		const muteBtn = within(dialog).getByRole('button', { name: t('chat.clip.mute-mic') })
		fireEvent.click(muteBtn)
		expect(within(dialog).getByText(t('chat.clip.mic-muted'))).toBeInTheDocument()
		const latestAudioTrack = mock.activeAudioTracks[mock.activeAudioTracks.length - 1]
		expect(latestAudioTrack?.enabled).toBe(false)

		// Start recording
		fireEvent.click(within(dialog).getByRole('button', { name: t('chat.clip.start') }))
		await within(dialog).findByText(t('chat.clip.recording-video'))
		expect(within(dialog).getByRole('combobox', { name: t('chat.clip.camera-label') })).toBeDisabled()
		await expectNoViolations(baseElement)

		fireEvent.click(within(dialog).getByRole('button', { name: t('chat.clip.stop') }))
		await within(dialog).findByText(t('chat.clip.review-video'))
		expect(dialog.querySelector('video[controls]')).toBeInTheDocument()
		await expectNoViolations(baseElement)

		// Retake returns to ready preview preserving the chosen camera
		fireEvent.click(within(dialog).getByRole('button', { name: t('chat.clip.retake') }))
		await within(dialog).findByText(t('chat.clip.ready-video'))
		expect(mock.getUserMedia).toHaveBeenLastCalledWith({
			video: { deviceId: { exact: 'cam-hd' } },
			audio: { deviceId: { exact: 'mic-1' } }
		})

		fireEvent.click(within(dialog).getByRole('button', { name: t('chat.clip.start') }))
		await within(dialog).findByText(t('chat.clip.recording-video'))
		fireEvent.click(within(dialog).getByRole('button', { name: t('chat.clip.stop') }))
		await within(dialog).findByText(t('chat.clip.review-video'))
		fireEvent.click(within(dialog).getByRole('button', { name: t('chat.clip.attach') }))

		await waitFor(() => {
			expect(props.onUploadFile).toHaveBeenCalledTimes(1)
			expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
		})
		const uploadedArg = (props.onUploadFile as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as File
		expect(uploadedArg.type).toBe('video/webm')
		await expectNoViolations(baseElement)

		fireEvent.click(screen.getByRole('button', { name: t('chat.composer.send') }))
		await waitFor(() => {
			expect(props.onSend).toHaveBeenCalledWith(t('chat.composer.sent-video-clip'), [
				`file-${uploadedArg.name}`
			])
		})
	})

	it('falls back to default devices when a saved localStorage camera is no longer connected', async () => {
		writePreferredDeviceId('videoinput', 'unplugged-cam')
		const mock = installMockMediaCapture({
			failFirstWith: Object.assign(new Error('Constraint failed'), { name: 'OverconstrainedError' })
		})
		renderComposer()

		fireEvent.click(screen.getByRole('button', { name: t('chat.composer.record-video') }))
		const dialog = await screen.findByRole('dialog')
		await within(dialog).findByText(t('chat.clip.ready-video'))

		expect(mock.getUserMedia).toHaveBeenCalledTimes(2)
		expect(mock.getUserMedia).toHaveBeenNthCalledWith(1, {
			video: { deviceId: { exact: 'unplugged-cam' } },
			audio: true
		})
		expect(mock.getUserMedia).toHaveBeenNthCalledWith(2, {
			video: { facingMode: 'user' },
			audio: true
		})
		expect(readPreferredDeviceId('videoinput')).toBe(DEFAULT_DEVICE_VALUE)
	})

	it('shows clear error guidance and file upload fallback when permission is denied or browser lacks MediaRecorder', async () => {
		Object.defineProperty(navigator, 'mediaDevices', {
			configurable: true,
			value: {
				getUserMedia: vi
					.fn()
					.mockRejectedValue(Object.assign(new Error('Denied'), { name: 'NotAllowedError' }))
			}
		})
		globalThis.MediaRecorder = class {} as unknown as typeof MediaRecorder

		const { baseElement, props, rerender } = renderComposer()
		fireEvent.click(screen.getByRole('button', { name: t('chat.composer.record-audio') }))

		await screen.findByText(t('chat.clip.error.permission-audio'))
		await expectNoViolations(baseElement)

		const audioRegion = screen.getByRole('region', { name: t('chat.clip.ready-audio') })
		const fallbackInput = audioRegion.querySelector('input[accept="audio/*"]') as HTMLInputElement
		const mp3 = new File(['mp3'], 'voice-note.mp3', { type: 'audio/mpeg' })
		fireEvent.change(fallbackInput, { target: { files: [mp3] } })
		await waitFor(() => {
			expect(props.onUploadFile).toHaveBeenCalledWith(mp3)
		})

		// Unsupported browser path for video opens studio dialog error state cleanly
		Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined })
		rerender(<MessageComposer {...props} channelKey="chan-2" />)
		fireEvent.click(screen.getByRole('button', { name: t('chat.composer.record-video') }))
		const dialog = await screen.findByRole('dialog')
		await within(dialog).findByText(t('chat.clip.error.unsupported'))
		expect(within(dialog).getByRole('button', { name: t('chat.clip.upload-video-file') })).toBeInTheDocument()
		await expectNoViolations(baseElement)
	})

	it('renders quote preview banner cleanly with zero axe violations', async () => {
		const quoted: ChatMessageDto = {
			id: 'msg-quote-1',
			workspaceId: WORKSPACE_ID,
			channelId: 'chan-1',
			channelSeq: 1,
			threadSeq: null,
			rev: 1,
			authorType: 'user',
			authorId: USER_ID,
			authorDisplayName: 'Ada Lovelace',
			threadParentId: null,
			broadcastToChannel: false,
			replyToMessageId: null,
			messageKind: 'text',
			metadata: null,
			replyCount: 0,
			lastReplyAt: null,
			clientId: null,
			body: { type: 'doc', content: [] },
			bodyText: 'Let us ship the updated composer today.',
			reactions: [],
			attachments: [],
			linkPreviews: [],
			richLinks: [],
			editedAt: null,
			deletedAt: null,
			createdAt: '2026-11-28T10:00:00Z',
			updatedAt: '2026-11-28T10:00:00Z',
			version: 1
		}
		const { container } = renderComposer({ quotingMessage: quoted, onCancelQuote: vi.fn() })
		expect(screen.getByText('Quoting Ada Lovelace')).toBeInTheDocument()
		await expectNoViolations(container)
	})
})

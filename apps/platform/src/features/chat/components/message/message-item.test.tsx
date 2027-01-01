import type { ChatMessageDto } from '@huriro/contracts'
import { activateI18n, t } from '@huriro/i18n'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { expectNoViolations } from '@/lib/test-setup'
import { MessageItem, type MessageItemProps } from '../message-item'
import {
	formatByteSize,
	getAuthorInitials,
	resolveChatAttachmentUrl,
	shouldGroupMessages
} from './message-utils'

activateI18n('en')

const CURRENT_USER_ID = '0190a0b1-0000-7000-8000-000000000002'
const OTHER_USER_ID = '0190a0b1-0000-7000-8000-000000000003'
const CHANNEL_ID = '0190a0b1-0000-7000-8000-000000000100'
const WORKSPACE_ID = '0190a0b1-0000-7000-8000-000000000001'

function makeMessage(overrides: Partial<ChatMessageDto> = {}): ChatMessageDto {
	return {
		id: '0190a0b1-0000-7000-8000-000000001001',
		workspaceId: WORKSPACE_ID,
		channelId: CHANNEL_ID,
		channelSeq: 1,
		threadSeq: null,
		rev: 1,
		authorType: 'user',
		authorId: CURRENT_USER_ID,
		authorDisplayName: 'Hagena Jado',
		threadParentId: null,
		broadcastToChannel: false,
		replyToMessageId: null,
		messageKind: 'text',
		metadata: null,
		replyCount: 0,
		lastReplyAt: null,
		clientId: null,
		body: { type: 'doc', content: [] },
		bodyText: 'Are you there friends?',
		reactions: [],
		attachments: [],
		linkPreviews: [],
		richLinks: [],
		editedAt: null,
		deletedAt: null,
		createdAt: '2026-11-28T10:17:00Z',
		updatedAt: '2026-11-28T10:17:00Z',
		version: 1,
		...overrides
	}
}

function renderMessage(props: Partial<MessageItemProps> = {}) {
	const defaultProps: MessageItemProps = {
		message: makeMessage(),
		currentUserId: CURRENT_USER_ID,
		onEdit: vi.fn().mockResolvedValue(undefined),
		onDelete: vi.fn().mockResolvedValue(undefined),
		onToggleReaction: vi.fn().mockResolvedValue(undefined),
		onReply: vi.fn(),
		onQuote: vi.fn(),
		onSave: vi.fn().mockResolvedValue(undefined),
		onForward: vi.fn(),
		onPin: vi.fn().mockResolvedValue(undefined),
		onUnpin: vi.fn().mockResolvedValue(undefined),
		onCreateTask: vi.fn().mockResolvedValue(undefined),
		onMarkUnreadFromHere: vi.fn(),
		onCopyLink: vi.fn().mockResolvedValue(undefined),
		...props
	}
	const result = render(
		<TooltipProvider>
			<MessageItem {...defaultProps} />
		</TooltipProvider>
	)
	return { ...result, props: defaultProps }
}

describe('message-utils', () => {
	it('computes initials and human-readable byte sizes', () => {
		expect(getAuthorInitials('Hagena Jado')).toBe('HJ')
		expect(getAuthorInitials('Ada')).toBe('A')
		expect(getAuthorInitials('  ')).toBe('?')

		expect(formatByteSize(0)).toBe('0 B')
		expect(formatByteSize(512)).toBe('512 B')
		expect(formatByteSize(1536)).toBe('1.5 KB')
		expect(formatByteSize(2 * 1024 * 1024)).toBe('2 MB')
		expect(formatByteSize(1.5 * 1024 * 1024 * 1024)).toBe('1.5 GB')
	})

	it('groups consecutive messages only within 5m for the same plain message author and day', () => {
		const first = makeMessage({ id: 'm1', createdAt: '2026-11-28T10:15:00Z' })
		const secondWithin = makeMessage({ id: 'm2', createdAt: '2026-11-28T10:19:00Z' })
		const thirdLate = makeMessage({ id: 'm3', createdAt: '2026-11-28T10:21:00Z' })
		const differentAuthor = makeMessage({
			id: 'm4',
			authorId: OTHER_USER_ID,
			createdAt: '2026-11-28T10:16:00Z'
		})
		const quoted = makeMessage({
			id: 'm5',
			replyToMessageId: 'm1',
			createdAt: '2026-11-28T10:16:00Z'
		})
		const broadcast = makeMessage({
			id: 'm6',
			threadParentId: 'm1',
			broadcastToChannel: true,
			createdAt: '2026-11-28T10:16:00Z'
		})

		expect(shouldGroupMessages(undefined, first)).toBe(false)
		expect(shouldGroupMessages(first, secondWithin)).toBe(true)
		expect(shouldGroupMessages(first, thirdLate)).toBe(false)
		expect(shouldGroupMessages(first, differentAuthor)).toBe(false)
		expect(shouldGroupMessages(first, quoted)).toBe(false)
		expect(shouldGroupMessages(first, broadcast)).toBe(false)
		expect(shouldGroupMessages(first, secondWithin, new Set(['m2']))).toBe(false)
	})
})

describe('MessageItem', () => {
	it('renders squircle avatar initials, reactions, thread bar, and passes axe check', async () => {
		const msg = makeMessage({
			bodyText: 'Shipped **Gate G4** checks in `apps/web`',
			reactions: [
				{ emoji: '👍', count: 2, reactedByMe: true, userIds: [CURRENT_USER_ID, OTHER_USER_ID] },
				{ emoji: '🚀', count: 1, reactedByMe: false, userIds: [OTHER_USER_ID] }
			],
			replyCount: 3,
			lastReplyAt: '2026-11-28T10:24:00Z'
		})

		const { container, props } = renderMessage({
			message: msg,
			memberNamesById: new Map([[OTHER_USER_ID, 'Ada Lovelace']])
		})

		expect(screen.getByText('HJ')).toBeInTheDocument()
		expect(screen.getByText('Hagena Jado')).toBeInTheDocument()
		expect(screen.getByText('Gate G4')).toBeInTheDocument()
		expect(screen.getByText('apps/web')).toBeInTheDocument()

		const thumbsPill = screen.getByRole('button', { name: /You, Ada Lovelace reacted with 👍/ })
		expect(thumbsPill).toHaveAttribute('aria-pressed', 'true')
		fireEvent.click(thumbsPill)
		expect(props.onToggleReaction).toHaveBeenCalledWith(msg.id, '👍', true)

		const threadBar = screen.getByRole('button', { name: /3 replies/ })
		fireEvent.click(threadBar)
		expect(props.onReply).toHaveBeenCalledWith(msg.id)

		await expectNoViolations(container)
	})

	it('renders grouped continuation without repeating author header or avatar', async () => {
		const { container } = renderMessage({
			grouped: true,
			message: makeMessage({ bodyText: 'Follow-up detail in same burst.' })
		})

		expect(screen.queryByText('Hagena Jado')).not.toBeInTheDocument()
		expect(screen.queryByText('HJ')).not.toBeInTheDocument()
		expect(screen.getByText('Follow-up detail in same burst.')).toBeInTheDocument()
		await expectNoViolations(container)
	})

	it('renders pinned, saved, and agent variants cleanly with zero axe violations', async () => {
		const { container, props, rerender } = renderMessage({
			isPinned: true,
			isSaved: true,
			message: makeMessage({
				authorType: 'agent',
				authorDisplayName: 'Release Bot'
			})
		})

		expect(screen.getByText(t('chat.message.pinned-indicator'))).toBeInTheDocument()
		expect(screen.getByLabelText(t('chat.message.saved-indicator'))).toBeInTheDocument()
		expect(screen.getByText(t('chat.message.agent-badge'))).toBeInTheDocument()
		await expectNoViolations(container)

		const unpinBtn = screen.getByRole('button', { name: t('chat.message.unpin') })
		fireEvent.click(unpinBtn)
		expect(props.onUnpin).toHaveBeenCalledWith(props.message.id)

		rerender(
			<TooltipProvider>
				<MessageItem {...props} message={makeMessage({ deletedAt: '2026-11-28T10:30:00Z' })} />
			</TooltipProvider>
		)
		expect(screen.getByText(t('chat.message.deleted'))).toBeInTheDocument()
		await expectNoViolations(container)
	})

	it('supports quick reactions, dock actions, inline edit shortcuts, and delete via overflow menu', async () => {
		const onEdit = vi.fn().mockResolvedValue(undefined)
		const onDelete = vi.fn().mockResolvedValue(undefined)
		const onToggleReaction = vi.fn().mockResolvedValue(undefined)
		const onQuote = vi.fn()
		const onForward = vi.fn()
		const onPin = vi.fn().mockResolvedValue(undefined)

		const msg = makeMessage()
		renderMessage({
			message: msg,
			onEdit,
			onDelete,
			onToggleReaction,
			onQuote,
			onForward,
			onPin
		})

		fireEvent.click(screen.getByRole('button', { name: 'React with 👍' }))
		expect(onToggleReaction).toHaveBeenCalledWith(msg.id, '👍', false)

		fireEvent.click(screen.getByRole('button', { name: t('chat.message.quote') }))
		expect(onQuote).toHaveBeenCalledWith(msg)

		fireEvent.click(screen.getByRole('button', { name: t('chat.message.forward') }))
		expect(onForward).toHaveBeenCalledWith(msg)

		fireEvent.click(screen.getByRole('button', { name: t('chat.message.pin') }))
		expect(onPin).toHaveBeenCalledWith(msg.id)

		// Open overflow menu and start inline edit
		const moreBtn = screen.getByRole('button', { name: t('chat.message.more') })
		fireEvent.keyDown(moreBtn, { key: 'Enter' })
		fireEvent.click(await screen.findByRole('menuitem', { name: t('chat.message.edit') }))

		const editor = await screen.findByRole('textbox', { name: t('chat.message.edit') })
		fireEvent.keyDown(editor, { key: 'Escape' })
		expect(screen.queryByRole('textbox', { name: t('chat.message.edit') })).not.toBeInTheDocument()

		fireEvent.keyDown(screen.getByRole('button', { name: t('chat.message.more') }), { key: 'Enter' })
		fireEvent.click(await screen.findByRole('menuitem', { name: t('chat.message.edit') }))
		const editorAgain = await screen.findByRole('textbox', { name: t('chat.message.edit') })
		fireEvent.change(editorAgain, { target: { value: 'Updated message content' } })
		fireEvent.keyDown(editorAgain, { key: 'Enter', ctrlKey: true })

		await waitFor(() => {
			expect(onEdit).toHaveBeenCalledWith(msg.id, 'Updated message content', msg.version)
		})

		fireEvent.keyDown(screen.getByRole('button', { name: t('chat.message.more') }), { key: 'Enter' })
		fireEvent.click(await screen.findByRole('menuitem', { name: t('chat.message.delete') }))
		await waitFor(() => {
			expect(onDelete).toHaveBeenCalledWith(msg.id)
		})
	})

	it('renders quotes, rich links, attachments, and link previews accessibly', async () => {
		const quoted = makeMessage({
			id: '0190a0b1-0000-7000-8000-000000000999',
			authorId: OTHER_USER_ID,
			authorDisplayName: 'Ada Lovelace',
			bodyText: 'Original architecture note'
		})
		const msg = makeMessage({
			replyToMessageId: quoted.id,
			richLinks: [
				{
					kind: 'task',
					ref: 'ENG-42',
					entityId: '0190a0b1-0000-7000-8000-000000000420',
					title: 'Polish message row typography',
					subtitle: 'In Progress',
					deepLink: '/tasks?task=ENG-42'
				}
			],
			attachments: [
				{
					fileId: '0190a0b1-0000-7000-8000-000000000701',
					filename: 'architecture-spec.pdf',
					contentType: 'application/pdf',
					byteSize: 245760,
					scanStatus: 'clean',
					downloadUrl: '/api/v1/files/0190a0b1-0000-7000-8000-000000000701/download'
				}
			],
			linkPreviews: [
				{
					id: '0190a0b1-0000-7000-8000-000000000801',
					url: 'https://huriro.xyz/docs/ui',
					canonicalUrl: 'https://huriro.xyz/docs/ui',
					title: 'Huriro UI System',
					description: 'Design tokens and accessible workspace patterns.',
					siteName: 'Huriro Docs',
					imageUrl: null,
					status: 'ok'
				}
			]
		})
		const onJumpToMessage = vi.fn()

		const { container } = renderMessage({
			message: msg,
			messagesById: new Map([[quoted.id, quoted]]),
			onJumpToMessage
		})

		fireEvent.click(screen.getByRole('button', { name: t('chat.message.jump-to-quoted') }))
		expect(onJumpToMessage).toHaveBeenCalledWith(quoted.id)
		expect(screen.getByText('ENG-42')).toBeInTheDocument()
		expect(screen.getByText('architecture-spec.pdf')).toBeInTheDocument()
		expect(screen.getByText('240 KB')).toBeInTheDocument()
		expect(screen.getByText('Huriro UI System')).toBeInTheDocument()
		await expectNoViolations(container)
	})

	it('renders inline video, audio, and image players only for safe scan statuses with zero axe violations', async () => {
		const safeMediaMsg = makeMessage({
			attachments: [
				{
					fileId: '0190a0b1-0000-7000-8000-000000000711',
					filename: 'standup-demo.webm',
					contentType: 'video/webm',
					byteSize: 1024 * 512,
					scanStatus: 'clean',
					downloadUrl: '/api/v1/files/0190a0b1-0000-7000-8000-000000000711/download'
				},
				{
					fileId: '0190a0b1-0000-7000-8000-000000000712',
					filename: 'voice-update.webm',
					contentType: 'audio/webm',
					byteSize: 64 * 1024,
					scanStatus: 'unscanned',
					downloadUrl: '/api/v1/files/0190a0b1-0000-7000-8000-000000000712/download'
				},
				{
					fileId: '0190a0b1-0000-7000-8000-000000000713',
					filename: 'preview.png',
					contentType: 'image/png',
					byteSize: 32 * 1024,
					scanStatus: 'clean',
					downloadUrl: '/api/v1/files/0190a0b1-0000-7000-8000-000000000713/download'
				}
			]
		})

		const { container, props, rerender } = renderMessage({ message: safeMediaMsg })
		expect(container.querySelector('video[controls]')).toHaveAttribute(
			'src',
			`/api/v1/files/0190a0b1-0000-7000-8000-000000000711/download?workspaceId=${WORKSPACE_ID}&inline=1`
		)
		const voiceCard = screen.getByTestId('voice-note-player')
		expect(voiceCard.querySelector('audio')).toHaveAttribute(
			'src',
			`/api/v1/files/0190a0b1-0000-7000-8000-000000000712/download?workspaceId=${WORKSPACE_ID}&inline=1`
		)
		// Voice notes play inline within the thread — no download anchor or native audio download chrome.
		expect(voiceCard.querySelector('audio[controls]')).toBeNull()
		expect(voiceCard.querySelector('a[download]')).toBeNull()
		expect(screen.getByRole('button', { name: t('chat.voice-note.play') })).toBeInTheDocument()
		expect(screen.getByAltText('preview.png')).toHaveAttribute(
			'src',
			`/api/v1/files/0190a0b1-0000-7000-8000-000000000713/download?workspaceId=${WORKSPACE_ID}&inline=1`
		)
		const imageCard = screen.getByTestId('image-attachment')
		expect(imageCard.querySelector('a[download]')).toBeNull()
		await expectNoViolations(container)

		const unsafeMediaMsg = makeMessage({
			attachments: [
				{
					fileId: '0190a0b1-0000-7000-8000-000000000714',
					filename: 'pending-clip.mp4',
					contentType: 'video/mp4',
					byteSize: 4096,
					scanStatus: 'pending',
					downloadUrl: '/api/v1/files/0190a0b1-0000-7000-8000-000000000714/download'
				},
				{
					fileId: '0190a0b1-0000-7000-8000-000000000715',
					filename: 'blocked-audio.mp3',
					contentType: 'audio/mpeg',
					byteSize: 4096,
					scanStatus: 'infected',
					downloadUrl: '/api/v1/files/0190a0b1-0000-7000-8000-000000000715/download'
				},
				{
					fileId: '0190a0b1-0000-7000-8000-000000000716',
					filename: 'vector.svg',
					contentType: 'image/svg+xml',
					byteSize: 1024,
					scanStatus: 'clean',
					downloadUrl: '/api/v1/files/0190a0b1-0000-7000-8000-000000000716/download'
				}
			]
		})

		rerender(
			<TooltipProvider>
				<MessageItem {...props} message={unsafeMediaMsg} />
			</TooltipProvider>
		)
		expect(container.querySelector('video')).toBeNull()
		expect(container.querySelector('audio')).toBeNull()
		expect(container.querySelector('img')).toBeNull()
		expect(screen.getByText(t('chat.message.attachment-pending'))).toBeInTheDocument()
		expect(screen.getByText(t('chat.message.attachment-infected'))).toBeInTheDocument()
		await expectNoViolations(container)
	})

	it('plays, pauses, cycles speed, and formats recorded voice notes inline without a download button', async () => {
		const voiceMsg = makeMessage({
			attachments: [
				{
					fileId: '0190a0b1-0000-7000-8000-000000000799',
					filename: 'audio-clip-20261231-131844.webm',
					contentType: 'audio/webm',
					byteSize: '49152' as unknown as number,
					scanStatus: 'clean',
					downloadUrl: '/api/v1/files/0190a0b1-0000-7000-8000-000000000799/download'
				}
			]
		})

		const { container } = renderMessage({ message: voiceMsg })
		const voiceCard = screen.getByTestId('voice-note-player')
		const audio = voiceCard.querySelector('audio') as HTMLAudioElement

		expect(screen.getByText(t('chat.voice-note.label'))).toBeInTheDocument()
		expect(screen.getByText(/48 KB/)).toBeInTheDocument()
		expect(voiceCard.querySelector('a')).toBeNull()

		Object.defineProperty(audio, 'duration', { value: 14, configurable: true })
		const playSpy = vi.spyOn(audio, 'play').mockImplementation(async () => {
			fireEvent.play(audio)
		})
		const pauseSpy = vi.spyOn(audio, 'pause').mockImplementation(() => {
			fireEvent.pause(audio)
		})

		fireEvent.loadedMetadata(audio)
		expect(screen.getByText('0:14')).toBeInTheDocument()

		fireEvent.click(screen.getByRole('button', { name: t('chat.voice-note.play') }))
		await waitFor(() => {
			expect(playSpy).toHaveBeenCalledTimes(1)
			expect(screen.getByRole('button', { name: t('chat.voice-note.pause') })).toBeInTheDocument()
		})

		// Advancing playback updates elapsed/total readout and fills waveform progress bars.
		Object.defineProperty(audio, 'currentTime', { value: 7, writable: true, configurable: true })
		fireEvent.timeUpdate(audio)
		expect(screen.getByText('0:07 / 0:14')).toBeInTheDocument()
		const filledBars = voiceCard.querySelectorAll('span.bg-primary')
		expect(filledBars.length).toBeGreaterThan(10)

		fireEvent.click(screen.getByRole('button', { name: t('chat.voice-note.speed', { rate: '1' }) }))
		expect(audio.playbackRate).toBe(1.5)
		expect(
			screen.getByRole('button', { name: t('chat.voice-note.speed', { rate: '1.5' }) })
		).toBeInTheDocument()

		fireEvent.click(screen.getByRole('button', { name: t('chat.voice-note.pause') }))
		expect(pauseSpy).toHaveBeenCalledTimes(1)
		expect(screen.getByRole('button', { name: t('chat.voice-note.play') })).toBeInTheDocument()

		await expectNoViolations(container)
	})

	it('decodes WebM duration via OfflineAudioContext when audio.duration is Infinity so progress works', async () => {
		const fakePcm = new Float32Array(2800).map((_, i) => Math.sin(i / 20))
		const fakeBuffer = {
			duration: 10,
			numberOfChannels: 1,
			length: fakePcm.length,
			getChannelData: () => fakePcm
		} as unknown as AudioBuffer
		const decodeAudioData = vi.fn().mockResolvedValue(fakeBuffer)
		const origOffline = globalThis.OfflineAudioContext
		const origFetch = globalThis.fetch

		globalThis.OfflineAudioContext = vi.fn(function mockOfflineAudioContext() {
			return { decodeAudioData }
		}) as unknown as typeof OfflineAudioContext
		globalThis.fetch = vi.fn().mockResolvedValue({
			ok: true,
			arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer
		}) as unknown as typeof fetch

		try {
			const webmMsg = makeMessage({
				attachments: [
					{
						fileId: '0190a0b1-0000-7000-8000-000000000798',
						filename: 'audio-clip-20261231-230000.webm',
						contentType: 'audio/webm',
						byteSize: 24576,
						scanStatus: 'clean',
						downloadUrl: '/api/v1/files/0190a0b1-0000-7000-8000-000000000798/download'
					}
				]
			})

			renderMessage({ message: webmMsg })
			const voiceCard = screen.getByTestId('voice-note-player')
			const audio = voiceCard.querySelector('audio') as HTMLAudioElement

			// Simulate Chromium MediaRecorder WebM reporting Infinity duration.
			Object.defineProperty(audio, 'duration', { value: Number.POSITIVE_INFINITY, configurable: true })
			fireEvent.loadedMetadata(audio)

			await waitFor(() => {
				expect(screen.getByText('0:10')).toBeInTheDocument()
			})

			Object.defineProperty(audio, 'currentTime', { value: 5, writable: true, configurable: true })
			fireEvent.timeUpdate(audio)
			expect(screen.getByText('0:05 / 0:10')).toBeInTheDocument()
			const seekSlider = screen.getByRole('slider', { name: t('chat.voice-note.seek') })
			expect(seekSlider).not.toBeDisabled()
			expect(seekSlider).toHaveValue('5')
		} finally {
			globalThis.OfflineAudioContext = origOffline
			globalThis.fetch = origFetch
		}
	})

	it('opens chat images in a zoomable inline lightbox with gallery navigation and no download button', async () => {
		const multiImageMsg = makeMessage({
			attachments: [
				{
					fileId: '0190a0b1-0000-7000-8000-000000000781',
					filename: 'IMG_0465.png',
					contentType: 'image/png',
					byteSize: 614_093,
					scanStatus: 'clean',
					downloadUrl: '/api/v1/files/0190a0b1-0000-7000-8000-000000000781/download'
				},
				{
					fileId: '0190a0b1-0000-7000-8000-000000000782',
					filename: 'IMG_0466.png',
					contentType: 'image/png',
					byteSize: 128 * 1024,
					scanStatus: 'clean',
					downloadUrl: '/api/v1/files/0190a0b1-0000-7000-8000-000000000782/download'
				}
			]
		})

		const { container } = renderMessage({ message: multiImageMsg })
		const cards = screen.getAllByTestId('image-attachment')
		expect(cards).toHaveLength(2)
		for (const card of cards) {
			expect(card.querySelector('a')).toBeNull()
		}

		fireEvent.click(screen.getByRole('button', { name: t('chat.image.view-full', { name: 'IMG_0465.png' }) }))
		const lightbox = await screen.findByTestId('image-lightbox')
		expect(lightbox).toBeInTheDocument()
		expect(screen.getByText(/1 \/ 2/)).toBeInTheDocument()
		expect(screen.getByText('100%')).toBeInTheDocument()

		fireEvent.click(screen.getByRole('button', { name: t('chat.image.zoom-in') }))
		expect(screen.getByText('150%')).toBeInTheDocument()

		fireEvent.click(screen.getByRole('button', { name: t('chat.image.next') }))
		expect(screen.getByText(/2 \/ 2/)).toBeInTheDocument()
		expect(screen.getByText('100%')).toBeInTheDocument()

		fireEvent.click(screen.getByRole('button', { name: t('common.close') }))
		await waitFor(() => {
			expect(screen.queryByTestId('image-lightbox')).toBeNull()
		})
		await expectNoViolations(container)
	})

	it('resolves attachment URLs and coerces bigint byte sizes safely', () => {
		expect(formatByteSize('65536' as unknown as number)).toBe('64 KB')
		expect(
			resolveChatAttachmentUrl('/api/v1/files/abc/download', {
				workspaceId: WORKSPACE_ID,
				inline: true
			})
		).toBe(`/api/v1/files/abc/download?workspaceId=${WORKSPACE_ID}&inline=1`)
		expect(
			resolveChatAttachmentUrl(`/api/v1/files/abc/download?workspaceId=${WORKSPACE_ID}`, {
				workspaceId: WORKSPACE_ID,
				inline: true
			})
		).toBe(`/api/v1/files/abc/download?workspaceId=${WORKSPACE_ID}&inline=1`)
		expect(resolveChatAttachmentUrl('blob:http://localhost/clip', { workspaceId: WORKSPACE_ID })).toBe(
			'blob:http://localhost/clip'
		)
	})
})

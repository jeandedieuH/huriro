import type { ChatChannelDto, ChatMessageDto, FileDto } from '@huriro/contracts'
import { activateI18n } from '@huriro/i18n'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { MessageComposer } from '../message-composer'

activateI18n('en')

const WORKSPACE_ID = '0190a0b1-0000-7000-8000-000000000001'
const USER_ID = '0190a0b1-0000-7000-8000-000000000002'

const CHANNELS: ChatChannelDto[] = [
	{
		id: '0190a0b1-0000-7000-8000-000000000101',
		workspaceId: WORKSPACE_ID,
		kind: 'public',
		name: 'daily-updates',
		topic: 'Daily catchup',
		lastMsgSeq: 2,
		lastRev: 2,
		createdBy: USER_ID,
		archivedAt: null,
		createdAt: '2026-11-28T09:00:00Z',
		updatedAt: '2026-11-28T09:00:00Z',
		version: 1,
		unreadCount: 0,
		hasUnread: false,
		mentionCount: 0,
		muted: false,
		lastReadSeq: 2,
		isMember: true,
		memberCount: 3
	}
]

const noopSend = fn(async () => undefined)
const noopSchedule = fn(async () => undefined)
const noopUpload = fn(
	async (file: File): Promise<FileDto> => ({
		id: `story-file-${file.name}`,
		workspaceId: WORKSPACE_ID,
		uploadedBy: USER_ID,
		filename: file.name,
		contentType: file.type || 'application/octet-stream',
		declaredContentType: file.type || 'application/octet-stream',
		byteSize: file.size || 2048,
		checksum: 'story-sha256',
		scanStatus: 'clean',
		scanDetail: null,
		reencoded: false,
		createdAt: '2026-11-28T10:00:00Z',
		scannedAt: '2026-11-28T10:00:01Z',
		promotedAt: '2026-11-28T10:00:01Z'
	})
)

const meta: Meta<typeof MessageComposer> = {
	title: 'Features/Chat/MessageComposer',
	component: MessageComposer,
	decorators: [
		(Story) => (
			<div className="mx-auto max-w-3xl bg-background p-6 text-foreground">
				<Story />
			</div>
		)
	]
}

export default meta

type Story = StoryObj<typeof MessageComposer>

export const Default: Story = {
	args: {
		placeholder: 'Message #daily-updates',
		channelKey: 'story-default',
		channels: CHANNELS,
		members: [{ principalId: USER_ID, displayName: 'Hagena Jado', email: 'hagena@huriro.local' }],
		onSend: noopSend,
		onSchedule: noopSchedule,
		onUploadFile: noopUpload,
		onOpenPollDialog: fn(() => undefined)
	},
	play: async ({ canvasElement, args }) => {
		const canvas = within(canvasElement)
		const formatBtn = canvas.getByRole('button', { name: 'Formatting' })
		await userEvent.click(formatBtn)
		await expect(formatBtn).toHaveAttribute('aria-pressed', 'false')
		await userEvent.click(formatBtn)

		await userEvent.click(canvas.getByRole('button', { name: 'Mention someone' }))
		await expect(canvas.getByRole('listbox')).toBeInTheDocument()

		const textarea = canvas.getByPlaceholderText('Message #daily-updates')
		await userEvent.clear(textarea)
		await userEvent.type(textarea, 'Daily standup summary')
		await userEvent.click(canvas.getByRole('button', { name: 'Send' }))
		await expect(args.onSend).toHaveBeenCalledWith('Daily standup summary', [])
	}
}

export const ThreadComposer: Story = {
	args: {
		placeholder: 'Reply in thread…',
		channelKey: 'story-thread',
		channels: CHANNELS,
		onSend: noopSend,
		onUploadFile: noopUpload
	}
}

export const WithQuote: Story = {
	args: {
		placeholder: 'Message #daily-updates',
		channelKey: 'story-quote',
		quotingMessage: {
			id: 'msg-quote-story',
			workspaceId: WORKSPACE_ID,
			channelId: CHANNELS[0]?.id ?? 'c1',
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
			bodyText: 'Are we ready to test audio and video clips in #daily-updates?',
			reactions: [],
			attachments: [],
			linkPreviews: [],
			richLinks: [],
			editedAt: null,
			deletedAt: null,
			createdAt: '2026-11-28T10:15:00Z',
			updatedAt: '2026-11-28T10:15:00Z',
			version: 1
		} satisfies ChatMessageDto,
		onCancelQuote: fn(() => undefined),
		onSend: noopSend,
		onSchedule: noopSchedule,
		onUploadFile: noopUpload,
		onOpenPollDialog: fn(() => undefined)
	}
}

export const WithStagedClipsAndFiles: Story = {
	args: {
		placeholder: 'Message #daily-updates',
		channelKey: 'story-staged',
		onSend: noopSend,
		onSchedule: noopSchedule,
		onUploadFile: noopUpload,
		onOpenPollDialog: fn(() => undefined)
	},
	play: async ({ canvasElement }) => {
		const input = canvasElement.querySelector('input[type="file"]') as HTMLInputElement
		const audio = new File(['audio'], 'standup-note.webm', { type: 'audio/webm' })
		const doc = new File(['pdf'], 'release-notes.pdf', { type: 'application/pdf' })
		await userEvent.upload(input, [audio, doc])
	}
}

export const DisabledArchived: Story = {
	args: {
		placeholder: 'Message #daily-updates',
		channelKey: 'story-archived',
		disabled: true,
		onSend: noopSend,
		onSchedule: noopSchedule,
		onUploadFile: noopUpload
	}
}

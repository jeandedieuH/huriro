import type { ChatMessageDto } from '@huriro/contracts'
import { activateI18n } from '@huriro/i18n'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { TooltipProvider } from '@/components/ui/tooltip'
import { MessageItem } from '../message-item'
import { MessageList } from '../message-list'

activateI18n('en')

const CURRENT_USER_ID = '0190a0b1-0000-7000-8000-000000000002'
const OTHER_USER_ID = '0190a0b1-0000-7000-8000-000000000003'
const AGENT_USER_ID = '0190a0b1-0000-7000-8000-000000000004'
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

const noopAsync = fn(async () => undefined)
const noopSync = fn(() => undefined)

const sharedProps = {
	currentUserId: CURRENT_USER_ID,
	memberNamesById: new Map([
		[CURRENT_USER_ID, 'Hagena Jado'],
		[OTHER_USER_ID, 'Ada Lovelace'],
		[AGENT_USER_ID, 'Release Copilot']
	]),
	onReply: noopSync,
	onEdit: noopAsync,
	onDelete: noopAsync,
	onToggleReaction: noopAsync,
	onPin: noopAsync,
	onUnpin: noopAsync,
	onQuote: noopSync,
	onSave: noopAsync,
	onForward: noopSync,
	onCreateIssue: noopAsync,
	onMarkUnreadFromHere: noopSync,
	onCopyLink: noopAsync,
	onJumpToMessage: noopSync
}

const meta: Meta<typeof MessageItem> = {
	title: 'Features/Chat/MessageItem',
	component: MessageItem,
	decorators: [
		(Story) => (
			<TooltipProvider delayDuration={250}>
				<div className="mx-auto max-w-3xl rounded-xl border border-border bg-background p-6 text-foreground">
					<Story />
				</div>
			</TooltipProvider>
		)
	]
}

export default meta

type Story = StoryObj<typeof MessageItem>

export const Default: Story = {
	args: {
		...sharedProps,
		message: makeMessage({
			reactions: [{ emoji: '👍', count: 1, reactedByMe: true, userIds: [CURRENT_USER_ID] }]
		})
	},
	play: async ({ canvasElement, args }) => {
		const canvas = within(canvasElement)
		const quickReact = canvas.getByRole('button', { name: 'React with 🎉' })
		await userEvent.click(quickReact)
		await expect(args.onToggleReaction).toHaveBeenCalledWith(args.message.id, '🎉', false)
	}
}

export const GroupedConversation: Story = {
	render: () => {
		const messages: ChatMessageDto[] = [
			makeMessage({
				id: 'm1',
				channelSeq: 1,
				bodyText: 'Hey, welcome all! Kickoff notes are ready.',
				createdAt: '2026-11-27T09:15:00Z'
			}),
			makeMessage({
				id: 'm2',
				channelSeq: 2,
				bodyText: 'Are you there friends?',
				createdAt: '2026-11-28T10:17:00Z',
				reactions: [{ emoji: '👍', count: 1, reactedByMe: true, userIds: [CURRENT_USER_ID] }]
			}),
			makeMessage({
				id: 'm3',
				channelSeq: 3,
				bodyText: 'I also pushed the updated tokens and component preview.',
				createdAt: '2026-11-28T10:18:30Z'
			}),
			makeMessage({
				id: 'm4',
				channelSeq: 4,
				authorId: OTHER_USER_ID,
				authorDisplayName: 'Ada Lovelace',
				bodyText: 'Looks sharp! Checking the responsive action dock now.',
				createdAt: '2026-11-28T10:20:00Z',
				replyCount: 2,
				lastReplyAt: '2026-11-28T10:22:00Z'
			})
		]
		return (
			<div className="flex h-96 flex-col">
				<MessageList
					messages={messages}
					currentUserId={CURRENT_USER_ID}
					memberNamesById={sharedProps.memberNamesById}
					onReply={sharedProps.onReply}
					onEdit={sharedProps.onEdit}
					onDelete={sharedProps.onDelete}
					onToggleReaction={sharedProps.onToggleReaction}
					onPin={sharedProps.onPin}
					onUnpin={sharedProps.onUnpin}
					onQuote={sharedProps.onQuote}
					onSave={sharedProps.onSave}
					onForward={sharedProps.onForward}
				/>
			</div>
		)
	}
}

export const ReactionsAndThread: Story = {
	args: {
		...sharedProps,
		message: makeMessage({
			authorId: OTHER_USER_ID,
			authorDisplayName: 'Ada Lovelace',
			bodyText: 'Rolled out **chat-v2** message ergonomics across `#engineering`.',
			editedAt: '2026-11-28T10:19:00Z',
			reactions: [
				{ emoji: '👍', count: 4, reactedByMe: true, userIds: [CURRENT_USER_ID, OTHER_USER_ID] },
				{ emoji: '🎉', count: 2, reactedByMe: false, userIds: [OTHER_USER_ID] },
				{ emoji: '🚀', count: 3, reactedByMe: true, userIds: [CURRENT_USER_ID] }
			],
			replyCount: 5,
			lastReplyAt: '2026-11-28T10:32:00Z'
		})
	}
}

export const PinnedAndSaved: Story = {
	args: {
		...sharedProps,
		isPinned: true,
		isSaved: true,
		message: makeMessage({
			bodyText: 'Release freeze starts Thursday 18:00 UTC. Link all blockers in `#release-ops`.'
		})
	}
}

export const AgentMessage: Story = {
	args: {
		...sharedProps,
		message: makeMessage({
			authorType: 'agent',
			authorId: AGENT_USER_ID,
			authorDisplayName: 'Release Copilot',
			bodyText: 'All 42 checks passed on `main`.\n```bash\nbun run verify\n```'
		})
	}
}

export const RichEmbedsAndAttachments: Story = {
	args: {
		...sharedProps,
		message: makeMessage({
			bodyText: 'Here are the updated specs and link reference for today’s catchup:',
			richLinks: [
				{
					kind: 'issue',
					ref: 'ENG-142',
					entityId: '0190a0b1-0000-7000-8000-000000000142',
					title: 'Redesign channel single-message row',
					subtitle: 'In Review',
					deepLink: '/tasks?issue=ENG-142'
				},
				{
					kind: 'doc_page',
					ref: 'ui-system',
					entityId: null,
					title: 'UI/UX System §17',
					subtitle: null,
					deepLink: '/docs/ui-system'
				}
			],
			attachments: [
				{
					fileId: '0190a0b1-0000-7000-8000-000000000701',
					filename: 'channel-message-redesign.png',
					contentType: 'image/png',
					byteSize: 184320,
					scanStatus: 'clean',
					downloadUrl: '/api/v1/files/0190a0b1-0000-7000-8000-000000000701/download'
				}
			],
			linkPreviews: [
				{
					id: '0190a0b1-0000-7000-8000-000000000801',
					url: 'https://huriro.dev/docs/ui',
					canonicalUrl: 'https://huriro.dev/docs/ui',
					title: 'Huriro Design Tokens & Accessibility',
					description: 'Semantic OKLCH roles, WCAG 2.2 AA contrast rules, and density scale.',
					siteName: 'Huriro Docs',
					imageUrl: null,
					status: 'ok'
				}
			]
		})
	}
}

export const QuotedReply: Story = {
	args: {
		...sharedProps,
		messagesById: new Map([
			[
				'quoted-parent',
				makeMessage({
					id: 'quoted-parent',
					authorId: OTHER_USER_ID,
					authorDisplayName: 'Ada Lovelace',
					bodyText: 'Should we hide secondary message actions until hover or keyboard focus?'
				})
			]
		]),
		message: makeMessage({
			replyToMessageId: 'quoted-parent',
			bodyText: 'Yes — keeping a floating hover/focus dock makes scanning the channel effortless.'
		})
	}
}

export const Highlighted: Story = {
	args: {
		...sharedProps,
		highlighted: true,
		message: makeMessage({
			bodyText: 'Jumped directly to this message from channel pins.'
		})
	}
}

export const Deleted: Story = {
	args: {
		...sharedProps,
		message: makeMessage({
			deletedAt: '2026-11-28T10:30:00Z'
		})
	}
}

import type { Meta, StoryObj } from '@storybook/react-vite'
import { CitationList } from './citation-list'

const meta: Meta<typeof CitationList> = {
	title: 'AI/Scoped AI Citation List',
	component: CitationList,
	args: {
		citations: [
			{
				entityType: 'task',
				entityId: '0190a0b1-0000-7000-8000-000000000201',
				label: 'ENG-1 — Enforce contiguous cursor allocation',
				snippet: 'Allocate change_log cursors after domain and audit writes finish.',
				deepLink: '/tasks?task=ENG-1'
			},
			{
				entityType: 'doc_page',
				entityId: '0190a0b1-0000-7000-8000-000000000601',
				label: 'RFC-008: CRDT Collaboration',
				deepLink: '/docs/rfc-008'
			}
		]
	}
}
export default meta
type Story = StoryObj<typeof CitationList>

export const Default: Story = {}

export const SingleWithoutLink: Story = {
	args: {
		citations: [
			{
				entityType: 'chat_message',
				entityId: 'message-1',
				label: '#engineering rollout discussion',
				snippet: 'Latency regressions should be checked before rollout.',
				deepLink: '/chat/engineering?message=message-1'
			}
		]
	}
}

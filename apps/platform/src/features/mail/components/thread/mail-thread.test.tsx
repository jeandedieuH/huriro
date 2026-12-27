import type {
	MailConversationDto,
	MailDraftDto,
	MailIdentityDto,
	MailMessageDto,
	MailTimelineDto
} from '@huriro/contracts'
import { activateI18n } from '@huriro/i18n'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { createPreviewWorkspace } from '@/lib/sync-bootstrap'
import { WorkspaceProvider } from '@/lib/workspace'
import { ComposeOutboundDialog } from '../compose-outbound-dialog'
import { ConversationView } from '../conversation-view'
import { ForwardDialog } from '../forward-dialog'
import { findInvalidRecipientTokens, resolveRecipientList } from '../recipient-input'
import {
	buildMailSrcDoc,
	countRemoteImages,
	extractRemoteImageUrls,
	inspectExternalUrl,
	splitPlainTextQuotes
} from './mail-format-utils'
import { MailHtmlFrame } from './mail-html-frame'
import { MessageCard } from './message-card'

activateI18n('en')

function makeConversation(id: string, email: string): MailConversationDto {
	const now = '2026-12-20T10:00:00.000Z'
	return {
		id,
		workspaceId: '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e0f',
		inboxId: '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e01',
		accountId: '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e02',
		subject: `Subject for ${email}`,
		status: 'open',
		assigneeId: null,
		assigneeName: null,
		snoozedUntil: null,
		mergedIntoId: null,
		lastMessageAt: now,
		firstReplyAt: null,
		customerEmail: email,
		contactId: null,
		followUpAt: null,
		followUpCondition: null,
		slaNextDueAt: null,
		slaBreachedAt: null,
		priority: 'normal',
		tagIds: [],
		snippet: 'Hello',
		messageCount: 1,
		createdAt: now,
		updatedAt: now,
		version: 1
	}
}

function makeMessage(overrides: Partial<MailMessageDto> = {}): MailMessageDto {
	const now = '2026-12-20T10:00:00.000Z'
	return {
		id: '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e10',
		conversationId: '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e20',
		direction: 'inbound',
		rfcMessageId: '<m1@acme.example>',
		fromAddr: { email: 'alice@acme.example', name: 'Alice Smith' },
		toAddrs: [{ email: 'support@huriro.example', name: 'Support' }],
		ccAddrs: [],
		subject: 'Hello',
		snippet: 'Short preview snippet',
		sentAt: now,
		receivedAt: now,
		bodyHtml: null,
		bodyText: 'Hello team!',
		attachments: [],
		authResults: { spf: 'pass', dkim: 'pass', dmarc: 'pass' },
		sendState: null,
		createdBy: null,
		createdAt: now,
		...overrides
	}
}

describe('mail thread format utilities', () => {
	it('inspects external links and flags punycode, IP hosts, and mismatched text', () => {
		const normal = inspectExternalUrl('https://huriro.xyz/docs', 'Open docs')
		expect(normal?.hasWarning).toBe(false)

		const punycode = inspectExternalUrl('https://xn--pypal-4ve.com/login', 'PayPal')
		expect(punycode?.isPunycode).toBe(true)
		expect(punycode?.hasWarning).toBe(true)

		const ipHost = inspectExternalUrl('http://198.51.100.10/reset', 'Reset password')
		expect(ipHost?.isIpHost).toBe(true)
		expect(ipHost?.hasWarning).toBe(true)

		const mismatch = inspectExternalUrl('https://evil.example/phish', 'https://huriro.xyz/verify')
		expect(mismatch?.mismatchDisplayedHost).toBe('huriro.xyz')
		expect(mismatch?.hasWarning).toBe(true)
	})

	it('splits quoted replies from plain-text bodies', () => {
		const res = splitPlainTextQuotes(
			'Thanks for the help!\n\nOn Mon, Dec 1, Support wrote:\n> Original line\n> Second line'
		)
		expect(res.mainText).toBe('Thanks for the help!')
		expect(res.quotedText).toContain('Original line')

		const trailing = splitPlainTextQuotes('Looks good.\n\n> Quoted one\n> Quoted two')
		expect(trailing.mainText).toBe('Looks good.')
		expect(trailing.quotedText).toContain('Quoted one')
	})

	it('builds strict CSP srcDoc and rewrites remote images only after opt-in', () => {
		const html = '<p>Hi</p><img data-remote-image="https://cdn.example.com/a.png?x=1&amp;y=2" alt="Logo">'
		expect(countRemoteImages(html)).toBe(1)
		expect(extractRemoteImageUrls(html)).toEqual(['https://cdn.example.com/a.png?x=1&y=2'])

		const blocked = buildMailSrcDoc({ html, loadRemoteImages: false, dark: false })
		expect(blocked).toContain("script-src 'none'")
		expect(blocked).toContain('img-src data:;')
		expect(blocked).not.toContain('/api/v1/mail/image-proxy')

		const allowed = buildMailSrcDoc({ html, loadRemoteImages: true, dark: true })
		expect(allowed).toContain("img-src data: 'self';")
		expect(allowed).toContain(
			'src="/api/v1/mail/image-proxy?url=https%3A%2F%2Fcdn.example.com%2Fa.png%3Fx%3D1%26y%3D2"'
		)

		const resolved = buildMailSrcDoc({
			html,
			loadRemoteImages: true,
			dark: true,
			resolvedImages: new Map([['https://cdn.example.com/a.png?x=1&y=2', 'blob:huriro-test-9']])
		})
		expect(resolved).toContain('img-src data: blob:;')
		expect(resolved).toContain('src="blob:huriro-test-9"')
		expect(resolved).not.toContain('/api/v1/mail/image-proxy')
	})
})

describe('MailHtmlFrame & MessageCard', () => {
	beforeEach(() => {
		vi.restoreAllMocks()
	})

	it('blocks remote images behind a privacy banner until opted in and never allows scripts', async () => {
		const html = '<p>Welcome</p><img data-remote-image="https://cdn.example.com/logo.png" alt="Logo">'
		const fetchRemoteImage = vi.fn(async () => new Blob(['png'], { type: 'image/png' }))
		render(<MailHtmlFrame html={html} senderLabel="Huriro" fetchRemoteImage={fetchRemoteImage} />)

		const iframe = screen.getByTitle('Email body from Huriro')
		expect(iframe.getAttribute('sandbox')).toBe('allow-same-origin')
		expect(iframe.getAttribute('sandbox')).not.toContain('allow-scripts')
		expect(iframe.getAttribute('srcdoc')).not.toContain('blob:huriro-test-')

		expect(screen.getByTestId('remote-images-banner')).toBeInTheDocument()
		fireEvent.click(screen.getByRole('button', { name: 'Load remote images' }))
		await waitFor(() => expect(screen.queryByTestId('remote-images-banner')).not.toBeInTheDocument())
		expect(fetchRemoteImage).toHaveBeenCalledWith('https://cdn.example.com/logo.png')
		expect(screen.getByTitle('Email body from Huriro').getAttribute('srcdoc')).toContain(
			'src="blob:huriro-test-'
		)
	})

	it('keeps the privacy banner with a retry message when remote image loading fails', async () => {
		const html = '<p>Welcome</p><img data-remote-image="https://cdn.example.com/logo.png" alt="Logo">'
		const fetchRemoteImage = vi.fn(async () => {
			throw new Error('proxy failed')
		})
		render(<MailHtmlFrame html={html} senderLabel="Huriro" fetchRemoteImage={fetchRemoteImage} />)

		fireEvent.click(screen.getByRole('button', { name: 'Load remote images' }))
		expect(await screen.findByRole('alert')).toHaveTextContent('Could not load remote images')
		expect(screen.getByTestId('remote-images-banner')).toBeInTheDocument()
		expect(screen.getByTitle('Email body from Huriro').getAttribute('srcdoc')).not.toContain('src="blob:')
	})

	it('renders collapsible older messages, auth shields, and downloadable vs pending attachments', () => {
		const msg = makeMessage({
			attachments: [
				{
					fileId: '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e99',
					name: 'invoice.pdf',
					contentType: 'application/pdf',
					byteSize: 2048,
					scanStatus: 'clean'
				},
				{
					fileId: '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e98',
					name: 'scan-me.zip',
					contentType: 'application/zip',
					byteSize: 1024,
					scanStatus: 'pending'
				}
			]
		})

		render(
			<TooltipProvider>
				<MessageCard message={msg} collapsible defaultExpanded={false} />
			</TooltipProvider>
		)

		expect(screen.getByText('Short preview snippet')).toBeInTheDocument()
		fireEvent.click(screen.getByRole('button', { name: /Expand message: Alice Smith/ }))

		expect(screen.getByText('Verified')).toBeInTheDocument()
		const dl = screen.getByRole('link', { name: 'Download invoice.pdf' })
		expect(dl.getAttribute('href')).toBe('/api/v1/files/018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e99/download')
		expect(screen.getByText('pending')).toBeInTheDocument()
		expect(screen.queryByRole('link', { name: 'Download scan-me.zip' })).not.toBeInTheDocument()
	})

	it('flags failed SPF/DKIM/DMARC verdicts clearly', () => {
		const msg = makeMessage({ authResults: { spf: 'fail', dkim: 'pass', dmarc: 'fail' } })
		render(
			<TooltipProvider>
				<MessageCard message={msg} />
			</TooltipProvider>
		)
		expect(screen.getByText('Unverified sender')).toBeInTheDocument()
	})

	it('resets unsent composer text when switching conversations', async () => {
		const boot = await createPreviewWorkspace()
		try {
			const tlA: MailTimelineDto = {
				conversation: makeConversation('018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e20', 'alice@a.example'),
				messages: [makeMessage({ conversationId: '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e20' })],
				notes: [],
				events: [],
				drafts: [],
				linkedTasks: [],
				linkedDocs: []
			}
			const tlB: MailTimelineDto = {
				conversation: makeConversation('018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e21', 'bob@b.example'),
				messages: [
					makeMessage({
						id: '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e11',
						conversationId: '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e21',
						fromAddr: { email: 'bob@b.example', name: 'Bob' }
					})
				],
				notes: [],
				events: [],
				drafts: [],
				linkedTasks: [],
				linkedDocs: []
			}

			const baseProps = {
				loading: false,
				identities: [],
				currentUserId: boot.currentUserId,
				lastSentDraftId: null,
				lastSentAt: null,
				undoWindowSeconds: 10,
				projects: [],
				onPatch: vi.fn(async () => {}),
				onAddNote: vi.fn(async () => {}),
				onSaveReplyDraft: vi.fn(async () => {
					throw new Error('not used')
				}),
				onSendDraft: vi.fn(async () => {}),
				onUndoSend: vi.fn(async () => {}),
				onConvertToTask: vi.fn(async () => {})
			}

			const { rerender } = render(
				<TooltipProvider>
					<WorkspaceProvider boot={boot}>
						<ConversationView timeline={tlA} {...baseProps} />
					</WorkspaceProvider>
				</TooltipProvider>
			)

			const replyBox = screen.getByPlaceholderText('Write a reply…') as HTMLTextAreaElement
			fireEvent.change(replyBox, { target: { value: 'Confidential reply for Alice' } })
			expect(replyBox.value).toBe('Confidential reply for Alice')

			rerender(
				<TooltipProvider>
					<WorkspaceProvider boot={boot}>
						<ConversationView timeline={tlB} {...baseProps} />
					</WorkspaceProvider>
				</TooltipProvider>
			)

			await waitFor(() => {
				expect((screen.getByPlaceholderText('Write a reply…') as HTMLTextAreaElement).value).toBe('')
			})
		} finally {
			boot.engine.dispose()
		}
	})

	it('populates To from Reply-To, excludes all own identities on Reply all, and clears Cc when switching back to Reply', async () => {
		const boot = await createPreviewWorkspace()
		try {
			const identities: MailIdentityDto[] = [
				{
					id: '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e50',
					accountId: '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e02',
					address: 'support@huriro.example',
					displayName: 'Support',
					isDefault: true,
					createdAt: '2026-12-20T10:00:00.000Z'
				},
				{
					id: '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e51',
					accountId: '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e02',
					address: 'alias@huriro.example',
					displayName: 'Alias',
					isDefault: false,
					createdAt: '2026-12-20T10:00:00.000Z'
				}
			]
			const tl: MailTimelineDto = {
				conversation: makeConversation('018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e20', 'noreply@form.example'),
				messages: [
					makeMessage({
						conversationId: '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e20',
						fromAddr: { email: 'noreply@form.example', name: 'Web Form' },
						replyToAddrs: [{ email: 'real@client.example', name: 'Real Client' }],
						toAddrs: [{ email: 'support@huriro.example' }, { email: 'ops@client.example' }],
						ccAddrs: [{ email: 'alias@huriro.example' }, { email: 'lead@client.example' }]
					})
				],
				notes: [],
				events: [],
				drafts: [],
				linkedTasks: [],
				linkedDocs: []
			}

			render(
				<TooltipProvider>
					<WorkspaceProvider boot={boot}>
						<ConversationView
							timeline={tl}
							loading={false}
							identities={identities}
							currentUserId={boot.currentUserId}
							lastSentDraftId={null}
							lastSentAt={null}
							undoWindowSeconds={10}
							projects={[]}
							onPatch={vi.fn(async () => {})}
							onAddNote={vi.fn(async () => {})}
							onSaveReplyDraft={vi.fn(async () => {
								throw new Error('not used')
							})}
							onSendDraft={vi.fn(async () => {})}
							onUndoSend={vi.fn(async () => {})}
							onConvertToTask={vi.fn(async () => {})}
						/>
					</WorkspaceProvider>
				</TooltipProvider>
			)

			// Default Reply targets Reply-To instead of noreply From.
			expect(await screen.findByText('Real Client <real@client.example>')).toBeInTheDocument()

			// Switch to Reply all — excludes both own identities and includes external parties.
			fireEvent.click(screen.getByRole('button', { name: 'Reply all' }))
			expect(screen.getByText('Web Form <noreply@form.example>')).toBeInTheDocument()
			expect(screen.getByText('ops@client.example')).toBeInTheDocument()
			expect(screen.getByText('lead@client.example')).toBeInTheDocument()
			expect(screen.queryByText('alias@huriro.example')).not.toBeInTheDocument()

			// Switch back to Reply — Cc recipients are cleared.
			fireEvent.click(screen.getByRole('button', { name: 'Reply' }))
			await waitFor(() => {
				expect(screen.queryByText('ops@client.example')).not.toBeInTheDocument()
				expect(screen.queryByText('lead@client.example')).not.toBeInTheDocument()
			})
		} finally {
			boot.engine.dispose()
		}
	})

	it('updates an existing draft via onUpdateReplyDraft when To/Cc/From change even with identical bodyText', async () => {
		const boot = await createPreviewWorkspace()
		try {
			const identityA: MailIdentityDto = {
				id: '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e50',
				accountId: '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e02',
				address: 'support@huriro.example',
				displayName: 'Support',
				isDefault: true,
				createdAt: '2026-12-20T10:00:00.000Z'
			}
			const existingDraft: MailDraftDto = {
				id: '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e77',
				conversationId: '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e20',
				identityId: identityA.id,
				createdBy: boot.currentUserId,
				body: {},
				bodyText: 'Draft reply text',
				recipients: { to: [{ email: 'old@client.example', name: null }] },
				inReplyToId: null,
				scheduledSendAt: null,
				status: 'draft',
				lockedBy: null,
				lockedUntil: null,
				collabEnabled: false,
				reviewStatus: 'none',
				reviewerId: null,
				reviewedAt: null,
				reviewNote: null,
				metadata: {},
				version: 1,
				createdAt: '2026-12-20T10:00:00.000Z',
				updatedAt: '2026-12-20T10:00:00.000Z'
			}
			const tl: MailTimelineDto = {
				conversation: makeConversation('018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e20', 'old@client.example'),
				messages: [makeMessage({ conversationId: '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e20' })],
				notes: [],
				events: [],
				drafts: [existingDraft],
				linkedTasks: [],
				linkedDocs: []
			}
			const onUpdateReplyDraft = vi.fn(async (_draftId: string, body) => ({
				...existingDraft,
				recipients: body.recipients
			}))
			const onSaveReplyDraft = vi.fn(async () => {
				throw new Error('should not create orphan draft')
			})
			const onSendDraft = vi.fn(async () => {})

			render(
				<TooltipProvider>
					<WorkspaceProvider boot={boot}>
						<ConversationView
							timeline={tl}
							loading={false}
							identities={[identityA]}
							currentUserId={boot.currentUserId}
							lastSentDraftId={null}
							lastSentAt={null}
							undoWindowSeconds={10}
							projects={[]}
							onPatch={vi.fn(async () => {})}
							onAddNote={vi.fn(async () => {})}
							onSaveReplyDraft={onSaveReplyDraft}
							onUpdateReplyDraft={onUpdateReplyDraft}
							onSendDraft={onSendDraft}
							onUndoSend={vi.fn(async () => {})}
							onConvertToTask={vi.fn(async () => {})}
						/>
					</WorkspaceProvider>
				</TooltipProvider>
			)

			// Change To recipient without modifying body text.
			fireEvent.click(await screen.findByRole('button', { name: 'Remove old@client.example' }))
			const toInput = screen.getByLabelText('To')
			fireEvent.change(toInput, { target: { value: 'New Lead <new@client.example>' } })
			fireEvent.click(screen.getByRole('button', { name: 'Send' }))

			await waitFor(() => {
				expect(onUpdateReplyDraft).toHaveBeenCalledTimes(1)
				expect(onSaveReplyDraft).not.toHaveBeenCalled()
				expect(onUpdateReplyDraft).toHaveBeenCalledWith(
					existingDraft.id,
					expect.objectContaining({
						recipients: { to: [{ email: 'new@client.example', name: 'New Lead' }] }
					})
				)
				expect(onSendDraft).toHaveBeenCalledWith(existingDraft.id)
			})
		} finally {
			boot.engine.dispose()
		}
	})
})

describe('recipient parsing and dialog From/validation behavior', () => {
	it('parses Name <email> cleanly and flags invalid recipient tokens', () => {
		expect(resolveRecipientList([], 'Jane Doe <JANE@example.com>, bob@example.com')).toEqual([
			{ email: 'jane@example.com', name: 'Jane Doe' },
			{ email: 'bob@example.com', name: null }
		])
		expect(findInvalidRecipientTokens('ok@example.com, not-an-email')).toEqual(['not-an-email'])
	})

	it('ComposeOutboundDialog defaults to isDefault identity, renders From selector, and blocks invalid draft recipients', async () => {
		const boot = await createPreviewWorkspace()
		try {
			const identities: MailIdentityDto[] = [
				{
					id: '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e60',
					accountId: 'acct-1',
					address: 'nondefault@huriro.example',
					displayName: 'Non Default',
					isDefault: false,
					createdAt: '2026-12-20T10:00:00.000Z'
				},
				{
					id: '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e61',
					accountId: 'acct-1',
					address: 'primary@huriro.example',
					displayName: 'Primary',
					isDefault: true,
					createdAt: '2026-12-20T10:00:00.000Z'
				}
			]
			const onSubmit = vi.fn(async () => {})
			render(
				<WorkspaceProvider boot={boot}>
					<ComposeOutboundDialog
						open={true}
						onOpenChange={() => {}}
						inboxes={[
							{
								id: 'inbox-1',
								workspaceId: boot.workspaceId,
								name: 'Support',
								position: 'a0',
								settings: {},
								visibility: 'shared',
								ownerUserId: null,
								createdBy: boot.currentUserId,
								openCount: 0,
								createdAt: '2026-12-20T10:00:00.000Z'
							}
						]}
						identities={identities}
						onSubmit={onSubmit}
					/>
				</WorkspaceProvider>
			)

			const dialog = await screen.findByRole('dialog')
			expect(within(dialog).getByLabelText('From').textContent).toContain('Primary <primary@huriro.example>')

			fireEvent.change(within(dialog).getByLabelText('To'), {
				target: { value: 'valid@client.example, bad-email' }
			})
			fireEvent.change(within(dialog).getByLabelText('Subject'), { target: { value: 'Hello' } })
			fireEvent.change(within(dialog).getByLabelText('Message'), { target: { value: 'Hi!' } })
			fireEvent.click(within(dialog).getByRole('button', { name: 'Create draft' }))

			expect(await within(dialog).findByRole('alert')).toHaveTextContent('Invalid email address')
			expect(onSubmit).not.toHaveBeenCalled()
		} finally {
			boot.engine.dispose()
		}
	})

	it('ForwardDialog defaults to preferredAccountId default identity and parses Name <email>', async () => {
		const boot = await createPreviewWorkspace()
		try {
			const identities: MailIdentityDto[] = [
				{
					id: 'id-other-acct',
					accountId: 'acct-other',
					address: 'sales@huriro.example',
					displayName: 'Sales',
					isDefault: true,
					createdAt: '2026-12-20T10:00:00.000Z'
				},
				{
					id: 'id-conv-acct',
					accountId: 'acct-conv',
					address: 'support@huriro.example',
					displayName: 'Support',
					isDefault: true,
					createdAt: '2026-12-20T10:00:00.000Z'
				}
			]
			const onSubmit = vi.fn(async () => {})
			render(
				<WorkspaceProvider boot={boot}>
					<ForwardDialog
						open={true}
						onOpenChange={() => {}}
						subject="Need help"
						identities={identities}
						preferredAccountId="acct-conv"
						onSubmit={onSubmit}
					/>
				</WorkspaceProvider>
			)

			const dialog = await screen.findByRole('dialog')
			expect(within(dialog).getByLabelText('From').textContent).toContain('Support <support@huriro.example>')

			fireEvent.change(within(dialog).getByLabelText('To'), {
				target: { value: 'Vendor Team <vendor@partner.example>' }
			})
			fireEvent.change(within(dialog).getByLabelText('Message'), { target: { value: 'FYI' } })
			fireEvent.click(within(dialog).getByRole('button', { name: 'Create forward draft' }))

			await waitFor(() => {
				expect(onSubmit).toHaveBeenCalledWith(
					expect.objectContaining({
						identityId: 'id-conv-acct',
						recipients: { to: [{ email: 'vendor@partner.example', name: 'Vendor Team' }] }
					})
				)
			})
		} finally {
			boot.engine.dispose()
		}
	})
})

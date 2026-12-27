import type {
	ContactDto,
	CreateOutboundConversationBody,
	MailAddress,
	MailIdentityDto,
	MailInboxDto
} from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { Paperclip, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DateTimePicker } from '@/components/ui/date-time-picker'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useWorkspace } from '@/lib/workspace'
import { findInvalidRecipientTokens, RecipientInput, resolveRecipientList } from './recipient-input'

export interface ComposeOutboundDialogProps {
	readonly open: boolean
	readonly onOpenChange: (open: boolean) => void
	readonly inboxes: readonly MailInboxDto[]
	readonly identities: readonly MailIdentityDto[]
	readonly contacts?: readonly ContactDto[] | undefined
	readonly defaultInboxId?: string | null | undefined
	readonly onSubmit: (body: CreateOutboundConversationBody) => Promise<void>
}

interface AttachedFileChip {
	readonly id: string
	readonly filename: string
}

/**
 * Proactive outbound email composer creating a conversation shell + initial draft
 * with To/Cc/Bcc autocomplete, file attachments, Send Later, and Follow-Up options.
 */
export function ComposeOutboundDialog({
	open,
	onOpenChange,
	inboxes,
	identities,
	contacts = [],
	defaultInboxId,
	onSubmit
}: ComposeOutboundDialogProps) {
	const { api } = useWorkspace()
	const fileInputRef = useRef<HTMLInputElement | null>(null)
	const defaultIdentity = identities.find((i) => i.isDefault) ?? identities[0] ?? null
	const [inboxId, setInboxId] = useState(defaultInboxId ?? inboxes[0]?.id ?? '')
	const [identityId, setIdentityId] = useState(defaultIdentity?.id ?? '')
	const [toRecipients, setToRecipients] = useState<MailAddress[]>([])
	const [toDraft, setToDraft] = useState('')
	const [showCcBcc, setShowCcBcc] = useState(false)
	const [ccRecipients, setCcRecipients] = useState<MailAddress[]>([])
	const [ccDraft, setCcDraft] = useState('')
	const [bccRecipients, setBccRecipients] = useState<MailAddress[]>([])
	const [bccDraft, setBccDraft] = useState('')
	const [attachments, setAttachments] = useState<AttachedFileChip[]>([])
	const [uploading, setUploading] = useState(false)
	const [scheduledSendAt, setScheduledSendAt] = useState('')
	const [followUpAt, setFollowUpAt] = useState('')
	const [followUpCondition, setFollowUpCondition] = useState<'if_no_reply' | 'always'>('if_no_reply')
	const [subject, setSubject] = useState('')
	const [bodyText, setBodyText] = useState('')
	const [formError, setFormError] = useState<string | null>(null)
	const [busy, setBusy] = useState(false)

	useEffect(() => {
		if (!open) return
		setFormError(null)
		setInboxId(defaultInboxId ?? inboxes[0]?.id ?? '')
	}, [defaultInboxId, inboxes, open])

	useEffect(() => {
		if (!defaultIdentity) return
		setIdentityId((prev) => (identities.some((i) => i.id === prev) ? prev : defaultIdentity.id))
	}, [defaultIdentity, identities])

	const handleUploadFiles = async (files: FileList | null) => {
		if (!files || files.length === 0 || uploading) return
		setUploading(true)
		try {
			const uploaded: AttachedFileChip[] = []
			for (const file of Array.from(files)) {
				const dto = await api.uploadFile(file)
				uploaded.push({ id: dto.id, filename: dto.filename })
			}
			setAttachments((prev) => [...prev, ...uploaded])
		} finally {
			setUploading(false)
			if (fileInputRef.current) fileInputRef.current.value = ''
		}
	}

	const handleSubmit = async (ev: React.FormEvent) => {
		ev.preventDefault()
		const resolvedInbox = inboxId || inboxes[0]?.id
		const resolvedIdentity =
			(identityId && identities.some((i) => i.id === identityId) ? identityId : null) ?? defaultIdentity?.id
		const invalid = [
			...findInvalidRecipientTokens(toDraft),
			...findInvalidRecipientTokens(ccDraft),
			...findInvalidRecipientTokens(bccDraft)
		]
		if (invalid.length > 0) {
			setFormError(t('mail.compose.invalid-recipient', { value: invalid[0] ?? '' }))
			return
		}
		setFormError(null)
		const toList = resolveRecipientList(toRecipients, toDraft)
		const ccList = resolveRecipientList(ccRecipients, ccDraft)
		const bccList = resolveRecipientList(bccRecipients, bccDraft)
		if (
			!resolvedInbox ||
			!resolvedIdentity ||
			toList.length === 0 ||
			!subject.trim() ||
			!bodyText.trim() ||
			busy
		) {
			return
		}
		setBusy(true)
		try {
			await onSubmit({
				inboxId: resolvedInbox,
				identityId: resolvedIdentity,
				subject: subject.trim(),
				recipients: {
					to: toList,
					...(ccList.length > 0 ? { cc: ccList } : {}),
					...(bccList.length > 0 ? { bcc: bccList } : {})
				},
				bodyText: bodyText.trim(),
				...(scheduledSendAt ? { scheduledSendAt: new Date(scheduledSendAt).toISOString() } : {}),
				...(followUpAt ? { followUpAt: new Date(followUpAt).toISOString(), followUpCondition } : {}),
				...(attachments.length > 0 ? { attachmentFileIds: attachments.map((a) => a.id) } : {})
			})
			setToRecipients([])
			setToDraft('')
			setCcRecipients([])
			setCcDraft('')
			setBccRecipients([])
			setBccDraft('')
			setAttachments([])
			setScheduledSendAt('')
			setFollowUpAt('')
			setSubject('')
			setBodyText('')
			onOpenChange(false)
		} finally {
			setBusy(false)
		}
	}

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-lg">
				<DialogHeader>
					<DialogTitle>{t('mail.compose.title')}</DialogTitle>
					<DialogDescription>{t('mail.composer.from')}</DialogDescription>
				</DialogHeader>
				<form onSubmit={(ev) => void handleSubmit(ev)} className="space-y-3">
					{inboxes.length > 0 ? (
						<div className="space-y-1">
							<label htmlFor="compose-inbox" className="text-xs font-medium text-foreground">
								{t('mail.compose.inbox')}
							</label>
							<Select value={inboxId} onValueChange={setInboxId}>
								<SelectTrigger id="compose-inbox" aria-label={t('mail.compose.inbox')}>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{inboxes.map((inbox) => (
										<SelectItem key={inbox.id} value={inbox.id}>
											{inbox.name}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
					) : null}

					{identities.length > 0 ? (
						<div className="space-y-1">
							<label htmlFor="compose-from" className="text-xs font-medium text-foreground">
								{t('mail.composer.from')}
							</label>
							{identities.length > 1 ? (
								<Select value={identityId} onValueChange={setIdentityId}>
									<SelectTrigger id="compose-from" aria-label={t('mail.composer.from')}>
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										{identities.map((i) => (
											<SelectItem key={i.id} value={i.id}>
												{i.displayName ? `${i.displayName} <${i.address}>` : i.address}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							) : (
								<p id="compose-from" className="text-xs text-muted-foreground">
									{defaultIdentity?.displayName
										? `${defaultIdentity.displayName} <${defaultIdentity.address}>`
										: defaultIdentity?.address}
								</p>
							)}
						</div>
					) : null}

					<div className="space-y-1">
						<div className="flex items-center justify-between">
							<label htmlFor="compose-to" className="text-xs font-medium text-foreground">
								{t('mail.compose.to')}
							</label>
							<button
								type="button"
								onClick={() => setShowCcBcc((v) => !v)}
								className="text-xs text-muted-foreground hover:text-foreground"
							>
								{t('mail.compose.show-cc-bcc')}
							</button>
						</div>
						<RecipientInput
							id="compose-to"
							required
							recipients={toRecipients}
							draftText={toDraft}
							onDraftTextChange={setToDraft}
							onChange={setToRecipients}
							contacts={contacts}
							placeholder={t('mail.compose.to-placeholder')}
						/>
					</div>

					{showCcBcc ? (
						<div className="grid gap-2 sm:grid-cols-2">
							<div className="space-y-1">
								<label htmlFor="compose-cc" className="text-xs font-medium text-foreground">
									{t('mail.compose.cc')}
								</label>
								<RecipientInput
									id="compose-cc"
									recipients={ccRecipients}
									draftText={ccDraft}
									onDraftTextChange={setCcDraft}
									onChange={setCcRecipients}
									contacts={contacts}
									placeholder={t('mail.compose.to-placeholder')}
								/>
							</div>
							<div className="space-y-1">
								<label htmlFor="compose-bcc" className="text-xs font-medium text-foreground">
									{t('mail.compose.bcc')}
								</label>
								<RecipientInput
									id="compose-bcc"
									recipients={bccRecipients}
									draftText={bccDraft}
									onDraftTextChange={setBccDraft}
									onChange={setBccRecipients}
									contacts={contacts}
									placeholder={t('mail.compose.to-placeholder')}
								/>
							</div>
						</div>
					) : null}

					<div className="space-y-1">
						<label htmlFor="compose-subject" className="text-xs font-medium text-foreground">
							{t('mail.compose.subject')}
						</label>
						<Input
							id="compose-subject"
							required
							placeholder={t('mail.compose.subject-placeholder')}
							value={subject}
							onChange={(e) => setSubject(e.target.value)}
						/>
					</div>

					<div className="space-y-1">
						<label htmlFor="compose-body" className="text-xs font-medium text-foreground">
							{t('mail.compose.body')}
						</label>
						<textarea
							id="compose-body"
							rows={4}
							required
							value={bodyText}
							onChange={(e) => setBodyText(e.target.value)}
							className="w-full resize-y rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
						/>
					</div>

					<div className="grid gap-2 sm:grid-cols-2">
						<div className="space-y-1">
							<label htmlFor="compose-send-later" className="text-xs font-medium text-foreground">
								{t('mail.send-later.custom')}
							</label>
							<DateTimePicker id="compose-send-later" value={scheduledSendAt} onChange={setScheduledSendAt} />
						</div>
						<div className="space-y-1">
							<label htmlFor="compose-follow-up" className="text-xs font-medium text-foreground">
								{t('mail.followup.custom')}
							</label>
							<div className="flex gap-1.5">
								<DateTimePicker id="compose-follow-up" value={followUpAt} onChange={setFollowUpAt} />
								{followUpAt ? (
									<Select
										value={followUpCondition}
										onValueChange={(value) => setFollowUpCondition(value as 'if_no_reply' | 'always')}
									>
										<SelectTrigger
											aria-label={t('mail.followup.title')}
											className="h-8 w-auto min-w-28 text-xs"
										>
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="if_no_reply">{t('mail.followup.condition-no-reply')}</SelectItem>
											<SelectItem value="always">{t('mail.followup.condition-always')}</SelectItem>
										</SelectContent>
									</Select>
								) : null}
							</div>
						</div>
					</div>

					<div className="flex flex-wrap items-center gap-2">
						<input
							ref={fileInputRef}
							type="file"
							multiple
							aria-label={t('mail.compose.attach-file')}
							className="sr-only"
							onChange={(e) => void handleUploadFiles(e.target.files)}
						/>
						<Button
							size="sm"
							tone="outline"
							type="button"
							disabled={uploading}
							onClick={() => fileInputRef.current?.click()}
						>
							<Paperclip className="size-3.5" aria-hidden />
							<span>{uploading ? t('mail.compose.uploading') : t('mail.compose.attach-file')}</span>
						</Button>
						{attachments.map((att) => (
							<Badge key={att.id} tone="secondary" className="gap-1 text-xs">
								<span>{att.filename}</span>
								<button
									type="button"
									aria-label={t('mail.compose.remove-attachment', { name: att.filename })}
									onClick={() => setAttachments((prev) => prev.filter((item) => item.id !== att.id))}
								>
									<X className="size-3" aria-hidden />
								</button>
							</Badge>
						))}
					</div>

					{formError ? (
						<p role="alert" className="text-xs text-destructive">
							{formError}
						</p>
					) : null}

					<DialogFooter>
						<Button type="button" tone="outline" onClick={() => onOpenChange(false)}>
							{t('chat.pins.close')}
						</Button>
						<Button type="submit" loading={busy} disabled={busy || uploading || identities.length === 0}>
							{t('mail.compose.create')}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	)
}

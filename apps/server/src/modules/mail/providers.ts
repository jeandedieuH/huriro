/**
 * Mail provider adapters (§14.2, §14.7). External mailboxes are ADAPTERS —
 * Huriro tables remain the canonical store; provider ids live in
 * `provider_ref` as a cache, never as keys.
 *
 * Phase coverage:
 *   phase 1 — inbound-parse webhook (token-authed) + outbound relay (SMTP)
 *   phase 2 — Gmail API, Microsoft Graph, generic IMAP via imapflow
 *
 * Credentials come out of `mail_accounts.credentials_encrypted`
 * (envelope-decrypted in service.ts) — adapters only see plain config and
 * never log them.
 */
import { createHash } from 'node:crypto'
import { type DnsResolver, type SafeEgressOptions, safeEgressFetch } from '../../api/egress'
import { resolveSmtpConnectionTarget } from '../../email'

export interface MailProviderRequestOptions {
	readonly fetchImpl?: typeof fetch | undefined
	readonly resolver?: DnsResolver | undefined
}

const textDecoder = new TextDecoder()

function providerErrorMessage(provider: string, status: number, bodyBytes: Uint8Array): string {
	let detail = ''
	try {
		const parsed = JSON.parse(textDecoder.decode(bodyBytes)) as {
			error?: string | { message?: string; code?: string }
			error_description?: string
			message?: string
		}
		if (typeof parsed.error === 'string') detail = parsed.error
		else if (parsed.error && typeof parsed.error === 'object' && typeof parsed.error.message === 'string') {
			detail = parsed.error.message
		} else if (typeof parsed.error_description === 'string') {
			detail = parsed.error_description
		} else if (typeof parsed.message === 'string') {
			detail = parsed.message
		}
	} catch {
		// Non-JSON error body — fall back to the status line.
	}
	const base = `${provider} API ${status}`
	return detail ? `${base}: ${detail.replace(/\s+/g, ' ').trim().slice(0, 240)}` : base
}

async function safeProviderFetch(
	provider: string,
	code: string,
	url: string,
	opts: SafeEgressOptions,
	requestOpts?: MailProviderRequestOptions
): Promise<Awaited<ReturnType<typeof safeEgressFetch>>> {
	try {
		return await safeEgressFetch(url, {
			...opts,
			...(requestOpts?.fetchImpl ? { fetcher: requestOpts.fetchImpl } : {}),
			...(requestOpts?.resolver ? { resolver: requestOpts.resolver } : {})
		})
	} catch (err) {
		const detail = err instanceof Error ? err.message : 'network error'
		throw new MailProviderError(
			code,
			`${provider} request failed: ${detail.replace(/\s+/g, ' ').trim().slice(0, 200)}`
		)
	}
}

export interface MailAddress {
	readonly email: string
	readonly name?: string | null
}

export interface OutboundMail {
	readonly from: MailAddress
	readonly to: readonly MailAddress[]
	readonly cc: readonly MailAddress[]
	readonly bcc: readonly MailAddress[]
	readonly subject: string
	readonly textBody: string
	readonly htmlBody: string | null
	readonly inReplyTo: string | null
	readonly references: readonly string[]
	readonly messageId: string | null
	readonly attachments: readonly {
		readonly filename: string
		readonly contentType: string
		readonly content: Uint8Array
	}[]
}

export interface SendResult {
	readonly providerMessageId: string | null
	readonly accepted: readonly string[]
	readonly rejected: readonly string[]
}

/** Outbound transport — relay (phase 1) or provider API (phase 2). */
export interface MailTransport {
	send(mail: OutboundMail): Promise<SendResult>
}

export interface FetchedInbound {
	readonly raw: Uint8Array
	/** Provider message id — cache only (dedupe happens on rfc_message_id). */
	readonly providerMessageId: string | null
}

export interface SyncBatch {
	readonly messages: readonly FetchedInbound[]
	/** Opaque next cursor for the provider (uidnext / historyId / delta link). */
	readonly nextSyncState: Record<string, unknown>
	/** True when the provider wants another cycle immediately. */
	readonly more: boolean
}

/** Inbound poller for connected-mailbox providers. */
export interface MailPoller {
	poll(args: {
		readonly accountAddress: string
		readonly credentials: Record<string, unknown>
		readonly syncState: Record<string, unknown>
		readonly maxMessages: number
	}): Promise<SyncBatch>
}

// ---------- shared helpers ----------

/** SHA-256 hex of an inbound-parse URL token (stored, never the raw token). */
export function hashInboundToken(token: string): string {
	return createHash('sha256').update(token, 'utf8').digest('hex')
}

function fmtAddr(a: MailAddress): string {
	const name = a.name?.replace(/["\\\r\n]/g, ' ').trim()
	const email = a.email.replace(/[\r\n<>]/g, '').trim()
	return name ? `"${name}" <${email}>` : `<${email}>`
}

/**
 * Build a safe RFC 822 message. nodemailer's MailComposer handles encoding —
 * we still sanitize headers' worth of injection vectors up-front so a hostile
 * display name can never fold a header.
 *
 * Pass `{ keepBcc: true }` for API transports (Gmail/Graph) that read the
 * `Bcc` header from the MIME payload and strip it before delivery; keep it
 * `false` (default) for SMTP where Bcc rides the envelope only.
 */
export function buildRfc822(
	mail: OutboundMail,
	opts?: { readonly keepBcc?: boolean | undefined }
): Promise<Buffer> {
	const clean = (s: string) => s.replace(/[\r\n]/g, ' ').trim()
	return new Promise((resolve, reject) => {
		import('nodemailer/lib/mail-composer/index.js')
			.then((mod) => {
				const Composer = (
					mod as {
						default?: new (
							opts: Record<string, unknown>
						) => {
							compile(): { keepBcc?: boolean; build(cb: (e: Error | null, b: Buffer) => void): void }
						}
					}
				).default
				if (!Composer) return reject(new Error('nodemailer MailComposer unavailable'))
				const composer = new Composer({
					from: fmtAddr(mail.from),
					to: mail.to.map(fmtAddr).join(', '),
					cc: mail.cc.length > 0 ? mail.cc.map(fmtAddr).join(', ') : undefined,
					bcc: mail.bcc.length > 0 ? mail.bcc.map(fmtAddr).join(', ') : undefined,
					subject: clean(mail.subject).slice(0, 400),
					text: mail.textBody,
					html: mail.htmlBody ?? undefined,
					inReplyTo: mail.inReplyTo ?? undefined,
					references: mail.references.length > 0 ? [...mail.references] : undefined,
					messageId: mail.messageId ?? undefined,
					attachments: mail.attachments.map((a) => ({
						filename: a.filename.replace(/[\r\n"]/g, '_').slice(0, 200),
						contentType: a.contentType,
						content: Buffer.from(a.content)
					}))
				})
				const compiled = composer.compile()
				if (opts?.keepBcc === true) {
					compiled.keepBcc = true
				}
				compiled.build((err, buf) => (err ? reject(err) : resolve(buf)))
			})
			.catch(reject)
	})
}

interface SmtpTransportConfig {
	readonly host: string
	readonly port: number
	readonly secure: boolean
	readonly user?: string | undefined
	readonly pass?: string | undefined
}

/** nodemailer SMTP transport — instance relay or per-account SMTP (IMAP accounts). */
export function createSmtpTransport(cfg: SmtpTransportConfig): MailTransport {
	return {
		async send(mail) {
			const target = await resolveSmtpConnectionTarget(cfg.host)
			const nodemailer = await import('nodemailer')
			const transport = nodemailer.createTransport({
				host: target.host,
				port: cfg.port,
				secure: cfg.secure,
				...(target.servername
					? { servername: target.servername, tls: { servername: target.servername } }
					: {}),
				auth: cfg.user ? { user: cfg.user, pass: cfg.pass ?? '' } : undefined,
				connectionTimeout: 15_000,
				socketTimeout: 30_000
			})
			try {
				const raw = await buildRfc822(mail)
				const envelope = {
					from: mail.from.email,
					to: [...mail.to, ...mail.cc, ...mail.bcc].map((a) => a.email)
				}
				const info = await transport.sendMail({ envelope, raw })
				return {
					providerMessageId: typeof info.messageId === 'string' ? info.messageId : null,
					accepted: (info.accepted ?? []).map(String),
					rejected: (info.rejected ?? []).map(String)
				}
			} finally {
				transport.close()
			}
		}
	}
}

/** Gmail API sender (users.messages.send with raw RFC 822). */
export function createGmailTransport(accessToken: string, opts?: MailProviderRequestOptions): MailTransport {
	return {
		async send(mail) {
			const raw = await buildRfc822(mail, { keepBcc: true })
			const res = await safeProviderFetch(
				'Gmail',
				'gmail_send_failed',
				'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
				{
					method: 'POST',
					headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' },
					body: JSON.stringify({ raw: raw.toString('base64url') }),
					timeoutMs: 20_000,
					maxBytes: 65_536
				},
				opts
			)
			if (res.status >= 300) {
				throw new MailProviderError(
					'gmail_send_failed',
					providerErrorMessage('Gmail', res.status, res.bodyBytes)
				)
			}
			let body: { id?: string } = {}
			try {
				body = JSON.parse(textDecoder.decode(res.bodyBytes)) as { id?: string }
			} catch {
				// Empty/non-JSON success body is still a sent message.
			}
			return {
				providerMessageId: body.id ?? null,
				accepted: [...mail.to, ...mail.cc, ...mail.bcc].map((a) => a.email),
				rejected: []
			}
		}
	}
}

/** Microsoft Graph sender (POST /me/sendMail with Base64-encoded MIME payload). */
export function createGraphTransport(accessToken: string, opts?: MailProviderRequestOptions): MailTransport {
	return {
		async send(mail) {
			const raw = await buildRfc822(mail, { keepBcc: true })
			const res = await safeProviderFetch(
				'Microsoft Graph',
				'graph_send_failed',
				'https://graph.microsoft.com/v1.0/me/sendMail',
				{
					method: 'POST',
					headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'text/plain' },
					// Microsoft Graph requires raw MIME with Content-Type: text/plain to be Base64-encoded.
					body: raw.toString('base64'),
					timeoutMs: 20_000,
					maxBytes: 65_536
				},
				opts
			)
			if (res.status >= 300 && res.status !== 202) {
				throw new MailProviderError(
					'graph_send_failed',
					providerErrorMessage('Microsoft Graph', res.status, res.bodyBytes)
				)
			}
			return {
				providerMessageId: null,
				accepted: [...mail.to, ...mail.cc, ...mail.bcc].map((a) => a.email),
				rejected: []
			}
		}
	}
}

export class MailProviderError extends Error {
	readonly providerCode: string
	readonly permanent: boolean
	/** True for per-minute quota / rate-limit refusals — transient, retry later. */
	readonly rateLimited: boolean
	readonly status?: number | undefined
	constructor(
		providerCode: string,
		message: string,
		opts?: {
			readonly permanent?: boolean | undefined
			readonly status?: number | undefined
			readonly rateLimited?: boolean | undefined
		}
	) {
		super(message)
		this.name = 'MailProviderError'
		this.providerCode = providerCode
		this.permanent = opts?.permanent ?? false
		this.rateLimited = opts?.rateLimited ?? false
		this.status = opts?.status
	}
}

// ---------- inbound pollers ----------

const MAX_SYNC_MESSAGES = 500

/** Generic IMAP poller via imapflow — UID-validity aware, markSeen=false. */
export function createImapPoller(): MailPoller {
	return {
		async poll({ credentials, syncState, maxMessages }) {
			const { ImapFlow } = await import('imapflow')
			const host = String(credentials['imapHost'] ?? '')
			const user = String(credentials['imapUser'] ?? '')
			const pass = String(credentials['imapPassword'] ?? '')
			if (!host || !user) throw new MailProviderError('imap_unconfigured', 'IMAP host/user missing')

			const client = new ImapFlow({
				host,
				port: Number(credentials['imapPort'] ?? 993),
				secure: credentials['imapTls'] !== false,
				auth: { user, pass },
				logger: false
			})
			const out: FetchedInbound[] = []
			try {
				await client.connect()
				const mailbox = String(credentials['imapMailbox'] ?? 'INBOX')
				const lock = await client.getMailboxLock(mailbox)
				try {
					const state = client.mailbox
					const prevUidNext = Number(syncState['uidNext'] ?? 0)
					const uidValidity =
						state && typeof state === 'object' && state.uidValidity ? String(state.uidValidity) : null
					const prevValidity = syncState['uidValidity'] ? String(syncState['uidValidity']) : null

					// UIDVALIDITY changed → server reassigned UIDs; resync from scratch.
					const startUid = uidValidity && prevValidity && uidValidity !== prevValidity ? 1 : prevUidNext
					const range = `${Math.max(startUid, 1)}:*`
					const limit = Math.min(maxMessages, MAX_SYNC_MESSAGES)
					let lastUid = startUid
					for await (const msg of client.fetch(range, { source: true, uid: true }, { uid: true })) {
						if (msg.uid < startUid) continue
						if (out.length >= limit) break
						if (msg.source) out.push({ raw: new Uint8Array(msg.source), providerMessageId: String(msg.uid) })
						if (msg.uid > lastUid) lastUid = msg.uid
					}
					const serverUidNext =
						state && typeof state === 'object' && state.uidNext ? Number(state.uidNext) : 0
					const nextState: Record<string, unknown> = {
						uidNext: Math.max(lastUid + 1, serverUidNext),
						...(uidValidity ? { uidValidity } : {})
					}
					return { messages: out, nextSyncState: nextState, more: out.length >= limit }
				} finally {
					lock.release()
				}
			} finally {
				await client.logout().catch(() => client.close())
			}
		}
	}
}

const GMAIL_RATE_LIMIT_REASONS = new Set([
	'rateLimitExceeded',
	'userRateLimitExceeded',
	'quotaExceeded',
	'dailyLimitExceeded'
])

function gmailBodyIsRateLimited(bodyBytes: Uint8Array): boolean {
	try {
		const parsed = JSON.parse(textDecoder.decode(bodyBytes)) as {
			error?: {
				message?: string
				status?: string
				errors?: { reason?: string }[]
				details?: { reason?: string }[]
			}
		}
		const err = parsed.error
		if (!err) return false
		if (err.status === 'RESOURCE_EXHAUSTED') return true
		if (err.errors?.some((e) => e.reason && GMAIL_RATE_LIMIT_REASONS.has(e.reason))) return true
		if (err.details?.some((d) => d.reason === 'RATE_LIMIT_EXCEEDED')) return true
		const message = (err.message ?? '').toLowerCase()
		return message.includes('quota exceeded') || message.includes('rate limit exceeded')
	} catch {
		return false
	}
}

async function gmailApi(
	accessToken: string,
	path: string,
	opts?: MailProviderRequestOptions,
	maxBytes = 2_000_000
): Promise<Record<string, unknown>> {
	const res = await safeProviderFetch(
		'Gmail',
		'gmail_api_error',
		`https://gmail.googleapis.com/gmail/v1/users/me/${path}`,
		{
			method: 'GET',
			headers: { authorization: `Bearer ${accessToken}` },
			timeoutMs: 20_000,
			maxBytes
		},
		opts
	)
	if (res.status >= 300) {
		throw new MailProviderError('gmail_api_error', providerErrorMessage('Gmail', res.status, res.bodyBytes), {
			status: res.status,
			permanent: res.status === 401,
			rateLimited: res.status === 429 || (res.status === 403 && gmailBodyIsRateLimited(res.bodyBytes))
		})
	}
	try {
		return JSON.parse(textDecoder.decode(res.bodyBytes)) as Record<string, unknown>
	} catch {
		throw new MailProviderError('gmail_api_error', 'Gmail API returned an invalid JSON response')
	}
}

/**
 * Gmail `messages.get?format=raw` costs 60 quota units under the May-2026 quota
 * model (6,000 units/minute/user), so a 500-message cold fetch (30,000 units)
 * trips `403 rateLimitExceeded` before completing. Cap each poll well below the
 * per-user minute budget (40 × 60 = 2,400 units, leaving room for sends at 100
 * units and other Gmail clients) and persist the remaining ids in `sync_state`
 * so progress survives across polls instead of restarting the batch.
 */
const GMAIL_MESSAGES_PER_POLL = 40
const GMAIL_HISTORY_MAX_PAGES = 50

/**
 * Gmail delivers non-Primary inbox tabs with a CATEGORY_* label; Primary mail
 * carries CATEGORY_PERSONAL (or no category label when tabs are disabled).
 * Huriro's shared inbox only ingests Primary, so the backfill listing excludes
 * the other tabs server-side and every fetched message is re-checked against
 * its labelIds (also covering incremental history and label races).
 */
const GMAIL_NON_PRIMARY_CATEGORY_LABELS = new Set([
	'CATEGORY_PROMOTIONS',
	'CATEGORY_SOCIAL',
	'CATEGORY_UPDATES',
	'CATEGORY_FORUMS'
])
const GMAIL_PRIMARY_ONLY_QUERY = '-category:promotions -category:social -category:updates -category:forums'

const GMAIL_EXCLUDED_LABELS = new Set(['DRAFT', 'TRASH', 'SPAM'])

function isGmailPrimaryMessage(labelIds: readonly string[] | undefined): boolean {
	if (!labelIds || labelIds.length === 0) return true
	if (!labelIds.includes('INBOX')) return false
	return !labelIds.some(
		(label) => GMAIL_EXCLUDED_LABELS.has(label) || GMAIL_NON_PRIMARY_CATEGORY_LABELS.has(label)
	)
}

function pushUniqueGmailIds(target: string[], seen: Set<string>, ids: readonly string[]): void {
	for (const id of ids) {
		if (!id || seen.has(id)) continue
		seen.add(id)
		target.push(id)
	}
}

function readGmailPendingIds(syncState: Record<string, unknown>): {
	ids: string[]
	historyId: string | null
} {
	const rawIds = syncState['pendingMessageIds']
	const ids = Array.isArray(rawIds)
		? rawIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
		: []
	const rawHistoryId = syncState['pendingHistoryId']
	const historyId = typeof rawHistoryId === 'string' && rawHistoryId.length > 0 ? rawHistoryId : null
	return { ids, historyId }
}

/** Gmail poller — history.list delta when we hold a historyId, else recent list. */
export function createGmailPoller(accessToken: string, opts?: MailProviderRequestOptions): MailPoller {
	return {
		async poll({ syncState, maxMessages }) {
			const limit = Math.min(maxMessages, MAX_SYNC_MESSAGES)
			const committedHistoryId = syncState['historyId'] ? String(syncState['historyId']) : null
			const pendingState = readGmailPendingIds(syncState)
			let pendingIds = pendingState.ids
			let pendingHistoryId = pendingState.historyId

			const bootstrapFromInbox = async () => {
				// Capture the mailbox history id BEFORE listing the inbox so messages
				// that arrive while the backfill drains across several polls are
				// replayed by the next history sync instead of being skipped.
				const profile = (await gmailApi(accessToken, 'profile', opts)) as { historyId?: string }
				const listParams = new URLSearchParams({
					labelIds: 'INBOX',
					maxResults: String(limit),
					q: GMAIL_PRIMARY_ONLY_QUERY
				})
				const list = (await gmailApi(accessToken, `messages?${listParams.toString()}`, opts)) as {
					messages?: { id?: string }[]
				}
				const ids: string[] = []
				const seen = new Set<string>()
				pushUniqueGmailIds(
					ids,
					seen,
					(list.messages ?? []).map((m) => m.id ?? '')
				)
				pendingIds = ids
				pendingHistoryId = profile.historyId ?? null
			}

			if (pendingIds.length === 0) {
				if (committedHistoryId) {
					try {
						// Incremental history sync (§14.2): list message-added records.
						const ids: string[] = []
						const seen = new Set<string>()
						let latestHistoryId = committedHistoryId
						let pageToken: string | undefined
						for (let page = 0; page < GMAIL_HISTORY_MAX_PAGES; page++) {
							const qs = new URLSearchParams({
								startHistoryId: committedHistoryId,
								historyTypes: 'messageAdded',
								labelId: 'INBOX',
								maxResults: String(Math.min(limit, 500))
							})
							if (pageToken) qs.set('pageToken', pageToken)
							const hist = (await gmailApi(accessToken, `history?${qs.toString()}`, opts)) as {
								history?: {
									messagesAdded?: { message?: { id?: string; labelIds?: string[] } }[]
								}[]
								historyId?: string
								nextPageToken?: string
							}
							for (const h of hist.history ?? []) {
								for (const m of h.messagesAdded ?? []) {
									const msg = m.message
									if (!msg?.id || !isGmailPrimaryMessage(msg.labelIds)) continue
									pushUniqueGmailIds(ids, seen, [msg.id])
								}
							}
							if (hist.historyId) latestHistoryId = hist.historyId
							if (!hist.nextPageToken) break
							pageToken = hist.nextPageToken
						}
						pendingIds = ids
						pendingHistoryId = latestHistoryId
					} catch (err) {
						// Gmail returns 404 when startHistoryId has aged out of history retention;
						// recover cleanly by re-bootstrapping from the inbox listing.
						if (err instanceof MailProviderError && err.status === 404) {
							await bootstrapFromInbox()
						} else {
							throw err
						}
					}
				} else {
					await bootstrapFromInbox()
				}
			}

			const out: FetchedInbound[] = []
			const pending = [...pendingIds]
			const batchCap = Math.min(limit, GMAIL_MESSAGES_PER_POLL)
			let attempts = 0
			while (pending.length > 0 && attempts < batchCap && out.length < limit) {
				const id = pending[0]
				if (!id) break
				attempts++
				try {
					const msg = (await gmailApi(
						accessToken,
						`messages/${encodeURIComponent(id)}?format=raw`,
						opts,
						80_000_000
					)) as { raw?: string; labelIds?: string[] }
					if (isGmailPrimaryMessage(msg.labelIds) && msg.raw) {
						out.push({ raw: Buffer.from(msg.raw, 'base64url'), providerMessageId: id })
					}
					pending.shift()
				} catch (err) {
					if (err instanceof MailProviderError && err.status === 404) {
						// Message vanished between listing and fetch — drop it and move on.
						pending.shift()
						continue
					}
					if (err instanceof MailProviderError && err.rateLimited) {
						// Quota window exhausted: leave this id queued and return whatever
						// was fetched so the next poll resumes instead of re-fetching.
						break
					}
					if (out.length > 0 && err instanceof MailProviderError && !err.permanent) {
						// Transient failure mid-batch: persist partial progress so the
						// next poll resumes at this id rather than the start of the queue.
						break
					}
					throw err
				}
			}

			const hasMore = pending.length > 0
			const resolvedHistoryId = pendingHistoryId ?? committedHistoryId
			const nextSyncState: Record<string, unknown> = hasMore
				? {
						...(committedHistoryId ? { historyId: committedHistoryId } : {}),
						pendingMessageIds: pending,
						...(pendingHistoryId ? { pendingHistoryId } : {})
					}
				: resolvedHistoryId
					? { historyId: resolvedHistoryId }
					: {}
			return { messages: out, nextSyncState, more: hasMore }
		}
	}
}

async function graphApi(
	accessToken: string,
	url: string,
	opts?: MailProviderRequestOptions
): Promise<Record<string, unknown>> {
	const res = await safeProviderFetch(
		'Microsoft Graph',
		'graph_api_error',
		url,
		{
			method: 'GET',
			headers: { authorization: `Bearer ${accessToken}` },
			timeoutMs: 20_000,
			maxBytes: 5_000_000
		},
		opts
	)
	if (res.status >= 300) {
		throw new MailProviderError(
			'graph_api_error',
			providerErrorMessage('Microsoft Graph', res.status, res.bodyBytes),
			{ status: res.status, permanent: res.status === 401 }
		)
	}
	try {
		return JSON.parse(textDecoder.decode(res.bodyBytes)) as Record<string, unknown>
	} catch {
		throw new MailProviderError('graph_api_error', 'Microsoft Graph returned an invalid JSON response')
	}
}

async function graphMessageMime(
	accessToken: string,
	messageId: string,
	opts?: MailProviderRequestOptions
): Promise<Uint8Array | null> {
	const res = await safeProviderFetch(
		'Microsoft Graph',
		'graph_api_error',
		`https://graph.microsoft.com/v1.0/me/messages/${encodeURIComponent(messageId)}/$value`,
		{
			method: 'GET',
			headers: { authorization: `Bearer ${accessToken}` },
			timeoutMs: 20_000,
			maxBytes: 80_000_000
		},
		opts
	)
	if (res.status >= 300) return null
	return res.bodyBytes
}

/** Microsoft Graph poller — delta query on the Inbox folder. */
export function createGraphPoller(accessToken: string, opts?: MailProviderRequestOptions): MailPoller {
	return {
		async poll({ syncState, maxMessages }) {
			const limit = Math.min(maxMessages, MAX_SYNC_MESSAGES)
			let url =
				(syncState['deltaLink'] as string | undefined) ??
				`https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages/delta?$top=${Math.min(limit, 50)}`
			const out: FetchedInbound[] = []
			let deltaLink: string | null = null
			let more = false

			while (url && out.length < limit) {
				const page = (await graphApi(accessToken, url, opts)) as {
					value?: { id?: string }[]
					'@odata.nextLink'?: string
					'@odata.deltaLink'?: string
				}
				for (const m of page.value ?? []) {
					if (!m.id || out.length >= limit) continue
					const mime = await graphMessageMime(accessToken, m.id, opts)
					if (mime) {
						out.push({ raw: mime, providerMessageId: m.id })
					}
				}
				if (page['@odata.deltaLink']) {
					deltaLink = page['@odata.deltaLink']
					break
				}
				url = page['@odata.nextLink'] ?? ''
				if (!url) break
				more = true
			}
			return {
				messages: out,
				nextSyncState: { ...(deltaLink ? { deltaLink } : {}) },
				more: more || out.length >= limit
			}
		}
	}
}

// ---------- OAuth token refresh ----------

export interface OAuthCredentials {
	readonly refreshToken: string
	readonly accessToken?: string | undefined
	readonly expiresAt?: number | undefined
}

/** Refresh an OAuth access token for gmail/graph accounts (worker-side). */
export async function refreshOAuthToken(
	provider: 'gmail' | 'graph',
	creds: OAuthCredentials,
	clientId: string,
	clientSecret: string,
	opts?: {
		readonly fetchImpl?: typeof fetch | undefined
		readonly resolver?: DnsResolver | undefined
	}
): Promise<{
	readonly accessToken: string
	readonly expiresAt: number
	readonly refreshToken: string
	readonly refreshed: boolean
}> {
	if (creds.accessToken && creds.expiresAt && creds.expiresAt > Date.now() + 60_000) {
		return {
			accessToken: creds.accessToken,
			expiresAt: creds.expiresAt,
			refreshToken: creds.refreshToken ?? '',
			refreshed: false
		}
	}
	if (!creds.refreshToken || typeof creds.refreshToken !== 'string' || creds.refreshToken.trim() === '') {
		throw new MailProviderError(
			'oauth_missing_refresh_token',
			'OAuth credentials are missing — reconnect this account.',
			{ permanent: true }
		)
	}
	if (!clientId || !clientSecret) {
		throw new MailProviderError(
			'mail_provider_unconfigured',
			'OAuth client credentials are not configured on this server.',
			{ permanent: true }
		)
	}
	const url =
		provider === 'gmail'
			? 'https://oauth2.googleapis.com/token'
			: 'https://login.microsoftonline.com/common/oauth2/v2.0/token'
	const body = new URLSearchParams({
		client_id: clientId,
		client_secret: clientSecret,
		refresh_token: creds.refreshToken,
		grant_type: 'refresh_token',
		...(provider === 'graph'
			? {
					scope:
						'https://graph.microsoft.com/Mail.ReadWrite https://graph.microsoft.com/Mail.Send offline_access'
				}
			: {})
	})
	const res = await safeProviderFetch(
		provider === 'gmail' ? 'Gmail' : 'Microsoft Graph',
		'oauth_refresh_failed',
		url,
		{
			method: 'POST',
			headers: { 'content-type': 'application/x-www-form-urlencoded' },
			body: body.toString(),
			timeoutMs: 8_000,
			maxBytes: 65_536
		},
		opts
	)
	if (res.status >= 300) {
		if (res.status === 400 || res.status === 401 || res.status === 403) {
			throw new MailProviderError(
				'oauth_refresh_failed',
				'OAuth token expired or revoked — reconnect this account.',
				{ permanent: true }
			)
		}
		throw new MailProviderError(
			'oauth_refresh_failed',
			providerErrorMessage(provider === 'gmail' ? 'Gmail' : 'Microsoft Graph', res.status, res.bodyBytes)
		)
	}
	let json: { access_token?: string; refresh_token?: string; expires_in?: number }
	try {
		json = JSON.parse(textDecoder.decode(res.bodyBytes)) as {
			access_token?: string
			refresh_token?: string
			expires_in?: number
		}
	} catch {
		throw new MailProviderError('oauth_refresh_failed', 'Token refresh returned an invalid response')
	}
	if (!json.access_token) {
		throw new MailProviderError('oauth_refresh_failed', 'Token refresh returned no access token')
	}
	return {
		accessToken: json.access_token,
		expiresAt: Date.now() + (json.expires_in ?? 3600) * 1000,
		refreshToken: json.refresh_token ?? creds.refreshToken,
		refreshed: true
	}
}

// ---------- domain verification (phase 1: DKIM/SPF/DMARC) ----------

export interface DnsLike {
	resolveTxt(hostname: string): Promise<string[][]>
	resolveMx?(hostname: string): Promise<{ exchange: string; priority: number }[]>
}

export function nodeDnsResolver(): DnsLike {
	return {
		async resolveTxt(hostname) {
			const dns = await import('node:dns/promises')
			return dns.resolveTxt(hostname)
		},
		async resolveMx(hostname) {
			const dns = await import('node:dns/promises')
			return dns.resolveMx(hostname)
		}
	}
}

/**
 * Verify a customer sending domain (§14.2): looks for the TXT records the
 * account config recorded at creation (`expectedTxts`: host → required value
 * fragment). Returns the missing entries so the settings UI can render them.
 */
export async function verifyDomainRecords(
	expectedTxts: readonly { host: string; value: string }[],
	dns: DnsLike
): Promise<{ verified: boolean; missing: string[] }> {
	const missing: string[] = []
	for (const rec of expectedTxts) {
		try {
			const txts = await dns.resolveTxt(rec.host)
			const flat = txts.map((chunks) => chunks.join(''))
			if (!flat.some((v) => v.includes(rec.value))) missing.push(`TXT ${rec.host} = ${rec.value}`)
		} catch {
			missing.push(`TXT ${rec.host} = ${rec.value}`)
		}
	}
	return { verified: missing.length === 0, missing }
}

/** DNS records we ask a customer domain to publish (DKIM via relay + SPF include). */
export function buildDomainRecords(args: {
	readonly domain: string
	readonly selector: string
	readonly dkimPublicKey: string
	readonly spfInclude: string
}): { host: string; value: string; kind: string }[] {
	return [
		{
			host: `${args.selector}._domainkey.${args.domain}`,
			value: `v=DKIM1; k=rsa; p=${args.dkimPublicKey}`,
			kind: 'dkim'
		},
		{ host: args.domain, value: `v=spf1 include:${args.spfInclude} ~all`, kind: 'spf' },
		{ host: `_dmarc.${args.domain}`, value: 'v=DMARC1; p=none; rua=mailto:dmarc@huriro.local', kind: 'dmarc' }
	]
}

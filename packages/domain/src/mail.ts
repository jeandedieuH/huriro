/**
 * Mail threading & normalization helpers (§14.4) — pure, no I/O.
 *
 * Threading follows the RFC 8621 §3 heuristic: messages join a conversation
 * when they share a `Message-Id` link across `In-Reply-To`/`References` AND
 * have an equivalent normalized subject. Ambiguity resolves to "new
 * conversation" rather than attaching to the wrong customer.
 */

const RE_FWD_PREFIX = /^\s*(?:(?:re|fw|fwd|aw|sv|wg|odp|答复|转发)\s*:\s*|\[(?:re|fw|fwd)\]\s*:\s*)+/i

/** Strip reply/forward prefixes, list tags and noise so threading keys match. */
export function normalizeMailSubject(raw: string | null | undefined): string {
	if (!raw) return ''
	let s = raw
		.replace(/<[^>]*>/g, '')
		.replace(/\[[^\]]*\]/g, (m) => (/^\[(?:re|fw|fwd)\]/i.test(m) ? m : ' '))
		.replace(RE_FWD_PREFIX, '')
	// Some mailers repeat prefixes ("Re: Fwd: Re:") — strip until stable.
	for (let i = 0; i < 5; i++) {
		const next = s.replace(RE_FWD_PREFIX, '')
		if (next === s) break
		s = next
	}
	return s.replace(/\s+/g, ' ').trim().toLowerCase()
}

/** Canonical email form for matching (lowercase, trimmed). */
export function normalizeEmail(raw: string | null | undefined): string {
	return (raw ?? '').trim().toLowerCase()
}

/**
 * Decide whether a candidate inbound message joins an existing conversation.
 * `candidates` are previously-seen messages in the same account: a match needs
 * a shared Message-Id link AND equal normalized subjects (§14.4).
 */
export function threadingKeyMatches(
	a: { readonly normalizedSubject: string },
	b: { readonly normalizedSubject: string }
): boolean {
	return a.normalizedSubject !== '' && a.normalizedSubject === b.normalizedSubject
}

export interface MailAddressLike {
	readonly email: string
	readonly name?: string | null | undefined
}

export interface NormalizedMailAddress {
	readonly email: string
	readonly name: string | null
}

/** Normalize an RFC 5322 Message-Id to canonical `<id>` form; returns null if malformed. */
export function normalizeRfcMessageId(raw: string | null | undefined): string | null {
	const trimmed = (raw ?? '').trim()
	if (!trimmed) return null
	const bare = trimmed.replace(/^<+/, '').replace(/>+$/, '').trim()
	if (!bare || /\s/.test(bare)) return null
	return `<${bare}>`
}

/**
 * Return both canonical `<id>` and bare `id` variants for DB lookup so
 * historical rows stored without angle brackets still thread accurately.
 */
export function rfcMessageIdVariants(raw: string | null | undefined): string[] {
	const canonical = normalizeRfcMessageId(raw)
	if (!canonical) return []
	const bare = canonical.slice(1, -1)
	return canonical === bare ? [canonical] : [canonical, bare]
}

/**
 * Split a raw recipient input string on commas/semicolons outside quotes, and
 * on whitespace between bare email tokens when no `<...>` display name is present.
 */
export function splitRecipientInput(raw: string): string[] {
	const result: string[] = []
	let current = ''
	let inQuotes = false
	let inAngle = false

	const flush = () => {
		const trimmed = current.trim()
		current = ''
		if (!trimmed) return
		if (trimmed.includes('<') && trimmed.includes('>')) {
			result.push(trimmed)
			return
		}
		for (const piece of trimmed.split(/\s+/)) {
			const token = piece.trim()
			if (token) result.push(token)
		}
	}

	for (let i = 0; i < raw.length; i++) {
		const ch = raw[i]
		if (ch === '"' && raw[i - 1] !== '\\') {
			inQuotes = !inQuotes
			current += ch
		} else if (!inQuotes && ch === '<') {
			inAngle = true
			current += ch
		} else if (!inQuotes && ch === '>') {
			inAngle = false
			current += ch
		} else if (!inQuotes && !inAngle && (ch === ',' || ch === ';')) {
			flush()
		} else {
			current += ch
		}
	}
	flush()
	return result
}

/**
 * Parse a single recipient string such as `Jane Doe <jane@example.com>`,
 * `"Doe, Jane" <jane@example.com>`, `<jane@example.com>`, or `jane@example.com`.
 */
export function parseEmailAddressInput(raw: string): NormalizedMailAddress | null {
	const trimmed = raw.trim()
	if (!trimmed) return null
	const angleMatch = /<([^<>]+)>/.exec(trimmed)
	if (angleMatch) {
		const email = normalizeEmail(angleMatch[1])
		if (!isPlausibleEmail(email)) return null
		const rawName = trimmed.slice(0, angleMatch.index).trim()
		const cleanedName = rawName
			.replace(/^"+|"+$/g, '')
			.replace(/\\"/g, '"')
			.trim()
		return { email, name: cleanedName || null }
	}
	if (trimmed.includes('<') || trimmed.includes('>')) return null
	const email = normalizeEmail(trimmed.replace(/^"+|"+$/g, ''))
	if (!isPlausibleEmail(email)) return null
	return { email, name: null }
}

/** Normalize, validate, and case-insensitively deduplicate mail addresses. */
export function dedupeMailAddresses(addrs: readonly MailAddressLike[]): NormalizedMailAddress[] {
	const seen = new Set<string>()
	const out: NormalizedMailAddress[] = []
	for (const addr of addrs) {
		const email = normalizeEmail(addr.email)
		if (!isPlausibleEmail(email) || seen.has(email)) continue
		seen.add(email)
		const name = addr.name?.trim() || null
		out.push({ email, name })
	}
	return out
}

function normalizeOwnAddressSet(ownAddresses: ReadonlySet<string>): Set<string> {
	const ownSet = new Set<string>()
	for (const addr of ownAddresses) {
		const norm = normalizeEmail(addr)
		if (norm) ownSet.add(norm)
	}
	return ownSet
}

/**
 * Determine message direction and primary external party for an ingested message.
 * - Messages sent from any of `ownAddresses` are treated as `outbound` so we
 *   never overwrite `customer_email` with our own mailbox address.
 * - External messages prefer RFC 5322 `Reply-To` over `From` when present.
 */
export function resolveInboundReplyTarget(args: {
	readonly from: MailAddressLike | null
	readonly replyTo?: readonly MailAddressLike[] | undefined
	readonly to?: readonly MailAddressLike[] | undefined
	readonly cc?: readonly MailAddressLike[] | undefined
	readonly ownAddresses: ReadonlySet<string>
}): {
	readonly direction: 'inbound' | 'outbound'
	readonly customerAddress: NormalizedMailAddress | null
} {
	const ownSet = normalizeOwnAddressSet(args.ownAddresses)
	const fromEmail = normalizeEmail(args.from?.email)
	const fromIsOwn = Boolean(fromEmail && ownSet.has(fromEmail))

	if (fromIsOwn) {
		const candidates = dedupeMailAddresses([...(args.to ?? []), ...(args.cc ?? [])])
		const firstExternal = candidates.find((a) => !ownSet.has(a.email)) ?? null
		return { direction: 'outbound', customerAddress: firstExternal }
	}

	const replyToCandidates = dedupeMailAddresses(args.replyTo ?? []).filter((a) => !ownSet.has(a.email))
	if (replyToCandidates[0]) {
		return { direction: 'inbound', customerAddress: replyToCandidates[0] }
	}

	if (fromEmail && isPlausibleEmail(fromEmail)) {
		return {
			direction: 'inbound',
			customerAddress: { email: fromEmail, name: args.from?.name?.trim() || null }
		}
	}

	return { direction: 'inbound', customerAddress: null }
}

/** Collect all normalized plausible participant emails excluding our own addresses. */
export function extractExternalParticipantEmails(args: {
	readonly from: MailAddressLike | null
	readonly replyTo?: readonly MailAddressLike[] | undefined
	readonly to?: readonly MailAddressLike[] | undefined
	readonly cc?: readonly MailAddressLike[] | undefined
	readonly ownAddresses: ReadonlySet<string>
}): Set<string> {
	const ownSet = normalizeOwnAddressSet(args.ownAddresses)
	const out = new Set<string>()
	const all = [
		...(args.from ? [args.from] : []),
		...(args.replyTo ?? []),
		...(args.to ?? []),
		...(args.cc ?? [])
	]
	for (const addr of all) {
		const email = normalizeEmail(addr.email)
		if (isPlausibleEmail(email) && !ownSet.has(email)) {
			out.add(email)
		}
	}
	return out
}

/**
 * Compute default `To` and `Cc` recipients for replying to a conversation.
 * Prefers `Reply-To` on the latest external inbound message, never targets our
 * own sending addresses when an external party exists, and strips duplicates.
 */
export function computeReplyRecipients(args: {
	readonly mode: 'reply' | 'reply_all'
	readonly conversationCustomerEmail: string | null
	readonly messages: readonly {
		readonly direction: 'inbound' | 'outbound'
		readonly fromAddr: MailAddressLike
		readonly replyToAddrs?: readonly MailAddressLike[] | undefined
		readonly toAddrs: readonly MailAddressLike[]
		readonly ccAddrs: readonly MailAddressLike[]
	}[]
	readonly ownAddresses: ReadonlySet<string>
}): {
	readonly to: NormalizedMailAddress[]
	readonly cc: NormalizedMailAddress[]
} {
	const ownSet = normalizeOwnAddressSet(args.ownAddresses)
	const customerNorm = normalizeEmail(args.conversationCustomerEmail)

	let latestInbound: (typeof args.messages)[number] | undefined
	for (let i = args.messages.length - 1; i >= 0; i--) {
		const msg = args.messages[i]
		if (msg?.direction !== 'inbound') continue
		const replyToExt = dedupeMailAddresses(msg.replyToAddrs ?? []).filter((a) => !ownSet.has(a.email))
		const fromExt = dedupeMailAddresses([msg.fromAddr]).filter((a) => !ownSet.has(a.email))
		if (replyToExt.length > 0 || fromExt.length > 0) {
			latestInbound = msg
			break
		}
	}

	let to: NormalizedMailAddress[] = []
	if (latestInbound) {
		const replyToExt = dedupeMailAddresses(latestInbound.replyToAddrs ?? []).filter(
			(a) => !ownSet.has(a.email)
		)
		if (replyToExt.length > 0) {
			to = replyToExt
		} else {
			to = dedupeMailAddresses([latestInbound.fromAddr]).filter((a) => !ownSet.has(a.email))
		}
	} else if (isPlausibleEmail(customerNorm) && !ownSet.has(customerNorm)) {
		to = [{ email: customerNorm, name: null }]
	} else {
		const latestOutbound = [...args.messages].reverse().find((m) => m.direction === 'outbound')
		if (latestOutbound) {
			const extTo = dedupeMailAddresses(latestOutbound.toAddrs).filter((a) => !ownSet.has(a.email))
			const extCc = dedupeMailAddresses(latestOutbound.ccAddrs).filter((a) => !ownSet.has(a.email))
			to = extTo.length > 0 ? extTo : extCc.slice(0, 1)
		}
	}

	// Self-to-self fallback when no external participant exists at all.
	if (to.length === 0 && isPlausibleEmail(customerNorm)) {
		to = [{ email: customerNorm, name: null }]
	}

	if (args.mode === 'reply') {
		return { to, cc: [] }
	}

	const ref = latestInbound ?? args.messages.at(-1)
	if (!ref) {
		return { to, cc: [] }
	}

	const toSet = new Set(to.map((a) => a.email))
	const ccCandidates = dedupeMailAddresses([
		...(ref.direction === 'inbound' ? [ref.fromAddr] : []),
		...ref.toAddrs,
		...ref.ccAddrs
	])
	const cc = ccCandidates.filter((a) => !ownSet.has(a.email) && !toSet.has(a.email))
	return { to, cc }
}

/** RFC 5322 addr-spec sanity check (deliberately conservative). */
export function isPlausibleEmail(raw: string): boolean {
	if (raw.length > 320) return false
	const at = raw.lastIndexOf('@')
	if (at <= 0 || at === raw.length - 1) return false
	const local = raw.slice(0, at)
	const domain = raw.slice(at + 1)
	if (local.length > 64 || domain.length > 253) return false
	return /^[^\s@<>(),;:\\[\]"]+$/.test(local) && /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(domain)
}

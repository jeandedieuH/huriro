import type { DocPageDetailDto, MeetingBoardGuestTicketDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { useEffect, useMemo, useState } from 'react'
import { BoardScreen } from '@/features/whiteboard/board-screen'
import type { TaskApiBridge } from '@/lib/sync-bootstrap'

export interface GuestMeetingBoardPanelProps {
	readonly code: string
	readonly requestId: string
	readonly knockToken: string
	readonly displayName: string
}

interface GuestTicketClaims {
	readonly ws: string
	readonly page: string
	readonly uid: string
	readonly perm: 'read' | 'write'
}

function decodeTicketClaims(token: string): GuestTicketClaims | null {
	try {
		const [payload] = token.split('.')
		if (!payload) return null
		const normalized = payload.replaceAll('-', '+').replaceAll('_', '/')
		const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')
		return JSON.parse(atob(padded)) as GuestTicketClaims
	} catch {
		return null
	}
}

function guestBoardDetail(workspaceId: string, pageId: string, guestRequestId: string): DocPageDetailDto {
	const now = new Date().toISOString()
	return {
		page: {
			id: pageId,
			workspaceId,
			parentId: null,
			teamspaceId: null,
			path: `/${pageId}`,
			depth: 0,
			slug: 'meeting-board',
			title: t('meetings.board.guest-title'),
			icon: null,
			visibility: 'private',
			pageKind: 'whiteboard',
			isTemplate: false,
			isFavorite: false,
			position: 'a0',
			createdBy: guestRequestId,
			archivedAt: null,
			createdAt: now,
			updatedAt: now,
			version: 1,
			byteSize: 0
		},
		stateBase64: '',
		stateVectorBase64: '',
		byteSize: 0,
		plainText: '',
		headings: [],
		comments: [],
		canWrite: false,
		canComment: false,
		canShare: false
	}
}

/** Read-only guest board surface. Tickets are re-issued per reconnect and remain meeting-scoped. */
export function GuestMeetingBoardPanel({
	code,
	requestId,
	knockToken,
	displayName
}: GuestMeetingBoardPanelProps) {
	const [ticket, setTicket] = useState<MeetingBoardGuestTicketDto | null>(null)
	const [error, setError] = useState<string | null>(null)

	useEffect(() => {
		let cancelled = false
		void fetch(
			`/api/v1/public/meetings/${encodeURIComponent(code)}/knock/${encodeURIComponent(requestId)}/board-ticket`,
			{ method: 'POST', headers: { 'x-huriro-guest-token': knockToken } }
		)
			.then(async (res) => {
				if (!res.ok) throw new Error(t('meetings.board.unavailable'))
				const body = (await res.json()) as MeetingBoardGuestTicketDto
				if (!cancelled) setTicket(body)
			})
			.catch((err) => {
				if (!cancelled) setError(err instanceof Error ? err.message : t('meetings.board.unavailable'))
			})
		return () => {
			cancelled = true
		}
	}, [code, knockToken, requestId])

	const claims = useMemo(() => (ticket ? decodeTicketClaims(ticket.token) : null), [ticket])
	const detail = useMemo(
		() => (claims ? guestBoardDetail(claims.ws, claims.page, requestId) : null),
		[claims, requestId]
	)
	const apiAdapter = useMemo(
		() =>
			({
				// Hocuspocus asks for a fresh ticket on reconnects; each one is single-use server-side.
				issueCollabTicket: async () => {
					const res = await fetch(
						`/api/v1/public/meetings/${encodeURIComponent(code)}/knock/${encodeURIComponent(requestId)}/board-ticket`,
						{ method: 'POST', headers: { 'x-huriro-guest-token': knockToken } }
					)
					if (!res.ok) throw new Error(t('meetings.board.unavailable'))
					const next = (await res.json()) as MeetingBoardGuestTicketDto
					const nextClaims = decodeTicketClaims(next.token)
					return {
						ticket: next.token,
						documentName: nextClaims ? `${nextClaims.ws}:${nextClaims.page}` : '',
						permission: 'read' as const,
						expiresAt: next.expiresAt,
						collabUrl: '/collab'
					}
				}
			}) as unknown as TaskApiBridge,
		[code, knockToken, requestId]
	)

	if (error) {
		return (
			<div className="flex h-full min-h-64 items-center justify-center text-destructive text-xs">{error}</div>
		)
	}
	if (!ticket || !detail) {
		return (
			<div className="flex h-full min-h-64 items-center justify-center text-muted-foreground text-xs">
				{t('meetings.board.loading')}
			</div>
		)
	}
	return (
		<div className="h-full min-h-0 overflow-hidden rounded-xl border border-border bg-background">
			<BoardScreen
				detail={detail}
				api={apiAdapter}
				isPreview={false}
				forceReadOnly
				disableLocalPersistence
				userDisplayName={displayName}
				currentUserId={requestId}
			/>
		</div>
	)
}

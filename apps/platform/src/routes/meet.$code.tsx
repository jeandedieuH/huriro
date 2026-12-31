import type {
	GuestKnockResponseDto,
	GuestStatusResponseDto,
	MeetingChatMessageDto,
	PublicMeetingPreviewDto
} from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { createFileRoute } from '@tanstack/react-router'
import { Clock, Lock, ShieldCheck, Video } from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'

const StreamCallRuntime = lazy(() =>
	import('@/features/meetings/components/stream-call-runtime').then((m) => ({
		default: m.StreamCallRuntime
	}))
)
const GuestMeetingBoardPanel = lazy(() =>
	import('@/features/meetings/components/guest-meeting-board-panel').then((m) => ({
		default: m.GuestMeetingBoardPanel
	}))
)

export const Route = createFileRoute('/meet/$code')({
	component: PublicGuestMeetingRoute
})

function PublicGuestMeetingRoute() {
	const { code } = Route.useParams()
	const [preview, setPreview] = useState<PublicMeetingPreviewDto | null>(null)
	const [loading, setLoading] = useState(true)
	const [notFound, setNotFound] = useState(false)

	const [displayName, setDisplayName] = useState('')
	const [passcode, setPasscode] = useState('')
	const [knockError, setKnockError] = useState<string | null>(null)
	const [knocking, setKnocking] = useState(false)

	const [knockSession, setKnockSession] = useState<{
		readonly requestId: string
		readonly knockToken: string
		readonly status: GuestKnockResponseDto['status']
	} | null>(null)
	const [admittedJoin, setAdmittedJoin] = useState<GuestStatusResponseDto['join']>(null)
	const [minimized, setMinimized] = useState(false)
	const [chatMessages, setChatMessages] = useState<MeetingChatMessageDto[]>([])

	useEffect(() => {
		let cancelled = false
		void fetch(`/api/v1/public/meetings/${encodeURIComponent(code)}`)
			.then(async (res) => {
				if (!res.ok) {
					if (!cancelled) setNotFound(true)
					return
				}
				const data = (await res.json()) as PublicMeetingPreviewDto
				if (!cancelled) setPreview(data)
			})
			.catch(() => {
				if (!cancelled) setNotFound(true)
			})
			.finally(() => {
				if (!cancelled) setLoading(false)
			})
		return () => {
			cancelled = true
		}
	}, [code])

	// Poll waiting-room status while waiting (no Stream token minted until host admits).
	useEffect(() => {
		if (knockSession?.status !== 'waiting') return
		const session = knockSession
		let cancelled = false
		const timer = setInterval(() => {
			void fetch(
				`/api/v1/public/meetings/${encodeURIComponent(code)}/knock/${encodeURIComponent(session.requestId)}`,
				{ headers: { 'x-huriro-guest-token': session.knockToken } }
			)
				.then(async (res) => {
					if (!res.ok || cancelled) return
					const data = (await res.json()) as GuestStatusResponseDto
					if (cancelled) return
					setKnockSession((prev) => (prev ? { ...prev, status: data.status } : prev))
					if (data.status === 'admitted' && data.join) {
						setAdmittedJoin(data.join)
					}
				})
				.catch(() => {})
		}, 2500)
		return () => {
			cancelled = true
			clearInterval(timer)
		}
	}, [code, knockSession])

	const loadGuestChat = useCallback(async () => {
		if (knockSession?.status !== 'admitted' || !admittedJoin) return
		try {
			const res = await fetch(
				`/api/v1/public/meetings/${encodeURIComponent(code)}/knock/${encodeURIComponent(knockSession.requestId)}/chat`,
				{ headers: { 'x-huriro-guest-token': knockSession.knockToken } }
			)
			if (!res.ok) return
			const data = (await res.json()) as { messages: MeetingChatMessageDto[] }
			setChatMessages(data.messages)
		} catch {
			// Ignore transient chat poll errors
		}
	}, [admittedJoin, code, knockSession])

	// Poll isolated in-meeting chat once admitted.
	useEffect(() => {
		if (knockSession?.status !== 'admitted' || !admittedJoin) return
		void loadGuestChat()
		const timer = setInterval(() => void loadGuestChat(), 4000)
		return () => {
			clearInterval(timer)
		}
	}, [admittedJoin, knockSession, loadGuestChat])

	async function handleKnock(ev: React.FormEvent) {
		ev.preventDefault()
		if (knocking || !displayName.trim()) return
		setKnocking(true)
		setKnockError(null)
		try {
			const res = await fetch(`/api/v1/public/meetings/${encodeURIComponent(code)}/knock`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					displayName: displayName.trim(),
					...(passcode.trim() ? { passcode: passcode.trim() } : {})
				})
			})
			if (!res.ok) {
				const errBody = (await res.json().catch(() => ({}))) as { detail?: string; title?: string }
				setKnockError(errBody.detail ?? errBody.title ?? 'Unable to join waiting room')
				return
			}
			const data = (await res.json()) as GuestKnockResponseDto
			setKnockSession({
				requestId: data.requestId,
				knockToken: data.knockToken,
				status: data.status
			})
			if (data.status === 'admitted' && data.join) {
				setAdmittedJoin(data.join)
			}
		} catch {
			setKnockError('Network error while contacting waiting room')
		} finally {
			setKnocking(false)
		}
	}

	if (loading) {
		return (
			<main className="flex min-h-dvh items-center justify-center bg-background p-6">
				<p className="text-sm text-muted-foreground">Loading meeting…</p>
			</main>
		)
	}

	if (notFound || !preview) {
		return (
			<main className="flex min-h-dvh items-center justify-center bg-background p-6">
				<Card className="w-full max-w-md text-center">
					<CardHeader>
						<CardTitle>Meeting unavailable</CardTitle>
						<CardDescription>This meeting link is invalid, expired, or has already ended.</CardDescription>
					</CardHeader>
				</Card>
			</main>
		)
	}

	if (admittedJoin && knockSession) {
		return (
			<Suspense fallback={<div className="p-8 text-center text-sm">Joining GetStream call…</div>}>
				<StreamCallRuntime
					join={admittedJoin}
					title={preview.title || 'Huriro Meeting'}
					minimized={minimized}
					isHost={false}
					chatMessages={chatMessages}
					onToggleMinimized={setMinimized}
					onLeave={() => {
						setAdmittedJoin(null)
						setKnockSession(null)
					}}
					onRefreshChat={loadGuestChat}
					onSendChat={async (bodyText) => {
						const res = await fetch(
							`/api/v1/public/meetings/${encodeURIComponent(code)}/knock/${encodeURIComponent(knockSession.requestId)}/chat`,
							{
								method: 'POST',
								headers: {
									'content-type': 'application/json',
									'x-huriro-guest-token': knockSession.knockToken
								},
								body: JSON.stringify({ bodyText })
							}
						)
						if (!res.ok) throw new Error('Guest meeting chat send failed')
						const msg = (await res.json()) as MeetingChatMessageDto
						setChatMessages((prev) =>
							prev.some((existing) => existing.id === msg.id) ? prev : [...prev, msg]
						)
						return msg
					}}
					boardPanel={(boardArgs) => (
						<GuestMeetingBoardPanel
							code={code}
							requestId={knockSession.requestId}
							knockToken={knockSession.knockToken}
							displayName={displayName.trim() || t('meetings.public.guest')}
							activePageId={boardArgs.activePageId}
							startedByName={boardArgs.startedByName}
							onHideLocal={boardArgs.onHideLocal}
						/>
					)}
				/>
			</Suspense>
		)
	}

	return (
		<main className="flex min-h-dvh items-center justify-center bg-background p-6">
			<Card className="w-full max-w-md">
				<CardHeader>
					<div className="flex items-center justify-between gap-2">
						<Badge tone="secondary">
							<Video className="mr-1 size-3" aria-hidden />
							Guest Meeting
						</Badge>
						{preview.waitingRoomEnabled ? (
							<Badge tone="secondary">
								<ShieldCheck className="mr-1 size-3" aria-hidden />
								Waiting room
							</Badge>
						) : null}
					</div>
					<CardTitle className="mt-2">{preview.title || 'Huriro Video Meeting'}</CardTitle>
					<CardDescription>
						{preview.scheduledStartAt
							? `Scheduled for ${new Date(preview.scheduledStartAt).toLocaleString()}`
							: 'Live meeting room'}
					</CardDescription>
				</CardHeader>

				<CardContent className="space-y-4">
					{preview.isLocked ? (
						<div className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
							<Lock className="size-4 shrink-0" aria-hidden />
							<span>This room is currently locked by the host.</span>
						</div>
					) : knockSession?.status === 'waiting' ? (
						<div className="space-y-2 rounded-xl border border-border bg-muted/40 p-4 text-center">
							<Clock className="mx-auto size-6 text-primary" aria-hidden />
							<p className="text-sm font-medium text-foreground">Waiting for host to admit you…</p>
							<p className="text-xs text-muted-foreground">
								Your audio and video stay disconnected until the host lets you in.
							</p>
						</div>
					) : knockSession?.status === 'denied' ? (
						<div className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-center text-xs text-destructive">
							The meeting host declined your request to join.
						</div>
					) : (
						<form onSubmit={(e) => void handleKnock(e)} className="space-y-3">
							<div className="space-y-1">
								<label htmlFor="guest-display-name" className="text-xs font-medium text-foreground">
									Your name
								</label>
								<Input
									id="guest-display-name"
									value={displayName}
									onChange={(e) => setDisplayName(e.target.value)}
									placeholder="Alex Rivera"
									required
								/>
							</div>

							{preview.requiresPasscode ? (
								<div className="space-y-1">
									<label htmlFor="guest-passcode" className="text-xs font-medium text-foreground">
										Meeting passcode
									</label>
									<Input
										id="guest-passcode"
										type="password"
										value={passcode}
										onChange={(e) => setPasscode(e.target.value)}
										placeholder="Enter passcode"
										required
									/>
								</div>
							) : null}

							{knockError ? <p className="text-xs text-destructive">{knockError}</p> : null}

							<Button type="submit" className="w-full" loading={knocking} disabled={knocking}>
								{preview.waitingRoomEnabled ? 'Ask to join' : 'Join meeting'}
							</Button>
						</form>
					)}
				</CardContent>
			</Card>
		</main>
	)
}

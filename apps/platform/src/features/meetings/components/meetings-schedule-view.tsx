import type { CalendarProviderKind, MeetingDto, MeetingTier } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { Calendar, Copy, PhoneCall, Plus, RefreshCw, Trash2, Video } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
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
import { Textarea } from '@/components/ui/textarea'
import { useWorkspace } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'
import { useMeetingsStore } from '../store/meetings-store'

export function MeetingsScheduleView() {
	const { api, currentUserId, isPreview, mode } = useWorkspace()
	const pushToast = useUiStore((s) => s.pushToast)
	const meetings = useMeetingsStore((s) => s.meetings)
	const quota = useMeetingsStore((s) => s.quota)
	const calendarConnections = useMeetingsStore((s) => s.calendarConnections)
	const loadMeetings = useMeetingsStore((s) => s.loadMeetings)
	const loadQuota = useMeetingsStore((s) => s.loadQuota)
	const loadCalendarConnections = useMeetingsStore((s) => s.loadCalendarConnections)
	const joinWorkspaceMeeting = useMeetingsStore((s) => s.joinWorkspaceMeeting)

	const [dialogOpen, setDialogOpen] = useState(false)
	const [kind, setKind] = useState<'instant' | 'scheduled'>('instant')
	const [tier, setTier] = useState<MeetingTier>('video')
	const [title, setTitle] = useState('')
	const [description, setDescription] = useState('')
	const [scheduledStartAt, setScheduledStartAt] = useState('')
	const [allowExternalGuests, setAllowExternalGuests] = useState(true)
	const [waitingRoomEnabled, setWaitingRoomEnabled] = useState(true)
	const [passcode, setPasscode] = useState('')
	const [creating, setCreating] = useState(false)
	const [joiningId, setJoiningId] = useState<string | null>(null)

	useEffect(() => {
		void loadMeetings(api)
		void loadQuota(api)
		void loadCalendarConnections(api)
	}, [api, loadCalendarConnections, loadMeetings, loadQuota])

	async function handleCreateMeeting(ev: React.FormEvent) {
		ev.preventDefault()
		if (creating || !title.trim() || (kind === 'scheduled' && !scheduledStartAt)) return
		if (kind === 'instant' && useMeetingsStore.getState().activeCall) {
			pushToast({ title: t('meetings.active-other'), tone: 'warning' })
			return
		}
		setCreating(true)
		try {
			const startIso =
				kind === 'scheduled' && scheduledStartAt ? new Date(scheduledStartAt).toISOString() : undefined
			const created = await api.createMeeting({
				kind,
				tier,
				title: title.trim(),
				...(description.trim() ? { description: description.trim() } : {}),
				...(startIso ? { scheduledStartAt: startIso } : {}),
				...(tier === 'video' ? { allowExternalGuests, waitingRoomEnabled } : {}),
				...(tier === 'video' && allowExternalGuests && passcode.trim() ? { passcode: passcode.trim() } : {})
			})
			setDialogOpen(false)
			setTitle('')
			setDescription('')
			setPasscode('')
			await loadMeetings(api)
			if (created.kind === 'instant') {
				await joinWorkspaceMeeting(api, {
					meetingId: created.id,
					title: created.title,
					isHost: true,
					isPreview
				})
			} else {
				pushToast({ title: 'Meeting scheduled', description: created.title, tone: 'success' })
			}
		} catch (err) {
			pushToast({
				title: 'Could not create meeting',
				description: err instanceof Error ? err.message : 'Request failed',
				tone: 'danger'
			})
		} finally {
			setCreating(false)
		}
	}

	async function handleJoin(meeting: MeetingDto) {
		if (joiningId) return
		const currentCall = useMeetingsStore.getState().activeCall
		if (currentCall) {
			if (currentCall.join.meetingId === meeting.id) {
				useMeetingsStore.getState().setMinimized(false)
			} else {
				pushToast({ title: t('meetings.active-other'), tone: 'warning' })
			}
			return
		}
		setJoiningId(meeting.id)
		try {
			await joinWorkspaceMeeting(api, {
				meetingId: meeting.id,
				title: meeting.title || 'Huriro Meeting',
				channelId: meeting.channelId,
				isHost: meeting.hostUserId === currentUserId,
				isPreview
			})
		} catch (err) {
			pushToast({
				title: 'Unable to join meeting',
				description:
					(err as { code?: string }).code === 'active_call_conflict'
						? t('meetings.active-other')
						: err instanceof Error
							? err.message
							: 'Check BYOK or add-on status',
				tone: 'danger'
			})
		} finally {
			setJoiningId(null)
		}
	}

	async function handleConnectCalendar(provider: CalendarProviderKind) {
		try {
			const redirectUri = `${window.location.origin}/meetings?calendarProvider=${provider}`
			const res = await api.startCalendarConnect(provider, redirectUri)
			window.location.assign(res.authorizationUrl)
		} catch (err) {
			pushToast({
				title: 'Calendar connection failed',
				description: err instanceof Error ? err.message : 'OAuth provider not configured',
				tone: 'danger'
			})
		}
	}

	function copyGuestLink(code: string) {
		const url = `${window.location.origin}/meet/${code}`
		void navigator.clipboard?.writeText(url)
		pushToast({ title: t('meetings.link-copied'), description: url, tone: 'success' })
	}

	return (
		<div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-5 py-6 md:px-8">
			<header className="flex flex-wrap items-start justify-between gap-4">
				<div>
					<h1 className="text-xl font-semibold tracking-tight text-foreground">{t('meetings.title')}</h1>
					<p className="mt-1 text-sm text-muted-foreground">{t('meetings.subtitle')}</p>
				</div>
				<div className="flex flex-wrap items-center gap-2">
					<Button
						type="button"
						size="sm"
						tone="outline"
						onClick={() => {
							setKind('scheduled')
							setDialogOpen(true)
						}}
					>
						<Calendar className="size-4" aria-hidden />
						<span>{t('meetings.schedule')}</span>
					</Button>
					<Button
						type="button"
						size="sm"
						onClick={() => {
							setKind('instant')
							setDialogOpen(true)
						}}
					>
						<Plus className="size-4" aria-hidden />
						<span>{t('meetings.instant')}</span>
					</Button>
				</div>
			</header>

			{quota && mode === 'cloud' ? (
				<Card>
					<CardContent className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs">
						<div className="flex items-center gap-2">
							<Badge
								tone={
									quota.capped100Pct && !quota.limitsExempt
										? 'danger'
										: quota.warn80Pct && !quota.limitsExempt
											? 'warning'
											: 'secondary'
								}
							>
								{quota.limitsExempt
									? t('meetings.quota.unlimited')
									: quota.addonTier !== 'none'
										? t('meetings.quota.addon', { tier: quota.addonTier })
										: quota.canStartVideo
											? 'Plan: Audio + Video'
											: quota.canStartVoice
												? 'Plan: Audio'
												: t('meetings.quota.no-addon')}
							</Badge>
							{!quota.limitsExempt ? (
								<span className="text-muted-foreground">
									{(quota.audioIncludedMinutes ?? 0) > 0 && (quota.videoIncludedMinutes ?? 0) > 0
										? `Audio: ${(quota.audioMinutesUsed ?? 0).toLocaleString()} / ${(quota.audioIncludedMinutes ?? 0).toLocaleString()} · Video: ${(quota.videoMinutesUsed ?? 0).toLocaleString()} / ${(quota.videoIncludedMinutes ?? 0).toLocaleString()} mins`
										: t('meetings.quota.minutes-used', {
												used: quota.periodMinutesUsed.toLocaleString(),
												total: (quota.monthlyIncludedMinutes + quota.topupMinutesBalance).toLocaleString()
											})}
								</span>
							) : null}
						</div>
						{quota.warn80Pct && !quota.limitsExempt ? (
							<span className="font-medium text-warning">
								{quota.capped100Pct ? t('meetings.quota.exhausted') : t('meetings.quota.warning')}
							</span>
						) : null}
					</CardContent>
				</Card>
			) : null}

			<div className="grid gap-6 lg:grid-cols-3">
				<section className="space-y-3 lg:col-span-2">
					<h2 className="text-sm font-semibold text-foreground">Active & Upcoming</h2>
					{meetings.length === 0 ? (
						<Card>
							<CardContent className="py-8 text-center text-sm text-muted-foreground">
								{t('meetings.empty')}
							</CardContent>
						</Card>
					) : (
						<div className="space-y-2.5">
							{meetings.map((meeting) => (
								<Card key={meeting.id}>
									<CardContent className="flex flex-wrap items-center justify-between gap-3 py-3.5">
										<div className="min-w-0 space-y-1">
											<div className="flex flex-wrap items-center gap-2">
												{meeting.tier === 'video' ? (
													<Video className="size-4 text-primary" aria-hidden />
												) : (
													<PhoneCall className="size-4 text-primary" aria-hidden />
												)}
												<span className="truncate text-sm font-medium text-foreground">
													{meeting.title || 'Workspace meeting'}
												</span>
												<Badge tone={meeting.status === 'active' ? 'default' : 'secondary'}>
													{meeting.status}
												</Badge>
												<Badge tone="secondary">{meeting.tier}</Badge>
											</div>
											{meeting.scheduledStartAt ? (
												<p className="text-xs text-muted-foreground">
													Starts {new Date(meeting.scheduledStartAt).toLocaleString()} ({meeting.timezone})
												</p>
											) : null}
										</div>

										<div className="flex flex-wrap items-center gap-1.5">
											{meeting.publicCode && meeting.status !== 'ended' && meeting.status !== 'canceled' ? (
												<Button
													type="button"
													size="sm"
													tone="outline"
													onClick={() => copyGuestLink(meeting.publicCode!)}
												>
													<Copy className="size-3.5" aria-hidden />
													<span>{t('meetings.copy-link')}</span>
												</Button>
											) : null}
											{meeting.status === 'active' || meeting.status === 'scheduled' ? (
												<Button
													type="button"
													size="sm"
													loading={joiningId === meeting.id}
													disabled={joiningId !== null}
													onClick={() => void handleJoin(meeting)}
												>
													<span>{t('meetings.join')}</span>
												</Button>
											) : null}
											{meeting.status === 'scheduled' && meeting.hostUserId === currentUserId ? (
												<Button
													type="button"
													size="sm"
													tone="ghost"
													onClick={async () => {
														await api.cancelMeeting(meeting.id)
														await loadMeetings(api)
													}}
												>
													<span>{t('meetings.cancel')}</span>
												</Button>
											) : null}
										</div>
									</CardContent>
								</Card>
							))}
						</div>
					)}
				</section>

				<aside className="space-y-3">
					<Card>
						<CardHeader>
							<CardTitle className="text-sm">{t('meetings.calendar.title')}</CardTitle>
							<CardDescription className="text-xs">
								Two-way sync for Huriro meetings & live “In a meeting” availability.
							</CardDescription>
						</CardHeader>
						<CardContent className="space-y-3">
							<div className="flex flex-col gap-2">
								<Button
									type="button"
									size="sm"
									tone="outline"
									onClick={() => void handleConnectCalendar('google')}
								>
									<Calendar className="size-3.5" aria-hidden />
									<span>{t('meetings.calendar.connect-google')}</span>
								</Button>
								<Button
									type="button"
									size="sm"
									tone="outline"
									onClick={() => void handleConnectCalendar('microsoft')}
								>
									<Calendar className="size-3.5" aria-hidden />
									<span>{t('meetings.calendar.connect-microsoft')}</span>
								</Button>
							</div>

							{calendarConnections.map((conn) => (
								<div
									key={conn.id}
									className="flex items-center justify-between gap-2 rounded-lg border border-border px-2.5 py-2 text-xs"
								>
									<div className="min-w-0">
										<p className="truncate font-medium text-foreground">{conn.accountEmail}</p>
										<p className="text-[11px] text-muted-foreground">
											{conn.provider} · {conn.syncStatus}
										</p>
									</div>
									<div className="flex items-center gap-1">
										<Button
											type="button"
											size="icon"
											tone="ghost"
											aria-label={t('meetings.calendar.sync-now')}
											onClick={async () => {
												await api.syncCalendarConnection(conn.id)
												await loadCalendarConnections(api)
											}}
										>
											<RefreshCw className="size-3.5" />
										</Button>
										<Button
											type="button"
											size="icon"
											tone="ghost"
											aria-label={t('meetings.calendar.disconnect')}
											onClick={async () => {
												await api.disconnectCalendarConnection(conn.id)
												await loadCalendarConnections(api)
											}}
										>
											<Trash2 className="size-3.5" />
										</Button>
									</div>
								</div>
							))}
						</CardContent>
					</Card>
				</aside>
			</div>

			<Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>{kind === 'scheduled' ? t('meetings.schedule') : t('meetings.instant')}</DialogTitle>
						<DialogDescription>
							Choose voice-only or video + screen-share with an optional external guest waiting room.
						</DialogDescription>
					</DialogHeader>
					<form onSubmit={(e) => void handleCreateMeeting(e)} className="space-y-3">
						<div className="space-y-1">
							<label htmlFor="meeting-title" className="text-xs font-medium text-foreground">
								Title
							</label>
							<Input
								id="meeting-title"
								value={title}
								onChange={(e) => setTitle(e.target.value)}
								placeholder="Weekly Architecture Sync"
								required
							/>
						</div>
						<div className="flex gap-2">
							<Button
								type="button"
								size="sm"
								tone={tier === 'voice' ? 'default' : 'outline'}
								onClick={() => setTier('voice')}
							>
								<PhoneCall className="size-3.5" aria-hidden />
								<span>Voice only</span>
							</Button>
							<Button
								type="button"
								size="sm"
								tone={tier === 'video' ? 'default' : 'outline'}
								onClick={() => setTier('video')}
							>
								<Video className="size-3.5" aria-hidden />
								<span>Video & screen share</span>
							</Button>
						</div>

						{kind === 'scheduled' ? (
							<div className="space-y-1">
								<label htmlFor="meeting-start" className="text-xs font-medium text-foreground">
									Start time
								</label>
								<DateTimePicker id="meeting-start" value={scheduledStartAt} onChange={setScheduledStartAt} />
							</div>
						) : null}

						<div className="space-y-1">
							<label htmlFor="meeting-desc" className="text-xs font-medium text-foreground">
								Agenda (optional)
							</label>
							<Textarea
								id="meeting-desc"
								value={description}
								onChange={(e) => setDescription(e.target.value)}
								rows={2}
							/>
						</div>

						{tier === 'video' ? (
							<div className="space-y-2 rounded-lg border border-border/80 p-3 text-xs">
								<label htmlFor="meeting-allow-external" className="flex items-center gap-2">
									<Checkbox
										id="meeting-allow-external"
										checked={allowExternalGuests}
										onCheckedChange={(checked) => setAllowExternalGuests(checked === true)}
									/>
									<span>Enable shareable external guest link (/meet/:code)</span>
								</label>
								{allowExternalGuests ? (
									<>
										<label htmlFor="meeting-waiting-room" className="flex items-center gap-2">
											<Checkbox
												id="meeting-waiting-room"
												checked={waitingRoomEnabled}
												onCheckedChange={(checked) => setWaitingRoomEnabled(checked === true)}
											/>
											<span>Require host admission in waiting room</span>
										</label>
										<Input
											value={passcode}
											onChange={(e) => setPasscode(e.target.value)}
											placeholder="Optional passcode (min 4 chars)"
										/>
									</>
								) : null}
							</div>
						) : null}

						<DialogFooter>
							<Button type="button" tone="ghost" onClick={() => setDialogOpen(false)}>
								Cancel
							</Button>
							<Button
								type="submit"
								loading={creating}
								disabled={creating || (kind === 'scheduled' && !scheduledStartAt)}
							>
								{kind === 'scheduled' ? t('meetings.schedule') : t('meetings.new')}
							</Button>
						</DialogFooter>
					</form>
				</DialogContent>
			</Dialog>
		</div>
	)
}

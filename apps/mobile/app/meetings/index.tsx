import type { MeetingDto } from '@huriro/contracts'
import {
	buildInstantMeetingPayload,
	buildMeetingShareMessage,
	formatMeetingQuotaBanner,
	formatMeetingScheduleSummary,
	formatMeetingShareUrl
} from '@huriro/sync-client'
import { useRouter } from 'expo-router'
import { ArrowLeft, Calendar, Headphones, PhoneCall, Share2, Video } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Pressable, Share, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Container } from '../../src/components/app/container'
import { EmptyStateView, StatusBadge } from '../../src/components/ui'
import { hapticSelection, hapticSuccess } from '../../src/lib/haptics'
import { useMobileRuntime } from '../../src/lib/runtime-context'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../src/lib/theme'
import { useMobileMeetingsStore } from '../../src/stores/meetings-store'
import { useMobileUiStore } from '../../src/stores/mobile-ui-store'

export default function MeetingsIndexScreen() {
	const router = useRouter()
	const insets = useSafeAreaInsets()
	const colors = useHuriroColors()
	const { runtime } = useMobileRuntime()
	const session = useMobileUiStore((s) => s.session)

	const meetings = useMobileMeetingsStore((s) => s.meetings)
	const quota = useMobileMeetingsStore((s) => s.quota)
	const loading = useMobileMeetingsStore((s) => s.loading)
	const loadMeetings = useMobileMeetingsStore((s) => s.loadMeetings)
	const loadQuota = useMobileMeetingsStore((s) => s.loadQuota)
	const startOrJoinMeeting = useMobileMeetingsStore((s) => s.startOrJoinMeeting)

	const [creating, setCreating] = useState<'voice' | 'video' | null>(null)
	const [errorText, setErrorText] = useState<string | null>(null)

	useEffect(() => {
		if (!runtime || runtime.isPreview) return
		void loadMeetings(runtime.api)
		void loadQuota(runtime.api)
	}, [loadMeetings, loadQuota, runtime])

	const webBaseUrl = (session?.serverUrl ?? 'https://app.huriro.xyz').replace(/\/$/, '')

	async function handleStartInstant(tier: 'voice' | 'video') {
		if (!runtime || creating) return
		setCreating(tier)
		setErrorText(null)
		try {
			if (runtime.isPreview) {
				await startOrJoinMeeting(runtime.api, {
					meetingId: `preview-${tier}`,
					title: tier === 'voice' ? 'Instant Voice Huddle' : 'Instant Video Meeting',
					canManage: true,
					isPreview: true
				})
				void hapticSuccess()
				return
			}
			const payload = buildInstantMeetingPayload(tier)
			const created = await runtime.api.createMeeting(payload)
			await loadMeetings(runtime.api)
			await startOrJoinMeeting(runtime.api, {
				meetingId: created.id,
				title: created.title,
				canManage: true,
				isPreview: false
			})
			void hapticSuccess()
		} catch (err) {
			setErrorText(err instanceof Error ? err.message : 'Unable to start meeting')
		} finally {
			setCreating(null)
		}
	}

	async function handleJoin(meeting: MeetingDto) {
		if (!runtime) return
		setErrorText(null)
		try {
			await startOrJoinMeeting(runtime.api, {
				meetingId: meeting.id,
				title: meeting.title,
				channelId: meeting.channelId ?? null,
				canManage: meeting.hostUserId === runtime.engine.currentUserId,
				isPreview: runtime.isPreview
			})
			void hapticSelection()
		} catch (err) {
			setErrorText(err instanceof Error ? err.message : 'Unable to join meeting')
		}
	}

	async function handleShare(meeting: MeetingDto) {
		const url = formatMeetingShareUrl(webBaseUrl, meeting.publicCode)
		if (!url) return
		await Share.share({
			message: buildMeetingShareMessage(meeting.title, url),
			url
		}).catch(() => {})
	}

	const quotaBanner = quota ? formatMeetingQuotaBanner(quota) : null

	return (
		<Container
			scroll
			edges={['bottom']}
			padding="md"
			gap={14}
			header={
				<View
					className="px-4 pb-3 flex-row items-center justify-between border-b"
					style={{
						paddingTop: Math.max(insets.top, 10) + 4,
						borderBottomColor: colors.border,
						backgroundColor: colors.surface
					}}
				>
					<View className="flex-row items-center gap-2.5">
						<Pressable
							accessibilityRole="button"
							accessibilityLabel="Back"
							onPress={() => router.back()}
							className="h-9 w-9 rounded-full items-center justify-center"
							style={{ backgroundColor: colors.surfaceSecondary }}
						>
							<ArrowLeft size={16} color={colors.foreground} />
						</Pressable>
						<Text className="text-base font-bold" style={{ color: colors.foreground }}>
							Meetings & Huddles
						</Text>
					</View>
				</View>
			}
		>
			{quotaBanner?.shouldWarn ? (
				<View
					className="rounded-2xl p-3.5 border gap-1"
					style={{
						backgroundColor: `${colors.warning}14`,
						borderColor: `${colors.warning}40`
					}}
				>
					<Text className="text-xs font-bold" style={{ color: colors.foreground }}>
						{quotaBanner.headline}
					</Text>
					<Text className="text-[11px]" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
						{quotaBanner.detail}
					</Text>
				</View>
			) : null}

			{errorText ? (
				<View
					className="rounded-2xl p-3 border"
					style={{ backgroundColor: `${colors.danger}14`, borderColor: `${colors.danger}40` }}
				>
					<Text className="text-xs font-medium" style={{ color: colors.danger }}>
						{errorText}
					</Text>
				</View>
			) : null}

			<View className="flex-row gap-2.5">
				<Pressable
					accessibilityRole="button"
					disabled={creating !== null}
					onPress={() => void handleStartInstant('voice')}
					className="flex-1 rounded-2xl p-3.5 border flex-row items-center justify-center gap-2 min-h-12"
					style={{ backgroundColor: colors.surface, borderColor: colors.border }}
				>
					<Headphones size={16} color={colors.accent} />
					<Text className="text-xs font-bold" style={{ color: colors.foreground }}>
						{creating === 'voice' ? 'Starting...' : 'Voice Huddle'}
					</Text>
				</Pressable>

				<Pressable
					accessibilityRole="button"
					disabled={creating !== null}
					onPress={() => void handleStartInstant('video')}
					className="flex-1 rounded-2xl p-3.5 flex-row items-center justify-center gap-2 min-h-12"
					style={{ backgroundColor: colors.accent }}
				>
					<Video size={16} color={colors.accentForeground} />
					<Text className="text-xs font-bold" style={{ color: colors.accentForeground }}>
						{creating === 'video' ? 'Starting...' : 'Video Meeting'}
					</Text>
				</Pressable>
			</View>

			{meetings.length === 0 ? (
				<EmptyStateView
					icon={<Calendar size={24} color={colors.muted} />}
					title={loading ? 'Loading meetings...' : 'No active or scheduled meetings'}
					description="Start an instant huddle above or join any channel huddle from Chat."
				/>
			) : (
				<View className="gap-2.5">
					{meetings.map((m) => (
						<View
							key={m.id}
							className="rounded-2xl p-4 border gap-3"
							style={{ backgroundColor: colors.surface, borderColor: colors.border }}
						>
							<Pressable
								accessibilityRole="button"
								onPress={() => router.push(`/meetings/${m.id}` as never)}
								className="gap-1.5"
							>
								<View className="flex-row items-center justify-between gap-2">
									<Text
										numberOfLines={1}
										className="text-sm font-bold flex-1"
										style={{ color: colors.foreground }}
									>
										{m.title}
									</Text>
									<StatusBadge
										label={m.status.toUpperCase()}
										tone={m.status === 'active' ? 'success' : 'default'}
										icon={
											m.tier === 'video' ? (
												<Video size={10} color={m.status === 'active' ? colors.success : colors.muted} />
											) : (
												<Headphones size={10} color={m.status === 'active' ? colors.success : colors.muted} />
											)
										}
									/>
								</View>
								<Text className="text-xs" style={{ color: colors.muted }}>
									{formatMeetingScheduleSummary(m)}
								</Text>
							</Pressable>

							<View className="flex-row items-center gap-2">
								<Pressable
									accessibilityRole="button"
									onPress={() => void handleJoin(m)}
									className="flex-1 rounded-xl py-2.5 flex-row items-center justify-center gap-1.5"
									style={{ backgroundColor: colors.accent }}
								>
									<PhoneCall size={14} color={colors.accentForeground} />
									<Text className="text-xs font-bold" style={{ color: colors.accentForeground }}>
										Join
									</Text>
								</Pressable>

								<Pressable
									accessibilityRole="button"
									accessibilityLabel="Share meeting link"
									onPress={() => void handleShare(m)}
									className="h-10 w-10 rounded-xl items-center justify-center border"
									style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
								>
									<Share2 size={15} color={colors.foreground} />
								</Pressable>
							</View>
						</View>
					))}
				</View>
			)}
		</Container>
	)
}

import type { MeetingDto } from '@huriro/contracts'
import {
	buildMeetingShareMessage,
	formatMeetingScheduleSummary,
	formatMeetingShareUrl,
	isMeetingJoinable
} from '@huriro/sync-client'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { ArrowLeft, Calendar, Headphones, PhoneCall, Share2, ShieldCheck, Video } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Pressable, Share, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Container } from '../../src/components/app/container'
import { EmptyStateView, StatusBadge } from '../../src/components/ui'
import { hapticSuccess } from '../../src/lib/haptics'
import { useMobileRuntime } from '../../src/lib/runtime-context'
import { useHuriroColors } from '../../src/lib/theme'
import { useMobileMeetingsStore } from '../../src/stores/meetings-store'
import { useMobileUiStore } from '../../src/stores/mobile-ui-store'

export default function MeetingDetailScreen() {
	const { id } = useLocalSearchParams<{ id: string }>()
	const router = useRouter()
	const insets = useSafeAreaInsets()
	const colors = useHuriroColors()
	const { runtime } = useMobileRuntime()
	const session = useMobileUiStore((s) => s.session)
	const startOrJoinMeeting = useMobileMeetingsStore((s) => s.startOrJoinMeeting)

	const [meeting, setMeeting] = useState<MeetingDto | null>(null)
	const [loading, setLoading] = useState(true)
	const [joining, setJoining] = useState(false)
	const [errorText, setErrorText] = useState<string | null>(null)

	useEffect(() => {
		if (!runtime || !id) return
		if (runtime.isPreview) {
			setLoading(false)
			return
		}
		let cancelled = false
		void runtime.api
			.getMeeting(id)
			.then((m) => {
				if (!cancelled) {
					setMeeting(m)
					setLoading(false)
				}
			})
			.catch((err) => {
				if (!cancelled) {
					setErrorText(err instanceof Error ? err.message : 'Unable to load meeting')
					setLoading(false)
				}
			})
		return () => {
			cancelled = true
		}
	}, [id, runtime])

	const webBaseUrl = (session?.serverUrl ?? 'https://app.huriro.xyz').replace(/\/$/, '')

	async function handleJoin() {
		if (!runtime || !id || joining) return
		setJoining(true)
		setErrorText(null)
		try {
			await startOrJoinMeeting(runtime.api, {
				meetingId: id,
				title: meeting?.title ?? 'Huriro Meeting',
				channelId: meeting?.channelId ?? null,
				canManage: meeting?.hostUserId === runtime.engine.currentUserId,
				isPreview: runtime.isPreview
			})
			void hapticSuccess()
		} catch (err) {
			setErrorText(err instanceof Error ? err.message : 'Unable to join call')
		} finally {
			setJoining(false)
		}
	}

	async function handleShare() {
		if (!meeting) return
		const url = formatMeetingShareUrl(webBaseUrl, meeting.publicCode)
		if (!url) return
		await Share.share({
			message: buildMeetingShareMessage(meeting.title, url),
			url
		}).catch(() => {})
	}

	return (
		<Container
			scroll
			edges={['bottom']}
			padding="md"
			gap={16}
			header={
				<View
					className="px-4 pb-3 flex-row items-center gap-2.5 border-b"
					style={{
						paddingTop: Math.max(insets.top, 10) + 4,
						borderBottomColor: colors.border,
						backgroundColor: colors.surface
					}}
				>
					<Pressable
						accessibilityRole="button"
						accessibilityLabel="Back"
						onPress={() => router.back()}
						className="h-9 w-9 rounded-full items-center justify-center"
						style={{ backgroundColor: colors.surfaceSecondary }}
					>
						<ArrowLeft size={16} color={colors.foreground} />
					</Pressable>
					<Text numberOfLines={1} className="text-base font-bold flex-1" style={{ color: colors.foreground }}>
						{meeting?.title ?? 'Meeting'}
					</Text>
				</View>
			}
		>
			{loading ? (
				<EmptyStateView
					icon={<Calendar size={22} color={colors.muted} />}
					title="Loading meeting details..."
					description="Fetching room configuration and status."
				/>
			) : !meeting ? (
				<EmptyStateView
					icon={<Calendar size={22} color={colors.muted} />}
					title="Meeting unavailable"
					description={errorText ?? 'This meeting could not be found in your workspace.'}
				/>
			) : (
				<View
					className="rounded-2xl p-4 border gap-4"
					style={{ backgroundColor: colors.surface, borderColor: colors.border }}
				>
					<View className="flex-row items-center justify-between gap-2">
						<View className="flex-row items-center gap-2 flex-1">
							{meeting.tier === 'video' ? (
								<Video size={20} color={colors.accent} />
							) : (
								<Headphones size={20} color={colors.accent} />
							)}
							<Text className="text-base font-bold flex-1" style={{ color: colors.foreground }}>
								{meeting.title}
							</Text>
						</View>
						<StatusBadge
							label={meeting.status.toUpperCase()}
							tone={meeting.status === 'active' ? 'success' : 'default'}
							icon={
								meeting.tier === 'video' ? (
									<Video size={10} color={meeting.status === 'active' ? colors.success : colors.muted} />
								) : (
									<Headphones size={10} color={meeting.status === 'active' ? colors.success : colors.muted} />
								)
							}
						/>
					</View>

					{meeting.description ? (
						<Text className="text-xs" style={{ color: colors.muted }}>
							{meeting.description}
						</Text>
					) : null}

					<View className="gap-1.5">
						<Text className="text-xs" style={{ color: colors.muted }}>
							{formatMeetingScheduleSummary(meeting)}
						</Text>
						{meeting.waitingRoomEnabled ? (
							<View className="flex-row items-center gap-1.5 pt-1">
								<ShieldCheck size={14} color={colors.accent} />
								<Text className="text-xs" style={{ color: colors.muted }}>
									Waiting room enabled for external guests
								</Text>
							</View>
						) : null}
					</View>

					{errorText ? (
						<Text className="text-xs font-medium" style={{ color: colors.danger }}>
							{errorText}
						</Text>
					) : null}

					<View className="flex-row items-center gap-2.5">
						<Pressable
							accessibilityRole="button"
							disabled={joining || !isMeetingJoinable(meeting)}
							onPress={() => void handleJoin()}
							className="flex-1 rounded-2xl py-3.5 flex-row items-center justify-center gap-2"
							style={{
								backgroundColor: !isMeetingJoinable(meeting) ? colors.surfaceSecondary : colors.accent
							}}
						>
							<PhoneCall
								size={16}
								color={!isMeetingJoinable(meeting) ? colors.muted : colors.accentForeground}
							/>
							<Text
								className="text-sm font-bold"
								style={{
									color: !isMeetingJoinable(meeting) ? colors.muted : colors.accentForeground
								}}
							>
								{joining ? 'Joining...' : meeting.status === 'ended' ? 'Meeting Ended' : 'Join Call'}
							</Text>
						</Pressable>

						<Pressable
							accessibilityRole="button"
							accessibilityLabel="Share meeting link"
							onPress={() => void handleShare()}
							className="h-12 w-12 rounded-2xl items-center justify-center border"
							style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
						>
							<Share2 size={17} color={colors.foreground} />
						</Pressable>
					</View>
				</View>
			)}
		</Container>
	)
}

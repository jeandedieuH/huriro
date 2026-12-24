import type { ChatPollDto } from '@huriro/contracts'
import {
	formatChatPollTotalLabel,
	resolveChatPollViewState,
	resolveChatPollVoteOptions
} from '@huriro/sync-client'
import { BarChart3, Check, Lock } from 'lucide-react-native'
import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { hapticSelection } from '../../lib/haptics'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../lib/theme'

interface PollCardProps {
	readonly poll: ChatPollDto
	readonly currentUserId: string
	readonly onVote?: ((pollId: string, optionIds: readonly string[]) => Promise<void> | void) | undefined
	readonly onClosePoll?: ((pollId: string) => Promise<void> | void) | undefined
}

export function PollCard({ poll, currentUserId, onVote, onClosePoll }: PollCardProps) {
	const colors = useHuriroColors()
	const [busy, setBusy] = useState(false)
	const view = resolveChatPollViewState(poll, currentUserId)
	const { isClosed, counts, totalVotes, myOptionIds: myVotes, isCreator } = view

	async function handleVote(optionId: string) {
		if (isClosed || busy || !onVote) return
		const nextOptionIds = resolveChatPollVoteOptions({
			multiChoice: poll.multiChoice,
			optionId,
			selectedOptionIds: myVotes
		})
		if (!nextOptionIds) return
		void hapticSelection()
		setBusy(true)
		try {
			await onVote(poll.id, nextOptionIds)
		} finally {
			setBusy(false)
		}
	}

	async function handleClose() {
		if (isClosed || busy || !onClosePoll) return
		setBusy(true)
		try {
			await onClosePoll(poll.id)
		} finally {
			setBusy(false)
		}
	}

	return (
		<View
			className="rounded-2xl p-3 gap-2.5 border"
			style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
		>
			<View className="flex-row items-start gap-2">
				<BarChart3 size={15} color={colors.accent} />
				<Text className="text-sm font-semibold flex-1" style={{ color: colors.foreground }}>
					{poll.question}
				</Text>
				{isClosed ? <Lock size={13} color={colors.muted} /> : null}
			</View>
			{(poll.anonymous || poll.multiChoice) && (
				<Text className="text-[11px]" style={{ color: colors.muted }}>
					{[poll.anonymous ? 'Anonymous' : null, poll.multiChoice ? 'Multiple choice' : null]
						.filter(Boolean)
						.join(' · ')}
				</Text>
			)}

			<View className="gap-1.5">
				{poll.options.map((opt) => {
					const voteCount = counts[opt.id] ?? 0
					const pct = totalVotes > 0 ? Math.round((voteCount / totalVotes) * 100) : 0
					const votedByMe = myVotes.has(opt.id)
					return (
						<Pressable
							key={opt.id}
							accessibilityRole="button"
							accessibilityState={{ selected: votedByMe }}
							disabled={isClosed || busy || !onVote}
							onPress={() => void handleVote(opt.id)}
							className="rounded-xl border px-3 py-2.5 min-h-11 overflow-hidden justify-center"
							style={{
								backgroundColor: votedByMe ? `${colors.accent}12` : colors.surface,
								borderColor: votedByMe ? colors.accent : colors.border
							}}
						>
							<View
								className="absolute left-0 top-0 bottom-0"
								style={{ width: `${pct}%`, backgroundColor: `${colors.accent}18` }}
							/>
							<View className="flex-row items-center justify-between gap-2">
								<View className="flex-row items-center gap-1.5 flex-1">
									{votedByMe ? <Check size={13} color={colors.accent} /> : null}
									<Text className="text-xs font-medium flex-1" style={{ color: colors.foreground }}>
										{opt.label}
									</Text>
								</View>
								<Text className="text-[11px] font-mono" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
									{voteCount} ({pct}%)
								</Text>
							</View>
						</Pressable>
					)
				})}
			</View>

			<View className="flex-row items-center justify-between">
				<Text className="text-[11px] font-mono" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
					{formatChatPollTotalLabel(totalVotes, isClosed)}
				</Text>
				{!isClosed && isCreator && onClosePoll ? (
					<Pressable
						accessibilityRole="button"
						disabled={busy}
						onPress={() => void handleClose()}
						className="rounded-full px-3 py-1.5 border"
						style={{ backgroundColor: colors.surface, borderColor: colors.border }}
					>
						<Text className="text-[11px] font-semibold" style={{ color: colors.foreground }}>
							Close poll
						</Text>
					</Pressable>
				) : null}
			</View>
		</View>
	)
}

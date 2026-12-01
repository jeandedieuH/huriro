import type { IssueDto, ProjectStatusDto } from '@huriro/contracts'
import { resolveEffectiveAvailability } from '@huriro/domain'
import { AlertCircle, CheckCircle2, Circle, Clock, GitBranch } from 'lucide-react-native'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { hapticMedium, hapticSelection } from '../../lib/haptics'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../lib/theme'
import { useMobileAvailabilityStore } from '../../stores/availability-store'
import { useMobileUiStore } from '../../stores/mobile-ui-store'
import { StatusBadge, UserAvatar } from '../ui'
import { getPriorityMeta } from './task-helpers'

interface IssueRowProps {
	readonly issue: IssueDto
	readonly status?: ProjectStatusDto | undefined
	readonly subIssueSummary?: { readonly done: number; readonly total: number } | undefined
	readonly pendingSync?: boolean | undefined
	readonly selected?: boolean | undefined
	readonly selectionMode?: boolean | undefined
	readonly onPress: (issue: IssueDto) => void
	readonly onLongPress?: ((issue: IssueDto) => void) | undefined
	readonly onQuickCycleStatus?: ((issue: IssueDto) => void) | undefined
}

/**
 * Dense, density-aware Issue row (>= 44pt height) with tabular identifier, status badge,
 * pending-outbox badge, sub-issue progress, and tappable assignee avatar (§5.2).
 */
export function IssueRow({
	issue,
	status,
	subIssueSummary,
	pendingSync = false,
	selected = false,
	selectionMode = false,
	onPress,
	onLongPress,
	onQuickCycleStatus
}: IssueRowProps) {
	const colors = useHuriroColors()
	const density = useMobileUiStore((s) => s.density)
	const openTeammatePeek = useMobileUiStore((s) => s.openTeammatePeek)
	const byUser = useMobileAvailabilityStore((s) => s.byUser)
	const livePresence = useMobileAvailabilityStore((s) => s.livePresence)

	const priority = getPriorityMeta(issue.priority)
	const assigneeProfile = issue.assigneeId ? byUser[issue.assigneeId] : undefined
	const assigneeName = assigneeProfile?.displayName ?? assigneeProfile?.handle ?? 'Assignee'
	const assigneePresence = issue.assigneeId
		? (livePresence[issue.assigneeId]?.status ?? 'offline')
		: 'offline'
	const assigneeState = assigneeProfile
		? resolveEffectiveAvailability({
				profile: assigneeProfile,
				windows: assigneeProfile.windows,
				livePresence: assigneePresence,
				nowUtcIso: new Date().toISOString()
			}).state
		: undefined

	const statusIcon =
		status?.category === 'completed' ? (
			<CheckCircle2 size={11} color={colors.success} />
		) : issue.triageStatus === 'pending' ? (
			<AlertCircle size={11} color={colors.warning} />
		) : (
			<Circle size={11} color={status?.category === 'started' ? colors.accent : colors.muted} />
		)

	const statusTone =
		status?.category === 'completed'
			? 'success'
			: issue.triageStatus === 'pending'
				? 'warning'
				: status?.category === 'started'
					? 'primary'
					: 'default'

	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={`${issue.identifier} ${issue.title}`}
			accessibilityState={{ selected }}
			onPress={() => {
				void hapticSelection()
				onPress(issue)
			}}
			onLongPress={
				onLongPress
					? () => {
							void hapticMedium()
							onLongPress(issue)
						}
					: undefined
			}
			className="mb-2.5 rounded-2xl px-3.5 gap-2"
			style={({ pressed }) => ({
				minHeight: density === 'compact' ? 48 : 56,
				paddingVertical: density === 'compact' ? 10 : 12,
				backgroundColor: selected ? `${colors.accent}14` : colors.surface,
				borderWidth: selected ? 1.5 : StyleSheet.hairlineWidth,
				borderColor: selected ? colors.accent : colors.border,
				opacity: pressed ? 0.85 : 1
			})}
		>
			<View className="flex-row items-center justify-between gap-2">
				<View className="flex-row items-center gap-2 flex-1">
					<Text
						className="text-xs font-mono font-semibold"
						style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}
					>
						{issue.identifier}
					</Text>
					{status ? (
						<Pressable
							accessibilityRole="button"
							accessibilityLabel={`Change status from ${status.name}`}
							hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
							onPress={(e) => {
								if (onQuickCycleStatus && !selectionMode) {
									e.stopPropagation()
									void hapticSelection()
									onQuickCycleStatus(issue)
								}
							}}
						>
							<StatusBadge label={status.name} tone={statusTone} icon={statusIcon} />
						</Pressable>
					) : null}
					{pendingSync ? (
						<StatusBadge label="Pending" tone="warning" icon={<Clock size={10} color={colors.warning} />} />
					) : null}
				</View>

				<View className="flex-row items-center gap-2">
					{issue.priority > 0 ? (
						<Text
							className="text-[11px] font-semibold"
							style={{
								color:
									priority.tone === 'danger'
										? colors.danger
										: priority.tone === 'warning'
											? colors.warning
											: colors.muted
							}}
						>
							{priority.shortLabel}
						</Text>
					) : null}
					{issue.assigneeId ? (
						<UserAvatar
							name={assigneeName}
							size={24}
							availability={assigneeState}
							onPress={() => {
								if (issue.assigneeId) openTeammatePeek(issue.assigneeId)
							}}
						/>
					) : null}
				</View>
			</View>

			<Text
				numberOfLines={2}
				className="text-sm font-semibold leading-5"
				style={{ color: colors.foreground }}
			>
				{issue.title}
			</Text>

			{subIssueSummary && subIssueSummary.total > 0 ? (
				<View className="flex-row items-center gap-1.5">
					<GitBranch size={11} color={colors.muted} />
					<Text className="text-[11px]" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
						{subIssueSummary.done}/{subIssueSummary.total} sub-issues
					</Text>
				</View>
			) : null}
		</Pressable>
	)
}

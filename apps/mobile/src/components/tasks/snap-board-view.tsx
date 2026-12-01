import type { IssueDto, ProjectStatusDto } from '@huriro/contracts'
import { useSyncEngine } from '@huriro/sync-client'
import { ArrowRightLeft, Check, Plus } from 'lucide-react-native'
import { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { hapticSelection, hapticSuccess } from '../../lib/haptics'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../lib/theme'
import { CountBadge, ModalSheet } from '../ui'
import { getPriorityMeta } from './task-helpers'

interface SnapBoardViewProps {
	readonly issues: readonly IssueDto[]
	readonly statuses: readonly ProjectStatusDto[]
	readonly onOpenIssue: (issue: IssueDto) => void
	readonly onQuickAddInStatus?: (statusId: string) => void
}

/**
 * Horizontal snap-paging Kanban Board (~84% column width on phones so the next column peeks).
 * Exposes a 1-tap `Move…` button on every card to move columns without requiring drag (WCAG 2.5.7).
 */
export function SnapBoardView({ issues, statuses, onOpenIssue, onQuickAddInStatus }: SnapBoardViewProps) {
	const colors = useHuriroColors()
	const engine = useSyncEngine()
	const { width } = useWindowDimensions()
	const isTablet = width >= 768
	const columnWidth = isTablet ? 310 : Math.max(260, Math.round(width * 0.84))
	const [moveTarget, setMoveTarget] = useState<IssueDto | null>(null)

	const sortedStatuses = [...statuses].sort((a, b) =>
		a.position < b.position ? -1 : a.position > b.position ? 1 : 0
	)

	return (
		<>
			<ScrollView
				horizontal
				showsHorizontalScrollIndicator={false}
				decelerationRate="fast"
				snapToInterval={columnWidth + 12}
				snapToAlignment="start"
				contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 96, gap: 12 }}
			>
				{sortedStatuses.map((status) => {
					const columnIssues = issues
						.filter((i) => i.statusId === status.id)
						.sort((a, b) => (a.position < b.position ? -1 : a.position > b.position ? 1 : 0))

					return (
						<View
							key={status.id}
							className="rounded-3xl p-3 border"
							style={{
								width: columnWidth,
								backgroundColor: colors.surfaceSecondary,
								borderColor: colors.border
							}}
						>
							<View className="flex-row items-center justify-between gap-2 pb-2.5 px-1">
								<View className="flex-row items-center gap-2 flex-1">
									<Text numberOfLines={1} className="text-sm font-bold" style={{ color: colors.foreground }}>
										{status.name}
									</Text>
									<CountBadge count={columnIssues.length} tone="neutral" />
								</View>
								{onQuickAddInStatus ? (
									<Pressable
										accessibilityRole="button"
										accessibilityLabel={`Add issue to ${status.name}`}
										hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
										onPress={() => {
											void hapticSelection()
											onQuickAddInStatus(status.id)
										}}
										className="h-9 w-9 rounded-full items-center justify-center"
										style={{ backgroundColor: colors.surface }}
									>
										<Plus size={16} color={colors.foreground} />
									</Pressable>
								) : null}
							</View>

							<ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
								{columnIssues.length === 0 ? (
									<View className="py-8 items-center">
										<Text className="text-xs" style={{ color: colors.muted }}>
											No issues in {status.name}
										</Text>
									</View>
								) : (
									columnIssues.map((issue) => {
										const priority = getPriorityMeta(issue.priority)
										return (
											<Pressable
												key={issue.id}
												accessibilityRole="button"
												onPress={() => {
													void hapticSelection()
													onOpenIssue(issue)
												}}
												onLongPress={() => {
													void hapticSelection()
													setMoveTarget(issue)
												}}
												className="rounded-2xl p-3.5 gap-2"
												style={{
													backgroundColor: colors.surface,
													borderWidth: StyleSheet.hairlineWidth,
													borderColor: colors.border
												}}
											>
												<View className="flex-row items-center justify-between gap-2">
													<Text
														className="text-xs font-mono font-semibold"
														style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}
													>
														{issue.identifier}
													</Text>
													<Pressable
														accessibilityRole="button"
														accessibilityLabel={`Move ${issue.identifier} to column`}
														hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
														onPress={(e) => {
															e.stopPropagation()
															void hapticSelection()
															setMoveTarget(issue)
														}}
														className="flex-row items-center gap-1 rounded-full px-2.5 py-1 border"
														style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
													>
														<ArrowRightLeft size={11} color={colors.muted} />
														<Text className="text-[11px] font-medium" style={{ color: colors.foreground }}>
															Move
														</Text>
													</Pressable>
												</View>

												<Text
													numberOfLines={2}
													className="text-sm font-semibold"
													style={{ color: colors.foreground }}
												>
													{issue.title}
												</Text>

												{issue.priority > 0 ? (
													<Text className="text-[11px] font-medium" style={{ color: colors.muted }}>
														{priority.label}
													</Text>
												) : null}
											</Pressable>
										)
									})
								)}
							</ScrollView>
						</View>
					)
				})}
			</ScrollView>

			<ModalSheet
				visible={Boolean(moveTarget)}
				title="Move to column"
				subtitle={moveTarget ? `${moveTarget.identifier} · ${moveTarget.title}` : undefined}
				onClose={() => setMoveTarget(null)}
			>
				<View className="gap-2">
					{sortedStatuses
						.filter((s) => !moveTarget || s.projectId === moveTarget.projectId)
						.map((status) => {
							const active = moveTarget?.statusId === status.id
							return (
								<Pressable
									key={status.id}
									accessibilityRole="button"
									onPress={() => {
										if (moveTarget) {
											void hapticSuccess()
											void engine.moveIssue(moveTarget.id, { statusId: status.id })
										}
										setMoveTarget(null)
									}}
									className="flex-row items-center justify-between rounded-2xl px-4 py-3.5 min-h-12 border"
									style={{
										backgroundColor: active ? `${colors.accent}14` : colors.surfaceSecondary,
										borderColor: active ? colors.accent : colors.border
									}}
								>
									<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
										{status.name}
									</Text>
									{active ? <Check size={16} color={colors.accent} /> : null}
								</Pressable>
							)
						})}
				</View>
			</ModalSheet>
		</>
	)
}

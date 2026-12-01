import type { AgentApprovalDto } from '@huriro/contracts'
import { Check, ChevronDown, ChevronUp, Sparkles, X } from 'lucide-react-native'
import { useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { hapticSelection, hapticSuccess, hapticWarning } from '../../lib/haptics'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../lib/theme'
import { StatusBadge } from '../ui'

interface AgentApprovalCardProps {
	readonly approval: AgentApprovalDto
	readonly busy?: boolean
	readonly onApprove: (id: string) => void
	readonly onReject: (id: string, reason?: string) => void
}

/**
 * Cyan-accented (`--chart-2`) inline Agent R2 Approval Card with expandable diff preview
 * and explicit 1-tap Approve / Reject actions (§5.1).
 */
export function AgentApprovalCard({ approval, busy = false, onApprove, onReject }: AgentApprovalCardProps) {
	const colors = useHuriroColors()
	const [expanded, setExpanded] = useState(false)
	const [rejectMode, setRejectMode] = useState(false)
	const [reason, setReason] = useState('')

	return (
		<View
			className="mb-3 rounded-2xl p-4 gap-3 border"
			style={{
				backgroundColor: `${colors.ai}0c`,
				borderColor: `${colors.ai}65`,
				borderStartWidth: 3,
				borderStartColor: colors.ai
			}}
		>
			<View className="flex-row items-center justify-between gap-2">
				<View className="flex-row items-center gap-2 flex-1">
					<StatusBadge
						label={`Agent · ${approval.tier.toUpperCase()}`}
						tone="ai"
						icon={<Sparkles size={11} color={colors.ai} />}
					/>
					<Text
						numberOfLines={1}
						className="text-xs font-semibold flex-1"
						style={{ color: colors.foreground }}
					>
						{approval.agentName}
					</Text>
				</View>
				<Text className="text-[11px] font-mono" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
					{approval.tool}
				</Text>
			</View>

			<Pressable
				accessibilityRole="button"
				accessibilityLabel={expanded ? 'Collapse diff preview' : 'Expand diff preview'}
				onPress={() => {
					void hapticSelection()
					setExpanded((prev) => !prev)
				}}
				className="rounded-xl p-3 gap-1.5 border"
				style={{ backgroundColor: colors.surface, borderColor: colors.border }}
			>
				<View className="flex-row items-center justify-between gap-2">
					<Text className="text-[11px] font-semibold" style={{ color: colors.muted }}>
						Action & Diff Preview
					</Text>
					{expanded ? (
						<ChevronUp size={14} color={colors.muted} />
					) : (
						<ChevronDown size={14} color={colors.muted} />
					)}
				</View>
				<Text
					numberOfLines={expanded ? undefined : 3}
					className="text-xs leading-5"
					style={{ color: colors.foreground }}
				>
					{approval.previewMd}
				</Text>
			</Pressable>

			{rejectMode ? (
				<View className="gap-2">
					<TextInput
						value={reason}
						onChangeText={setReason}
						placeholder="Optional rejection reason..."
						placeholderTextColor={colors.inkTertiary}
						className="text-xs px-3 py-2.5 rounded-xl"
						style={{
							color: colors.foreground,
							backgroundColor: colors.surface,
							borderWidth: 1,
							borderColor: colors.border
						}}
					/>
					<View className="flex-row gap-2">
						<Pressable
							accessibilityRole="button"
							disabled={busy}
							onPress={() => {
								void hapticWarning()
								onReject(approval.id, reason.trim() || undefined)
							}}
							className="flex-1 rounded-xl py-2.5 min-h-11 items-center justify-center"
							style={{ backgroundColor: colors.danger }}
						>
							<Text className="text-xs font-semibold" style={{ color: colors.dangerForeground }}>
								Confirm Reject
							</Text>
						</Pressable>
						<Pressable
							accessibilityRole="button"
							onPress={() => setRejectMode(false)}
							className="px-4 rounded-xl py-2.5 min-h-11 items-center justify-center border"
							style={{ backgroundColor: colors.surface, borderColor: colors.border }}
						>
							<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
								Cancel
							</Text>
						</Pressable>
					</View>
				</View>
			) : (
				<View className="flex-row gap-2">
					<Pressable
						accessibilityRole="button"
						disabled={busy}
						onPress={() => {
							void hapticSuccess()
							onApprove(approval.id)
						}}
						className="flex-1 flex-row items-center justify-center gap-1.5 rounded-xl py-2.5 min-h-11"
						style={{ backgroundColor: colors.accent }}
					>
						<Check size={15} color={colors.accentForeground} />
						<Text className="text-xs font-semibold" style={{ color: colors.accentForeground }}>
							Approve
						</Text>
					</Pressable>
					<Pressable
						accessibilityRole="button"
						disabled={busy}
						onPress={() => {
							void hapticSelection()
							setRejectMode(true)
						}}
						className="flex-1 flex-row items-center justify-center gap-1.5 rounded-xl py-2.5 min-h-11 border"
						style={{ backgroundColor: colors.surface, borderColor: colors.border }}
					>
						<X size={15} color={colors.danger} />
						<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
							Reject
						</Text>
					</Pressable>
				</View>
			)}
		</View>
	)
}

import type { BoardConnectorRoute } from '@huriro/contracts'
import { type BoardElement, STICKY_PALETTE_TOKENS, TEXT_BEARING_TYPES } from '@huriro/whiteboard'
import {
	ChevronDown,
	ChevronsDown,
	ChevronsUp,
	ChevronUp,
	Copy,
	Lock,
	MessageSquare,
	Pencil,
	Trash2,
	Ungroup,
	Unlock
} from 'lucide-react-native'
import type { ReactNode } from 'react'
import { Pressable, Text, View } from 'react-native'
import { useHuriroColors } from '../../lib/theme'
import { ModalSheet, Pill, StatusBadge } from '../ui'
import {
	describeBoardElement,
	type ElementLayerAvailability,
	type ElementLayerDirection,
	MOBILE_HIGHLIGHTER_COLORS,
	MOBILE_PEN_COLORS
} from './board-helpers'

export interface ElementActionsSheetProps {
	readonly visible: boolean
	readonly element: BoardElement | null
	readonly text: string
	readonly readOnly: boolean
	readonly effectivelyLocked: boolean
	readonly lockedAncestorFrame: Extract<BoardElement, { readonly type: 'frame' }> | null
	readonly groupCount: number
	readonly layerAvailability: ElementLayerAvailability
	readonly hasCommentAction: boolean
	readonly onClose: () => void
	readonly onEditText: () => void
	readonly onChangeStickyColor: (colorToken: string) => void
	readonly onChangeStrokeColor: (color: string) => void
	readonly onChangeConnectorRoute: (route: BoardConnectorRoute) => void
	readonly onDuplicate: () => void
	readonly onAddComment: () => void
	readonly onReorder: (direction: ElementLayerDirection) => void
	readonly onUngroup: () => void
	readonly onToggleLock: () => void
	readonly onUnlockParentFrame: (frameId: string) => void
	readonly onDelete: () => void
}

const CONNECTOR_ROUTES: ReadonlyArray<{ readonly id: BoardConnectorRoute; readonly label: string }> = [
	{ id: 'straight', label: 'Straight' },
	{ id: 'elbow', label: 'Elbow' },
	{ id: 'curve', label: 'Curve' }
]

/**
 * Mobile long-press action sheet for whiteboard elements.
 * Adapts available controls to element type, lock status (direct or ancestor frame),
 * group membership, z-stack position, and read-only permissions.
 */
export function ElementActionsSheet({
	visible,
	element,
	text,
	readOnly,
	effectivelyLocked,
	lockedAncestorFrame,
	groupCount,
	layerAvailability,
	hasCommentAction,
	onClose,
	onEditText,
	onChangeStickyColor,
	onChangeStrokeColor,
	onChangeConnectorRoute,
	onDuplicate,
	onAddComment,
	onReorder,
	onUngroup,
	onToggleLock,
	onUnlockParentFrame,
	onDelete
}: ElementActionsSheetProps) {
	const colors = useHuriroColors()

	if (!element) return null

	const summary = describeBoardElement(element, text)
	const canMutate = !readOnly && !effectivelyLocked
	const isTextEditable = canMutate && (TEXT_BEARING_TYPES.has(element.type) || element.type === 'frame')
	const isGrouped = element.groupIds.length > 0 && groupCount > 1
	const canReorder = canMutate && (layerAvailability.canBringForward || layerAvailability.canSendBackward)
	const subtitle =
		groupCount > 1
			? `${groupCount} grouped elements${summary.subtitle ? ` · ${summary.subtitle}` : ''}`
			: summary.subtitle

	return (
		<ModalSheet
			visible={visible}
			title={summary.title}
			subtitle={subtitle}
			headerRight={
				effectivelyLocked ? (
					<StatusBadge label="Locked" icon={<Lock size={11} color={colors.muted} />} />
				) : undefined
			}
			onClose={onClose}
		>
			<View className="gap-3">
				{/* Inline quick style pickers for stickies, strokes, and connectors */}
				{canMutate && element.type === 'sticky' ? (
					<View className="gap-2">
						<Text className="text-xs font-semibold uppercase" style={{ color: colors.muted }}>
							Sticky color
						</Text>
						<View className="flex-row flex-wrap gap-2">
							{STICKY_PALETTE_TOKENS.map((entry) => {
								const selected = element.colorToken === entry.token
								return (
									<Pressable
										key={entry.token}
										accessibilityRole="button"
										accessibilityLabel={`Set sticky color ${entry.label}`}
										accessibilityState={{ selected }}
										onPress={() => onChangeStickyColor(entry.token)}
										className="h-10 w-10 rounded-full border-2"
										style={{
											backgroundColor: colors.isDark ? entry.darkBg : entry.lightBg,
											borderColor: selected ? colors.accent : entry.border
										}}
									/>
								)
							})}
						</View>
					</View>
				) : null}

				{canMutate && element.type === 'stroke' ? (
					<View className="gap-2">
						<Text className="text-xs font-semibold uppercase" style={{ color: colors.muted }}>
							{element.tool === 'highlighter' ? 'Highlighter color' : 'Pen color'}
						</Text>
						<View className="flex-row flex-wrap gap-2">
							{(element.tool === 'highlighter' ? MOBILE_HIGHLIGHTER_COLORS : MOBILE_PEN_COLORS).map((hex) => {
								const selected = element.color.toLowerCase() === hex.toLowerCase()
								return (
									<Pressable
										key={hex}
										accessibilityRole="button"
										accessibilityLabel={`Set stroke color ${hex}`}
										accessibilityState={{ selected }}
										onPress={() => onChangeStrokeColor(hex)}
										className="h-10 w-10 rounded-full border-2"
										style={{
											backgroundColor: hex,
											borderColor: selected ? colors.accent : colors.border
										}}
									/>
								)
							})}
						</View>
					</View>
				) : null}

				{canMutate && element.type === 'connector' ? (
					<View className="gap-2">
						<Text className="text-xs font-semibold uppercase" style={{ color: colors.muted }}>
							Connector style
						</Text>
						<View className="flex-row flex-wrap gap-2">
							{CONNECTOR_ROUTES.map((route) => (
								<Pill
									key={route.id}
									label={route.label}
									active={element.route === route.id}
									onPress={() => onChangeConnectorRoute(route.id)}
								/>
							))}
						</View>
					</View>
				) : null}

				{/* Primary element actions */}
				{isTextEditable ? (
					<ActionRow
						icon={<Pencil size={17} color={colors.foreground} />}
						label={element.type === 'frame' ? 'Rename frame' : 'Edit text'}
						onPress={onEditText}
					/>
				) : null}

				{!readOnly ? (
					<ActionRow
						icon={<Copy size={17} color={colors.foreground} />}
						label={groupCount > 1 ? `Duplicate group (${groupCount})` : 'Duplicate'}
						onPress={onDuplicate}
					/>
				) : null}

				{hasCommentAction ? (
					<ActionRow
						icon={<MessageSquare size={17} color={colors.foreground} />}
						label="Add comment"
						onPress={onAddComment}
					/>
				) : null}

				{/* Z-order controls */}
				{canReorder ? (
					<View className="gap-2 pt-0.5">
						<Text className="text-xs font-semibold uppercase" style={{ color: colors.muted }}>
							Layer order
						</Text>
						<View className="flex-row gap-2">
							<LayerButton
								icon={<ChevronsUp size={16} color={colors.foreground} />}
								label="Front"
								disabled={!layerAvailability.canBringForward}
								onPress={() => onReorder('front')}
							/>
							<LayerButton
								icon={<ChevronUp size={16} color={colors.foreground} />}
								label="Forward"
								disabled={!layerAvailability.canBringForward}
								onPress={() => onReorder('forward')}
							/>
							<LayerButton
								icon={<ChevronDown size={16} color={colors.foreground} />}
								label="Backward"
								disabled={!layerAvailability.canSendBackward}
								onPress={() => onReorder('backward')}
							/>
							<LayerButton
								icon={<ChevronsDown size={16} color={colors.foreground} />}
								label="Back"
								disabled={!layerAvailability.canSendBackward}
								onPress={() => onReorder('back')}
							/>
						</View>
					</View>
				) : null}

				{/* Group & Lock actions */}
				{canMutate && isGrouped ? (
					<ActionRow
						icon={<Ungroup size={17} color={colors.foreground} />}
						label="Ungroup"
						onPress={onUngroup}
					/>
				) : null}

				{!readOnly ? (
					!element.locked && lockedAncestorFrame ? (
						<ActionRow
							icon={<Unlock size={17} color={colors.foreground} />}
							label={
								lockedAncestorFrame.title.trim()
									? `Unlock parent frame "${lockedAncestorFrame.title.trim()}"`
									: 'Unlock parent frame'
							}
							onPress={() => onUnlockParentFrame(lockedAncestorFrame.id)}
						/>
					) : (
						<ActionRow
							icon={
								element.locked ? (
									<Unlock size={17} color={colors.foreground} />
								) : (
									<Lock size={17} color={colors.foreground} />
								)
							}
							label={
								element.type === 'frame'
									? element.locked
										? 'Unlock frame'
										: 'Lock frame'
									: element.locked
										? 'Unlock'
										: 'Lock'
							}
							onPress={onToggleLock}
						/>
					)
				) : null}

				{/* Destructive delete */}
				{!readOnly ? (
					<ActionRow
						icon={<Trash2 size={17} color={colors.danger} />}
						label={groupCount > 1 ? `Delete group (${groupCount})` : 'Delete'}
						hint={effectivelyLocked ? 'Unlock first' : undefined}
						tone="danger"
						disabled={effectivelyLocked}
						onPress={onDelete}
					/>
				) : null}
			</View>
		</ModalSheet>
	)
}

function ActionRow({
	icon,
	label,
	hint,
	disabled = false,
	tone,
	onPress
}: {
	readonly icon: ReactNode
	readonly label: string
	readonly hint?: string | undefined
	readonly disabled?: boolean | undefined
	readonly tone?: 'danger' | undefined
	readonly onPress: () => void
}) {
	const colors = useHuriroColors()
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={label}
			accessibilityState={{ disabled }}
			disabled={disabled}
			onPress={onPress}
			className="flex-row items-center justify-between gap-3 rounded-2xl px-4 py-3.5 min-h-12 border"
			style={{
				backgroundColor: colors.surface,
				borderColor: colors.border,
				opacity: disabled ? 0.5 : 1
			}}
		>
			<View className="flex-row items-center gap-3 flex-1">
				{icon}
				<Text
					className="text-sm font-medium flex-1"
					numberOfLines={1}
					style={{ color: tone === 'danger' ? colors.danger : colors.foreground }}
				>
					{label}
				</Text>
			</View>
			{hint ? (
				<Text className="text-xs" style={{ color: colors.muted }}>
					{hint}
				</Text>
			) : null}
		</Pressable>
	)
}

function LayerButton({
	icon,
	label,
	disabled,
	onPress
}: {
	readonly icon: ReactNode
	readonly label: string
	readonly disabled: boolean
	readonly onPress: () => void
}) {
	const colors = useHuriroColors()
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={`Layer ${label}`}
			accessibilityState={{ disabled }}
			disabled={disabled}
			onPress={onPress}
			className="flex-1 min-h-12 rounded-2xl border items-center justify-center gap-1 py-2 px-1"
			style={{
				backgroundColor: colors.surfaceSecondary,
				borderColor: colors.border,
				opacity: disabled ? 0.4 : 1
			}}
		>
			{icon}
			<Text className="text-[11px] font-medium" style={{ color: colors.foreground }} numberOfLines={1}>
				{label}
			</Text>
		</Pressable>
	)
}

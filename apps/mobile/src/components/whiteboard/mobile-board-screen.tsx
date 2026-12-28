import type { BoardOp, DocCommentDto, DocPageDetailDto, DocPageDto } from '@huriro/contracts'
import { useSyncEngine } from '@huriro/sync-client'
import { STICKY_PALETTE_TOKENS } from '@huriro/whiteboard'
import {
	ArrowLeft,
	Hand,
	Highlighter,
	Lock,
	Maximize2,
	MessageSquare,
	MousePointer2,
	Palette,
	PenTool,
	Redo2,
	Smile,
	StickyNote,
	Undo2,
	ZoomIn,
	ZoomOut
} from 'lucide-react-native'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { hapticLight, hapticMedium, hapticSelection, hapticSuccess } from '../../lib/haptics'
import { useMobileRuntime } from '../../lib/runtime-context'
import { useHuriroColors } from '../../lib/theme'
import { DocCommentsSheet } from '../docs/doc-sheets'
import { ModalSheet, Pill, StatusBadge } from '../ui'
import {
	MOBILE_DEFAULT_STICKY_COLOR,
	MOBILE_HIGHLIGHTER_COLORS,
	MOBILE_PEN_COLORS,
	MOBILE_QUICK_REACTIONS,
	type MobileBoardTool
} from './board-helpers'
import { type BoardCommandSignal, BoardSkiaView } from './board-skia-view'
import {
	countPendingBoardOps,
	deletePendingBoardOps,
	enqueuePendingBoardOps,
	listPendingBoardOps
} from './board-sqlite-cache'

export interface MobileBoardScreenProps {
	readonly page: DocPageDto
	readonly detail: DocPageDetailDto | null
	readonly comments: readonly DocCommentDto[]
	readonly onAddComment: (
		bodyText: string,
		pin?: { readonly x: number; readonly y: number; readonly elementId?: string }
	) => Promise<void>
	readonly onToggleResolveComment: (comment: DocCommentDto) => Promise<void>
	readonly onBack: () => void
}

const TOOL_ITEMS: ReadonlyArray<{
	readonly id: MobileBoardTool
	readonly label: string
	readonly readOnlyAllowed?: boolean
}> = [
	{ id: 'pan', label: 'Pan', readOnlyAllowed: true },
	{ id: 'select', label: 'Select' },
	{ id: 'sticky', label: 'Sticky' },
	{ id: 'pen', label: 'Pen' },
	{ id: 'highlighter', label: 'Highlight' },
	{ id: 'comment', label: 'Comment', readOnlyAllowed: true },
	{ id: 'react', label: 'React', readOnlyAllowed: true }
]

/**
 * Mobile whiteboard screen wrapping the native Skia `BoardSkiaView` with native
 * navigation, tool dock, style picker sheet, comments drawer, and haptics.
 */
export function MobileBoardScreen({
	page,
	detail,
	comments,
	onAddComment,
	onToggleResolveComment,
	onBack
}: MobileBoardScreenProps) {
	const insets = useSafeAreaInsets()
	const colors = useHuriroColors()
	const engine = useSyncEngine()
	const { runtime } = useMobileRuntime()

	const isReadOnly = Boolean(page.isLocked) || detail?.canWrite === false
	const [tool, setTool] = useState<MobileBoardTool>('pan')
	const [stickyColor, setStickyColor] = useState<string>(MOBILE_DEFAULT_STICKY_COLOR)
	const [penColor, setPenColor] = useState<string>(MOBILE_PEN_COLORS[0])
	const [penWidth, setPenWidth] = useState<number>(4)
	const [highlighterColor, setHighlighterColor] = useState<string>(MOBILE_HIGHLIGHTER_COLORS[0])
	const [reactEmoji, setReactEmoji] = useState<string>(MOBILE_QUICK_REACTIONS[0])
	const [canUndo, setCanUndo] = useState(false)
	const [canRedo, setCanRedo] = useState(false)
	const [commandSignal, setCommandSignal] = useState<BoardCommandSignal | undefined>(undefined)
	const [showStyleSheet, setShowStyleSheet] = useState(false)
	const [showComments, setShowComments] = useState(false)
	const [pendingOpsCount, setPendingOpsCount] = useState(0)
	const [isFlushingOps, setIsFlushingOps] = useState(false)
	const [isOnline, setIsOnline] = useState(() => engine.getStatus().online)
	const flushingRef = useRef(false)
	const mountedRef = useRef(true)
	const [pendingPin, setPendingPin] = useState<
		{ readonly x: number; readonly y: number; readonly elementId?: string } | undefined
	>(undefined)
	const [busyComment, setBusyComment] = useState(false)

	useEffect(() => {
		mountedRef.current = true
		return () => {
			mountedRef.current = false
		}
	}, [])

	const activeCommentsCount = comments.filter((c) => c.deletedAt === null && c.resolvedAt === null).length

	const flushPendingOps = useCallback(async () => {
		if (!runtime || runtime.isPreview || isReadOnly || flushingRef.current) return
		if (!engine.getStatus().online) {
			const count = await countPendingBoardOps(page.id)
			if (mountedRef.current) setPendingOpsCount(count)
			return
		}
		flushingRef.current = true
		if (mountedRef.current) setIsFlushingOps(true)
		try {
			while (mountedRef.current && engine.getStatus().online) {
				const queued = await listPendingBoardOps(page.id)
				if (queued.length === 0) break
				let failed = false
				for (const row of queued) {
					try {
						await runtime.api.applyBoardOps(page.id, row.ops)
						await deletePendingBoardOps([row.id])
					} catch {
						// Stop in order to preserve causal op sequence; retry on next online transition.
						failed = true
						break
					}
				}
				if (failed) break
			}
			const remaining = await countPendingBoardOps(page.id)
			if (mountedRef.current) setPendingOpsCount(remaining)
		} finally {
			flushingRef.current = false
			if (mountedRef.current) setIsFlushingOps(false)
		}
	}, [engine, isReadOnly, page.id, runtime])

	useEffect(() => {
		void countPendingBoardOps(page.id).then(setPendingOpsCount)
		void flushPendingOps()
		let prevOnline = engine.getStatus().online
		const unsubscribe = engine.subscribe(() => {
			const nextOnline = engine.getStatus().online
			setIsOnline(nextOnline)
			if (!prevOnline && nextOnline) {
				void flushPendingOps()
			}
			prevOnline = nextOnline
		})
		return unsubscribe
	}, [engine, flushPendingOps, page.id])

	function dispatchCommand(command: BoardCommandSignal['command']) {
		setCommandSignal((prev) => ({ seq: (prev?.seq ?? 0) + 1, command }))
	}

	function renderToolIcon(id: MobileBoardTool, active: boolean) {
		const color = active ? colors.accentForeground : colors.foreground
		switch (id) {
			case 'pan':
				return <Hand size={16} color={color} />
			case 'select':
				return <MousePointer2 size={16} color={color} />
			case 'sticky':
				return <StickyNote size={16} color={color} />
			case 'pen':
				return <PenTool size={16} color={color} />
			case 'highlighter':
				return <Highlighter size={16} color={color} />
			case 'comment':
				return <MessageSquare size={16} color={color} />
			case 'react':
				return <Smile size={16} color={color} />
		}
	}

	async function handleCommitComment(bodyText: string) {
		if (busyComment) return
		setBusyComment(true)
		try {
			await onAddComment(bodyText, pendingPin)
			setPendingPin(undefined)
			void hapticSuccess()
		} finally {
			setBusyComment(false)
		}
	}

	function handleStateChange(_stateBase64: string, ops: readonly BoardOp[]) {
		if (!runtime || runtime.isPreview || isReadOnly || ops.length === 0) return
		// Always enqueue into SQLite first so ops flush in strict FIFO causal order.
		void enqueuePendingBoardOps(page.id, ops).then(async () => {
			const count = await countPendingBoardOps(page.id)
			if (mountedRef.current) setPendingOpsCount(count)
			if (engine.getStatus().online) {
				void flushPendingOps()
			}
		})
	}

	return (
		<View className="flex-1" style={{ backgroundColor: colors.background }}>
			{/* Native Header */}
			<View
				className="border-b px-3 pb-2.5 gap-2"
				style={{
					paddingTop: Math.max(insets.top, 10) + 4,
					backgroundColor: colors.surface,
					borderBottomColor: colors.border
				}}
			>
				<View className="flex-row items-center justify-between gap-2">
					<View className="flex-row items-center gap-2 flex-1">
						<Pressable
							accessibilityRole="button"
							accessibilityLabel="Back"
							hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
							onPress={onBack}
							className="h-10 w-10 rounded-full items-center justify-center"
							style={{ backgroundColor: colors.surfaceSecondary }}
						>
							<ArrowLeft size={18} color={colors.foreground} />
						</Pressable>
						<Text
							className="text-base font-semibold flex-1"
							style={{ color: colors.foreground }}
							numberOfLines={1}
						>
							{page.icon ? `${page.icon} ` : ''}
							{page.title}
						</Text>
					</View>

					<View className="flex-row items-center gap-1.5">
						<Pressable
							accessibilityRole="button"
							accessibilityLabel="Undo"
							disabled={!canUndo || isReadOnly}
							onPress={() => dispatchCommand('undo')}
							className="h-9 w-9 rounded-full items-center justify-center"
							style={{
								backgroundColor: colors.surfaceSecondary,
								opacity: canUndo && !isReadOnly ? 1 : 0.4
							}}
						>
							<Undo2 size={16} color={colors.foreground} />
						</Pressable>
						<Pressable
							accessibilityRole="button"
							accessibilityLabel="Redo"
							disabled={!canRedo || isReadOnly}
							onPress={() => dispatchCommand('redo')}
							className="h-9 w-9 rounded-full items-center justify-center"
							style={{
								backgroundColor: colors.surfaceSecondary,
								opacity: canRedo && !isReadOnly ? 1 : 0.4
							}}
						>
							<Redo2 size={16} color={colors.foreground} />
						</Pressable>
						<Pressable
							accessibilityRole="button"
							accessibilityLabel="Board style options"
							onPress={() => {
								void hapticSelection()
								setShowStyleSheet(true)
							}}
							className="h-9 w-9 rounded-full items-center justify-center"
							style={{ backgroundColor: colors.surfaceSecondary }}
						>
							<Palette size={16} color={colors.foreground} />
						</Pressable>
					</View>
				</View>

				<ScrollView
					horizontal
					showsHorizontalScrollIndicator={false}
					contentContainerClassName="gap-2 items-center"
				>
					{isReadOnly ? (
						<StatusBadge label="Read only" icon={<Lock size={11} color={colors.muted} />} />
					) : null}
					<Pill
						label={`Comments (${activeCommentsCount})`}
						tabularNums
						icon={<MessageSquare size={12} color={colors.foreground} />}
						onPress={() => {
							setPendingPin(undefined)
							setShowComments(true)
						}}
					/>
					{pendingOpsCount > 0 ? (
						<StatusBadge
							label={
								isOnline && isFlushingOps
									? `Syncing (${pendingOpsCount})`
									: `Pending offline (${pendingOpsCount})`
							}
						/>
					) : null}
				</ScrollView>
			</View>

			{/* Native Skia Canvas Body */}
			<View className="flex-1">
				<BoardSkiaView
					pageId={page.id}
					initialStateBase64={detail?.stateBase64 ?? ''}
					tool={tool}
					readOnly={isReadOnly}
					stickyColor={stickyColor}
					penColor={penColor}
					penWidth={penWidth}
					highlighterColor={highlighterColor}
					reactEmoji={reactEmoji}
					commandSignal={commandSignal}
					themeColors={{
						background: colors.background,
						foreground: colors.foreground,
						surface: colors.surface,
						border: colors.border,
						accent: colors.accent,
						dark: colors.isDark
					}}
					onUndoRedoChange={(u, r) => {
						setCanUndo(u)
						setCanRedo(r)
					}}
					onHaptic={(kind) => {
						if (kind === 'selection') void hapticSelection()
						else if (kind === 'light') void hapticLight()
						else if (kind === 'medium') void hapticMedium()
						else void hapticSuccess()
					}}
					onCreateComment={(pin) => {
						setPendingPin(pin)
						setShowComments(true)
					}}
					onStateChange={handleStateChange}
				/>
			</View>

			{/* Native Bottom Tool Dock */}
			<View
				className="border-t px-2.5 pt-2 flex-row items-center gap-1.5"
				style={{
					paddingBottom: Math.max(insets.bottom, 10),
					backgroundColor: colors.surface,
					borderTopColor: colors.border
				}}
			>
				{/* Keep flex-1 on ScrollView (not contentContainer) so content sizes to all tools and scrolls horizontally */}
				<ScrollView
					horizontal
					showsHorizontalScrollIndicator={false}
					className="flex-1 min-w-0"
					contentContainerClassName="gap-1.5 items-center pe-1"
				>
					{TOOL_ITEMS.map((item) => {
						const disabled = isReadOnly && !item.readOnlyAllowed
						const active = tool === item.id
						return (
							<Pressable
								key={item.id}
								accessibilityRole="button"
								accessibilityLabel={item.label}
								disabled={disabled}
								onPress={() => {
									void hapticSelection()
									setTool(item.id)
								}}
								className="h-10 px-3 rounded-2xl flex-row items-center gap-1.5 border"
								style={{
									backgroundColor: active ? colors.accent : colors.surfaceSecondary,
									borderColor: active ? colors.accent : colors.border,
									opacity: disabled ? 0.45 : 1
								}}
							>
								{renderToolIcon(item.id, active)}
								<Text
									className="text-xs font-medium"
									style={{ color: active ? colors.accentForeground : colors.foreground }}
								>
									{item.label}
								</Text>
							</Pressable>
						)
					})}
				</ScrollView>

				<View className="flex-row items-center gap-1 shrink-0">
					<Pressable
						accessibilityRole="button"
						accessibilityLabel="Zoom out"
						onPress={() => dispatchCommand('zoomOut')}
						className="h-9 w-9 rounded-xl items-center justify-center"
						style={{ backgroundColor: colors.surfaceSecondary }}
					>
						<ZoomOut size={15} color={colors.foreground} />
					</Pressable>
					<Pressable
						accessibilityRole="button"
						accessibilityLabel="Fit board"
						onPress={() => dispatchCommand('fit')}
						className="h-9 w-9 rounded-xl items-center justify-center"
						style={{ backgroundColor: colors.surfaceSecondary }}
					>
						<Maximize2 size={15} color={colors.foreground} />
					</Pressable>
					<Pressable
						accessibilityRole="button"
						accessibilityLabel="Zoom in"
						onPress={() => dispatchCommand('zoomIn')}
						className="h-9 w-9 rounded-xl items-center justify-center"
						style={{ backgroundColor: colors.surfaceSecondary }}
					>
						<ZoomIn size={15} color={colors.foreground} />
					</Pressable>
				</View>
			</View>

			{/* Style & Color Picker Sheet */}
			<ModalSheet visible={showStyleSheet} title="Board styles" onClose={() => setShowStyleSheet(false)}>
				<View className="gap-4">
					<View className="gap-2">
						<Text className="text-xs font-semibold uppercase" style={{ color: colors.muted }}>
							Sticky color
						</Text>
						<View className="flex-row flex-wrap gap-2">
							{STICKY_PALETTE_TOKENS.map((entry) => {
								const selected = stickyColor === entry.token
								return (
									<Pressable
										key={entry.token}
										accessibilityRole="button"
										accessibilityLabel={`Sticky ${entry.label}`}
										onPress={() => {
											void hapticSelection()
											setStickyColor(entry.token)
										}}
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

					<View className="gap-2">
						<Text className="text-xs font-semibold uppercase" style={{ color: colors.muted }}>
							Pen color & size
						</Text>
						<View className="flex-row flex-wrap items-center gap-2">
							{MOBILE_PEN_COLORS.map((hex) => (
								<Pressable
									key={hex}
									accessibilityRole="button"
									accessibilityLabel={`Pen color ${hex}`}
									onPress={() => {
										void hapticSelection()
										setPenColor(hex)
									}}
									className="h-9 w-9 rounded-full border-2"
									style={{
										backgroundColor: hex,
										borderColor: penColor === hex ? colors.accent : colors.border
									}}
								/>
							))}
							{[2, 4, 8].map((w) => (
								<Pill
									key={w}
									label={`${w}px`}
									active={penWidth === w}
									onPress={() => {
										void hapticSelection()
										setPenWidth(w)
									}}
								/>
							))}
						</View>
					</View>

					<View className="gap-2">
						<Text className="text-xs font-semibold uppercase" style={{ color: colors.muted }}>
							Highlighter & Reaction
						</Text>
						<View className="flex-row flex-wrap items-center gap-2">
							{MOBILE_HIGHLIGHTER_COLORS.map((hex) => (
								<Pressable
									key={hex}
									accessibilityRole="button"
									accessibilityLabel={`Highlighter ${hex}`}
									onPress={() => {
										void hapticSelection()
										setHighlighterColor(hex)
									}}
									className="h-9 w-9 rounded-full border-2"
									style={{
										backgroundColor: hex,
										borderColor: highlighterColor === hex ? colors.accent : colors.border
									}}
								/>
							))}
							{MOBILE_QUICK_REACTIONS.map((emoji) => (
								<Pill
									key={emoji}
									label={emoji}
									active={reactEmoji === emoji}
									onPress={() => {
										void hapticSelection()
										setReactEmoji(emoji)
									}}
								/>
							))}
						</View>
					</View>
				</View>
			</ModalSheet>

			<DocCommentsSheet
				visible={showComments}
				comments={comments}
				busy={busyComment}
				onAddComment={(bodyText) => void handleCommitComment(bodyText)}
				onToggleResolve={(comment) => void onToggleResolveComment(comment)}
				onClose={() => {
					setPendingPin(undefined)
					setShowComments(false)
				}}
			/>
		</View>
	)
}

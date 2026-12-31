import type { DocPageDetailDto, DocPageDto, MeetingBoardDto } from '@huriro/contracts'
import { useSyncEngine } from '@huriro/sync-client'
import { Eye, EyeOff, Pencil, Plus, RefreshCw, StickyNote, X } from 'lucide-react-native'
import { useCallback, useEffect, useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { hapticLight, hapticSuccess } from '../../lib/haptics'
import { useMobileRuntime } from '../../lib/runtime-context'
import { useHuriroColors } from '../../lib/theme'
import { ModalSheet } from '../ui'
import { MobileBoardScreen } from '../whiteboard/mobile-board-screen'

export interface MobileMeetingBoardStageProps {
	readonly meetingId: string
	readonly activePageId: string | null
	readonly startedByName: string | null
	readonly canManageSession: boolean
	readonly onBoardActivated: (board: { readonly pageId: string; readonly title: string }) => void
	readonly onHideLocal: () => void
	readonly onEndForAll: () => void
}

/**
 * Prominent full-stage collaborative whiteboard surface inside MobileCallSheet.
 * Loads linked meeting boards, lets authorized participants create or share existing
 * boards, and renders the native Skia `MobileBoardScreen` with edit vs. view-only rights.
 */
export function MobileMeetingBoardStage({
	meetingId,
	activePageId,
	startedByName,
	canManageSession,
	onBoardActivated,
	onHideLocal,
	onEndForAll
}: MobileMeetingBoardStageProps) {
	const colors = useHuriroColors()
	const engine = useSyncEngine()
	const { runtime } = useMobileRuntime()

	const [boards, setBoards] = useState<readonly MeetingBoardDto[]>([])
	const [selectedPageId, setSelectedPageId] = useState<string | null>(activePageId)
	const [detail, setDetail] = useState<DocPageDetailDto | null>(null)
	const [loading, setLoading] = useState(true)
	const [busy, setBusy] = useState(false)
	const [errorText, setErrorText] = useState<string | null>(null)
	const [pickerOpen, setPickerOpen] = useState(false)

	const refreshBoards = useCallback(async () => {
		if (!runtime || runtime.isPreview) {
			setLoading(false)
			return
		}
		setLoading(true)
		setErrorText(null)
		try {
			const rows = await runtime.api.listMeetingBoards(meetingId)
			setBoards(rows)
			setSelectedPageId((current) => {
				if (activePageId && rows.some((b) => b.pageId === activePageId)) return activePageId
				if (current && rows.some((b) => b.pageId === current)) return current
				return rows[0]?.pageId ?? null
			})
		} catch (err) {
			setErrorText(err instanceof Error ? err.message : 'Unable to load meeting whiteboards')
		} finally {
			setLoading(false)
		}
	}, [activePageId, meetingId, runtime])

	useEffect(() => {
		void refreshBoards()
	}, [refreshBoards])

	useEffect(() => {
		if (!activePageId) return
		setSelectedPageId(activePageId)
		if (!boards.some((b) => b.pageId === activePageId)) {
			void refreshBoards()
		}
	}, [activePageId, boards, refreshBoards])

	useEffect(() => {
		if (!runtime || runtime.isPreview || !selectedPageId) {
			setDetail(null)
			return
		}
		let cancelled = false
		setErrorText(null)
		void runtime.api
			.getDocById(selectedPageId)
			.then((next) => {
				if (!cancelled) setDetail(next)
			})
			.catch(() => {
				if (!cancelled) {
					setDetail(null)
					setErrorText('Unable to open this whiteboard.')
				}
			})
		return () => {
			cancelled = true
		}
	}, [runtime, selectedPageId])

	async function handleCreateBoard() {
		if (!runtime || runtime.isPreview || busy) return
		setBusy(true)
		setErrorText(null)
		try {
			const created = await runtime.api.createMeetingBoard(meetingId, {})
			setBoards((prev) => [created, ...prev.filter((b) => b.pageId !== created.pageId)])
			setSelectedPageId(created.pageId)
			onBoardActivated({ pageId: created.pageId, title: created.title })
			void hapticSuccess()
		} catch (err) {
			setErrorText(err instanceof Error ? err.message : 'Could not create whiteboard')
		} finally {
			setBusy(false)
		}
	}

	async function handleAttachExisting(page: DocPageDto) {
		if (!runtime || runtime.isPreview || busy) return
		setBusy(true)
		setErrorText(null)
		try {
			const attached = await runtime.api.attachMeetingBoard(meetingId, page.id)
			setBoards((prev) => [attached, ...prev.filter((b) => b.pageId !== attached.pageId)])
			setSelectedPageId(attached.pageId)
			setPickerOpen(false)
			onBoardActivated({ pageId: attached.pageId, title: attached.title })
			void hapticSuccess()
		} catch (err) {
			setErrorText(err instanceof Error ? err.message : 'Could not attach whiteboard')
		} finally {
			setBusy(false)
		}
	}

	const workspaceWhiteboards = engine.collections.docPages.toArray.filter(
		(page) => page.pageKind === 'whiteboard' && !page.archivedAt
	)

	return (
		<View className="flex-1" style={{ backgroundColor: colors.background }}>
			{/* Prominent whiteboard session header */}
			<View
				className="px-3 py-2 border-b flex-row items-center justify-between gap-2"
				style={{ backgroundColor: colors.surface, borderBottomColor: colors.border }}
			>
				<View className="flex-row items-center gap-1.5 flex-1">
					<StickyNote size={15} color={colors.accent} />
					<View className="flex-1">
						<Text numberOfLines={1} className="text-xs font-bold" style={{ color: colors.foreground }}>
							{detail?.page.title ?? 'Meeting whiteboard'}
						</Text>
						<Text numberOfLines={1} className="text-[10px]" style={{ color: colors.muted }}>
							{startedByName ? `${startedByName} is presenting` : 'Shared whiteboard'}
							{detail ? ` · ${detail.canWrite ? 'Can edit' : 'View only'}` : ''}
						</Text>
					</View>
				</View>

				<View className="flex-row items-center gap-1.5">
					{detail ? (
						<View
							className="flex-row items-center gap-1 rounded-full px-2 py-0.5 border"
							style={{
								backgroundColor: detail.canWrite ? `${colors.accent}18` : colors.surfaceSecondary,
								borderColor: detail.canWrite ? colors.accent : colors.border
							}}
						>
							{detail.canWrite ? (
								<Pencil size={10} color={colors.accent} />
							) : (
								<Eye size={10} color={colors.muted} />
							)}
						</View>
					) : null}

					<Pressable
						accessibilityRole="button"
						accessibilityLabel="New or switch whiteboard"
						onPress={() => {
							void hapticLight()
							setPickerOpen(true)
						}}
						className="h-7 px-2.5 rounded-full flex-row items-center gap-1 border"
						style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
					>
						<Plus size={12} color={colors.foreground} />
						<Text className="text-[11px] font-semibold" style={{ color: colors.foreground }}>
							Boards
						</Text>
					</Pressable>

					<Pressable
						accessibilityRole="button"
						accessibilityLabel="Hide whiteboard for me"
						onPress={onHideLocal}
						className="h-7 w-7 rounded-full items-center justify-center border"
						style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
					>
						<EyeOff size={13} color={colors.foreground} />
					</Pressable>

					{canManageSession ? (
						<Pressable
							accessibilityRole="button"
							accessibilityLabel="End whiteboard for all"
							onPress={onEndForAll}
							className="h-7 w-7 rounded-full items-center justify-center"
							style={{ backgroundColor: colors.danger }}
						>
							<X size={13} color={colors.dangerForeground} />
						</Pressable>
					) : null}
				</View>
			</View>

			{errorText ? (
				<View className="flex-1 items-center justify-center p-6 gap-3">
					<Text className="text-xs text-center" style={{ color: colors.danger }}>
						{errorText}
					</Text>
					<Pressable
						accessibilityRole="button"
						onPress={() => void refreshBoards()}
						className="flex-row items-center gap-1.5 rounded-full border px-4 py-2"
						style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
					>
						<RefreshCw size={13} color={colors.foreground} />
						<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
							Retry
						</Text>
					</Pressable>
				</View>
			) : loading ? (
				<View className="flex-1 items-center justify-center p-6">
					<Text className="text-xs" style={{ color: colors.muted }}>
						Opening meeting whiteboard...
					</Text>
				</View>
			) : detail ? (
				<View className="flex-1">
					<MobileBoardScreen
						page={detail.page}
						detail={detail}
						comments={detail.comments ?? []}
						onAddComment={async () => {}}
						onToggleResolveComment={async () => {}}
						onBack={onHideLocal}
					/>
				</View>
			) : (
				<View className="flex-1 items-center justify-center p-6 gap-3">
					<StickyNote size={30} color={colors.accent} />
					<Text className="text-sm font-semibold text-center" style={{ color: colors.foreground }}>
						No whiteboard attached yet
					</Text>
					<Text className="text-xs text-center max-w-xs" style={{ color: colors.muted }}>
						Start a new meeting board or share an existing workspace whiteboard so everyone can view and
						collaborate.
					</Text>
					<Pressable
						accessibilityRole="button"
						disabled={busy}
						onPress={() => void handleCreateBoard()}
						className="rounded-full px-5 py-2.5 flex-row items-center gap-1.5"
						style={{ backgroundColor: colors.accent }}
					>
						<Plus size={14} color={colors.accentForeground} />
						<Text className="text-xs font-bold" style={{ color: colors.accentForeground }}>
							New meeting board
						</Text>
					</Pressable>
				</View>
			)}

			<ModalSheet visible={pickerOpen} title="Meeting whiteboards" onClose={() => setPickerOpen(false)}>
				<View className="gap-3">
					<Pressable
						accessibilityRole="button"
						disabled={busy}
						onPress={() => {
							setPickerOpen(false)
							void handleCreateBoard()
						}}
						className="rounded-xl py-2.5 px-3 flex-row items-center justify-center gap-1.5"
						style={{ backgroundColor: colors.accent }}
					>
						<Plus size={14} color={colors.accentForeground} />
						<Text className="text-xs font-bold" style={{ color: colors.accentForeground }}>
							New meeting board
						</Text>
					</Pressable>

					{boards.length > 0 ? (
						<View className="gap-1.5">
							<Text className="text-[11px] font-semibold" style={{ color: colors.muted }}>
								Attached to this meeting
							</Text>
							<ScrollView className="max-h-36" contentContainerStyle={{ gap: 6 }}>
								{boards.map((board) => {
									const active = board.pageId === selectedPageId
									return (
										<Pressable
											key={board.pageId}
											accessibilityRole="button"
											onPress={() => {
												setSelectedPageId(board.pageId)
												onBoardActivated({ pageId: board.pageId, title: board.title })
												setPickerOpen(false)
											}}
											className="rounded-xl border px-3 py-2 flex-row items-center justify-between"
											style={{
												backgroundColor: active ? `${colors.accent}18` : colors.surfaceSecondary,
												borderColor: active ? colors.accent : colors.border
											}}
										>
											<Text
												numberOfLines={1}
												className="text-xs font-semibold flex-1"
												style={{ color: colors.foreground }}
											>
												{board.title}
											</Text>
											<Text className="text-[10px]" style={{ color: colors.muted }}>
												{board.canWrite ? 'Edit' : 'View'}
											</Text>
										</Pressable>
									)
								})}
							</ScrollView>
						</View>
					) : null}

					{workspaceWhiteboards.length > 0 ? (
						<View className="gap-1.5">
							<Text className="text-[11px] font-semibold" style={{ color: colors.muted }}>
								Share existing workspace whiteboard
							</Text>
							<ScrollView className="max-h-36" contentContainerStyle={{ gap: 6 }}>
								{workspaceWhiteboards
									.filter((candidate) => !boards.some((b) => b.pageId === candidate.id))
									.map((candidate) => (
										<Pressable
											key={candidate.id}
											accessibilityRole="button"
											disabled={busy}
											onPress={() => void handleAttachExisting(candidate)}
											className="rounded-xl border px-3 py-2 flex-row items-center justify-between"
											style={{
												backgroundColor: colors.surfaceSecondary,
												borderColor: colors.border
											}}
										>
											<Text
												numberOfLines={1}
												className="text-xs font-medium flex-1"
												style={{ color: colors.foreground }}
											>
												{candidate.title}
											</Text>
											<Text className="text-[10px] font-semibold" style={{ color: colors.accent }}>
												Share
											</Text>
										</Pressable>
									))}
							</ScrollView>
						</View>
					) : null}
				</View>
			</ModalSheet>
		</View>
	)
}

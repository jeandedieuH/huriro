import type { ChatSavedItemDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import {
	buildChatSavedItemRoute,
	formatChatChannelLabel,
	formatChatSavedStatusLabel,
	formatChatTimestamp,
	resolveChatRemindPreset
} from '@huriro/sync-client'
import { useRouter } from 'expo-router'
import { ArrowLeft, Bookmark, Check, Clock } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Container } from '../../src/components/app/container'
import {
	EmptyStateView,
	ErrorStateView,
	FlashList,
	ModalSheet,
	Pill,
	SkeletonList
} from '../../src/components/ui'
import { useMobileChatState } from '../../src/lib/chat-hooks'
import { hapticLight } from '../../src/lib/haptics'
import { useMobileRuntime } from '../../src/lib/runtime-context'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../src/lib/theme'

export default function ChatLaterScreen() {
	const router = useRouter()
	const insets = useSafeAreaInsets()
	const colors = useHuriroColors()
	const { runtime } = useMobileRuntime()
	const chatState = useMobileChatState()
	const session = runtime?.chat ?? null
	const [loading, setLoading] = useState(true)
	const [actionError, setActionError] = useState<string | null>(null)
	const [editing, setEditing] = useState<ChatSavedItemDto | null>(null)
	const [editNote, setEditNote] = useState('')
	const [editRemindAt, setEditRemindAt] = useState<string | null>(null)
	const [saving, setSaving] = useState(false)

	useEffect(() => {
		if (!session) {
			setLoading(false)
			return
		}
		let cancelled = false
		void session.loadSavedItems().finally(() => {
			if (!cancelled) setLoading(false)
		})
		return () => {
			cancelled = true
		}
	}, [session])

	const items = chatState.savedItems

	async function handleStatus(item: ChatSavedItemDto, status: 'completed' | 'archived' | 'saved') {
		void hapticLight()
		if (!session) return
		setActionError(null)
		try {
			await session.updateSavedItem(item.id, { status, version: item.version })
		} catch (err) {
			setActionError(err instanceof Error && err.message ? err.message : 'Unable to update saved item')
		}
	}

	async function handleRemove(id: string) {
		void hapticLight()
		if (!session) return
		setActionError(null)
		try {
			await session.removeSavedItem(id)
		} catch (err) {
			setActionError(err instanceof Error && err.message ? err.message : 'Unable to delete saved item')
		}
	}

	function openEdit(item: ChatSavedItemDto) {
		setEditing(item)
		setEditNote(item.note ?? '')
		setEditRemindAt(item.remindAt)
	}

	async function handleSaveEdit() {
		if (!session || !editing || saving) return
		setSaving(true)
		setActionError(null)
		try {
			await session.updateSavedItem(editing.id, {
				note: editNote.trim(),
				remindAt: editRemindAt,
				version: editing.version
			})
			setEditing(null)
		} catch (err) {
			setActionError(err instanceof Error && err.message ? err.message : 'Unable to save reminder')
		} finally {
			setSaving(false)
		}
	}

	function jumpToItem(item: ChatSavedItemDto) {
		if (!item.channelId) return
		const channel = chatState.channels.find((c) => c.id === item.channelId)
		const name = channel ? formatChatChannelLabel(channel, session?.currentUserIdValue ?? '') : 'channel'
		const route = buildChatSavedItemRoute(item, name)
		if (route) router.push(route as never)
	}

	return (
		<Container
			scroll={false}
			padding="none"
			edges={['bottom']}
			header={
				<View
					className="flex-row items-center gap-3 px-4 pb-2.5 border-b"
					style={{
						paddingTop: Math.max(insets.top, 10) + 4,
						backgroundColor: colors.surface,
						borderBottomColor: colors.border
					}}
				>
					<Pressable
						accessibilityRole="button"
						accessibilityLabel="Back"
						hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
						onPress={() => router.back()}
						className="h-10 w-10 rounded-full items-center justify-center"
						style={{ backgroundColor: colors.surfaceSecondary }}
					>
						<ArrowLeft size={17} color={colors.foreground} />
					</Pressable>
					<Text className="text-base font-bold" style={{ color: colors.foreground }}>
						{t('chat.saved.filter')}
					</Text>
				</View>
			}
		>
			{actionError ? (
				<View className="px-4 pt-3">
					<ErrorStateView title="Action failed" message={actionError} />
				</View>
			) : null}
			{loading && items.length === 0 ? (
				<SkeletonList rows={4} />
			) : (
				<FlashList
					data={items}
					keyExtractor={(item) => item.id}
					contentContainerStyle={{ padding: 16 }}
					renderItem={({ item }) => {
						const statusLabel = formatChatSavedStatusLabel(item.status)
						return (
							<View
								className="mb-2.5 rounded-2xl p-4 gap-2 border"
								style={{
									backgroundColor: colors.surface,
									borderWidth: StyleSheet.hairlineWidth,
									borderColor: colors.border,
									opacity: item.status === 'archived' ? 0.7 : 1
								}}
							>
								<View className="flex-row items-start justify-between gap-3">
									<View className="flex-1 gap-1">
										<Text className="text-sm font-medium" style={{ color: colors.foreground }}>
											{item.messageText ?? item.customText ?? item.note ?? 'Saved item'}
										</Text>
										{item.note && item.note !== (item.messageText ?? item.customText) ? (
											<Text className="text-xs" style={{ color: colors.muted }}>
												Note: {item.note}
											</Text>
										) : null}
										<View className="flex-row items-center gap-2 flex-wrap">
											<Text className="text-[10px] font-semibold uppercase" style={{ color: colors.accent }}>
												{statusLabel}
											</Text>
											{item.remindAt ? (
												<View className="flex-row items-center gap-1">
													<Clock size={11} color={colors.warning} />
													<Text
														className="text-xs font-mono"
														style={[TABULAR_NUMS_STYLE, { color: colors.warning }]}
													>
														Remind {formatChatTimestamp(item.remindAt)}
													</Text>
												</View>
											) : null}
										</View>
									</View>

									{item.status !== 'completed' ? (
										<Pressable
											accessibilityRole="button"
											accessibilityLabel="Complete saved item"
											hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
											onPress={() => void handleStatus(item, 'completed')}
											className="h-10 px-3 rounded-xl flex-row items-center gap-1"
											style={{ backgroundColor: `${colors.accent}18` }}
										>
											<Check size={14} color={colors.accent} />
											<Text className="text-xs font-semibold" style={{ color: colors.accent }}>
												Done
											</Text>
										</Pressable>
									) : null}
								</View>

								<View className="flex-row items-center gap-2 flex-wrap">
									{item.channelId && item.messageId ? (
										<Pressable
											accessibilityRole="button"
											onPress={() => jumpToItem(item)}
											className="rounded-xl px-3 py-2 min-h-10 justify-center border"
											style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
										>
											<Text className="text-[11px] font-semibold" style={{ color: colors.foreground }}>
												Jump to message
											</Text>
										</Pressable>
									) : null}
									<Pressable
										accessibilityRole="button"
										onPress={() => openEdit(item)}
										className="rounded-xl px-3 py-2 min-h-10 justify-center border"
										style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
									>
										<Text className="text-[11px] font-semibold" style={{ color: colors.foreground }}>
											{`Note${item.remindAt ? ' & reminder' : ''}`}
										</Text>
									</Pressable>
									{item.status !== 'archived' ? (
										<Pressable
											accessibilityRole="button"
											onPress={() => void handleStatus(item, 'archived')}
											className="rounded-xl px-3 py-2 min-h-10 justify-center border"
											style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
										>
											<Text className="text-[11px] font-semibold" style={{ color: colors.foreground }}>
												Archive
											</Text>
										</Pressable>
									) : null}
									<Pressable
										accessibilityRole="button"
										onPress={() => void handleRemove(item.id)}
										className="rounded-xl px-3 py-2 min-h-10 justify-center border"
										style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
									>
										<Text className="text-[11px] font-semibold" style={{ color: colors.danger }}>
											Delete
										</Text>
									</Pressable>
								</View>
							</View>
						)
					}}
					ListEmptyComponent={
						<EmptyStateView
							icon={<Bookmark size={22} color={colors.muted} />}
							title={t('chat.saved.filter')}
							description={t('chat.saved.empty')}
						/>
					}
				/>
			)}

			<ModalSheet
				visible={editing !== null}
				title="Note & reminder"
				subtitle={editing?.messageText?.slice(0, 60) ?? undefined}
				onClose={() => setEditing(null)}
			>
				<View className="gap-3">
					<TextInput
						value={editNote}
						onChangeText={setEditNote}
						multiline
						placeholder="Add a note…"
						placeholderTextColor={colors.inkTertiary}
						className="text-sm px-3.5 py-3 rounded-2xl border min-h-[80px]"
						style={{
							color: colors.foreground,
							backgroundColor: colors.surfaceSecondary,
							borderColor: colors.border,
							textAlignVertical: 'top'
						}}
					/>
					<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
						Remind me
					</Text>
					<View className="flex-row flex-wrap gap-2">
						<Pill
							label="In 1 hour"
							active={false}
							onPress={() => setEditRemindAt(resolveChatRemindPreset('1h'))}
						/>
						<Pill
							label="Tomorrow 9:00"
							active={false}
							onPress={() => setEditRemindAt(resolveChatRemindPreset('tomorrow'))}
						/>
						<Pill label="Clear" active={editRemindAt === null} onPress={() => setEditRemindAt(null)} />
					</View>
					{editRemindAt ? (
						<Text className="text-xs font-mono" style={{ color: colors.warning }}>
							{formatChatTimestamp(editRemindAt)}
						</Text>
					) : null}
					<Pressable
						accessibilityRole="button"
						disabled={saving}
						onPress={() => void handleSaveEdit()}
						className="h-11 rounded-2xl items-center justify-center"
						style={{ backgroundColor: colors.accent }}
					>
						<Text className="text-sm font-semibold" style={{ color: colors.accentForeground }}>
							{saving ? 'Saving…' : 'Save'}
						</Text>
					</Pressable>
				</View>
			</ModalSheet>
		</Container>
	)
}

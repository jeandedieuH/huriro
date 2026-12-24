import { useRouter } from 'expo-router'
import { ArrowLeft, Users } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Container } from '../../src/components/app/container'
import { EmptyStateView, ErrorStateView, FlashList, Pill, SkeletonList } from '../../src/components/ui'
import { pickAndUploadAttachment } from '../../src/lib/attachments'
import { useMobileChatState } from '../../src/lib/chat-hooks'
import { hapticLight, hapticSuccess } from '../../src/lib/haptics'
import { useMobileRuntime } from '../../src/lib/runtime-context'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../src/lib/theme'

export default function ChatGroupsScreen() {
	const router = useRouter()
	const insets = useSafeAreaInsets()
	const colors = useHuriroColors()
	const { runtime } = useMobileRuntime()
	const chatState = useMobileChatState()
	const session = runtime?.chat ?? null
	const [tab, setTab] = useState<'groups' | 'emojis'>('groups')
	const [handle, setHandle] = useState('')
	const [name, setName] = useState('')
	const [description, setDescription] = useState('')
	const [creating, setCreating] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const [emojiShortcode, setEmojiShortcode] = useState('')
	const [emojiFile, setEmojiFile] = useState<{ fileId: string; filename: string } | null>(null)
	const [emojiBusy, setEmojiBusy] = useState(false)

	useEffect(() => {
		if (!session) return
		const state = session.getState()
		if (!state.metadataLoaded) void session.loadChatV2Metadata()
	}, [session])

	const loading = !chatState.metadataLoaded && chatState.userGroups.length === 0

	async function handleCreateGroup() {
		if (!session || creating) return
		const cleanHandle = handle.trim().toLowerCase()
		if (!/^[a-z0-9][a-z0-9_-]{1,63}$/.test(cleanHandle)) {
			setError('Handle must be lowercase letters, numbers, - or _ (2+ characters)')
			return
		}
		if (!name.trim()) {
			setError('Group name is required')
			return
		}
		setCreating(true)
		setError(null)
		try {
			await session.createUserGroup({
				handle: cleanHandle,
				name: name.trim(),
				...(description.trim() ? { description: description.trim() } : {})
			})
			setHandle('')
			setName('')
			setDescription('')
			void hapticSuccess()
		} catch (err) {
			setError(err instanceof Error && err.message ? err.message : 'Unable to create group')
		} finally {
			setCreating(false)
		}
	}

	async function handleDeleteEmoji(id: string) {
		if (!session) return
		void hapticLight()
		setError(null)
		try {
			await session.deleteWorkspaceEmoji(id)
		} catch (err) {
			setError(err instanceof Error && err.message ? err.message : 'Unable to delete emoji')
		}
	}

	async function handlePickEmojiFile() {
		if (!runtime) return
		if (runtime.isPreview) {
			setError('Emoji uploads require a live workspace')
			return
		}
		setError(null)
		try {
			const picked = await pickAndUploadAttachment(runtime.api)
			if (picked) setEmojiFile(picked)
		} catch (err) {
			setError(err instanceof Error && err.message ? err.message : 'Unable to upload emoji image')
		}
	}

	async function handleCreateEmoji() {
		if (!session || !emojiFile || emojiBusy) return
		const shortcode = emojiShortcode.trim().toLowerCase()
		if (!/^[a-z0-9][a-z0-9_+-]{0,63}$/.test(shortcode)) {
			setError('Shortcode must be lowercase letters, numbers, _ + or -')
			return
		}
		setEmojiBusy(true)
		setError(null)
		try {
			await session.createWorkspaceEmoji({ shortcode, fileId: emojiFile.fileId })
			setEmojiShortcode('')
			setEmojiFile(null)
			void hapticSuccess()
		} catch (err) {
			setError(err instanceof Error && err.message ? err.message : 'Unable to create emoji')
		} finally {
			setEmojiBusy(false)
		}
	}

	return (
		<Container
			scroll={false}
			padding="none"
			edges={['bottom']}
			header={
				<View
					className="px-4 pb-2.5 gap-2.5 border-b"
					style={{
						paddingTop: Math.max(insets.top, 10) + 4,
						backgroundColor: colors.surface,
						borderBottomColor: colors.border
					}}
				>
					<View className="flex-row items-center gap-3">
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
							Groups & Emoji
						</Text>
					</View>
					<View className="flex-row gap-2">
						<Pill
							label={`User groups (${chatState.userGroups.length})`}
							tabularNums
							active={tab === 'groups'}
							onPress={() => setTab('groups')}
						/>
						<Pill
							label={`Emoji (${chatState.workspaceEmojis.length})`}
							tabularNums
							active={tab === 'emojis'}
							onPress={() => setTab('emojis')}
						/>
					</View>
				</View>
			}
		>
			{error ? (
				<View className="px-4 pt-3">
					<ErrorStateView title="Action failed" message={error} />
				</View>
			) : null}
			{loading ? (
				<SkeletonList rows={4} />
			) : tab === 'groups' ? (
				<FlashList
					data={chatState.userGroups}
					keyExtractor={(item) => item.id}
					contentContainerStyle={{ padding: 16 }}
					ListHeaderComponent={
						<View
							className="mb-3 rounded-2xl p-4 gap-2.5 border"
							style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
						>
							<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
								Create group
							</Text>
							<TextInput
								value={name}
								onChangeText={setName}
								placeholder="Group name"
								placeholderTextColor={colors.inkTertiary}
								className="text-sm px-3.5 py-3 rounded-2xl border"
								style={{
									color: colors.foreground,
									backgroundColor: colors.surface,
									borderColor: colors.border
								}}
							/>
							<TextInput
								value={handle}
								onChangeText={setHandle}
								placeholder="handle"
								placeholderTextColor={colors.inkTertiary}
								autoCapitalize="none"
								className="text-sm px-3.5 py-3 rounded-2xl border"
								style={{
									color: colors.foreground,
									backgroundColor: colors.surface,
									borderColor: colors.border
								}}
							/>
							<TextInput
								value={description}
								onChangeText={setDescription}
								placeholder="Description (optional)"
								placeholderTextColor={colors.inkTertiary}
								className="text-sm px-3.5 py-3 rounded-2xl border"
								style={{
									color: colors.foreground,
									backgroundColor: colors.surface,
									borderColor: colors.border
								}}
							/>
							<Pressable
								accessibilityRole="button"
								disabled={creating || !handle.trim() || !name.trim()}
								onPress={() => void handleCreateGroup()}
								className="h-11 rounded-2xl items-center justify-center"
								style={{
									backgroundColor: handle.trim() && name.trim() ? colors.accent : colors.border
								}}
							>
								<Text className="text-sm font-semibold" style={{ color: colors.accentForeground }}>
									{creating ? 'Creating…' : 'Create group'}
								</Text>
							</Pressable>
						</View>
					}
					renderItem={({ item }) => (
						<View
							className="mb-2.5 rounded-2xl p-4 gap-1 border"
							style={{
								backgroundColor: colors.surface,
								borderWidth: StyleSheet.hairlineWidth,
								borderColor: colors.border
							}}
						>
							<View className="flex-row items-center justify-between gap-2">
								<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
									{item.name}
								</Text>
								<Text className="text-xs font-mono" style={[TABULAR_NUMS_STYLE, { color: colors.accent }]}>
									@{item.handle}
								</Text>
							</View>
							{item.description ? (
								<Text className="text-xs" style={{ color: colors.muted }}>
									{item.description}
								</Text>
							) : null}
							<Text className="text-[11px]" style={{ color: colors.muted }}>
								{item.memberIds.length} {item.memberIds.length === 1 ? 'member' : 'members'}
							</Text>
						</View>
					)}
					ListEmptyComponent={
						<EmptyStateView
							icon={<Users size={22} color={colors.muted} />}
							title="No user groups yet"
							description="Create a group to mention several teammates at once with @handle."
						/>
					}
				/>
			) : (
				<FlashList
					data={chatState.workspaceEmojis}
					keyExtractor={(item) => item.id}
					contentContainerStyle={{ padding: 16 }}
					ListHeaderComponent={
						<View
							className="mb-3 rounded-2xl p-4 gap-2.5 border"
							style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
						>
							<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
								Upload custom emoji
							</Text>
							<TextInput
								value={emojiShortcode}
								onChangeText={setEmojiShortcode}
								placeholder="shortcode (e.g. shipit)"
								placeholderTextColor={colors.inkTertiary}
								autoCapitalize="none"
								className="text-sm px-3.5 py-3 rounded-2xl border"
								style={{
									color: colors.foreground,
									backgroundColor: colors.surface,
									borderColor: colors.border
								}}
							/>
							<View className="flex-row gap-2">
								<Pressable
									accessibilityRole="button"
									onPress={() => void handlePickEmojiFile()}
									className="flex-1 h-11 rounded-2xl items-center justify-center border"
									style={{ backgroundColor: colors.surface, borderColor: colors.border }}
								>
									<Text
										numberOfLines={1}
										className="text-xs font-semibold px-2"
										style={{ color: colors.foreground }}
									>
										{emojiFile ? emojiFile.filename : 'Choose image…'}
									</Text>
								</Pressable>
								<Pressable
									accessibilityRole="button"
									disabled={!emojiFile || !emojiShortcode.trim() || emojiBusy}
									onPress={() => void handleCreateEmoji()}
									className="h-11 px-4 rounded-2xl items-center justify-center"
									style={{
										backgroundColor: emojiFile && emojiShortcode.trim() ? colors.accent : colors.border
									}}
								>
									<Text className="text-xs font-semibold" style={{ color: colors.accentForeground }}>
										{emojiBusy ? 'Uploading…' : 'Add emoji'}
									</Text>
								</Pressable>
							</View>
						</View>
					}
					renderItem={({ item }) => (
						<View
							className="mb-2.5 rounded-2xl px-4 py-3 flex-row items-center justify-between gap-3 border"
							style={{
								backgroundColor: colors.surface,
								borderWidth: StyleSheet.hairlineWidth,
								borderColor: colors.border
							}}
						>
							<View className="flex-row items-center gap-3 flex-1">
								{runtime ? (
									<Image
										source={runtime.api.resolveFileSource(
											`/api/v1/files/${encodeURIComponent(item.fileId)}/download`
										)}
										style={{ width: 28, height: 28 }}
										resizeMode="contain"
									/>
								) : null}
								<View className="flex-1">
									<Text className="text-sm font-mono" style={{ color: colors.foreground }}>
										:{item.shortcode}:
									</Text>
									<Text className="text-[11px]" style={{ color: colors.muted }}>
										{item.filename ?? item.fileId.slice(0, 8)}
									</Text>
								</View>
							</View>
							<Pressable
								accessibilityRole="button"
								onPress={() => void handleDeleteEmoji(item.id)}
								className="rounded-xl px-3 py-2 min-h-10 justify-center border"
								style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
							>
								<Text className="text-[11px] font-semibold" style={{ color: colors.danger }}>
									Delete
								</Text>
							</Pressable>
						</View>
					)}
					ListEmptyComponent={
						<EmptyStateView
							icon={<Users size={22} color={colors.muted} />}
							title="No custom emojis"
							description="Workspace emojis uploaded from the web app appear here."
						/>
					}
				/>
			)}
		</Container>
	)
}

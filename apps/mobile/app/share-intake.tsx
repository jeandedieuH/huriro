import type { ChatChannelDto } from '@huriro/contracts'
import {
	buildShareDestinationDraft,
	normalizeSharedPayload,
	type ShareTargetKind,
	useCollectionItems,
	useSyncEngine
} from '@huriro/sync-client'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { CheckSquare, FileText, Link2, MessageSquare, Share2, X } from 'lucide-react-native'
import { useEffect, useMemo, useState } from 'react'
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Container } from '../src/components/app/container'
import { Pill } from '../src/components/ui'
import { hapticSelection, hapticSuccess } from '../src/lib/haptics'
import { useMobileRuntime } from '../src/lib/runtime-context'
import { useHuriroColors } from '../src/lib/theme'

/**
 * OS Share Sheet Extension intake route (`huriro://share`, §6.5 Phase 3):
 * accepts URLs, text snippets, or file metadata shared from other apps and
 * saves them offline-capable as a New Issue, Doc Clip, or Chat Message.
 */
export default function ShareIntakeScreen() {
	const router = useRouter()
	const insets = useSafeAreaInsets()
	const colors = useHuriroColors()
	const engine = useSyncEngine()
	const { runtime } = useMobileRuntime()
	const params = useLocalSearchParams<{
		title?: string
		text?: string
		url?: string
		fileName?: string
		mimeType?: string
	}>()

	const normalized = useMemo(
		() =>
			normalizeSharedPayload({
				title: params.title,
				text: params.text ?? 'Shared snippet from mobile OS Share Sheet',
				url: params.url,
				fileName: params.fileName,
				mimeType: params.mimeType
			}),
		[params.fileName, params.mimeType, params.text, params.title, params.url]
	)

	const projects = useCollectionItems(engine.collections.projects)
	const [channels, setChannels] = useState<ChatChannelDto[]>([])
	const [target, setTarget] = useState<ShareTargetKind>(normalized.suggestedTarget)
	const [title, setTitle] = useState(normalized.title)
	const [body, setBody] = useState(normalized.markdownBody)
	const [selectedProjectId, setSelectedProjectId] = useState(() => projects[0]?.id ?? '')
	const [selectedChannelId, setSelectedChannelId] = useState('0190a0b1-0000-7000-8000-000000000501')
	const [saving, setSaving] = useState(false)
	const [statusMsg, setStatusMsg] = useState<string | null>(null)

	useEffect(() => {
		if (!selectedProjectId && projects[0]?.id) {
			setSelectedProjectId(projects[0].id)
		}
	}, [projects, selectedProjectId])

	useEffect(() => {
		if (!runtime || runtime.isPreview) return
		void runtime.api
			.listChannels()
			.then((list) => {
				setChannels(list)
				if (list[0]?.id) setSelectedChannelId(list[0].id)
			})
			.catch(() => {})
	}, [runtime])

	async function handleSave() {
		if (saving) return
		setSaving(true)
		setStatusMsg(null)
		try {
			const draft = buildShareDestinationDraft(normalized, target, { title, body })
			if (draft.kind === 'issue') {
				const projectId = selectedProjectId || projects[0]?.id
				if (!projectId) {
					setStatusMsg('No project available to create an issue.')
					return
				}
				const created = await engine.createIssue({
					projectId,
					title: draft.title,
					descriptionText: draft.descriptionText,
					priority: 2
				})
				void hapticSuccess()
				router.replace(`/task/${created.id}` as never)
				return
			}

			if (draft.kind === 'doc') {
				await engine.createDocPage({
					title: draft.title,
					slug: draft.slug,
					markdown: draft.markdown
				})
				void hapticSuccess()
				router.replace(`/doc/${draft.slug}` as never)
				return
			}

			if (runtime && !runtime.isPreview && selectedChannelId) {
				await runtime.api.sendMessage(selectedChannelId, {
					body: draft.bodyText,
					bodyText: draft.bodyText
				})
			}
			void hapticSuccess()
			router.replace(`/chat/${selectedChannelId}` as never)
		} finally {
			setSaving(false)
		}
	}

	const targets: Array<{
		readonly key: ShareTargetKind
		readonly label: string
		readonly icon: React.ReactNode
	}> = [
		{
			key: 'issue',
			label: 'New Issue',
			icon: <CheckSquare size={14} color={target === 'issue' ? colors.accentForeground : colors.foreground} />
		},
		{
			key: 'doc',
			label: 'Doc Clip',
			icon: <FileText size={14} color={target === 'doc' ? colors.accentForeground : colors.foreground} />
		},
		{
			key: 'chat',
			label: 'Chat Message',
			icon: (
				<MessageSquare size={14} color={target === 'chat' ? colors.accentForeground : colors.foreground} />
			)
		}
	]

	return (
		<Container
			padding="md"
			gap={16}
			header={
				<View
					className="flex-row items-center justify-between px-4 pb-3 border-b"
					style={{
						paddingTop: Math.max(insets.top, 12) + 4,
						backgroundColor: colors.surface,
						borderBottomColor: colors.border
					}}
				>
					<View className="flex-row items-center gap-2">
						<Share2 size={17} color={colors.accent} />
						<Text className="text-base font-bold" style={{ color: colors.foreground }}>
							Share to Huriro
						</Text>
					</View>
					<Pressable
						accessibilityRole="button"
						accessibilityLabel="Close share intake"
						hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
						onPress={() => router.back()}
						className="h-10 w-10 rounded-full items-center justify-center"
						style={{ backgroundColor: colors.surfaceSecondary }}
					>
						<X size={17} color={colors.foreground} />
					</Pressable>
				</View>
			}
		>
			{/* Destination Pills */}
			<View className="gap-2">
				<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
					Save destination
				</Text>
				<View className="flex-row flex-wrap gap-2">
					{targets.map((item) => (
						<Pill
							key={item.key}
							label={item.label}
							icon={item.icon}
							active={target === item.key}
							onPress={() => {
								void hapticSelection()
								setTarget(item.key)
							}}
						/>
					))}
				</View>
			</View>

			{normalized.url ? (
				<View
					className="flex-row items-center gap-2 rounded-2xl px-3.5 py-2.5 border"
					style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
				>
					<Link2 size={14} color={colors.accent} />
					<Text numberOfLines={1} className="text-xs flex-1 font-mono" style={{ color: colors.muted }}>
						{normalized.url}
					</Text>
				</View>
			) : null}

			{target !== 'chat' ? (
				<View className="gap-1.5">
					<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
						Title
					</Text>
					<TextInput
						value={title}
						onChangeText={setTitle}
						placeholder="Item title…"
						placeholderTextColor={colors.inkTertiary}
						className="text-sm px-3.5 py-3 rounded-2xl border"
						style={{
							color: colors.foreground,
							backgroundColor: colors.surface,
							borderColor: colors.border
						}}
					/>
				</View>
			) : null}

			<View className="gap-1.5">
				<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
					{target === 'chat' ? 'Message' : 'Notes & Context'}
				</Text>
				<TextInput
					value={body}
					onChangeText={setBody}
					multiline
					numberOfLines={5}
					placeholder="Shared content…"
					placeholderTextColor={colors.inkTertiary}
					className="text-sm px-3.5 py-3 rounded-2xl border min-h-28"
					style={{
						color: colors.foreground,
						backgroundColor: colors.surface,
						borderColor: colors.border,
						textAlignVertical: 'top'
					}}
				/>
			</View>

			{target === 'issue' && projects.length > 0 ? (
				<View className="gap-2">
					<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
						Project
					</Text>
					<View className="flex-row flex-wrap gap-2">
						{projects.map((p) => (
							<Pill
								key={p.id}
								label={`${p.key} · ${p.name}`}
								active={selectedProjectId === p.id}
								onPress={() => setSelectedProjectId(p.id)}
							/>
						))}
					</View>
				</View>
			) : null}

			{target === 'chat' ? (
				<View className="gap-2">
					<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
						Channel
					</Text>
					<View className="flex-row flex-wrap gap-2">
						{(channels.length > 0
							? channels.slice(0, 6)
							: [{ id: '0190a0b1-0000-7000-8000-000000000501', name: 'general' }]
						).map((ch) => (
							<Pill
								key={ch.id}
								label={`#${ch.name ?? 'general'}`}
								active={selectedChannelId === ch.id}
								onPress={() => setSelectedChannelId(ch.id)}
							/>
						))}
					</View>
				</View>
			) : null}

			{statusMsg ? (
				<Text className="text-xs font-medium" style={{ color: colors.danger }}>
					{statusMsg}
				</Text>
			) : null}

			<Pressable
				accessibilityRole="button"
				accessibilityLabel="Save shared item"
				disabled={saving}
				onPress={() => void handleSave()}
				className="h-12 rounded-2xl items-center justify-center"
				style={{
					backgroundColor: colors.accent,
					borderWidth: StyleSheet.hairlineWidth,
					borderColor: colors.border
				}}
			>
				<Text className="text-sm font-semibold" style={{ color: colors.accentForeground }}>
					{saving
						? 'Saving…'
						: target === 'issue'
							? 'Create Issue'
							: target === 'doc'
								? 'Save Doc Clip'
								: 'Post to Channel'}
				</Text>
			</Pressable>
		</Container>
	)
}

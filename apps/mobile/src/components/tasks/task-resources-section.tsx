import type { TaskAttachmentDto, TaskDto, TaskLinkDto, TaskPageSummaryDto } from '@huriro/contracts'
import { useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import * as Linking from 'expo-linking'
import { useRouter } from 'expo-router'
import { FileText, Link2, Paperclip, Plus, Trash2 } from 'lucide-react-native'
import { useCallback, useEffect, useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { hapticSelection, hapticSuccess } from '../../lib/haptics'
import { useMobileRuntime } from '../../lib/runtime-context'
import { useHuriroColors } from '../../lib/theme'
import { useMobileUiStore } from '../../stores/mobile-ui-store'
import { ModalSheet, Pill } from '../ui'

export function TaskResourcesSection({ task }: { readonly task: TaskDto }) {
	const router = useRouter()
	const engine = useSyncEngine()
	const { runtime } = useMobileRuntime()
	const colors = useHuriroColors()
	const session = useMobileUiStore((s) => s.session)
	const docPages = useCollectionItems(engine.collections.docPages)

	const [links, setLinks] = useState<TaskLinkDto[]>([])
	const [pages, setPages] = useState<TaskPageSummaryDto[]>([])
	const [attachments, setAttachments] = useState<TaskAttachmentDto[]>([])
	const [addingLink, setAddingLink] = useState(false)
	const [linkUrl, setLinkUrl] = useState('')
	const [linkTitle, setLinkTitle] = useState('')
	const [docPickerOpen, setDocPickerOpen] = useState(false)
	const [error, setError] = useState<string | null>(null)

	const loadResources = useCallback(async () => {
		if (!runtime || runtime.isPreview) return
		try {
			const [l, p, a] = await Promise.all([
				runtime.api.listTaskLinks(task.id).catch(() => []),
				runtime.api.listTaskPages(task.id).catch(() => []),
				runtime.api.listTaskAttachments(task.id).catch(() => [])
			])
			setLinks(l)
			setPages(p)
			setAttachments(a)
		} catch {
			// Keep section usable even if a sub-resource fails.
		}
	}, [runtime, task.id])

	useEffect(() => {
		void loadResources()
	}, [loadResources])

	async function handleAddLink() {
		const url = linkUrl.trim()
		if (!url || !runtime || runtime.isPreview) return
		setError(null)
		try {
			const created = await runtime.api.createTaskLink(task.id, {
				url,
				...(linkTitle.trim() ? { title: linkTitle.trim() } : {})
			})
			setLinks((prev) => [...prev, created])
			setLinkUrl('')
			setLinkTitle('')
			setAddingLink(false)
			void hapticSuccess()
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Unable to add link.')
		}
	}

	async function handleDeleteLink(linkId: string) {
		if (!runtime || runtime.isPreview) return
		try {
			await runtime.api.deleteTaskLink(task.id, linkId)
			setLinks((prev) => prev.filter((l) => l.id !== linkId))
			void hapticSelection()
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Unable to remove link.')
		}
	}

	async function handleLinkPage(pageId: string) {
		if (!runtime || runtime.isPreview) return
		try {
			const summary = await runtime.api.linkTaskPage(task.id, pageId)
			setPages((prev) => [...prev, summary])
			setDocPickerOpen(false)
			void hapticSuccess()
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Unable to link doc.')
		}
	}

	async function handleUnlinkPage(pageId: string) {
		if (!runtime || runtime.isPreview) return
		try {
			await runtime.api.unlinkTaskPage(task.id, pageId)
			setPages((prev) => prev.filter((p) => p.pageId !== pageId))
			void hapticSelection()
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Unable to unlink doc.')
		}
	}

	const webBaseUrl = (session?.serverUrl ?? 'https://app.huriro.xyz').replace(/\/$/, '')
	const linkedPageIds = new Set(pages.map((p) => p.pageId))
	const availableDocs = docPages.filter((d) => d.archivedAt === null && !linkedPageIds.has(d.id))

	if (!runtime || runtime.isPreview) {
		return null
	}

	return (
		<View className="px-4 gap-2.5">
			<View className="flex-row items-center justify-between">
				<Text className="text-xs font-bold uppercase tracking-wider" style={{ color: colors.muted }}>
					Links, Docs & Files
				</Text>
				<View className="flex-row gap-1.5">
					<Pill
						label="Link"
						icon={<Link2 size={10} color={colors.muted} />}
						onPress={() => setAddingLink((v) => !v)}
					/>
					<Pill
						label="Doc"
						icon={<Plus size={10} color={colors.muted} />}
						onPress={() => setDocPickerOpen(true)}
					/>
				</View>
			</View>

			{error ? (
				<Text className="text-xs" style={{ color: colors.danger }}>
					{error}
				</Text>
			) : null}

			{addingLink ? (
				<View
					className="rounded-2xl p-3 gap-2 border"
					style={{ backgroundColor: colors.surface, borderColor: colors.accent }}
				>
					<TextInput
						value={linkUrl}
						onChangeText={setLinkUrl}
						autoCapitalize="none"
						keyboardType="url"
						placeholder="https://..."
						placeholderTextColor={colors.inkTertiary}
						className="text-xs px-3 py-2 rounded-xl border"
						style={{
							color: colors.foreground,
							backgroundColor: colors.surfaceSecondary,
							borderColor: colors.border
						}}
					/>
					<TextInput
						value={linkTitle}
						onChangeText={setLinkTitle}
						placeholder="Title (optional)"
						placeholderTextColor={colors.inkTertiary}
						className="text-xs px-3 py-2 rounded-xl border"
						style={{
							color: colors.foreground,
							backgroundColor: colors.surfaceSecondary,
							borderColor: colors.border
						}}
					/>
					<Pressable
						accessibilityRole="button"
						disabled={!linkUrl.trim()}
						onPress={() => void handleAddLink()}
						className="rounded-xl py-2.5 items-center"
						style={{ backgroundColor: linkUrl.trim() ? colors.accent : colors.border }}
					>
						<Text className="text-xs font-semibold" style={{ color: colors.accentForeground }}>
							Save link
						</Text>
					</Pressable>
				</View>
			) : null}

			{links.map((link) => (
				<View
					key={link.id}
					className="flex-row items-center gap-2 rounded-xl px-3 py-2.5 border"
					style={{ backgroundColor: colors.surface, borderColor: colors.border }}
				>
					<Pressable
						accessibilityRole="link"
						onPress={() => void Linking.openURL(link.url)}
						className="flex-row items-center gap-2 flex-1"
					>
						<Link2 size={13} color={colors.accent} />
						<Text
							numberOfLines={1}
							className="text-xs font-medium flex-1"
							style={{ color: colors.foreground }}
						>
							{link.title || link.url}
						</Text>
					</Pressable>
					<Pressable accessibilityRole="button" onPress={() => void handleDeleteLink(link.id)}>
						<Trash2 size={12} color={colors.muted} />
					</Pressable>
				</View>
			))}

			{pages.map((page) => (
				<View
					key={page.pageId}
					className="flex-row items-center gap-2 rounded-xl px-3 py-2.5 border"
					style={{ backgroundColor: colors.surface, borderColor: colors.border }}
				>
					<Pressable
						accessibilityRole="button"
						onPress={() => router.push(`/doc/${page.slug}` as never)}
						className="flex-row items-center gap-2 flex-1"
					>
						<FileText size={13} color={colors.accent} />
						<Text
							numberOfLines={1}
							className="text-xs font-medium flex-1"
							style={{ color: colors.foreground }}
						>
							{page.title}
						</Text>
					</Pressable>
					<Pressable accessibilityRole="button" onPress={() => void handleUnlinkPage(page.pageId)}>
						<Trash2 size={12} color={colors.muted} />
					</Pressable>
				</View>
			))}

			{attachments.map((att) => (
				<Pressable
					key={att.id}
					accessibilityRole="link"
					onPress={() => void Linking.openURL(`${webBaseUrl}/api/v1/files/${att.fileId}/download`)}
					className="flex-row items-center gap-2 rounded-xl px-3 py-2.5 border"
					style={{ backgroundColor: colors.surface, borderColor: colors.border }}
				>
					<Paperclip size={13} color={colors.muted} />
					<Text numberOfLines={1} className="text-xs font-medium flex-1" style={{ color: colors.foreground }}>
						{att.file.filename}
					</Text>
				</Pressable>
			))}

			<ModalSheet visible={docPickerOpen} title="Link Document" onClose={() => setDocPickerOpen(false)}>
				<View className="gap-2">
					{availableDocs.length === 0 ? (
						<Text className="text-xs py-4 text-center" style={{ color: colors.muted }}>
							No unlinked documents available.
						</Text>
					) : (
						availableDocs.slice(0, 15).map((doc) => (
							<Pressable
								key={doc.id}
								accessibilityRole="button"
								onPress={() => void handleLinkPage(doc.id)}
								className="flex-row items-center gap-2 rounded-xl px-3.5 py-3 border min-h-11"
								style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
							>
								<Text className="text-sm">{doc.icon ?? '📄'}</Text>
								<Text
									numberOfLines={1}
									className="text-xs font-semibold flex-1"
									style={{ color: colors.foreground }}
								>
									{doc.title}
								</Text>
							</Pressable>
						))
					)}
				</View>
			</ModalSheet>
		</View>
	)
}

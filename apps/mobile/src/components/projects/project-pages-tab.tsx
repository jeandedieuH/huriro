import type { DocPageDto, ProjectDto, ProjectPageSummaryDto } from '@huriro/contracts'
import { useSyncEngine } from '@huriro/sync-client'
import { useRouter } from 'expo-router'
import { FileText, Link2, Pin, Plus, Unlink } from 'lucide-react-native'
import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { hapticSelection, hapticSuccess } from '../../lib/haptics'
import { useMobileRuntime } from '../../lib/runtime-context'
import { useHuriroColors } from '../../lib/theme'
import { ModalSheet, Pill } from '../ui'

interface ProjectPagesTabProps {
	readonly project: ProjectDto
	readonly pages: readonly ProjectPageSummaryDto[]
	readonly allDocs: readonly DocPageDto[]
	readonly onChanged: () => void
}

export function ProjectPagesTab({ project, pages, allDocs, onChanged }: ProjectPagesTabProps) {
	const router = useRouter()
	const engine = useSyncEngine()
	const { runtime } = useMobileRuntime()
	const colors = useHuriroColors()

	const [linkSheetOpen, setLinkSheetOpen] = useState(false)
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string | null>(null)

	const linkedIds = new Set(pages.map((p) => p.pageId))
	const candidateDocs = allDocs.filter((d) => d.archivedAt === null && !linkedIds.has(d.id))

	async function handleLinkDoc(pageId: string) {
		if (!runtime || runtime.isPreview || busy) {
			setError('Linking pages requires a live workspace connection.')
			return
		}
		setBusy(true)
		setError(null)
		try {
			await runtime.api.linkProjectPage(project.id, pageId)
			onChanged()
			setLinkSheetOpen(false)
			void hapticSuccess()
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Unable to link page.')
		} finally {
			setBusy(false)
		}
	}

	async function handleCreateBrief() {
		if (busy) return
		setBusy(true)
		setError(null)
		try {
			const slug = `${project.key.toLowerCase()}-brief-${Date.now()}`
			const created = await engine.createDocPage({
				title: `${project.name} Brief`,
				slug
			})
			if (runtime && !runtime.isPreview) {
				await runtime.api.linkProjectPage(project.id, created.id, true).catch(() => {})
				onChanged()
			}
			void hapticSuccess()
			router.push(`/doc/${slug}` as never)
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Unable to create brief.')
		} finally {
			setBusy(false)
		}
	}

	async function handleUnlink(pageId: string) {
		if (!runtime || runtime.isPreview || busy) return
		setBusy(true)
		setError(null)
		try {
			await runtime.api.unlinkProjectPage(project.id, pageId)
			onChanged()
			void hapticSelection()
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Unable to unlink page.')
		} finally {
			setBusy(false)
		}
	}

	return (
		<View className="gap-3.5 pb-10">
			<View className="flex-row items-center justify-end gap-2">
				<Pill
					label="Link doc"
					icon={<Link2 size={12} color={colors.foreground} />}
					onPress={() => {
						setError(null)
						setLinkSheetOpen(true)
					}}
				/>
				<Pill
					label="New brief"
					tone="primary"
					icon={<Plus size={12} color={colors.accent} />}
					onPress={() => void handleCreateBrief()}
				/>
			</View>

			{error ? (
				<Text className="text-xs px-1" style={{ color: colors.danger }}>
					{error}
				</Text>
			) : null}

			{pages.length === 0 ? (
				<Text className="text-xs text-center py-8" style={{ color: colors.muted }}>
					No linked documents yet. Create a brief or link an existing doc.
				</Text>
			) : (
				pages.map((page) => (
					<View
						key={page.pageId}
						className="flex-row items-center gap-2 rounded-2xl px-3.5 py-3 border"
						style={{ backgroundColor: colors.surface, borderColor: colors.border }}
					>
						<Pressable
							accessibilityRole="button"
							onPress={() => router.push(`/doc/${page.slug}` as never)}
							className="flex-row items-center gap-2.5 flex-1"
						>
							{page.icon ? (
								<Text className="text-base">{page.icon}</Text>
							) : (
								<FileText size={16} color={colors.muted} />
							)}
							<View className="flex-1">
								<Text numberOfLines={1} className="text-sm font-medium" style={{ color: colors.foreground }}>
									{page.title}
								</Text>
								<Text numberOfLines={1} className="text-[11px] font-mono" style={{ color: colors.muted }}>
									/{page.slug}
								</Text>
							</View>
							{page.pinned ? <Pin size={13} color={colors.accent} /> : null}
						</Pressable>
						{runtime && !runtime.isPreview ? (
							<Pressable
								accessibilityRole="button"
								accessibilityLabel={`Unlink ${page.title}`}
								hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
								onPress={() => void handleUnlink(page.pageId)}
								className="h-8 w-8 rounded-full items-center justify-center"
								style={{ backgroundColor: colors.surfaceSecondary }}
							>
								<Unlink size={13} color={colors.muted} />
							</Pressable>
						) : null}
					</View>
				))
			)}

			<ModalSheet visible={linkSheetOpen} title="Link Existing Doc" onClose={() => setLinkSheetOpen(false)}>
				<View className="gap-2">
					{candidateDocs.length === 0 ? (
						<Text className="text-xs py-4 text-center" style={{ color: colors.muted }}>
							No unlinked documents available in the replica.
						</Text>
					) : (
						candidateDocs.slice(0, 20).map((doc) => (
							<Pressable
								key={doc.id}
								accessibilityRole="button"
								onPress={() => void handleLinkDoc(doc.id)}
								className="flex-row items-center gap-2.5 rounded-2xl px-4 py-3 border min-h-12"
								style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
							>
								<Text className="text-base">{doc.icon ?? '📄'}</Text>
								<Text
									numberOfLines={1}
									className="text-sm font-medium flex-1"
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

import type { ChatChannelCanvasResponse } from '@huriro/contracts'
import { useRouter } from 'expo-router'
import { ArrowUpRight, FileText, Plus } from 'lucide-react-native'
import { useCallback, useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { hapticSelection, hapticSuccess } from '../../lib/haptics'
import { useMobileRuntime } from '../../lib/runtime-context'
import { useHuriroColors } from '../../lib/theme'
import { EmptyStateView, ModalSheet } from '../ui'

interface ChannelCanvasSheetProps {
	readonly visible: boolean
	readonly channelId: string
	readonly channelName: string
	readonly onClose: () => void
}

/**
 * Displays the channel's collaborative Canvas or lets members create one in 1 tap,
 * with a direct handoff into the reader-first Doc editor (§5.3, Phase 3).
 */
export function ChannelCanvasSheet({ visible, channelId, channelName, onClose }: ChannelCanvasSheetProps) {
	const router = useRouter()
	const colors = useHuriroColors()
	const { runtime } = useMobileRuntime()
	const [loading, setLoading] = useState(false)
	const [creating, setCreating] = useState(false)
	const [canvasData, setCanvasData] = useState<ChatChannelCanvasResponse | null>(null)
	const [errorText, setErrorText] = useState<string | null>(null)

	const loadCanvas = useCallback(async () => {
		if (!runtime || !channelId) return
		if (runtime.isPreview) {
			setCanvasData({
				exists: true,
				canCreate: true,
				canvas: {
					pageId: '0190a0b1-0000-7000-8000-000000000301',
					slug: 'engineering-handbook',
					title: `#${channelName} Canvas`
				},
				detail: null
			})
			return
		}
		setLoading(true)
		setErrorText(null)
		try {
			const res = await runtime.api.getChannelCanvas(channelId)
			setCanvasData(res)
		} catch (err) {
			setErrorText(err instanceof Error ? err.message : 'Unable to load channel canvas')
		} finally {
			setLoading(false)
		}
	}, [channelId, channelName, runtime])

	useEffect(() => {
		if (visible) {
			void loadCanvas()
		}
	}, [loadCanvas, visible])

	async function handleCreateCanvas() {
		if (!runtime || creating) return
		setCreating(true)
		setErrorText(null)
		try {
			const created = await runtime.api.ensureChannelCanvas(channelId, {
				title: `#${channelName} Canvas`
			})
			void hapticSuccess()
			onClose()
			router.push(
				`/doc/${encodeURIComponent(created.slug)}?fromChannel=${encodeURIComponent(channelId)}` as never
			)
		} catch (err) {
			setErrorText(err instanceof Error ? err.message : 'Unable to create channel canvas')
		} finally {
			setCreating(false)
		}
	}

	const canvas = canvasData?.canvas ?? null
	const markdownPreview = canvasData?.detail?.plainText ?? ''

	return (
		<ModalSheet
			visible={visible}
			title={`#${channelName} Canvas`}
			subtitle="Shared channel knowledge & pins"
			onClose={onClose}
		>
			<View className="gap-3">
				{errorText ? (
					<View
						className="rounded-2xl p-3.5 border"
						style={{ backgroundColor: `${colors.danger}12`, borderColor: `${colors.danger}35` }}
					>
						<Text className="text-xs font-medium" style={{ color: colors.danger }}>
							{errorText}
						</Text>
					</View>
				) : null}

				{loading ? (
					<View
						className="rounded-2xl p-4 gap-2"
						style={{
							backgroundColor: colors.surfaceSecondary,
							borderWidth: StyleSheet.hairlineWidth,
							borderColor: colors.border
						}}
					>
						<Text className="text-xs" style={{ color: colors.muted }}>
							Loading channel canvas…
						</Text>
					</View>
				) : canvas ? (
					<View className="gap-3">
						<View
							className="rounded-2xl p-4 gap-2"
							style={{
								backgroundColor: colors.surfaceSecondary,
								borderWidth: StyleSheet.hairlineWidth,
								borderColor: colors.border
							}}
						>
							<View className="flex-row items-center gap-2">
								<FileText size={16} color={colors.accent} />
								<Text className="text-sm font-semibold flex-1" style={{ color: colors.foreground }}>
									{canvas.title}
								</Text>
							</View>
							<Text className="text-xs leading-5" style={{ color: colors.muted }} numberOfLines={6}>
								{markdownPreview.trim() ||
									'Collaborative TipTap/Yjs channel canvas. Open in the reader-first editor to view or collaborate.'}
							</Text>
						</View>

						<Pressable
							accessibilityRole="button"
							accessibilityLabel="Open Canvas"
							onPress={() => {
								void hapticSelection()
								onClose()
								router.push(
									`/doc/${encodeURIComponent(canvas.slug)}?fromChannel=${encodeURIComponent(channelId)}` as never
								)
							}}
							className="h-12 rounded-2xl flex-row items-center justify-center gap-2"
							style={{ backgroundColor: colors.accent }}
						>
							<Text className="text-sm font-semibold" style={{ color: colors.accentForeground }}>
								Open Canvas
							</Text>
							<ArrowUpRight size={16} color={colors.accentForeground} />
						</Pressable>
					</View>
				) : (
					<View className="gap-3">
						<EmptyStateView
							icon={<FileText size={22} color={colors.muted} />}
							title="No channel canvas yet"
							description="Create a shared canvas for links, runbooks, and meeting notes pinned to this channel."
						/>
						{canvasData?.canCreate !== false ? (
							<Pressable
								accessibilityRole="button"
								accessibilityLabel="Create Channel Canvas"
								disabled={creating}
								onPress={() => void handleCreateCanvas()}
								className="h-12 rounded-2xl flex-row items-center justify-center gap-2"
								style={{ backgroundColor: colors.accent }}
							>
								<Plus size={16} color={colors.accentForeground} />
								<Text className="text-sm font-semibold" style={{ color: colors.accentForeground }}>
									{creating ? 'Creating…' : 'Create Channel Canvas'}
								</Text>
							</Pressable>
						) : null}
					</View>
				)}
			</View>
		</ModalSheet>
	)
}

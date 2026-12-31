import type { ChatAttachmentDto, MeetingChatMessageDto } from '@huriro/contracts'
import { formatByteSize } from '@huriro/sync-client'
import { Download, FileIcon, Link2, Paperclip, Send, X } from 'lucide-react-native'
import { type ComponentRef, useRef, useState } from 'react'
import { Linking, Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { hapticLight, hapticSuccess } from '../../lib/haptics'
import { useHuriroColors } from '../../lib/theme'
import { ModalSheet } from '../ui'

interface StagedMobileAttachment {
	readonly fileId: string
	readonly filename: string
}

export interface MobileMeetingChatSheetProps {
	readonly visible: boolean
	readonly messages: readonly MeetingChatMessageDto[]
	readonly isLinkedToConversation: boolean
	readonly serverUrl: string
	readonly onClose: () => void
	readonly onSendChat: (bodyText: string, attachmentFileIds?: readonly string[]) => Promise<void>
	readonly onPickAttachment?: (() => Promise<StagedMobileAttachment | null>) | undefined
}

function formatMessageTime(iso: string): string {
	const parsed = Date.parse(iso)
	if (!Number.isFinite(parsed)) return ''
	return new Date(parsed).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

function resolveAttachmentUrl(serverUrl: string, downloadUrl: string): string {
	if (/^https?:\/\//i.test(downloadUrl)) return downloadUrl
	return `${serverUrl.replace(/\/$/, '')}${downloadUrl.startsWith('/') ? '' : '/'}${downloadUrl}`
}

/** In-meeting chat sheet with file attachments, download opening, and linked-thread badge. */
export function MobileMeetingChatSheet({
	visible,
	messages,
	isLinkedToConversation,
	serverUrl,
	onClose,
	onSendChat,
	onPickAttachment
}: MobileMeetingChatSheetProps) {
	const colors = useHuriroColors()
	const [draft, setDraft] = useState('')
	const [staged, setStaged] = useState<StagedMobileAttachment[]>([])
	const [uploading, setUploading] = useState(false)
	const [sending, setSending] = useState(false)
	const [errorText, setErrorText] = useState<string | null>(null)
	const scrollRef = useRef<ComponentRef<typeof ScrollView> | null>(null)

	async function handleAttach() {
		if (!onPickAttachment || uploading || staged.length >= 10) return
		setUploading(true)
		setErrorText(null)
		try {
			const uploaded = await onPickAttachment()
			if (uploaded) {
				setStaged((prev) => [...prev, uploaded])
				void hapticLight()
			}
		} catch (err) {
			setErrorText(err instanceof Error ? err.message : 'Attachment upload failed')
		} finally {
			setUploading(false)
		}
	}

	async function handleSend() {
		const trimmed = draft.trim()
		const fileIds = staged.map((item) => item.fileId)
		if ((trimmed.length === 0 && fileIds.length === 0) || sending || uploading) return
		setSending(true)
		setErrorText(null)
		try {
			await onSendChat(trimmed, fileIds.length > 0 ? fileIds : undefined)
			setDraft('')
			setStaged([])
			void hapticSuccess()
		} catch (err) {
			setErrorText(err instanceof Error ? err.message : 'Could not send message')
		} finally {
			setSending(false)
		}
	}

	function openAttachment(att: ChatAttachmentDto) {
		const url = resolveAttachmentUrl(serverUrl, att.downloadUrl)
		void Linking.openURL(url).catch(() => {})
	}

	const canSend = (draft.trim().length > 0 || staged.length > 0) && !sending && !uploading

	return (
		<ModalSheet visible={visible} title="In-meeting chat" onClose={onClose}>
			<View className="gap-3">
				{isLinkedToConversation ? (
					<View
						className="flex-row items-center gap-1.5 self-start rounded-full border px-2.5 py-1"
						style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
					>
						<Link2 size={12} color={colors.accent} />
						<Text className="text-[11px] font-medium" style={{ color: colors.foreground }}>
							Synced to linked channel/thread
						</Text>
					</View>
				) : null}

				<ScrollView
					ref={scrollRef}
					onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: false })}
					className="max-h-72"
					contentContainerStyle={{ gap: 8, paddingBottom: 4 }}
				>
					{messages.length === 0 ? (
						<Text className="text-xs text-center py-6" style={{ color: colors.muted }}>
							{isLinkedToConversation
								? 'Messages and attachments are also posted to the linked conversation.'
								: 'Messages stay scoped to this meeting.'}
						</Text>
					) : (
						messages.map((msg) => (
							<View
								key={msg.id}
								className="rounded-xl border px-3 py-2 gap-1"
								style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
							>
								<View className="flex-row items-center justify-between gap-2">
									<Text
										numberOfLines={1}
										className="text-xs font-bold flex-1"
										style={{ color: colors.foreground }}
									>
										{msg.senderName}
									</Text>
									<Text className="text-[10px]" style={{ color: colors.muted }}>
										{formatMessageTime(msg.createdAt)}
									</Text>
								</View>
								{msg.bodyText ? (
									<Text className="text-xs leading-4" style={{ color: colors.foreground }}>
										{msg.bodyText}
									</Text>
								) : null}
								{msg.attachments && msg.attachments.length > 0 ? (
									<View className="gap-1.5 pt-1">
										{msg.attachments.map((att) => (
											<Pressable
												key={att.fileId}
												accessibilityRole="button"
												accessibilityLabel={`Open attachment ${att.filename}`}
												onPress={() => openAttachment(att)}
												className="flex-row items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5"
												style={{ backgroundColor: colors.surface, borderColor: colors.border }}
											>
												<View className="flex-row items-center gap-1.5 flex-1">
													<FileIcon size={13} color={colors.accent} />
													<Text
														numberOfLines={1}
														className="text-xs font-medium flex-1"
														style={{ color: colors.foreground }}
													>
														{att.filename}
													</Text>
												</View>
												<View className="flex-row items-center gap-1">
													<Text className="text-[10px]" style={{ color: colors.muted }}>
														{formatByteSize(att.byteSize)}
													</Text>
													<Download size={12} color={colors.accent} />
												</View>
											</Pressable>
										))}
									</View>
								) : null}
							</View>
						))
					)}
				</ScrollView>

				{errorText ? (
					<Text className="text-xs" style={{ color: colors.danger }}>
						{errorText}
					</Text>
				) : null}

				{uploading || staged.length > 0 ? (
					<View className="flex-row flex-wrap gap-1.5">
						{uploading ? (
							<Text className="text-[11px]" style={{ color: colors.muted }}>
								Uploading attachment...
							</Text>
						) : null}
						{staged.map((item) => (
							<View
								key={item.fileId}
								className="flex-row items-center gap-1.5 rounded-full border px-2.5 py-1"
								style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
							>
								<FileIcon size={11} color={colors.muted} />
								<Text numberOfLines={1} className="text-[11px] max-w-36" style={{ color: colors.foreground }}>
									{item.filename}
								</Text>
								<Pressable
									accessibilityRole="button"
									accessibilityLabel={`Remove ${item.filename}`}
									onPress={() => setStaged((prev) => prev.filter((a) => a.fileId !== item.fileId))}
								>
									<X size={12} color={colors.muted} />
								</Pressable>
							</View>
						))}
					</View>
				) : null}

				<View className="flex-row items-center gap-2">
					{onPickAttachment ? (
						<Pressable
							accessibilityRole="button"
							accessibilityLabel="Attach file"
							disabled={uploading || staged.length >= 10}
							onPress={() => void handleAttach()}
							className="h-10 w-10 rounded-full items-center justify-center border"
							style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
						>
							<Paperclip size={16} color={colors.foreground} />
						</Pressable>
					) : null}

					<TextInput
						value={draft}
						onChangeText={setDraft}
						placeholder="Send a message..."
						placeholderTextColor={colors.muted}
						onSubmitEditing={() => void handleSend()}
						returnKeyType="send"
						className="flex-1 rounded-full border px-3.5 py-2 text-xs"
						style={{
							backgroundColor: colors.surfaceSecondary,
							borderColor: colors.border,
							color: colors.foreground
						}}
					/>

					<Pressable
						accessibilityRole="button"
						accessibilityLabel="Send message"
						disabled={!canSend}
						onPress={() => void handleSend()}
						className="h-10 w-10 rounded-full items-center justify-center"
						style={{
							backgroundColor: canSend ? colors.accent : colors.surfaceSecondary
						}}
					>
						<Send size={15} color={canSend ? colors.accentForeground : colors.muted} />
					</Pressable>
				</View>
			</View>
		</ModalSheet>
	)
}

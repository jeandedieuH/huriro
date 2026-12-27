import type { MailIdentityDto, MailInboxDto, MailTemplateDto } from '@huriro/contracts'
import { parseEmailAddressInput } from '@huriro/domain'
import { useRouter } from 'expo-router'
import { ArrowLeft, Mail, Send } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { KeyboardAvoidingView } from 'react-native-keyboard-controller'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { SnippetPickerSheet } from '../../src/components/inbox/mail-pickers'
import { Pill } from '../../src/components/ui'
import { hapticSelection, hapticSuccess } from '../../src/lib/haptics'
import { useMobileRuntime } from '../../src/lib/runtime-context'
import { useHuriroColors } from '../../src/lib/theme'

export default function MailComposeScreen() {
	const router = useRouter()
	const insets = useSafeAreaInsets()
	const colors = useHuriroColors()
	const { runtime } = useMobileRuntime()

	const [inboxes, setInboxes] = useState<MailInboxDto[]>([])
	const [identities, setIdentities] = useState<MailIdentityDto[]>([])
	const [templates, setTemplates] = useState<MailTemplateDto[]>([])
	const [selectedInboxId, setSelectedInboxId] = useState('')
	const [selectedIdentityId, setSelectedIdentityId] = useState('')
	const [toEmail, setToEmail] = useState('')
	const [subject, setSubject] = useState('')
	const [bodyText, setBodyText] = useState('')
	const [showSnippets, setShowSnippets] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const [sending, setSending] = useState(false)

	useEffect(() => {
		if (!runtime || runtime.isPreview) return
		let cancelled = false
		void Promise.all([
			runtime.api.listMailInboxes().catch(() => []),
			runtime.api.listMailIdentities().catch(() => []),
			runtime.api.listMailTemplates().catch(() => [])
		]).then(([ibs, ids, tpls]) => {
			if (cancelled) return
			setInboxes(ibs)
			setIdentities(ids)
			setTemplates(tpls)
			if (ibs[0]) setSelectedInboxId(ibs[0].id)
			const defId = ids.find((i) => i.isDefault) ?? ids[0]
			if (defId) setSelectedIdentityId(defId.id)
		})
		return () => {
			cancelled = true
		}
	}, [runtime])

	const parsedTo = parseEmailAddressInput(toEmail)
	const emailValid = parsedTo !== null
	const canSend = emailValid && subject.trim().length > 0 && bodyText.trim().length > 0 && !sending

	async function handleSend() {
		if (!parsedTo) {
			setError('Enter a valid recipient email address.')
			return
		}
		if (!subject.trim() || !bodyText.trim()) {
			setError('Subject and message body are required.')
			return
		}
		setError(null)
		setSending(true)
		try {
			if (runtime && !runtime.isPreview && selectedInboxId && selectedIdentityId) {
				const created = await runtime.api.createOutboundMail({
					inboxId: selectedInboxId,
					identityId: selectedIdentityId,
					subject: subject.trim(),
					recipients: { to: [parsedTo] },
					bodyText: bodyText.trim()
				})
				await runtime.api.sendMailDraft(created.draft.id, { undoSeconds: 5 })
				void hapticSuccess()
				router.replace(`/mail/${created.conversationId}` as never)
				return
			}
			void hapticSuccess()
			router.back()
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Could not send email')
		} finally {
			setSending(false)
		}
	}

	return (
		<KeyboardAvoidingView
			behavior="padding"
			className="flex-1"
			style={{ backgroundColor: colors.background }}
		>
			<View
				className="flex-row items-center justify-between px-3 pb-3 border-b"
				style={{
					paddingTop: Math.max(insets.top, 10) + 4,
					backgroundColor: colors.surface,
					borderBottomColor: colors.border
				}}
			>
				<View className="flex-row items-center gap-2">
					<Pressable
						accessibilityRole="button"
						accessibilityLabel="Back"
						hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
						onPress={() => router.back()}
						className="h-10 w-10 rounded-full items-center justify-center"
						style={{ backgroundColor: colors.surfaceSecondary }}
					>
						<ArrowLeft size={18} color={colors.foreground} />
					</Pressable>
					<Text className="text-base font-semibold" style={{ color: colors.foreground }}>
						New Email
					</Text>
				</View>

				<View className="flex-row items-center gap-2">
					<Pill label=";Snippets" onPress={() => setShowSnippets(true)} />
					<Pressable
						accessibilityRole="button"
						disabled={!canSend}
						onPress={() => void handleSend()}
						className="h-10 px-4 rounded-full flex-row items-center gap-1.5"
						style={{ backgroundColor: canSend ? colors.accent : colors.border }}
					>
						<Send size={14} color={colors.accentForeground} />
						<Text className="text-xs font-semibold" style={{ color: colors.accentForeground }}>
							{sending ? 'Sending…' : 'Send'}
						</Text>
					</Pressable>
				</View>
			</View>

			<ScrollView className="flex-1" contentContainerClassName="p-4 gap-3.5">
				{identities.length > 0 ? (
					<View className="gap-1.5">
						<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
							From
						</Text>
						<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
							{identities.map((id) => (
								<Pill
									key={id.id}
									label={id.displayName ? `${id.displayName} <${id.address}>` : id.address}
									active={selectedIdentityId === id.id}
									icon={
										<Mail
											size={12}
											color={selectedIdentityId === id.id ? colors.accentForeground : colors.muted}
										/>
									}
									onPress={() => {
										void hapticSelection()
										setSelectedIdentityId(id.id)
									}}
								/>
							))}
						</ScrollView>
					</View>
				) : null}

				{inboxes.length > 1 ? (
					<View className="gap-1.5">
						<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
							Inbox
						</Text>
						<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
							{inboxes.map((inbox) => (
								<Pill
									key={inbox.id}
									label={inbox.name}
									active={selectedInboxId === inbox.id}
									onPress={() => setSelectedInboxId(inbox.id)}
								/>
							))}
						</ScrollView>
					</View>
				) : null}

				<View className="gap-1.5">
					<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
						To
					</Text>
					<TextInput
						value={toEmail}
						onChangeText={setToEmail}
						keyboardType="email-address"
						autoCapitalize="none"
						placeholder="recipient@company.com"
						placeholderTextColor={colors.inkTertiary}
						className="rounded-2xl px-3.5 py-3 text-sm border"
						style={{
							color: colors.foreground,
							backgroundColor: colors.surface,
							borderColor: toEmail && !emailValid ? colors.danger : colors.border
						}}
					/>
				</View>

				<View className="gap-1.5">
					<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
						Subject
					</Text>
					<TextInput
						value={subject}
						onChangeText={setSubject}
						placeholder="Subject..."
						placeholderTextColor={colors.inkTertiary}
						className="rounded-2xl px-3.5 py-3 text-sm border"
						style={{
							color: colors.foreground,
							backgroundColor: colors.surface,
							borderColor: colors.border
						}}
					/>
				</View>

				<View className="gap-1.5">
					<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
						Message
					</Text>
					<TextInput
						multiline
						value={bodyText}
						onChangeText={setBodyText}
						placeholder="Write your email..."
						placeholderTextColor={colors.inkTertiary}
						textAlignVertical="top"
						className="rounded-2xl px-3.5 py-3 text-sm min-h-48 border"
						style={{
							color: colors.foreground,
							backgroundColor: colors.surface,
							borderColor: colors.border
						}}
					/>
				</View>

				{error ? (
					<Text className="text-xs font-medium" style={{ color: colors.danger }}>
						{error}
					</Text>
				) : null}
			</ScrollView>

			<SnippetPickerSheet
				visible={showSnippets}
				templates={templates}
				contactEmail={toEmail || null}
				onSelect={(text) => setBodyText((prev) => (prev ? `${prev}\n${text}` : text))}
				onClose={() => setShowSnippets(false)}
			/>
		</KeyboardAvoidingView>
	)
}

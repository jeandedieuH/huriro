import type {
	DocCommentDto,
	DocPublicShareDto,
	DocSuggestionDto,
	DocVerificationStatus,
	DocVersionDto
} from '@huriro/contracts'
import {
	Bold,
	Check,
	FileDown,
	GitCommit,
	Globe,
	Heading1,
	Heading2,
	Heading3,
	Italic,
	List,
	ListOrdered,
	Lock,
	MessageSquare,
	Share2,
	ShieldCheck,
	Sparkles,
	Unlock,
	X
} from 'lucide-react-native'
import { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import type { StyleState } from 'react-native-enriched-markdown'
import { KeyboardStickyView } from 'react-native-keyboard-controller'
import { hapticLight, hapticSelection, hapticSuccess } from '../../lib/haptics'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../lib/theme'
import { ModalSheet, Pill, StatusBadge } from '../ui'
import type { MarkdownTocHeading } from './doc-helpers'

/**
 * Keyboard-docked native formatting & `/` block toolbar for mobile Docs editing.
 */
export function NativeEditorToolbar({
	styleState,
	onCommand,
	onDone
}: {
	readonly styleState: StyleState | null
	readonly onCommand: (command: string) => void
	readonly onDone: () => void
}) {
	const colors = useHuriroColors()
	const buttons: ReadonlyArray<{
		readonly cmd: string
		readonly label: string
		readonly active: boolean
		readonly icon: (color: string) => React.ReactNode
	}> = [
		{
			cmd: 'h1',
			label: 'Heading 1',
			active: Boolean(styleState?.heading.isActive && styleState.heading.level === 1),
			icon: (color) => <Heading1 size={15} color={color} />
		},
		{
			cmd: 'h2',
			label: 'Heading 2',
			active: Boolean(styleState?.heading.isActive && styleState.heading.level === 2),
			icon: (color) => <Heading2 size={15} color={color} />
		},
		{
			cmd: 'h3',
			label: 'Heading 3',
			active: Boolean(styleState?.heading.isActive && styleState.heading.level === 3),
			icon: (color) => <Heading3 size={15} color={color} />
		},
		{
			cmd: 'bold',
			label: 'Bold',
			active: Boolean(styleState?.bold.isActive),
			icon: (color) => <Bold size={15} color={color} />
		},
		{
			cmd: 'italic',
			label: 'Italic',
			active: Boolean(styleState?.italic.isActive),
			icon: (color) => <Italic size={15} color={color} />
		},
		{
			cmd: 'bulletList',
			label: 'Bullet list',
			active: Boolean(styleState?.unorderedList.isActive),
			icon: (color) => <List size={15} color={color} />
		},
		{
			cmd: 'orderedList',
			label: 'Numbered list',
			active: Boolean(styleState?.orderedList.isActive),
			icon: (color) => <ListOrdered size={15} color={color} />
		}
	]

	return (
		<KeyboardStickyView offset={{ closed: 0, opened: 0 }}>
			<View
				className="flex-row items-center gap-2 px-3 py-2 border-t"
				style={{
					backgroundColor: colors.surface,
					borderTopColor: colors.border
				}}
			>
				<ScrollView
					horizontal
					showsHorizontalScrollIndicator={false}
					contentContainerClassName="gap-1.5 items-center"
				>
					{buttons.map((btn) => (
						<Pressable
							key={btn.cmd}
							accessibilityRole="button"
							accessibilityLabel={btn.label}
							accessibilityState={{ selected: btn.active }}
							onPress={() => {
								void hapticSelection()
								onCommand(btn.cmd)
							}}
							className="h-9 min-w-9 px-2.5 rounded-xl items-center justify-center border"
							style={{
								backgroundColor: btn.active ? colors.accent : colors.surfaceSecondary,
								borderColor: btn.active ? colors.accent : colors.border
							}}
						>
							{btn.icon(btn.active ? colors.accentForeground : colors.foreground)}
						</Pressable>
					))}
				</ScrollView>

				<Pressable
					accessibilityRole="button"
					accessibilityLabel="Done editing"
					onPress={() => {
						void hapticSuccess()
						onDone()
					}}
					className="h-9 px-3.5 rounded-xl items-center justify-center"
					style={{ backgroundColor: colors.accent }}
				>
					<Text className="text-xs font-semibold" style={{ color: colors.accentForeground }}>
						Done
					</Text>
				</Pressable>
			</View>
		</KeyboardStickyView>
	)
}

export function DocCommentsSheet({
	visible,
	comments,
	busy,
	onAddComment,
	onToggleResolve,
	onClose
}: {
	readonly visible: boolean
	readonly comments: readonly DocCommentDto[]
	readonly busy: boolean
	readonly onAddComment: (bodyText: string) => void
	readonly onToggleResolve: (comment: DocCommentDto) => void
	readonly onClose: () => void
}) {
	const colors = useHuriroColors()
	const [draft, setDraft] = useState('')
	const activeComments = comments.filter((c) => c.deletedAt === null)

	return (
		<ModalSheet
			visible={visible}
			title={`Comments (${activeComments.length})`}
			subtitle="Anchored page discussions"
			onClose={onClose}
		>
			<View className="gap-3">
				<View className="flex-row items-center gap-2">
					<TextInput
						value={draft}
						onChangeText={setDraft}
						placeholder="Add a comment on this page..."
						placeholderTextColor={colors.inkTertiary}
						className="flex-1 rounded-2xl px-3.5 py-2.5 text-sm border"
						style={{
							color: colors.foreground,
							backgroundColor: colors.surfaceSecondary,
							borderColor: colors.border
						}}
					/>
					<Pressable
						accessibilityRole="button"
						disabled={!draft.trim() || busy}
						onPress={() => {
							const text = draft.trim()
							if (!text) return
							onAddComment(text)
							setDraft('')
						}}
						className="h-11 px-4 rounded-2xl items-center justify-center"
						style={{ backgroundColor: draft.trim() && !busy ? colors.accent : colors.border }}
					>
						<Text className="text-xs font-semibold" style={{ color: colors.accentForeground }}>
							Post
						</Text>
					</Pressable>
				</View>

				{activeComments.length === 0 ? (
					<Text className="text-xs text-center py-4" style={{ color: colors.muted }}>
						No comments yet.
					</Text>
				) : (
					activeComments.map((c) => (
						<View
							key={c.id}
							className="rounded-2xl p-3.5 gap-2 border"
							style={{ backgroundColor: colors.surface, borderColor: colors.border }}
						>
							{c.anchorQuote ? (
								<Text
									className="text-xs italic ps-2.5 border-s"
									style={{ color: colors.muted, borderStartColor: colors.accent }}
									numberOfLines={2}
								>
									"{c.anchorQuote}"
								</Text>
							) : null}
							<Text className="text-sm leading-5" style={{ color: colors.foreground }}>
								{c.bodyText}
							</Text>
							<View className="flex-row items-center justify-between pt-1">
								<Text className="text-[11px]" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
									{c.createdAt.slice(0, 10)}
								</Text>
								<Pill
									label={c.resolvedAt ? 'Resolved · Reopen' : 'Resolve'}
									tone={c.resolvedAt ? 'success' : 'default'}
									icon={<MessageSquare size={11} color={c.resolvedAt ? colors.success : colors.muted} />}
									onPress={() => onToggleResolve(c)}
								/>
							</View>
						</View>
					))
				)}
			</View>
		</ModalSheet>
	)
}

export function DocSuggestionsSheet({
	visible,
	suggestions,
	busy,
	onDecide,
	onDecideAll,
	onClose
}: {
	readonly visible: boolean
	readonly suggestions: readonly DocSuggestionDto[]
	readonly busy: boolean
	readonly onDecide: (groupId: string, decision: 'accept' | 'reject') => void
	readonly onDecideAll: (decision: 'accept' | 'reject') => void
	readonly onClose: () => void
}) {
	const colors = useHuriroColors()
	const openSuggestions = suggestions.filter((s) => s.status === 'open')

	return (
		<ModalSheet
			visible={visible}
			title={`Suggestions (${openSuggestions.length})`}
			subtitle="Review proposed inline edits"
			onClose={onClose}
		>
			<View className="gap-3">
				{openSuggestions.length > 1 ? (
					<View className="flex-row items-center gap-2">
						<Pill
							label="Accept All"
							tone="success"
							icon={<Check size={12} color={colors.success} />}
							onPress={() => onDecideAll('accept')}
						/>
						<Pill
							label="Reject All"
							tone="danger"
							icon={<X size={12} color={colors.danger} />}
							onPress={() => onDecideAll('reject')}
						/>
					</View>
				) : null}

				{openSuggestions.length === 0 ? (
					<Text className="text-xs text-center py-4" style={{ color: colors.muted }}>
						No open suggestions on this page.
					</Text>
				) : (
					openSuggestions.map((s) => (
						<View
							key={s.id}
							className="rounded-2xl p-3.5 gap-2 border"
							style={{ backgroundColor: colors.surface, borderColor: colors.border }}
						>
							<StatusBadge
								label={s.kind.toUpperCase()}
								tone="ai"
								icon={<Sparkles size={10} color={colors.ai} />}
							/>
							{s.beforeText ? (
								<Text
									className="text-xs line-through rounded-lg px-2 py-1"
									style={{ color: colors.danger, backgroundColor: `${colors.danger}14` }}
								>
									- {s.beforeText}
								</Text>
							) : null}
							{s.afterText ? (
								<Text
									className="text-xs rounded-lg px-2 py-1"
									style={{ color: colors.success, backgroundColor: `${colors.success}14` }}
								>
									+ {s.afterText}
								</Text>
							) : null}
							<View className="flex-row items-center gap-2 pt-1">
								<Pressable
									accessibilityRole="button"
									disabled={busy}
									onPress={() => {
										void hapticSuccess()
										onDecide(s.groupId, 'accept')
									}}
									className="flex-1 rounded-xl py-2.5 items-center justify-center flex-row gap-1"
									style={{ backgroundColor: `${colors.success}20` }}
								>
									<Check size={14} color={colors.success} />
									<Text className="text-xs font-semibold" style={{ color: colors.success }}>
										Accept
									</Text>
								</Pressable>
								<Pressable
									accessibilityRole="button"
									disabled={busy}
									onPress={() => {
										void hapticLight()
										onDecide(s.groupId, 'reject')
									}}
									className="flex-1 rounded-xl py-2.5 items-center justify-center flex-row gap-1"
									style={{ backgroundColor: `${colors.danger}18` }}
								>
									<X size={14} color={colors.danger} />
									<Text className="text-xs font-semibold" style={{ color: colors.danger }}>
										Reject
									</Text>
								</Pressable>
							</View>
						</View>
					))
				)}
			</View>
		</ModalSheet>
	)
}

export function DocOverflowSheet({
	visible,
	headings,
	versions,
	verificationStatus,
	isLocked,
	markdownPreview,
	publicShare,
	canPublish = false,
	onVerify,
	onToggleLock,
	onCreateCheckpoint,
	onRestoreVersion,
	onExportMarkdown,
	onShareMarkdown,
	onTogglePublish,
	onSharePublicLink,
	onClose
}: {
	readonly visible: boolean
	readonly headings: readonly MarkdownTocHeading[]
	readonly versions: readonly DocVersionDto[]
	readonly verificationStatus: DocVerificationStatus | null | undefined
	readonly isLocked: boolean
	readonly markdownPreview: string | null
	readonly publicShare?: DocPublicShareDto | null | undefined
	readonly canPublish?: boolean | undefined
	readonly onVerify: () => void
	readonly onToggleLock: () => void
	readonly onCreateCheckpoint: (label: string) => void
	readonly onRestoreVersion: (versionId: string) => void
	readonly onExportMarkdown: () => void
	readonly onShareMarkdown?: (() => void) | undefined
	readonly onTogglePublish?: (() => void) | undefined
	readonly onSharePublicLink?: (() => void) | undefined
	readonly onClose: () => void
}) {
	const colors = useHuriroColors()
	const [checkpointLabel, setCheckpointLabel] = useState('')
	const hasLiveShare = Boolean(
		publicShare &&
			!publicShare.isExpired &&
			(!publicShare.expiresAt || Date.parse(publicShare.expiresAt) > Date.now())
	)

	return (
		<ModalSheet
			visible={visible}
			title="Document Tools"
			subtitle="TOC · Verification · Share · Export"
			onClose={onClose}
		>
			<View className="gap-4">
				<View className="flex-row flex-wrap gap-2">
					<Pill
						label={verificationStatus === 'verified' ? 'Verified' : 'Verify Page'}
						tone={verificationStatus === 'verified' ? 'success' : 'default'}
						icon={
							<ShieldCheck
								size={12}
								color={verificationStatus === 'verified' ? colors.success : colors.foreground}
							/>
						}
						onPress={onVerify}
					/>
					<Pill
						label={isLocked ? 'Unlock Page' : 'Lock Page'}
						active={isLocked}
						icon={
							isLocked ? (
								<Lock size={12} color={colors.accentForeground} />
							) : (
								<Unlock size={12} color={colors.foreground} />
							)
						}
						onPress={onToggleLock}
					/>
					<Pill
						label="Export Markdown"
						icon={<FileDown size={12} color={colors.foreground} />}
						onPress={onExportMarkdown}
					/>
					{onShareMarkdown ? (
						<Pill
							label="Share Markdown"
							icon={<Share2 size={12} color={colors.foreground} />}
							onPress={onShareMarkdown}
						/>
					) : null}
					{canPublish && onTogglePublish ? (
						<Pill
							label={hasLiveShare ? 'Unpublish' : 'Publish to Web'}
							tone={hasLiveShare ? 'success' : 'default'}
							icon={<Globe size={12} color={hasLiveShare ? colors.success : colors.foreground} />}
							onPress={onTogglePublish}
						/>
					) : null}
					{hasLiveShare && onSharePublicLink ? (
						<Pill
							label="Share Public Link"
							tone="success"
							icon={<Share2 size={12} color={colors.success} />}
							onPress={onSharePublicLink}
						/>
					) : null}
				</View>

				{markdownPreview ? (
					<View
						className="rounded-2xl p-3 border"
						style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
					>
						<Text className="text-[11px] font-semibold mb-1" style={{ color: colors.muted }}>
							Markdown Export Preview
						</Text>
						<Text className="text-xs font-mono" style={{ color: colors.foreground }} numberOfLines={6}>
							{markdownPreview}
						</Text>
					</View>
				) : null}

				{/* Table of Contents */}
				<View className="gap-1.5">
					<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
						Table of Contents ({headings.length})
					</Text>
					{headings.length === 0 ? (
						<Text className="text-xs" style={{ color: colors.muted }}>
							No headings in this page.
						</Text>
					) : (
						headings.map((h) => (
							<View key={h.id} className="py-1.5" style={{ paddingStart: Math.max(0, (h.level - 1) * 12) }}>
								<Text className="text-xs font-medium" style={{ color: colors.foreground }}>
									{h.text}
								</Text>
							</View>
						))
					)}
				</View>

				{/* Version History */}
				<View className="gap-2">
					<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
						Version History ({versions.length})
					</Text>
					<View className="flex-row items-center gap-2">
						<TextInput
							value={checkpointLabel}
							onChangeText={setCheckpointLabel}
							placeholder="Checkpoint label (e.g. v1.0 review)"
							placeholderTextColor={colors.inkTertiary}
							className="flex-1 rounded-xl px-3 py-2 text-xs border"
							style={{
								color: colors.foreground,
								backgroundColor: colors.surfaceSecondary,
								borderColor: colors.border
							}}
						/>
						<Pressable
							accessibilityRole="button"
							disabled={!checkpointLabel.trim()}
							onPress={() => {
								const lbl = checkpointLabel.trim()
								if (!lbl) return
								onCreateCheckpoint(lbl)
								setCheckpointLabel('')
							}}
							className="h-9 px-3 rounded-xl items-center justify-center"
							style={{ backgroundColor: checkpointLabel.trim() ? colors.accent : colors.border }}
						>
							<Text className="text-xs font-semibold" style={{ color: colors.accentForeground }}>
								Save
							</Text>
						</Pressable>
					</View>
					{versions.slice(0, 6).map((v) => (
						<View
							key={v.id}
							className="flex-row items-center justify-between rounded-xl px-3 py-2.5"
							style={{
								backgroundColor: colors.surface,
								borderWidth: StyleSheet.hairlineWidth,
								borderColor: colors.border
							}}
						>
							<View className="flex-row items-center gap-2 flex-1">
								<GitCommit size={13} color={colors.muted} />
								<View className="flex-1">
									<Text
										className="text-xs font-medium"
										style={{ color: colors.foreground }}
										numberOfLines={1}
									>
										{v.label ?? `${v.kind} snapshot`}
									</Text>
									<Text className="text-[11px]" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
										{v.createdAt.slice(0, 16).replace('T', ' ')} · {v.byteSize} B
									</Text>
								</View>
							</View>
							<Pill label="Restore" onPress={() => onRestoreVersion(v.id)} />
						</View>
					))}
				</View>
			</View>
		</ModalSheet>
	)
}

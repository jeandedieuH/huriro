import type {
	ContactDto,
	ContactOrganizationDto,
	MailMacroDto,
	MailTemplateDto,
	ProjectDto
} from '@huriro/contracts'
import { Building2, CheckSquare, FileText, Mail, Sparkles, User, Zap } from 'lucide-react-native'
import { useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { hapticSelection, hapticSuccess } from '../../lib/haptics'
import { useHuriroColors } from '../../lib/theme'
import { ModalSheet, StatusBadge } from '../ui'
import { interpolateSnippetPreview } from './mail-helpers'

export function SnippetPickerSheet({
	visible,
	templates,
	contactEmail,
	contactName,
	onSelect,
	onClose
}: {
	readonly visible: boolean
	readonly templates: readonly MailTemplateDto[]
	readonly contactEmail?: string | null
	readonly contactName?: string | null
	readonly onSelect: (renderedText: string) => void
	readonly onClose: () => void
}) {
	const colors = useHuriroColors()
	const [query, setQuery] = useState('')
	const q = query.trim().toLowerCase()
	const filtered = templates.filter(
		(tpl) =>
			!q ||
			tpl.name.toLowerCase().includes(q) ||
			tpl.shortcut.toLowerCase().includes(q) ||
			tpl.bodyText.toLowerCase().includes(q)
	)

	return (
		<ModalSheet
			visible={visible}
			title="Insert ;Snippet"
			subtitle="Merge variables previewed live"
			onClose={onClose}
		>
			<View className="gap-3">
				<TextInput
					value={query}
					onChangeText={setQuery}
					placeholder="Search ;shortcut or snippet name..."
					placeholderTextColor={colors.inkTertiary}
					className="rounded-2xl px-3.5 py-2.5 text-sm border"
					style={{
						color: colors.foreground,
						backgroundColor: colors.surfaceSecondary,
						borderColor: colors.border
					}}
				/>
				{filtered.length === 0 ? (
					<Text className="text-xs text-center py-4" style={{ color: colors.muted }}>
						No snippets available for this inbox.
					</Text>
				) : (
					filtered.map((tpl) => {
						const preview = interpolateSnippetPreview(tpl.bodyText, {
							'contact.email': contactEmail,
							'contact.name': contactName ?? contactEmail?.split('@')[0]
						})
						return (
							<Pressable
								key={tpl.id}
								accessibilityRole="button"
								onPress={() => {
									void hapticSelection()
									onSelect(preview)
									onClose()
								}}
								className="rounded-2xl p-3.5 gap-1.5 border min-h-12"
								style={{ backgroundColor: colors.surface, borderColor: colors.border }}
							>
								<View className="flex-row items-center justify-between gap-2">
									<Text className="text-sm font-semibold flex-1" style={{ color: colors.foreground }}>
										{tpl.name}
									</Text>
									<Text className="text-xs font-mono" style={{ color: colors.accent }}>
										{tpl.shortcut}
									</Text>
								</View>
								<Text className="text-xs" style={{ color: colors.muted }} numberOfLines={2}>
									{preview}
								</Text>
							</Pressable>
						)
					})
				)}
			</View>
		</ModalSheet>
	)
}

export function MacroPickerSheet({
	visible,
	macros,
	onApply,
	onClose
}: {
	readonly visible: boolean
	readonly macros: readonly MailMacroDto[]
	readonly onApply: (macro: MailMacroDto) => void
	readonly onClose: () => void
}) {
	const colors = useHuriroColors()
	return (
		<ModalSheet
			visible={visible}
			title="Run Mail Macro"
			subtitle="One-tap multi-step triage"
			onClose={onClose}
		>
			<View className="gap-2.5">
				{macros.length === 0 ? (
					<Text className="text-xs text-center py-4" style={{ color: colors.muted }}>
						No macros configured for this inbox.
					</Text>
				) : (
					macros.map((macro) => (
						<Pressable
							key={macro.id}
							accessibilityRole="button"
							onPress={() => {
								void hapticSuccess()
								onApply(macro)
								onClose()
							}}
							className="rounded-2xl p-3.5 gap-1 border min-h-12"
							style={{ backgroundColor: colors.surface, borderColor: colors.border }}
						>
							<View className="flex-row items-center justify-between gap-2">
								<View className="flex-row items-center gap-2 flex-1">
									<Zap size={14} color={colors.accent} />
									<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
										{macro.name}
									</Text>
								</View>
								<Text className="text-xs" style={{ color: colors.muted }}>
									{macro.steps.length} {macro.steps.length === 1 ? 'step' : 'steps'}
								</Text>
							</View>
							<Text className="text-xs" style={{ color: colors.muted }} numberOfLines={1}>
								{macro.steps.map((s) => s.action.replace(/_/g, ' ')).join(' → ')}
							</Text>
						</Pressable>
					))
				)}
			</View>
		</ModalSheet>
	)
}

export function ContactContextSheet({
	visible,
	customerEmail,
	contact,
	organization,
	linkedTasks,
	linkedDocs,
	onOpenIssue,
	onOpenDoc,
	onClose
}: {
	readonly visible: boolean
	readonly customerEmail: string | null
	readonly contact: ContactDto | null
	readonly organization: ContactOrganizationDto | null
	readonly linkedTasks: readonly {
		readonly taskId: string
		readonly identifier: string | null
		readonly title: string | null
	}[]
	readonly linkedDocs: readonly {
		readonly pageId: string
		readonly slug: string | null
		readonly title: string | null
	}[]
	readonly onOpenIssue: (issueId: string) => void
	readonly onOpenDoc: (slug: string) => void
	readonly onClose: () => void
}) {
	const colors = useHuriroColors()
	return (
		<ModalSheet
			visible={visible}
			title={contact?.displayName ?? customerEmail ?? 'Contact Context'}
			subtitle={organization?.name ?? customerEmail ?? undefined}
			onClose={onClose}
		>
			<View className="gap-3.5">
				<View
					className="rounded-2xl p-3.5 gap-2 border"
					style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
				>
					<View className="flex-row items-center justify-between gap-2">
						<View className="flex-row items-center gap-2">
							<User size={15} color={colors.foreground} />
							<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
								{contact?.displayName ?? 'External Customer'}
							</Text>
						</View>
						{contact ? (
							<StatusBadge
								label={contact.vipTier.toUpperCase()}
								tone={contact.vipTier === 'standard' ? 'default' : 'primary'}
								icon={<Sparkles size={10} color={colors.accent} />}
							/>
						) : null}
					</View>
					<View className="flex-row items-center gap-2">
						<Mail size={13} color={colors.muted} />
						<Text className="text-xs" style={{ color: colors.muted }}>
							{contact?.email ?? customerEmail ?? 'No email'}
						</Text>
					</View>
					{organization ? (
						<View className="flex-row items-center gap-2">
							<Building2 size={13} color={colors.muted} />
							<Text className="text-xs" style={{ color: colors.muted }}>
								{organization.name}
								{organization.domain ? ` (${organization.domain})` : ''}
							</Text>
						</View>
					) : null}
					{contact?.notes ? (
						<Text className="text-xs pt-1" style={{ color: colors.foreground }}>
							{contact.notes}
						</Text>
					) : null}
				</View>

				<View className="gap-2">
					<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
						Linked Issues ({linkedTasks.length})
					</Text>
					{linkedTasks.length === 0 ? (
						<Text className="text-xs" style={{ color: colors.muted }}>
							No issues linked yet.
						</Text>
					) : (
						linkedTasks.map((task) => (
							<Pressable
								key={task.taskId}
								accessibilityRole="button"
								onPress={() => {
									onClose()
									onOpenIssue(task.taskId)
								}}
								className="flex-row items-center gap-2.5 rounded-2xl px-3.5 py-3 border min-h-12"
								style={{ backgroundColor: colors.surface, borderColor: colors.border }}
							>
								<CheckSquare size={15} color={colors.accent} />
								<Text className="text-xs font-mono" style={{ color: colors.accent }}>
									{task.identifier ?? 'ISSUE'}
								</Text>
								<Text
									numberOfLines={1}
									className="text-xs font-medium flex-1"
									style={{ color: colors.foreground }}
								>
									{task.title ?? 'Linked issue'}
								</Text>
							</Pressable>
						))
					)}
				</View>

				<View className="gap-2">
					<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
						Linked Docs ({linkedDocs.length})
					</Text>
					{linkedDocs.length === 0 ? (
						<Text className="text-xs" style={{ color: colors.muted }}>
							No docs linked yet.
						</Text>
					) : (
						linkedDocs.map((doc) => (
							<Pressable
								key={doc.pageId}
								accessibilityRole="button"
								onPress={() => {
									if (!doc.slug) return
									onClose()
									onOpenDoc(doc.slug)
								}}
								className="flex-row items-center gap-2.5 rounded-2xl px-3.5 py-3 border min-h-12"
								style={{ backgroundColor: colors.surface, borderColor: colors.border }}
							>
								<FileText size={15} color={colors.foreground} />
								<Text
									numberOfLines={1}
									className="text-xs font-medium flex-1"
									style={{ color: colors.foreground }}
								>
									{doc.title ?? doc.slug ?? 'Linked doc'}
								</Text>
							</Pressable>
						))
					)}
				</View>
			</View>
		</ModalSheet>
	)
}

export function ConvertToIssueSheet({
	visible,
	defaultTitle,
	projects,
	busy,
	onSubmit,
	onClose
}: {
	readonly visible: boolean
	readonly defaultTitle: string
	readonly projects: readonly ProjectDto[]
	readonly busy: boolean
	readonly onSubmit: (projectId: string, title: string) => void
	readonly onClose: () => void
}) {
	const colors = useHuriroColors()
	const [title, setTitle] = useState(defaultTitle)
	const [selectedProjectId, setSelectedProjectId] = useState<string>(projects[0]?.id ?? '')
	const activeProjectId = selectedProjectId || projects[0]?.id || ''

	return (
		<ModalSheet
			visible={visible}
			title="Convert to Issue"
			subtitle="Creates a linked issue in Tasks"
			onClose={onClose}
		>
			<View className="gap-3.5">
				<View className="gap-1.5">
					<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
						Issue title
					</Text>
					<TextInput
						value={title}
						onChangeText={setTitle}
						placeholder="Issue summary..."
						placeholderTextColor={colors.inkTertiary}
						className="rounded-2xl px-3.5 py-3 text-sm border"
						style={{
							color: colors.foreground,
							backgroundColor: colors.surfaceSecondary,
							borderColor: colors.border
						}}
					/>
				</View>

				<View className="gap-1.5">
					<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
						Target project
					</Text>
					{projects.map((proj) => {
						const active = proj.id === activeProjectId
						return (
							<Pressable
								key={proj.id}
								accessibilityRole="button"
								onPress={() => {
									void hapticSelection()
									setSelectedProjectId(proj.id)
								}}
								className="flex-row items-center justify-between rounded-2xl px-3.5 py-3 border min-h-12"
								style={{
									backgroundColor: active ? `${colors.accent}14` : colors.surface,
									borderColor: active ? colors.accent : colors.border
								}}
							>
								<Text className="text-sm font-medium" style={{ color: colors.foreground }}>
									{proj.name}
								</Text>
								<Text className="text-xs font-mono" style={{ color: colors.muted }}>
									{proj.key}
								</Text>
							</Pressable>
						)
					})}
				</View>

				<Pressable
					accessibilityRole="button"
					disabled={!title.trim() || !activeProjectId || busy}
					onPress={() => onSubmit(activeProjectId, title.trim())}
					className="rounded-2xl py-3.5 items-center justify-center min-h-12"
					style={{
						backgroundColor: title.trim() && activeProjectId && !busy ? colors.accent : colors.border
					}}
				>
					<Text className="text-sm font-semibold" style={{ color: colors.accentForeground }}>
						{busy ? 'Creating…' : 'Create Linked Issue'}
					</Text>
				</Pressable>
			</View>
		</ModalSheet>
	)
}

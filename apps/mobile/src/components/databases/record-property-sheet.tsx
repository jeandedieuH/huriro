import type { DocDatabaseCellValueDto, DocDatabasePropertyDto, DocDatabaseRowDto } from '@huriro/contracts'
import { Check, ExternalLink, Trash2 } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { hapticSelection, hapticSuccess } from '../../lib/haptics'
import { useHuriroColors } from '../../lib/theme'
import { useMobileAvailabilityStore } from '../../stores/availability-store'
import { ModalSheet, Pill } from '../ui'
import { formatPropertyValue, getSelectOptions } from './database-helpers'

const READ_ONLY_PROP_TYPES = new Set([
	'title',
	'formula',
	'rollup',
	'created_time',
	'updated_time',
	'created_by',
	'updated_by'
])

const ISO_DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/

function emptyCell(): DocDatabaseCellValueDto {
	return { text: null, number: null, boolean: null, dateStart: null, dateEnd: null, json: null }
}

function personItemId(item: unknown): string {
	if (typeof item === 'string') return item
	if (typeof item === 'object' && item !== null) {
		const record = item as Record<string, unknown>
		return typeof record['id'] === 'string' ? record['id'] : ''
	}
	return ''
}

/**
 * Native 16-type Record Property Editor bottom sheet + "Open Page" action.
 */
export function RecordPropertySheet({
	visible,
	row,
	properties,
	busy,
	onSave,
	onArchive,
	onOpenPage,
	onClose
}: {
	readonly visible: boolean
	readonly row: DocDatabaseRowDto | null
	readonly properties: readonly DocDatabasePropertyDto[]
	readonly busy: boolean
	readonly onSave: (title: string, cells: Record<string, DocDatabaseCellValueDto>) => void
	readonly onArchive?: ((row: DocDatabaseRowDto) => void) | undefined
	readonly onOpenPage: (row: DocDatabaseRowDto) => void
	readonly onClose: () => void
}) {
	const colors = useHuriroColors()
	const byUser = useMobileAvailabilityStore((s) => s.byUser)
	const [title, setTitle] = useState('')
	const [cells, setCells] = useState<Record<string, DocDatabaseCellValueDto>>({})
	const [dateDrafts, setDateDrafts] = useState<Record<string, string>>({})

	useEffect(() => {
		if (!row) return
		setTitle(row.title)
		setCells({ ...row.cells })
		const initialDates: Record<string, string> = {}
		for (const prop of properties) {
			if (prop.propType === 'date') {
				const raw = row.cells[prop.id]?.dateStart
				initialDates[prop.id] = raw ? raw.slice(0, 10) : ''
			}
		}
		setDateDrafts(initialDates)
	}, [row, properties])

	if (!row) return null
	const members = Object.values(byUser)

	function patchCell(propId: string, patch: Partial<DocDatabaseCellValueDto>) {
		setCells((prev) => ({
			...prev,
			[propId]: { ...(prev[propId] ?? emptyCell()), ...patch }
		}))
	}

	function handleSave() {
		const editableCells: Record<string, DocDatabaseCellValueDto> = {}
		for (const prop of properties) {
			if (READ_ONLY_PROP_TYPES.has(prop.propType)) continue
			if (prop.propType === 'file' || prop.propType === 'relation') continue
			if (cells[prop.id] !== undefined) editableCells[prop.id] = cells[prop.id]!
		}
		void hapticSuccess()
		onSave(title.trim() || 'Untitled', editableCells)
	}

	return (
		<ModalSheet
			visible={visible}
			title={row.title || 'Untitled Record'}
			subtitle="Native property editor"
			headerRight={
				<Pill
					label="Open Page"
					tone="primary"
					icon={<ExternalLink size={12} color={colors.accent} />}
					onPress={() => onOpenPage(row)}
				/>
			}
			onClose={onClose}
		>
			<View className="gap-3">
				{properties.map((prop) => {
					const cell = cells[prop.id] ?? emptyCell()
					const currentDraftRow: DocDatabaseRowDto = { ...row, title, cells }

					if (prop.propType === 'title') {
						return (
							<View key={prop.id} className="gap-1">
								<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
									{prop.name}
								</Text>
								<TextInput
									value={title}
									onChangeText={setTitle}
									placeholder="Untitled"
									placeholderTextColor={colors.inkTertiary}
									className="rounded-xl px-3 py-2.5 text-sm border"
									style={{
										color: colors.foreground,
										backgroundColor: colors.surfaceSecondary,
										borderColor: colors.border
									}}
								/>
							</View>
						)
					}

					if (
						READ_ONLY_PROP_TYPES.has(prop.propType) ||
						prop.propType === 'file' ||
						prop.propType === 'relation'
					) {
						return (
							<View
								key={prop.id}
								className="flex-row items-center justify-between gap-2 rounded-xl px-3 py-2.5 border"
								style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
							>
								<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
									{prop.name}
								</Text>
								<Text
									className="text-xs font-medium flex-1 text-right"
									style={{ color: colors.foreground }}
									numberOfLines={2}
								>
									{formatPropertyValue(currentDraftRow, prop, properties)}
								</Text>
							</View>
						)
					}

					if (prop.propType === 'checkbox') {
						const checked = Boolean(cell.boolean)
						return (
							<Pressable
								key={prop.id}
								accessibilityRole="checkbox"
								accessibilityState={{ checked }}
								onPress={() => {
									void hapticSelection()
									patchCell(prop.id, { boolean: !checked })
								}}
								className="flex-row items-center justify-between rounded-xl px-3 py-3 border min-h-12"
								style={{ backgroundColor: colors.surface, borderColor: colors.border }}
							>
								<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
									{prop.name}
								</Text>
								<View
									className="h-6 w-6 rounded-lg items-center justify-center border"
									style={{
										backgroundColor: checked ? colors.accent : colors.surfaceSecondary,
										borderColor: checked ? colors.accent : colors.border
									}}
								>
									{checked ? <Check size={14} color={colors.accentForeground} /> : null}
								</View>
							</Pressable>
						)
					}

					if (prop.propType === 'select' || prop.propType === 'status') {
						const options = getSelectOptions(prop)
						return (
							<View key={prop.id} className="gap-1.5">
								<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
									{prop.name}
								</Text>
								<View className="flex-row flex-wrap gap-1.5">
									{options.map((opt) => (
										<Pill
											key={opt.id}
											label={opt.name}
											active={cell.text === opt.name}
											onPress={() => patchCell(prop.id, { text: cell.text === opt.name ? null : opt.name })}
										/>
									))}
								</View>
							</View>
						)
					}

					if (prop.propType === 'multi_select') {
						const options = getSelectOptions(prop)
						const selected = Array.isArray(cell.json) ? cell.json.map(String) : []
						return (
							<View key={prop.id} className="gap-1.5">
								<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
									{prop.name}
								</Text>
								<View className="flex-row flex-wrap gap-1.5">
									{options.map((opt) => {
										const active = selected.includes(opt.name)
										return (
											<Pill
												key={opt.id}
												label={opt.name}
												active={active}
												onPress={() => {
													const next = active
														? selected.filter((s) => s !== opt.name)
														: [...selected, opt.name]
													patchCell(prop.id, { json: next })
												}}
											/>
										)
									})}
								</View>
							</View>
						)
					}

					if (prop.propType === 'person') {
						const existingItems = Array.isArray(cell.json) ? cell.json : []
						const selectedIds = new Set(existingItems.map(personItemId).filter(Boolean))
						return (
							<View key={prop.id} className="gap-1.5">
								<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
									{prop.name}
								</Text>
								<View className="flex-row flex-wrap gap-1.5">
									{members.map((m) => {
										const active = selectedIds.has(m.userId)
										return (
											<Pill
												key={m.userId}
												label={m.displayName ?? m.handle ?? 'User'}
												active={active}
												onPress={() => {
													const next = active
														? existingItems.filter((item) => personItemId(item) !== m.userId)
														: [
																...existingItems,
																{
																	id: m.userId,
																	type: 'person',
																	name: m.displayName ?? m.handle ?? m.userId
																}
															]
													patchCell(prop.id, { json: next })
												}}
											/>
										)
									})}
								</View>
							</View>
						)
					}

					if (prop.propType === 'number') {
						return (
							<View key={prop.id} className="gap-1">
								<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
									{prop.name}
								</Text>
								<TextInput
									value={cell.number !== null ? String(cell.number) : ''}
									keyboardType="numeric"
									onChangeText={(txt) => {
										const parsed = Number(txt)
										patchCell(prop.id, {
											number: txt.trim() === '' || !Number.isFinite(parsed) ? null : parsed
										})
									}}
									placeholder="0"
									placeholderTextColor={colors.inkTertiary}
									className="rounded-xl px-3 py-2.5 text-sm border"
									style={{
										color: colors.foreground,
										backgroundColor: colors.surfaceSecondary,
										borderColor: colors.border
									}}
								/>
							</View>
						)
					}

					if (prop.propType === 'date') {
						const draft = dateDrafts[prop.id] ?? (cell.dateStart ? cell.dateStart.slice(0, 10) : '')
						return (
							<View key={prop.id} className="gap-1">
								<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
									{prop.name} (YYYY-MM-DD)
								</Text>
								<TextInput
									value={draft}
									onChangeText={(txt) => {
										setDateDrafts((prev) => ({ ...prev, [prop.id]: txt }))
										const trimmed = txt.trim()
										if (!trimmed) {
											patchCell(prop.id, { dateStart: null, dateEnd: null })
										} else if (ISO_DATE_ONLY_RE.test(trimmed)) {
											const ms = Date.parse(`${trimmed}T00:00:00.000Z`)
											if (Number.isFinite(ms)) {
												patchCell(prop.id, {
													dateStart: new Date(ms).toISOString(),
													dateEnd: cell.dateEnd
												})
											}
										}
									}}
									placeholder="2026-12-01"
									placeholderTextColor={colors.inkTertiary}
									className="rounded-xl px-3 py-2.5 text-sm border"
									style={{
										color: colors.foreground,
										backgroundColor: colors.surfaceSecondary,
										borderColor: colors.border
									}}
								/>
							</View>
						)
					}

					// text, url, email, phone
					return (
						<View key={prop.id} className="gap-1">
							<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
								{prop.name}
							</Text>
							<TextInput
								value={cell.text ?? ''}
								onChangeText={(txt) => patchCell(prop.id, { text: txt || null })}
								placeholder={`Enter ${prop.propType}...`}
								placeholderTextColor={colors.inkTertiary}
								className="rounded-xl px-3 py-2.5 text-sm border"
								style={{
									color: colors.foreground,
									backgroundColor: colors.surfaceSecondary,
									borderColor: colors.border
								}}
							/>
						</View>
					)
				})}

				<View className="flex-row gap-2 mt-1">
					{onArchive ? (
						<Pressable
							accessibilityRole="button"
							accessibilityLabel="Archive Record"
							disabled={busy}
							onPress={() => onArchive(row)}
							className="rounded-2xl px-4 py-3.5 items-center justify-center border min-h-12"
							style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
						>
							<Trash2 size={16} color={colors.danger} />
						</Pressable>
					) : null}
					<Pressable
						accessibilityRole="button"
						disabled={busy}
						onPress={handleSave}
						className="flex-1 rounded-2xl py-3.5 items-center justify-center min-h-12"
						style={{ backgroundColor: colors.accent }}
					>
						<Text className="text-sm font-semibold" style={{ color: colors.accentForeground }}>
							{busy ? 'Saving…' : 'Save Changes'}
						</Text>
					</Pressable>
				</View>
			</View>
		</ModalSheet>
	)
}

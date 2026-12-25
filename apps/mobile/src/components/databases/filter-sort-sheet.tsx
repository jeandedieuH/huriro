import type { DocDatabasePropertyDto } from '@huriro/contracts'
import type { DatabaseFilterExpr, DatabaseFilterOp, DatabaseSortSpec } from '@huriro/domain'
import { useEffect, useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { hapticSelection } from '../../lib/haptics'
import { useHuriroColors } from '../../lib/theme'
import { ModalSheet, Pill } from '../ui'

const OPS: ReadonlyArray<{ readonly op: DatabaseFilterOp; readonly label: string }> = [
	{ op: 'contains', label: 'Contains' },
	{ op: 'eq', label: 'Equals' },
	{ op: 'neq', label: 'Not equals' },
	{ op: 'is_not_null', label: 'Not empty' },
	{ op: 'is_null', label: 'Empty' }
]

function coerceMobileFilterValue(raw: string, propType: string | undefined): unknown {
	const trimmed = raw.trim()
	if (propType === 'number') {
		const num = Number(trimmed)
		return Number.isFinite(num) ? num : trimmed
	}
	if (propType === 'checkbox') {
		const lower = trimmed.toLowerCase()
		if (['true', '1', 'yes', 'y'].includes(lower)) return true
		if (['false', '0', 'no', 'n'].includes(lower)) return false
	}
	return trimmed
}

export function FilterSortSheet({
	visible,
	properties,
	filter,
	sorts,
	onApply,
	onClose
}: {
	readonly visible: boolean
	readonly properties: readonly DocDatabasePropertyDto[]
	readonly filter: DatabaseFilterExpr | null
	readonly sorts: readonly DatabaseSortSpec[]
	readonly onApply: (nextFilter: DatabaseFilterExpr | null, nextSorts: readonly DatabaseSortSpec[]) => void
	readonly onClose: () => void
}) {
	const colors = useHuriroColors()
	const [propId, setPropId] = useState('')
	const [op, setOp] = useState<DatabaseFilterOp>('contains')
	const [value, setValue] = useState('')
	const [sortPropId, setSortPropId] = useState('')
	const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc')

	useEffect(() => {
		if (!visible) return
		const firstPred = filter?.kind === 'predicate' ? filter : null
		setPropId(firstPred?.propertyId ?? properties[0]?.id ?? '')
		setOp(firstPred?.op ?? 'contains')
		setValue(firstPred?.value !== undefined && firstPred?.value !== null ? String(firstPred.value) : '')
		setSortPropId(sorts[0]?.propertyId ?? '')
		setSortDir(sorts[0]?.direction ?? 'asc')
	}, [visible, filter, sorts, properties])

	const activePropId = propId || properties[0]?.id || ''
	const activeProp = properties.find((p) => p.id === activePropId)

	return (
		<ModalSheet
			visible={visible}
			title="Filter & Sort"
			subtitle="Evaluated locally via @huriro/domain"
			onClose={onClose}
		>
			<View className="gap-4">
				<View className="gap-2">
					<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
						Filter Property
					</Text>
					<View className="flex-row flex-wrap gap-1.5">
						{properties.slice(0, 6).map((p) => (
							<Pill
								key={p.id}
								label={p.name}
								active={activePropId === p.id}
								onPress={() => setPropId(p.id)}
							/>
						))}
					</View>

					<View className="flex-row flex-wrap gap-1.5 pt-1">
						{OPS.map((item) => (
							<Pill key={item.op} label={item.label} active={op === item.op} onPress={() => setOp(item.op)} />
						))}
					</View>

					{op !== 'is_null' && op !== 'is_not_null' ? (
						<TextInput
							value={value}
							onChangeText={setValue}
							placeholder="Filter value..."
							placeholderTextColor={colors.inkTertiary}
							className="rounded-xl px-3 py-2.5 text-sm border"
							style={{
								color: colors.foreground,
								backgroundColor: colors.surfaceSecondary,
								borderColor: colors.border
							}}
						/>
					) : null}
				</View>

				<View className="gap-2">
					<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
						Sort By
					</Text>
					<View className="flex-row flex-wrap gap-1.5">
						<Pill label="Default" active={!sortPropId} onPress={() => setSortPropId('')} />
						{properties.slice(0, 5).map((p) => (
							<Pill
								key={p.id}
								label={p.name}
								active={sortPropId === p.id}
								onPress={() => setSortPropId(p.id)}
							/>
						))}
					</View>
					{sortPropId ? (
						<View className="flex-row gap-2">
							<Pill label="Ascending" active={sortDir === 'asc'} onPress={() => setSortDir('asc')} />
							<Pill label="Descending" active={sortDir === 'desc'} onPress={() => setSortDir('desc')} />
						</View>
					) : null}
				</View>

				<View className="flex-row gap-2 pt-1">
					<Pressable
						accessibilityRole="button"
						onPress={() => {
							void hapticSelection()
							setValue('')
							setSortPropId('')
							onApply(null, [])
							onClose()
						}}
						className="flex-1 rounded-2xl py-3 items-center justify-center border min-h-12"
						style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
					>
						<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
							Clear All
						</Text>
					</Pressable>
					<Pressable
						accessibilityRole="button"
						onPress={() => {
							void hapticSelection()
							const nextFilter: DatabaseFilterExpr | null =
								activePropId && (op === 'is_null' || op === 'is_not_null' || value.trim())
									? {
											kind: 'predicate',
											propertyId: activePropId,
											op,
											...(op === 'is_null' || op === 'is_not_null'
												? {}
												: { value: coerceMobileFilterValue(value, activeProp?.propType) })
										}
									: null
							const nextSorts: DatabaseSortSpec[] = sortPropId
								? [{ propertyId: sortPropId, direction: sortDir }]
								: []
							onApply(nextFilter, nextSorts)
							onClose()
						}}
						className="flex-1 rounded-2xl py-3 items-center justify-center min-h-12"
						style={{ backgroundColor: colors.accent }}
					>
						<Text className="text-xs font-semibold" style={{ color: colors.accentForeground }}>
							Apply
						</Text>
					</Pressable>
				</View>
			</View>
		</ModalSheet>
	)
}

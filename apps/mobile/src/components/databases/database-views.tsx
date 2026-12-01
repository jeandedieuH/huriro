import type { DocDatabasePropertyDto, DocDatabaseRowDto } from '@huriro/contracts'
import { ChevronRight, MoreHorizontal } from 'lucide-react-native'
import { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { hapticSelection } from '../../lib/haptics'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../lib/theme'
import { FlashList, ModalSheet } from '../ui'
import { formatPropertyValue, getSelectOptions, groupRowsForBoard } from './database-helpers'

export function NativeDbList({
	rows,
	properties,
	onOpenRow
}: {
	readonly rows: readonly DocDatabaseRowDto[]
	readonly properties: readonly DocDatabasePropertyDto[]
	readonly onOpenRow: (row: DocDatabaseRowDto) => void
}) {
	const colors = useHuriroColors()
	const previewProps = properties.filter((p) => p.propType !== 'title').slice(0, 3)

	return (
		<FlashList
			data={[...rows]}
			keyExtractor={(item) => item.id}
			contentContainerClassName="p-4 pt-3 pb-24"
			renderItem={({ item }) => (
				<Pressable
					accessibilityRole="button"
					onPress={() => {
						void hapticSelection()
						onOpenRow(item)
					}}
					className="mb-2.5 rounded-2xl p-3.5 gap-2"
					style={{
						backgroundColor: colors.surface,
						borderWidth: StyleSheet.hairlineWidth,
						borderColor: colors.border
					}}
				>
					<View className="flex-row items-center justify-between gap-2">
						<Text
							className="text-sm font-semibold flex-1"
							style={{ color: colors.foreground }}
							numberOfLines={1}
						>
							{item.title || 'Untitled'}
						</Text>
						<ChevronRight size={15} color={colors.muted} />
					</View>
					{previewProps.length > 0 ? (
						<View className="flex-row flex-wrap gap-2">
							{previewProps.map((prop) => (
								<View
									key={prop.id}
									className="rounded-lg px-2 py-1"
									style={{ backgroundColor: colors.surfaceSecondary }}
								>
									<Text className="text-[11px]" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
										{prop.name}:{' '}
										<Text style={{ color: colors.foreground }}>
											{formatPropertyValue(item, prop, properties)}
										</Text>
									</Text>
								</View>
							))}
						</View>
					) : null}
				</Pressable>
			)}
		/>
	)
}

export function NativeDbBoard({
	rows,
	properties,
	onOpenRow,
	onMoveColumn
}: {
	readonly rows: readonly DocDatabaseRowDto[]
	readonly properties: readonly DocDatabasePropertyDto[]
	readonly onOpenRow: (row: DocDatabaseRowDto) => void
	readonly onMoveColumn: (row: DocDatabaseRowDto, groupPropId: string, optionName: string | null) => void
}) {
	const colors = useHuriroColors()
	const { width } = useWindowDimensions()
	const columnWidth = Math.min(340, Math.round(width * 0.82))
	const groupProp =
		properties.find((p) => p.propType === 'status') ?? properties.find((p) => p.propType === 'select')
	const columns = groupRowsForBoard(rows, groupProp)
	const [moveTarget, setMoveTarget] = useState<DocDatabaseRowDto | null>(null)
	const options = groupProp ? getSelectOptions(groupProp) : []

	return (
		<>
			<ScrollView
				horizontal
				decelerationRate="fast"
				snapToInterval={columnWidth + 12}
				showsHorizontalScrollIndicator={false}
				contentContainerClassName="px-4 py-3 gap-3 pb-24"
			>
				{columns.map((col) => (
					<View
						key={col.key}
						className="rounded-2xl p-3 gap-2.5 border"
						style={{
							width: columnWidth,
							backgroundColor: colors.surfaceSecondary,
							borderColor: colors.border
						}}
					>
						<View className="flex-row items-center justify-between px-1">
							<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
								{col.label}
							</Text>
							<Text className="text-xs" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
								{col.rows.length}
							</Text>
						</View>
						<ScrollView showsVerticalScrollIndicator={false} contentContainerClassName="gap-2">
							{col.rows.map((row) => (
								<Pressable
									key={row.id}
									accessibilityRole="button"
									onPress={() => onOpenRow(row)}
									className="rounded-xl p-3 gap-1.5 border"
									style={{ backgroundColor: colors.surface, borderColor: colors.border }}
								>
									<View className="flex-row items-center justify-between gap-2">
										<Text
											className="text-sm font-medium flex-1"
											style={{ color: colors.foreground }}
											numberOfLines={2}
										>
											{row.title || 'Untitled'}
										</Text>
										{groupProp ? (
											<Pressable
												accessibilityRole="button"
												accessibilityLabel="Move to column"
												hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
												onPress={() => setMoveTarget(row)}
												className="p-1"
											>
												<MoreHorizontal size={14} color={colors.muted} />
											</Pressable>
										) : null}
									</View>
								</Pressable>
							))}
						</ScrollView>
					</View>
				))}
			</ScrollView>

			<ModalSheet
				visible={Boolean(moveTarget && groupProp)}
				title="Move to column"
				subtitle={moveTarget?.title}
				onClose={() => setMoveTarget(null)}
			>
				<View className="gap-2">
					{options.map((opt) => (
						<Pressable
							key={opt.id}
							accessibilityRole="button"
							onPress={() => {
								if (moveTarget && groupProp) onMoveColumn(moveTarget, groupProp.id, opt.name)
								setMoveTarget(null)
							}}
							className="rounded-2xl px-4 py-3 border min-h-12 justify-center"
							style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
						>
							<Text className="text-sm font-medium" style={{ color: colors.foreground }}>
								{opt.name}
							</Text>
						</Pressable>
					))}
				</View>
			</ModalSheet>
		</>
	)
}

export function NativeDbGallery({
	rows,
	properties,
	onOpenRow
}: {
	readonly rows: readonly DocDatabaseRowDto[]
	readonly properties: readonly DocDatabasePropertyDto[]
	readonly onOpenRow: (row: DocDatabaseRowDto) => void
}) {
	const colors = useHuriroColors()
	const badgeProps = properties.filter((p) => p.propType !== 'title').slice(0, 2)

	return (
		<ScrollView className="flex-1" contentContainerClassName="p-4 pb-24">
			<View className="flex-row flex-wrap gap-2.5">
				{rows.map((row) => (
					<Pressable
						key={row.id}
						accessibilityRole="button"
						onPress={() => {
							void hapticSelection()
							onOpenRow(row)
						}}
						className="w-[48%] rounded-2xl p-3.5 gap-2 border min-h-28 justify-between"
						style={{ backgroundColor: colors.surface, borderColor: colors.border }}
					>
						<Text className="text-sm font-semibold" style={{ color: colors.foreground }} numberOfLines={2}>
							{row.title || 'Untitled'}
						</Text>
						<View className="gap-1">
							{badgeProps.map((prop) => (
								<Text key={prop.id} className="text-[11px]" style={{ color: colors.muted }} numberOfLines={1}>
									{prop.name}: {formatPropertyValue(row, prop, properties)}
								</Text>
							))}
						</View>
					</Pressable>
				))}
			</View>
		</ScrollView>
	)
}

export function NativeDbTable({
	rows,
	properties,
	onOpenRow
}: {
	readonly rows: readonly DocDatabaseRowDto[]
	readonly properties: readonly DocDatabasePropertyDto[]
	readonly onOpenRow: (row: DocDatabaseRowDto) => void
}) {
	const colors = useHuriroColors()
	const extraProps = properties.filter((p) => p.propType !== 'title')

	return (
		<ScrollView horizontal className="flex-1" contentContainerClassName="pb-24">
			<View className="px-4 pt-3">
				<View
					className="flex-row border-b py-2.5"
					style={{ borderBottomColor: colors.border, backgroundColor: colors.surfaceSecondary }}
				>
					<Text className="w-52 px-3 text-xs font-semibold" style={{ color: colors.muted }}>
						Title
					</Text>
					{extraProps.map((p) => (
						<Text key={p.id} className="w-36 px-3 text-xs font-semibold" style={{ color: colors.muted }}>
							{p.name}
						</Text>
					))}
				</View>
				<ScrollView>
					{rows.map((row) => (
						<Pressable
							key={row.id}
							accessibilityRole="button"
							onPress={() => onOpenRow(row)}
							className="flex-row items-center border-b py-3 min-h-12"
							style={{ borderBottomColor: colors.border, backgroundColor: colors.surface }}
						>
							<Text
								className="w-52 px-3 text-xs font-semibold"
								style={{ color: colors.foreground }}
								numberOfLines={1}
							>
								{row.title || 'Untitled'}
							</Text>
							{extraProps.map((p) => (
								<Text
									key={p.id}
									className="w-36 px-3 text-xs"
									style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}
									numberOfLines={1}
								>
									{formatPropertyValue(row, p, properties)}
								</Text>
							))}
						</Pressable>
					))}
				</ScrollView>
			</View>
		</ScrollView>
	)
}

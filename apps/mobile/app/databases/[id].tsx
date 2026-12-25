import type {
	DocDatabaseCellValueDto,
	DocDatabaseDetailDto,
	DocDatabasePropertyDto,
	DocDatabaseRowDto
} from '@huriro/contracts'
import type { DatabaseFilterExpr, DatabaseSortSpec } from '@huriro/domain'
import { t } from '@huriro/i18n'
import { useCollectionItems, useSyncEngine, useSyncScope } from '@huriro/sync-client'
import { useLocalSearchParams, useRouter } from 'expo-router'
import {
	ArrowLeft,
	ArrowUpDown,
	Database,
	Filter,
	Kanban,
	LayoutGrid,
	List,
	Plus,
	Table2
} from 'lucide-react-native'
import { useEffect, useMemo, useState } from 'react'
import { Alert, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { filterAndSortDatabaseRows } from '../../src/components/databases/database-helpers'
import {
	NativeDbBoard,
	NativeDbGallery,
	NativeDbList,
	NativeDbTable
} from '../../src/components/databases/database-views'
import { FilterSortSheet } from '../../src/components/databases/filter-sort-sheet'
import { RecordPropertySheet } from '../../src/components/databases/record-property-sheet'
import { EmptyStateView, Pill } from '../../src/components/ui'
import { hapticSuccess } from '../../src/lib/haptics'
import { useMobileRuntime } from '../../src/lib/runtime-context'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../src/lib/theme'

type DbViewMode = 'list' | 'board' | 'gallery' | 'table'

export default function NativeDatabaseDetailScreen() {
	const { id } = useLocalSearchParams<{ id: string }>()
	const router = useRouter()
	const insets = useSafeAreaInsets()
	const { width } = useWindowDimensions()
	const isTablet = width >= 768
	const colors = useHuriroColors()
	const engine = useSyncEngine()
	const { runtime } = useMobileRuntime()

	useSyncScope(id && runtime && !runtime.isPreview ? `db:${id}` : null)

	const replicaDb = useCollectionItems(engine.collections.docDatabases).find((d) => d.id === id) ?? null
	const replicaProps = useCollectionItems(engine.collections.docDatabaseProperties)
		.filter((p) => p.databaseId === id)
		.sort((a, b) => (a.position < b.position ? -1 : a.position > b.position ? 1 : a.id.localeCompare(b.id)))
	const replicaRows = useCollectionItems(engine.collections.docDatabaseRows).filter(
		(r) => r.databaseId === id && r.archivedAt === null
	)

	const [remoteDetail, setRemoteDetail] = useState<DocDatabaseDetailDto | null>(null)
	const [remoteRows, setRemoteRows] = useState<DocDatabaseRowDto[]>([])
	const [viewMode, setViewMode] = useState<DbViewMode>(isTablet ? 'table' : 'list')
	const [filter, setFilter] = useState<DatabaseFilterExpr | null>(null)
	const [sorts, setSorts] = useState<readonly DatabaseSortSpec[]>([])
	const [showFilterSort, setShowFilterSort] = useState(false)
	const [editingRow, setEditingRow] = useState<DocDatabaseRowDto | null>(null)
	const [saving, setSaving] = useState(false)

	useEffect(() => {
		if (!id || !runtime || runtime.isPreview) return
		let cancelled = false
		void Promise.all([
			runtime.api.getDocDatabaseDetail(id).catch(() => null),
			runtime.api.queryDocDatabaseRows(id, { limit: 200 }).catch(() => null)
		]).then(([detail, page]) => {
			if (cancelled) return
			if (detail) setRemoteDetail(detail)
			if (page) setRemoteRows(page.rows)
		})
		return () => {
			cancelled = true
		}
	}, [id, runtime])

	const database = replicaDb ?? remoteDetail?.database ?? null
	const properties: readonly DocDatabasePropertyDto[] =
		replicaProps.length > 0 ? replicaProps : (remoteDetail?.properties ?? [])
	const sourceRows = replicaRows.length > 0 ? replicaRows : remoteRows

	const visibleRows = useMemo(
		() => filterAndSortDatabaseRows(sourceRows, properties, filter, sorts),
		[filter, properties, sorts, sourceRows]
	)

	async function handleAddRow() {
		if (!id || saving) return
		setSaving(true)
		try {
			const created = await engine.createDocDatabaseRow(id, { title: 'New entry' })
			void hapticSuccess()
			setEditingRow(created)
		} catch (error) {
			Alert.alert(t('databases.error.add-row'), error instanceof Error ? error.message : 'Please try again.')
		} finally {
			setSaving(false)
		}
	}

	async function handleSaveRow(
		row: DocDatabaseRowDto,
		title: string,
		cells: Record<string, DocDatabaseCellValueDto>
	) {
		if (!id || saving) return
		setSaving(true)
		try {
			await engine.updateDocDatabaseRow(id, row.id, { title, cells })
			setEditingRow(null)
			void hapticSuccess()
		} catch (error) {
			Alert.alert(t('databases.error.save'), error instanceof Error ? error.message : 'Please try again.')
		} finally {
			setSaving(false)
		}
	}

	async function handleArchiveRow(row: DocDatabaseRowDto) {
		if (!id || saving) return
		setSaving(true)
		try {
			await engine.archiveDocDatabaseRow(id, row.id)
			setEditingRow(null)
			void hapticSuccess()
		} catch (error) {
			Alert.alert(t('databases.error.save'), error instanceof Error ? error.message : 'Please try again.')
		} finally {
			setSaving(false)
		}
	}

	async function handleMoveBoardColumn(
		row: DocDatabaseRowDto,
		groupPropId: string,
		optionName: string | null
	) {
		if (!id) return
		try {
			await engine.updateDocDatabaseRow(id, row.id, {
				cells: {
					[groupPropId]: {
						text: optionName,
						number: null,
						boolean: null,
						dateStart: null,
						dateEnd: null,
						json: null
					}
				}
			})
		} catch (error) {
			Alert.alert(t('databases.error.save'), error instanceof Error ? error.message : 'Please try again.')
		}
	}

	async function handleOpenRowPage(row: DocDatabaseRowDto) {
		if (!id) return
		setEditingRow(null)
		try {
			if (row.pageId) {
				router.push(`/doc/${row.pageId}` as never)
				return
			}
			if (runtime && !runtime.isPreview) {
				const ensured = await runtime.api.ensureDocDatabaseRowPage(id, row.id)
				if (ensured.pageId) {
					router.push(`/doc/${ensured.pageId}` as never)
					return
				}
			}
			const slug = `row-${row.id.slice(0, 8)}`
			await engine.createDocPage({ title: row.title || 'Database entry', slug })
			router.push(`/doc/${slug}` as never)
		} catch (error) {
			Alert.alert(t('databases.error.open-row'), error instanceof Error ? error.message : 'Please try again.')
		}
	}

	const availableViews: ReadonlyArray<{
		readonly key: DbViewMode
		readonly label: string
		readonly icon: (active: boolean) => React.ReactNode
	}> = [
		{
			key: 'list',
			label: 'List',
			icon: (a) => <List size={12} color={a ? colors.accentForeground : colors.muted} />
		},
		{
			key: 'board',
			label: 'Board',
			icon: (a) => <Kanban size={12} color={a ? colors.accentForeground : colors.muted} />
		},
		{
			key: 'gallery',
			label: 'Gallery',
			icon: (a) => <LayoutGrid size={12} color={a ? colors.accentForeground : colors.muted} />
		},
		...(isTablet
			? [
					{
						key: 'table' as const,
						label: 'Table',
						icon: (a: boolean) => <Table2 size={12} color={a ? colors.accentForeground : colors.muted} />
					}
				]
			: [])
	]

	return (
		<View className="flex-1" style={{ backgroundColor: colors.background }}>
			<View
				className="px-3 pb-2.5 gap-2 border-b"
				style={{
					paddingTop: Math.max(insets.top, 10) + 4,
					backgroundColor: colors.surface,
					borderBottomColor: colors.border
				}}
			>
				<View className="flex-row items-center justify-between gap-2">
					<View className="flex-row items-center gap-2 flex-1">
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
						<View className="flex-1">
							<Text
								className="text-base font-semibold"
								style={{ color: colors.foreground }}
								numberOfLines={1}
							>
								{database
									? `${database.icon ? `${database.icon} ` : ''}${database.title}`
									: t('mobile.databases.database')}
							</Text>
							<Text className="text-[11px]" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
								{visibleRows.length} rows
							</Text>
						</View>
					</View>

					<Pressable
						accessibilityRole="button"
						disabled={saving}
						onPress={() => void handleAddRow()}
						className="h-10 px-3.5 rounded-full flex-row items-center gap-1"
						style={{ backgroundColor: colors.accent }}
					>
						<Plus size={15} color={colors.accentForeground} />
						<Text className="text-xs font-semibold" style={{ color: colors.accentForeground }}>
							Row
						</Text>
					</Pressable>
				</View>

				<ScrollView
					horizontal
					showsHorizontalScrollIndicator={false}
					contentContainerClassName="gap-2 items-center"
				>
					{availableViews.map((v) => (
						<Pill
							key={v.key}
							label={v.label}
							active={viewMode === v.key}
							icon={v.icon(viewMode === v.key)}
							onPress={() => setViewMode(v.key)}
						/>
					))}
					<Pill
						label={filter ? 'Filter (1)' : 'Filter'}
						active={Boolean(filter)}
						icon={<Filter size={12} color={filter ? colors.accentForeground : colors.muted} />}
						onPress={() => setShowFilterSort(true)}
					/>
					<Pill
						label={sorts.length > 0 ? 'Sorted' : 'Sort'}
						active={sorts.length > 0}
						icon={<ArrowUpDown size={12} color={sorts.length > 0 ? colors.accentForeground : colors.muted} />}
						onPress={() => setShowFilterSort(true)}
					/>
				</ScrollView>
			</View>

			{visibleRows.length === 0 ? (
				<View className="p-4 flex-1">
					<EmptyStateView
						icon={<Database size={22} color={colors.muted} />}
						title={filter ? 'No matches for current filters' : t('mobile.databases.no-rows')}
						description={t('mobile.databases.rows-description')}
						actionLabel={filter ? 'Clear filters' : 'Add row'}
						onAction={() => (filter ? setFilter(null) : void handleAddRow())}
					/>
				</View>
			) : viewMode === 'board' ? (
				<NativeDbBoard
					rows={visibleRows}
					properties={properties}
					onOpenRow={setEditingRow}
					onMoveColumn={(row, propId, opt) => void handleMoveBoardColumn(row, propId, opt)}
				/>
			) : viewMode === 'gallery' ? (
				<NativeDbGallery rows={visibleRows} properties={properties} onOpenRow={setEditingRow} />
			) : viewMode === 'table' ? (
				<NativeDbTable rows={visibleRows} properties={properties} onOpenRow={setEditingRow} />
			) : (
				<NativeDbList rows={visibleRows} properties={properties} onOpenRow={setEditingRow} />
			)}

			<FilterSortSheet
				visible={showFilterSort}
				properties={properties}
				filter={filter}
				sorts={sorts}
				onApply={(nextFilter, nextSorts) => {
					setFilter(nextFilter)
					setSorts(nextSorts)
				}}
				onClose={() => setShowFilterSort(false)}
			/>

			<RecordPropertySheet
				visible={Boolean(editingRow)}
				row={editingRow}
				properties={properties}
				busy={saving}
				onSave={(title, cells) => {
					if (editingRow) void handleSaveRow(editingRow, title, cells)
				}}
				onArchive={(row) => void handleArchiveRow(row)}
				onOpenPage={(row) => void handleOpenRowPage(row)}
				onClose={() => setEditingRow(null)}
			/>
		</View>
	)
}

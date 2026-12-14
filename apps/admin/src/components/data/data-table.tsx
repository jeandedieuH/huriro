import { Button } from '@huriro/ui/button'
import { Skeleton } from '@huriro/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@huriro/ui/table'
import {
	type ColumnDef,
	createSortedRowModel,
	flexRender,
	type RowData,
	rowSortingFeature,
	type SortingState,
	sortFn_alphanumeric,
	tableFeatures,
	useTable
} from '@tanstack/react-table'
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { useState } from 'react'

/**
 * Shared TanStack Table v9 feature set for `DataTable` instances.
 */
export const dataTableFeatures = tableFeatures({
	rowSortingFeature,
	sortedRowModel: createSortedRowModel(),
	sortFns: { alphanumeric: sortFn_alphanumeric }
})

/**
 * Typed column definition bound to `dataTableFeatures`.
 */
export type AdminColumnDef<TData extends RowData> = ColumnDef<typeof dataTableFeatures, TData, unknown>

export interface DataTableProps<TData extends RowData> {
	readonly data: readonly TData[]
	readonly columns: AdminColumnDef<TData>[]
	readonly isLoading?: boolean | undefined
	readonly error?: string | null | undefined
	readonly emptyMessage?: string | undefined
	readonly onRowClick?: ((row: TData) => void) | undefined
	readonly total?: number | undefined
	readonly limit?: number | undefined
	readonly offset?: number | undefined
	readonly onOffsetChange?: ((nextOffset: number) => void) | undefined
}

/**
 * Dense operational table powered by `@tanstack/react-table` with sorting,
 * pagination controls, skeleton rows, and row-click drawer trigger.
 */
export function DataTable<TData extends RowData>({
	data,
	columns,
	isLoading,
	error,
	emptyMessage = 'No matching records found.',
	onRowClick,
	total,
	limit = 50,
	offset = 0,
	onOffsetChange
}: DataTableProps<TData>) {
	const [sorting, setSorting] = useState<SortingState>([])

	const table = useTable({
		features: dataTableFeatures,
		data: data as TData[],
		columns,
		state: { sorting },
		onSortingChange: setSorting
	})

	if (error) {
		return (
			<div
				role="alert"
				className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
			>
				{error}
			</div>
		)
	}

	const totalCount = total ?? data.length
	const canPrev = offset > 0
	const canNext = offset + data.length < totalCount

	return (
		<div className="space-y-3">
			<div className="overflow-hidden rounded-lg border border-border bg-card">
				<Table>
					<TableHeader>
						{table.getHeaderGroups().map((hg) => (
							<TableRow key={hg.id} className="hover:bg-transparent">
								{hg.headers.map((header) => {
									const canSort = header.column.getCanSort()
									const sorted = header.column.getIsSorted()
									return (
										<TableHead key={header.id}>
											{header.isPlaceholder ? null : canSort ? (
												<button
													type="button"
													onClick={header.column.getToggleSortingHandler()}
													className="inline-flex items-center gap-1 font-medium text-muted-foreground hover:text-foreground"
												>
													{flexRender(header.column.columnDef.header, header.getContext())}
													{sorted === 'asc' ? (
														<ArrowUp className="size-3" aria-hidden />
													) : sorted === 'desc' ? (
														<ArrowDown className="size-3" aria-hidden />
													) : (
														<ArrowUpDown className="size-3 opacity-45" aria-hidden />
													)}
												</button>
											) : (
												flexRender(header.column.columnDef.header, header.getContext())
											)}
										</TableHead>
									)
								})}
							</TableRow>
						))}
					</TableHeader>
					<TableBody>
						{isLoading ? (
							Array.from({ length: 6 }).map((_, idx) => (
								<TableRow key={`sk-${String(idx)}`}>
									{columns.map((_col, cIdx) => (
										<TableCell key={`skc-${String(cIdx)}`}>
											<Skeleton className="h-4 w-full max-w-36" />
										</TableCell>
									))}
								</TableRow>
							))
						) : table.getRowModel().rows.length === 0 ? (
							<TableRow>
								<TableCell colSpan={columns.length} className="py-10 text-center text-muted-foreground">
									{emptyMessage}
								</TableCell>
							</TableRow>
						) : (
							table.getRowModel().rows.map((row) => (
								<TableRow
									key={row.id}
									onClick={onRowClick ? () => onRowClick(row.original) : undefined}
									className={onRowClick ? 'cursor-pointer' : undefined}
								>
									{row.getAllCells().map((cell) => (
										<TableCell key={cell.id}>
											{flexRender(cell.column.columnDef.cell, cell.getContext())}
										</TableCell>
									))}
								</TableRow>
							))
						)}
					</TableBody>
				</Table>
			</div>

			{onOffsetChange && total !== undefined ? (
				<div className="flex items-center justify-between text-xs text-muted-foreground">
					<span className="tnum">
						Showing {data.length === 0 ? 0 : offset + 1}–{offset + data.length} of {totalCount}
					</span>
					<div className="flex items-center gap-1.5">
						<Button
							tone="outline"
							size="sm"
							disabled={!canPrev}
							onClick={() => onOffsetChange(Math.max(0, offset - limit))}
						>
							<ChevronLeft className="size-3.5" aria-hidden />
							Prev
						</Button>
						<Button
							tone="outline"
							size="sm"
							disabled={!canNext}
							onClick={() => onOffsetChange(offset + limit)}
						>
							Next
							<ChevronRight className="size-3.5" aria-hidden />
						</Button>
					</div>
				</div>
			) : null}
		</div>
	)
}

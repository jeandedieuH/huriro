import { type MarketingMessageId, mt } from '@huriro/i18n/marketing'

export interface LegalTableRow {
	readonly key: string
	readonly cells: readonly MarketingMessageId[]
}

export interface LegalTableProps {
	readonly captionId: MarketingMessageId
	readonly headers: readonly MarketingMessageId[]
	readonly rows: readonly LegalTableRow[]
}

/** Accessible hairline data table for classification, sub-processors, retention, and storage. */
export function LegalTable({ captionId, headers, rows }: LegalTableProps) {
	return (
		<div className="overflow-x-auto rounded-xl border border-hairline bg-card/50">
			<table className="w-full min-w-[540px] border-collapse text-left text-sm">
				<caption className="sr-only">{mt(captionId)}</caption>
				<thead>
					<tr className="border-b border-hairline bg-card">
						{headers.map((headerId) => (
							<th
								key={headerId}
								scope="col"
								className="px-4 py-3 text-xs font-medium uppercase tracking-wider text-muted-foreground"
							>
								{mt(headerId)}
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{rows.map((row) => (
						<tr key={row.key} className="border-b border-hairline/60 last:border-b-0">
							{row.cells.map((cellId, idx) =>
								idx === 0 ? (
									<th key={cellId} scope="row" className="px-4 py-3 align-top font-medium text-foreground">
										{mt(cellId)}
									</th>
								) : (
									<td key={cellId} className="px-4 py-3 align-top text-muted-foreground">
										{mt(cellId)}
									</td>
								)
							)}
						</tr>
					))}
				</tbody>
			</table>
		</div>
	)
}

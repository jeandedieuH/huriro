import { mt } from '@huriro/i18n/marketing'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@huriro/ui/accordion'
import { Badge } from '@huriro/ui/badge'
import { Check, Minus } from 'lucide-react'
import { COMPARE_GROUPS, type CompareCell } from '@/content/pricing'

/**
 * Comparison table (§6.3): a real <table> with scoped headers — sticky
 * column headers on desktop; on mobile the same content as a per-plan
 * accordion. Status glyphs always carry visually-hidden text for AT.
 */
export function ComparisonTable() {
	return (
		<>
			<div className="hidden overflow-x-auto md:block">
				<table className="w-full border-collapse text-sm">
					<caption className="sr-only">{mt('pricing.compare.title')}</caption>
					<thead>
						<tr className="border-b border-hairline">
							<th
								scope="col"
								className="sticky top-16 z-10 bg-canvas py-3 text-start font-medium text-muted-foreground"
							>
								{mt('pricing.compare.col.feature')}
							</th>
							<th scope="col" className="sticky top-16 z-10 bg-canvas py-3 text-start font-medium">
								{mt('pricing.compare.col.selfhosted')}
							</th>
							<th scope="col" className="sticky top-16 z-10 bg-canvas py-3 text-start font-medium">
								{mt('pricing.compare.col.cloud')}
							</th>
						</tr>
					</thead>
					{COMPARE_GROUPS.map((group) => (
						<tbody key={group.groupId}>
							<tr>
								<th
									scope="rowgroup"
									colSpan={3}
									className="pt-6 pb-2 text-start text-xs font-medium uppercase tracking-wider text-muted-foreground"
								>
									{mt(group.groupId)}
								</th>
							</tr>
							{group.rows.map((row) => (
								<tr key={row.labelId} className="border-b border-hairline/60">
									<th scope="row" className="py-2.5 pe-4 text-start font-normal">
										{mt(row.labelId)}
									</th>
									<td className="py-2.5 pe-4">
										<Cell cell={row.selfhost} />
									</td>
									<td className="py-2.5">
										<Cell cell={row.cloud} />
									</td>
								</tr>
							))}
						</tbody>
					))}
				</table>
			</div>

			{/* mobile: per-plan accordion instead of the table */}
			<div className="md:hidden">
				<Accordion type="single" collapsible>
					{[
						{ plan: 'selfhost' as const, nameId: 'pricing.compare.col.selfhosted' as const },
						{ plan: 'cloud' as const, nameId: 'pricing.compare.col.cloud' as const }
					].map(({ plan, nameId }) => (
						<AccordionItem key={plan} value={plan}>
							<AccordionTrigger>{mt(nameId)}</AccordionTrigger>
							<AccordionContent>
								{COMPARE_GROUPS.map((group) => (
									<div key={group.groupId} className="mb-3">
										<p className="mb-1.5 text-xs font-medium uppercase tracking-wider text-muted-foreground">
											{mt(group.groupId)}
										</p>
										<ul className="space-y-1.5">
											{group.rows.map((row) => (
												<li key={row.labelId} className="flex items-center justify-between gap-3 text-sm">
													<span>{mt(row.labelId)}</span>
													<Cell cell={plan === 'selfhost' ? row.selfhost : row.cloud} />
												</li>
											))}
										</ul>
									</div>
								))}
							</AccordionContent>
						</AccordionItem>
					))}
				</Accordion>
			</div>
		</>
	)
}

function Cell({ cell }: { readonly cell: CompareCell }) {
	if (cell.kind === 'included') {
		return (
			<span className="inline-flex items-center gap-1.5">
				<Check className="size-4 text-brand-ink" aria-hidden />
				<span className="sr-only">{mt('pricing.compare.included')}</span>
			</span>
		)
	}
	if (cell.kind === 'soon') {
		return <Badge tone="outline">{mt('pricing.compare.coming-soon')}</Badge>
	}
	if (cell.kind === 'none') {
		return (
			<span className="text-muted-foreground">
				<Minus className="size-4" aria-hidden />
				<span className="sr-only">{mt('pricing.compare.none')}</span>
			</span>
		)
	}
	return <span className="text-muted-foreground">{cell.textId ? mt(cell.textId) : ''}</span>
}

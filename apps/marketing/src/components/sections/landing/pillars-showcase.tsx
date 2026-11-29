import { mt } from '@huriro/i18n/marketing'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@huriro/ui/tabs'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { ArrowRight } from 'lucide-react'
import { useCallback } from 'react'
import { TileGlyph } from '@/components/brand/tile-glyph'
import { AppFrame } from '@/components/product-mock/app-frame'
import { BoardMock, ChatMock, DocMock, InboxMock } from '@/components/product-mock/pillar-mocks'
import { Section } from '@/components/shared/section'
import { SectionHeading } from '@/components/shared/section-heading'
import { DEFAULT_PILLAR, isPillarKey, PILLARS } from '@/content/pillars'

const MOCKS = {
	tasks: BoardMock,
	docs: DocMock,
	chat: ChatMock,
	inbox: InboxMock
} as const

/**
 * S4 Pillars showcase (§6.1): tab state lives in `?pillar=` so the mega menu
 * can deep-link. Radix tabs give ←/→ out of the box; keys 1–4 jump directly.
 */
export function PillarsShowcase() {
	const search = useSearch({ from: '/' }) as { pillar?: string }
	const navigate = useNavigate({ from: '/' })
	const active = isPillarKey(search.pillar) ? search.pillar : DEFAULT_PILLAR

	const select = useCallback(
		(value: string) => {
			if (!isPillarKey(value)) return
			navigate({ search: { pillar: value }, replace: true })
		},
		[navigate]
	)

	const onKeyDown = useCallback(
		(event: React.KeyboardEvent) => {
			const index = ['1', '2', '3', '4'].indexOf(event.key)
			if (index === -1) return
			const pillar = PILLARS[index]
			if (pillar) select(pillar.key)
		},
		[select]
	)

	return (
		<Section>
			<SectionHeading
				eyebrow={mt('landing.pillars.eyebrow')}
				title={mt('landing.pillars.title')}
				lede={mt('landing.pillars.lede')}
			/>
			<Tabs value={active} onValueChange={select} className="mt-12" onKeyDown={onKeyDown}>
				<TabsList aria-label={mt('landing.pillars.eyebrow')}>
					{PILLARS.map((pillar) => (
						<TabsTrigger key={pillar.key} value={pillar.key}>
							{pillar.key === active && <TileGlyph pillar={pillar.key} className="me-1.5" />}
							{mt(pillar.nameId)}
						</TabsTrigger>
					))}
				</TabsList>
				{PILLARS.map((pillar) => {
					const Mock = MOCKS[pillar.key]
					return (
						<TabsContent key={pillar.key} value={pillar.key}>
							<div className="grid items-start gap-8 lg:grid-cols-2 [&>*]:min-w-0">
								<div>
									<h3 className="text-display-md font-semibold tracking-[-0.02em]">
										{mt(pillar.headlineId)}
									</h3>
									<p className="mt-3 leading-relaxed text-muted-foreground">{mt(pillar.descId)}</p>
									<ul className="mt-5 space-y-2.5">
										{pillar.capabilityIds.map((capId) => (
											<li key={capId} className="flex items-center gap-2.5 text-sm">
												<TileGlyph pillar={pillar.key} />
												{mt(capId)}
											</li>
										))}
									</ul>
									<a
										href={pillar.featuresAnchor}
										className="mt-6 inline-flex items-center gap-1.5 text-sm font-medium text-brand-ink transition-colors hover:underline"
									>
										{mt('landing.pillars.explore', { pillar: mt(pillar.nameId) })}
										<ArrowRight className="size-3.5" aria-hidden />
									</a>
								</div>
								<div aria-hidden>
									<AppFrame>
										<Mock />
									</AppFrame>
								</div>
							</div>
						</TabsContent>
					)
				})}
			</Tabs>
		</Section>
	)
}

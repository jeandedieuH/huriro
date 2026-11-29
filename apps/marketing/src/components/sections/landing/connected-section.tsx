import { mt } from '@huriro/i18n/marketing'
import { lazy, Suspense } from 'react'
import { Section } from '@/components/shared/section'
import { SectionHeading } from '@/components/shared/section-heading'
import { idleThen } from '@/lib/lazy-island'

// interactive graph hydrates after idle; SSR paints the static SVG
const LazyGraph = lazy(
	idleThen(() =>
		import('@/components/product-mock/connected-graph').then((m) => ({ default: m.ConnectedGraph }))
	)
)

/** S5 Connected (§6.1): one graph, no copy-paste. */
export function ConnectedSection() {
	return (
		<Section>
			<SectionHeading
				eyebrow={mt('landing.connected.eyebrow')}
				title={mt('landing.connected.title')}
				lede={mt('landing.connected.lede')}
			/>
			<div className="mt-12">
				<Suspense fallback={null}>
					<LazyGraph />
				</Suspense>
				<p className="mx-auto mt-8 max-w-md text-center text-sm text-muted-foreground">
					{mt('landing.connected.caption')}
				</p>
			</div>
		</Section>
	)
}

import { mt } from '@huriro/i18n/marketing'
import { lazy, Suspense } from 'react'
import { AuroraGlow } from '@/components/effects/aurora-glow'
import { TileLattice } from '@/components/effects/tile-lattice'
import { CtaGroup } from '@/components/shared/cta-group'
import { Section } from '@/components/shared/section'
import { idleThen } from '@/lib/lazy-island'
import { repo } from '@/lib/site-urls'

// the demo island hydrates after idle — SSR paints its static first frame
const LazyHeroDemo = lazy(
	idleThen(() =>
		import('@/components/product-mock/hero-product-demo').then((m) => ({ default: m.HeroProductDemo }))
	)
)

/**
 * S1 Hero (§6.1): badge → display-xl H1 with the serif-italic accent word →
 * lede → CTA group → micro-trust row → the perspective-tilted product frame
 * with aurora + lattice. The H1 is the LCP element — no effects block it.
 */
export function HeroSection() {
	return (
		<Section wide className="relative overflow-hidden pt-16 pb-20 md:pt-24 md:pb-28">
			<TileLattice className="absolute inset-0 -z-10" />
			<div className="flex flex-col items-center text-center">
				<a
					href={repo()}
					target="_blank"
					rel="noreferrer"
					className="mb-7 inline-flex items-center gap-2 rounded-full border border-hairline bg-muted/50 px-3.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
				>
					<span className="size-1.5 rounded-full bg-brand-ink" aria-hidden />
					{mt('landing.hero.badge')}
				</a>
				<h1 className="max-w-4xl text-display-xl font-semibold leading-[1.02] tracking-[-0.035em]">
					{mt('landing.hero.title.start')}{' '}
					<span className="font-serif italic font-normal text-brand-ink">
						{mt('landing.hero.title.accent')}
					</span>
				</h1>
				<p className="mt-6 max-w-xl text-lg leading-relaxed text-muted-foreground [text-wrap:pretty]">
					{mt('landing.hero.lede')}
				</p>
				<CtaGroup medium="hero" className="mt-8 justify-center" />
				<p className="mt-4 text-xs text-muted-foreground">{mt('landing.hero.trust')}</p>
			</div>

			<div className="relative mx-auto mt-16 max-w-4xl">
				<AuroraGlow className="absolute -inset-x-12 top-8 -bottom-16 -z-10" />
				{/* perspective tilt: static transform, no motion dependency */}
				<div className="[perspective:1600px]">
					<div className="[transform:rotateX(6deg)] motion-reduce:[transform:none]">
						<Suspense fallback={<DemoFallback />}>
							<LazyHeroDemo />
						</Suspense>
					</div>
				</div>
			</div>
		</Section>
	)
}

/** Static frame shape painted while the island chunk loads — same shell, no layout shift. */
function DemoFallback() {
	return (
		<div className="overflow-hidden rounded-xl border border-hairline bg-card shadow-float" aria-hidden>
			<div className="h-9 border-b border-hairline bg-muted/50" />
			<div className="grid gap-2.5 p-3 sm:grid-cols-2">
				{[0, 1, 2, 3].map((i) => (
					<div key={i} className="h-32 rounded-lg border border-hairline bg-background/60" />
				))}
			</div>
		</div>
	)
}

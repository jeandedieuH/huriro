import { mt } from '@huriro/i18n/marketing'
import { ArrowUpRight, Pause, Play } from 'lucide-react'
import { useState } from 'react'
import { Section } from '@/components/shared/section'
import { IMPORTERS } from '@/content/importers'
import { docs } from '@/lib/site-urls'
import { cn } from '@/lib/utils'

/**
 * S2 Import strip (§6.1): monochrome importer wordmarks with guide links —
 * never fake customer logos. Static grid from md up; on mobile a slow marquee
 * with a visible pause control (WCAG 2.2.2, the only decorative loop §4.7).
 */
export function ImportStrip() {
	const [paused, setPaused] = useState(false)

	return (
		<Section className="py-12 md:py-16">
			<p className="text-center text-sm font-medium text-muted-foreground">{mt('landing.import.title')}</p>

			{/* static grid — md and up */}
			<ul className="mt-7 hidden flex-wrap items-center justify-center gap-x-8 gap-y-3 md:flex">
				{IMPORTERS.map((importer) => (
					<li key={importer.slug}>
						<ImporterLink slug={importer.slug} name={importer.name} />
					</li>
				))}
			</ul>

			{/* marquee — mobile only */}
			<div className="relative mt-7 overflow-x-clip md:hidden">
				<div
					className={cn(
						'flex w-max gap-8 motion-safe:animate-[marquee_24s_linear_infinite]',
						paused && '[animation-play-state:paused]'
					)}
					style={{ '--tw-animate-duration': '24s' } as React.CSSProperties}
				>
					{(['a', 'b'] as const).map((copy) =>
						IMPORTERS.map((importer) => (
							<ImporterLink key={`${copy}-${importer.slug}`} slug={importer.slug} name={importer.name} />
						))
					)}
				</div>
				<button
					type="button"
					onClick={() => setPaused((p) => !p)}
					aria-label={paused ? mt('landing.import.play') : mt('landing.import.pause')}
					className="absolute end-0 top-1/2 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-full border border-hairline bg-card text-muted-foreground"
				>
					{paused ? <Play className="size-3" aria-hidden /> : <Pause className="size-3" aria-hidden />}
				</button>
			</div>
		</Section>
	)
}

function ImporterLink({ slug, name }: { readonly slug: string; readonly name: string }) {
	return (
		<a
			href={docs(`/import/${slug}`)}
			target="_blank"
			rel="noreferrer"
			className="group inline-flex items-baseline gap-1 text-sm font-semibold tracking-wide text-muted-foreground transition-colors hover:text-foreground"
		>
			{name}
			<span className="inline-flex items-center gap-0.5 text-[10px] font-normal text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100">
				{mt('landing.import.guide')}
				<ArrowUpRight className="size-2.5" aria-hidden />
			</span>
		</a>
	)
}

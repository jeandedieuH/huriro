import { mt } from '@huriro/i18n/marketing'
import { TileMark } from '@/components/brand/tile-mark'
import { AuroraGlow } from '@/components/effects/aurora-glow'
import { useRevealContainer } from '@/components/effects/reveal'
import { CtaGroup } from '@/components/shared/cta-group'
import { useUiStore } from '@/stores/ui-store'

/**
 * S11 Final CTA (§6.1) — shared across pages: full-bleed dark band, aurora,
 * large tile mark that assembles on reveal (CSS scroll keyframes where
 * supported), headline + the ihuriro story, both conversion paths, ⌘K hint.
 */
export function FinalCta() {
	const ref = useRevealContainer<HTMLDivElement>()
	const setPaletteOpen = useUiStore((s) => s.setPaletteOpen)

	return (
		// the band is dark in both themes: scoping .dark resolves every token inside to the dark scale
		<div className="dark relative overflow-hidden border-t border-hairline bg-canvas text-foreground">
			<AuroraGlow className="absolute inset-0" />
			<div
				ref={ref}
				className="relative mx-auto flex max-w-[1200px] flex-col items-center px-6 py-24 text-center md:px-8 md:py-32"
			>
				<TileMark size={72} className="reveal" />
				<h2 className="reveal mt-8 max-w-2xl text-display-lg font-semibold leading-[1.05] tracking-[-0.025em]">
					{mt('final-cta.title')}
				</h2>
				<p className="reveal mt-4 max-w-md text-lg leading-relaxed text-muted-foreground">
					{mt('final-cta.story')}
				</p>
				<CtaGroup medium="final-cta" className="reveal mt-8 justify-center" />
				<button
					type="button"
					onClick={() => setPaletteOpen(true)}
					className="reveal mt-6 text-xs text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline"
				>
					{mt('final-cta.palette-hint')}
				</button>
			</div>
		</div>
	)
}

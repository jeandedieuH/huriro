import { mt } from '@huriro/i18n/marketing'
import { TileMark } from '@/components/brand/tile-mark'
import { CopyCommand } from '@/components/shared/copy-command'
import { CtaGroup } from '@/components/shared/cta-group'
import { PaletteShortcut } from '@/components/shared/palette-shortcut'
import { useUiStore } from '@/stores/ui-store'

/** The day ends in the same valley. Keep the copy over the dark sky in both themes. */
export function FinalCta() {
	const setPaletteOpen = useUiStore((s) => s.setPaletteOpen)

	return (
		<section className="dark relative isolate overflow-hidden bg-canvas text-foreground">
			<img
				alt=""
				loading="lazy"
				src="/images/dusk-1792.webp"
				srcSet="/images/dusk-896.webp 896w, /images/dusk-1792.webp 1792w"
				sizes="(max-width: 768px) 900px, 100vw"
				width={1792}
				height={768}
				className="absolute inset-0 -z-10 size-full object-cover object-bottom"
			/>
			<div className="mx-auto flex max-w-[1200px] flex-col items-center px-5 pt-16 pb-40 text-center md:pt-20 md:pb-52">
				<TileMark size={46} />
				<h2 className="mt-6 max-w-3xl text-display-lg font-semibold leading-[1.05] tracking-[-0.035em]">
					{mt('final-cta.title')}
				</h2>
				<p className="mt-4 max-w-lg text-base leading-relaxed text-balance md:text-lg">
					{mt('final-cta.story')}
				</p>
				<CtaGroup medium="final-cta" className="mt-8 justify-center">
					<CopyCommand />
				</CtaGroup>
				<button
					type="button"
					onClick={() => setPaletteOpen(true)}
					className="mt-3 hidden min-h-11 text-sm underline-offset-4 hover:underline md:block"
				>
					<PaletteShortcut showHint />
				</button>
			</div>
		</section>
	)
}

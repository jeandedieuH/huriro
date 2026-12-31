import { mt } from '@huriro/i18n/marketing'
import { Button } from '@huriro/ui/button'
import { Play } from 'lucide-react'
import { lazy, Suspense, useState } from 'react'
import { CtaGroup } from '@/components/shared/cta-group'
import { Valley } from '@/components/shared/valley'
import { idleThen } from '@/lib/lazy-island'

// The project is prerendered, while the scripted tour loads only on request.
const WorkspacePreview = lazy(
	idleThen(() =>
		import('@/components/product-mock/workspace-preview').then((m) => ({ default: m.WorkspacePreview }))
	)
)
const ProductTour = lazy(() => import('./product-tour').then((m) => ({ default: m.ProductTour })))
const warmTour = () => void import('./product-tour')

export function HeroSection() {
	const [tourOpen, setTourOpen] = useState(false)

	return (
		<section className="relative isolate pb-4">
			<div className="relative px-4 pt-12 pb-24 text-center md:pt-16 md:pb-16">
				<Valley />
				<div data-enter="intro">
					<h1 className="display-title">
						{mt('landing.hero.title.start')} <em className="block">{mt('landing.hero.title.accent')}</em>
					</h1>
					<p className="mx-auto mt-5 max-w-140 text-base leading-relaxed text-balance text-foreground/80 md:mt-6 md:text-lg">
						{mt('landing.hero.lede')}
					</p>
					<CtaGroup medium="hero" className="mt-7 justify-center">
						<Button
							tone="outline"
							size="lg"
							className="action"
							onClick={() => setTourOpen(true)}
							onPointerEnter={warmTour}
							onFocus={warmTour}
						>
							<Play className="fill-current" aria-hidden />
							{mt('landing.hero.demo.open')}
						</Button>
					</CtaGroup>
				</div>
			</div>
			<div
				data-enter="preview"
				className="workspace-frame relative mx-auto w-[92%] max-w-265 rounded-[1.375rem] border border-background/70 bg-background/50 p-1.5 backdrop-blur-md md:w-[86%] md:p-2 lg:w-[78%]"
			>
				<Suspense fallback={<div aria-hidden className="h-110 rounded-2xl bg-card" />}>
					<WorkspacePreview />
				</Suspense>
			</div>
			{tourOpen ? (
				<Suspense fallback={null}>
					<ProductTour onClose={() => setTourOpen(false)} />
				</Suspense>
			) : null}
		</section>
	)
}

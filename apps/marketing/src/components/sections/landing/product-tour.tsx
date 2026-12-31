import { mt } from '@huriro/i18n/marketing'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@huriro/ui/dialog'
import { lazy, Suspense } from 'react'

const HeroProductDemo = lazy(() =>
	import('@/components/product-mock/hero-product-demo').then((m) => ({ default: m.HeroProductDemo }))
)

/**
 * Scripted "day in Huriro" tour. The dialog primitive is code-split — the
 * hero button mounts this component lazily so Radix stays off the initial
 * bundle; it opens already-mounted, so no focus is lost on first paint.
 */
export function ProductTour({ onClose }: { readonly onClose: () => void }) {
	return (
		<Dialog
			open
			onOpenChange={(open) => {
				if (!open) onClose()
			}}
		>
			<DialogContent
				closeLabel={mt('common.close')}
				className="max-h-[90dvh] w-[94%] max-w-4xl grid-cols-1 overflow-y-auto rounded-2xl p-4 sm:p-7 [&>button]:size-11 [&>button]:grid [&>button]:place-items-center"
			>
				<DialogTitle className="pe-12 text-2xl font-semibold tracking-tight">
					{mt('landing.hero.demo.title')}
				</DialogTitle>
				<DialogDescription className="max-w-2xl">{mt('landing.hero.demo.summary')}</DialogDescription>
				<Suspense fallback={<p role="status">{mt('landing.hero.demo.loading')}</p>}>
					<HeroProductDemo />
				</Suspense>
			</DialogContent>
		</Dialog>
	)
}

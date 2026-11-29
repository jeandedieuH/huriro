import { mt } from '@huriro/i18n/marketing'
import { lazy, Suspense } from 'react'
import { Section } from '@/components/shared/section'
import { SectionHeading } from '@/components/shared/section-heading'
import { getClaim } from '@/content/claims'
import { idleThen } from '@/lib/lazy-island'

const LazySyncDemo = lazy(
	idleThen(() => import('@/components/product-mock/sync-demo').then((m) => ({ default: m.SyncDemo })))
)

/**
 * S6 Speed (§6.1): the big number is a design statement, not a measurement —
 * measured stats only appear once their claims register entries are verified
 * (all null today, so no stat row renders). The mini-demo is labelled
 * "Simulated demo" because no real sync latency has been measured yet.
 */
export function SpeedSection() {
	const writeClaim = getClaim('local-write-frame')
	const syncClaim = getClaim('sync-cross-device')
	const installClaim = getClaim('selfhost-install')
	const verified = [writeClaim, syncClaim, installClaim].filter(Boolean)

	return (
		<Section>
			<SectionHeading
				eyebrow={mt('landing.speed.eyebrow')}
				title={mt('landing.speed.title')}
				lede={mt('landing.speed.lede')}
			/>
			<div className="mx-auto mt-12 max-w-3xl">
				<div>
					{/* no unverified numbers: the stat row only renders once claims are measured (§4.2 #4) */}
					{verified.length > 0 && (
						<ul className="mb-8 space-y-2">
							{verified.map(
								(claim) =>
									claim && (
										<li key={claim.id} className="tnum font-mono text-sm text-muted-foreground">
											{mt(claim.text)}
										</li>
									)
							)}
						</ul>
					)}
				</div>
				<div className="rounded-xl border border-hairline bg-card/60 p-5">
					<Suspense fallback={null}>
						<LazySyncDemo />
					</Suspense>
				</div>
			</div>
		</Section>
	)
}

import { mt } from '@huriro/i18n/marketing'
import { ToggleGroup, ToggleGroupItem } from '@huriro/ui/toggle-group'
import { useNavigate } from '@tanstack/react-router'
import { ArrowRight, ArrowUpRight, Cloud, Server } from 'lucide-react'
import { SpotlightCard } from '@/components/effects/spotlight-card'
import { CopyCommand } from '@/components/shared/copy-command'
import { Section } from '@/components/shared/section'
import { SectionHeading } from '@/components/shared/section-heading'
import { INTEGRATION_GROUPS, isPersona, PERSONAS, type Persona } from '@/content/features'
import { docs } from '@/lib/site-urls'

/**
 * Persona switcher (§6.2): `?for=engineering|product|design|support|admins`
 * reorders and highlights the capability grids inside each section.
 */
export function PersonaSwitcher({ persona }: { readonly persona: Persona | undefined }) {
	const navigate = useNavigate({ from: '/features' })

	return (
		<div className="flex flex-wrap items-center gap-3">
			<span className="text-sm text-muted-foreground" id="persona-label">
				{mt('features.for.label')}
			</span>
			<ToggleGroup
				type="single"
				value={persona ?? ''}
				onValueChange={(value) =>
					navigate({
						search: (prev: Record<string, unknown>) => {
							const next = { ...prev }
							if (isPersona(value)) next['for'] = value
							else delete next['for']
							return next
						},
						replace: true
					})
				}
				aria-labelledby="persona-label"
				className="flex-wrap rounded-lg border border-hairline bg-muted/50 p-1"
			>
				{PERSONAS.map((p) => (
					<ToggleGroupItem key={p} value={p} className="rounded-md px-3 py-1.5 text-sm">
						{mt(`features.for.${p}` as Parameters<typeof mt>[0])}
					</ToggleGroupItem>
				))}
			</ToggleGroup>
		</div>
	)
}

/** Integrations grid (§6.2): text/glyph cards — no fake logos, ever. */
export function IntegrationsSection() {
	return (
		<Section id="integrations" className="scroll-mt-28 border-t border-hairline/60">
			<SectionHeading
				eyebrow={mt('features.integrations.eyebrow')}
				title={mt('features.integrations.title')}
				lede={mt('features.integrations.lede')}
			/>
			<div className="mt-12 grid gap-8 md:grid-cols-3">
				{INTEGRATION_GROUPS.map((group) => (
					<div key={group.titleId}>
						<p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
							{mt(group.titleId)}
						</p>
						<ul className="mt-3 space-y-2">
							{group.entries.map((entry) => (
								<li key={entry.name}>
									{entry.href ? (
										<a
											href={docs(entry.href)}
											target="_blank"
											rel="noreferrer"
											className="group flex items-center justify-between rounded-lg border border-hairline bg-card px-3.5 py-2.5 text-sm font-medium transition-colors hover:border-brand-ink/30"
										>
											{entry.name}
											<ArrowUpRight
												className="size-3.5 text-muted-foreground transition-colors group-hover:text-brand-ink"
												aria-hidden
											/>
										</a>
									) : (
										<span className="flex items-center rounded-lg border border-hairline bg-card px-3.5 py-2.5 text-sm font-medium">
											{entry.name}
										</span>
									)}
								</li>
							))}
						</ul>
					</div>
				))}
			</div>
		</Section>
	)
}

/** Deploy band (§6.2): side-by-side self-hosted vs cloud summary. */
export function DeploySection() {
	return (
		<Section id="deploy" className="scroll-mt-28 border-t border-hairline/60">
			<SectionHeading
				eyebrow={mt('features.deploy.eyebrow')}
				title={mt('features.deploy.title')}
				lede={mt('features.deploy.lede')}
			/>
			<div className="mt-12 grid gap-4 sm:grid-cols-2">
				<SpotlightCard className="rounded-xl border border-hairline bg-card p-6">
					<Server className="size-5 text-brand-ink" aria-hidden />
					<h3 className="mt-3 font-medium">{mt('features.deploy.selfhosted')}</h3>
					<p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
						{mt('features.deploy.selfhosted.line')}
					</p>
					<div className="mt-5 flex flex-wrap items-center gap-3">
						<a
							href={docs('/self-host')}
							target="_blank"
							rel="noreferrer"
							className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-ink hover:underline"
						>
							{mt('features.deploy.cta.selfhost')} <ArrowRight className="size-3.5" aria-hidden />
						</a>
						<CopyCommand />
					</div>
				</SpotlightCard>
				<SpotlightCard className="rounded-xl border border-hairline bg-card p-6">
					<Cloud className="size-5 text-brand-ink" aria-hidden />
					<h3 className="mt-3 font-medium">{mt('features.deploy.cloud')}</h3>
					<p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
						{mt('features.deploy.cloud.line')}
					</p>
					<a
						href="/pricing"
						className="mt-5 inline-flex items-center gap-1.5 text-sm font-medium text-brand-ink hover:underline"
					>
						{mt('features.deploy.cta.compare')} <ArrowRight className="size-3.5" aria-hidden />
					</a>
				</SpotlightCard>
			</div>
		</Section>
	)
}

import { mt } from '@huriro/i18n/marketing'
import { ApprovalCardMock } from '@/components/product-mock/approval-card-mock'
import { TerminalMock } from '@/components/product-mock/terminal-mock'
import { Section } from '@/components/shared/section'
import { SectionHeading } from '@/components/shared/section-heading'

const POINT_IDS = [
	'landing.agents.point.scoped',
	'landing.agents.point.approval',
	'landing.agents.point.audit',
	'landing.agents.point.byom'
] as const

/**
 * S7 Agents (§6.1): terminal mock + approval card. Cyan (agent tokens) is
 * reserved for this section and agent moments elsewhere (§4.1).
 */
export function AgentsSection() {
	return (
		<Section>
			<SectionHeading
				eyebrow={mt('landing.agents.eyebrow')}
				title={mt('landing.agents.title')}
				lede={mt('landing.agents.lede')}
			/>
			<div className="mt-12 grid items-start gap-8 lg:grid-cols-2">
				<div aria-hidden className="min-w-0">
					<TerminalMock />
				</div>
				<div className="min-w-0">
					<div aria-hidden>
						<ApprovalCardMock />
					</div>
					<ul className="mt-6 space-y-3">
						{POINT_IDS.map((id) => (
							<li key={id} className="flex items-start gap-2.5 text-sm leading-relaxed">
								<span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-agent-ink" aria-hidden />
								<span>{mt(id)}</span>
							</li>
						))}
					</ul>
				</div>
			</div>
		</Section>
	)
}

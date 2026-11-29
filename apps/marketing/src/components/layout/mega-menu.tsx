import { mt } from '@huriro/i18n/marketing'
import { Link } from '@tanstack/react-router'
import { Sparkles } from 'lucide-react'
import { TileMark } from '@/components/brand/tile-mark'
import { CopyCommand } from '@/components/shared/copy-command'
import { pillars } from '@/content/nav'

/**
 * "Product" mega menu (§5.1): four pillar tiles + Agents, each linking to a
 * /features anchor, plus a right column with the self-host quickstart.
 */
export function MegaMenuContent() {
	return (
		<div className="flex w-[34rem] gap-1 p-3">
			<div className="grid flex-1 grid-cols-1 gap-0.5">
				{pillars.map((pillar) => (
					<Link
						key={pillar.key}
						to="/features"
						hash={pillar.key}
						className="flex items-start gap-3 rounded-lg px-3 py-2.5 transition-colors duration-(--motion-duration-fast) hover:bg-accent"
					>
						<TileMark size={26} activePillar={pillar.key} className="mt-0.5" />
						<span>
							<span className="block text-sm font-medium text-foreground">{mt(pillar.id)}</span>
							<span className="block text-xs text-muted-foreground">{mt(pillar.descId)}</span>
						</span>
					</Link>
				))}
				<Link
					to="/features"
					hash="agents"
					className="flex items-start gap-3 rounded-lg px-3 py-2.5 transition-colors duration-(--motion-duration-fast) hover:bg-accent"
				>
					<span className="mt-0.5 inline-flex size-[26px] items-center justify-center">
						<Sparkles className="size-4 text-agent-ink" aria-hidden />
					</span>
					<span>
						<span className="block text-sm font-medium text-foreground">{mt('menu.agents')}</span>
						<span className="block text-xs text-muted-foreground">{mt('menu.agents.desc')}</span>
					</span>
				</Link>
			</div>
			<div className="w-52 rounded-lg bg-muted/60 p-4">
				<p className="text-sm font-medium">{mt('menu.selfhost.title')}</p>
				<p className="mt-1 text-xs leading-relaxed text-muted-foreground">{mt('menu.selfhost.body')}</p>
				<CopyCommand className="mt-3" />
			</div>
		</div>
	)
}

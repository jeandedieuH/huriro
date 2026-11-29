import { mt } from '@huriro/i18n/marketing'
import { Button } from '@huriro/ui/button'
import { Link } from '@tanstack/react-router'
import { TileMark } from '@/components/brand/tile-mark'
import { CopyCommand } from '@/components/shared/copy-command'

/** 404 with the tile mark and the ⌘K hint (§11 launch checklist). */
export function NotFound() {
	return (
		<div className="mx-auto flex max-w-xl flex-col items-center gap-6 px-6 py-32 text-center">
			<TileMark size={72} />
			<h1 className="text-display-lg font-semibold tracking-[-0.025em]">{mt('notfound.title')}</h1>
			<p className="text-lg text-muted-foreground">{mt('notfound.body')}</p>
			<div className="flex flex-wrap items-center justify-center gap-3">
				<Button asChild>
					<Link to="/">{mt('notfound.back')}</Link>
				</Button>
				<CopyCommand />
			</div>
		</div>
	)
}

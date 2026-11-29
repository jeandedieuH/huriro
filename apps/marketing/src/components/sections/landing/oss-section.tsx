import { mt } from '@huriro/i18n/marketing'
import { Badge } from '@huriro/ui/badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@huriro/ui/tabs'
import { Check, Copy, Star } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Section } from '@/components/shared/section'
import { SectionHeading } from '@/components/shared/section-heading'
import repoStats from '@/content/repo-stats.gen.json'
import { INSTALL_COMMAND } from '@/content/site'
import { repo } from '@/lib/site-urls'

const UPGRADE_COMMAND = 'docker compose pull && docker compose up -d'

function formatStars(stars: number): string {
	return stars >= 1000 ? `${(stars / 1000).toFixed(1)}k` : String(stars)
}

/**
 * S9 Open source + deploy (§6.1): AGPL badge + live star count (hidden when
 * the build-time fetch failed), deploy card with compose/upgrade tabs.
 * The "≤ 10 minutes" checklist item is intentionally omitted — unmeasured.
 */
export function OssSection() {
	return (
		<Section>
			<div className="grid items-start gap-12 lg:grid-cols-2 [&>*]:min-w-0">
				<div>
					<SectionHeading
						eyebrow={mt('landing.oss.eyebrow')}
						title={mt('landing.oss.title')}
						lede={mt('landing.oss.lede')}
					/>
					<div className="mt-6 flex flex-wrap items-center gap-3">
						<Badge tone="outline" className="font-mono text-xs">
							AGPL-3.0
						</Badge>
						{repoStats.stars ? (
							<a
								href={repo()}
								target="_blank"
								rel="noreferrer"
								className="tnum inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
							>
								<Star className="size-3.5" aria-hidden />
								{formatStars(repoStats.stars)} {mt('landing.oss.stars')}
							</a>
						) : null}
					</div>
				</div>

				<div className="rounded-xl border border-hairline bg-card">
					<Tabs defaultValue="docker">
						<div className="flex items-center justify-between border-b border-hairline px-4 pt-3">
							<TabsList>
								<TabsTrigger value="docker">{mt('landing.oss.deploy.docker')}</TabsTrigger>
								<TabsTrigger value="upgrade">{mt('landing.oss.deploy.upgrade')}</TabsTrigger>
							</TabsList>
						</div>
						<TabsContent value="docker" className="p-4">
							<CommandBlock command={INSTALL_COMMAND} />
						</TabsContent>
						<TabsContent value="upgrade" className="p-4">
							<CommandBlock command={UPGRADE_COMMAND} />
						</TabsContent>
					</Tabs>
					<ul className="space-y-2 border-t border-hairline px-4 py-3.5">
						<CheckItem>{mt('landing.oss.check.hardware')}</CheckItem>
						<CheckItem>{mt('landing.oss.check.wizard')}</CheckItem>
						<CheckItem>{mt('landing.oss.check.backups')}</CheckItem>
					</ul>
					<p className="border-t border-hairline px-4 py-3.5 text-sm text-muted-foreground">
						{mt('landing.oss.cloud-bridge')}{' '}
						<a href="/pricing" className="font-medium text-brand-ink hover:underline">
							→
						</a>
					</p>
				</div>
			</div>
		</Section>
	)
}

function CheckItem({ children }: { readonly children: React.ReactNode }) {
	return (
		<li className="flex items-center gap-2 text-sm text-muted-foreground">
			<Check className="size-3.5 text-success" aria-hidden />
			{children}
		</li>
	)
}

function CommandBlock({ command }: { readonly command: string }) {
	const [copied, setCopied] = useState(false)
	const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

	useEffect(() => {
		return () => {
			if (timeoutRef.current) clearTimeout(timeoutRef.current)
		}
	}, [])

	const copy = useCallback(async () => {
		try {
			await navigator.clipboard.writeText(command)
		} catch {
			// clipboard can be denied — the command is visible regardless
		}
		setCopied(true)
		if (timeoutRef.current) clearTimeout(timeoutRef.current)
		timeoutRef.current = setTimeout(() => setCopied(false), 2000)
	}, [command])

	return (
		<div className="flex items-start gap-2">
			<pre
				tabIndex={0}
				className="min-w-0 flex-1 overflow-x-auto rounded-md bg-muted p-3 font-mono text-xs leading-relaxed text-muted-foreground"
			>
				{command}
			</pre>
			<button
				type="button"
				onClick={copy}
				aria-label={mt('landing.oss.deploy.copy')}
				className="inline-flex size-8 shrink-0 items-center justify-center rounded-md border border-hairline text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
			>
				{copied ? (
					<Check className="size-3.5 text-success" aria-hidden />
				) : (
					<Copy className="size-3.5" aria-hidden />
				)}
			</button>
			<span aria-live="polite" className="sr-only">
				{copied ? mt('cta.copied') : ''}
			</span>
		</div>
	)
}

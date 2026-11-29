/**
 * Import strip (plan §6.1 S2): real importer sources only — no fake customer
 * logos. Names are proper nouns (constants, not catalog strings); each links
 * its docs guide. Slugs feed docs(`/import/<slug>`).
 */
export interface Importer {
	readonly slug: string
	readonly name: string
}

export const IMPORTERS: readonly Importer[] = [
	{ slug: 'linear', name: 'Linear' },
	{ slug: 'github-issues', name: 'GitHub Issues' },
	{ slug: 'jira', name: 'Jira' },
	{ slug: 'notion', name: 'Notion' },
	{ slug: 'slack', name: 'Slack' },
	{ slug: 'markdown', name: 'Markdown' }
]

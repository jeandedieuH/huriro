import type { MarketingMessageId } from '@huriro/i18n/marketing'

/**
 * Features page content (§6.2): one section per capability area. Structures
 * hold message ids — never raw copy. `status` drives Beta / Coming soon
 * badges automatically; everything is `available` unless the roadmap says
 * otherwise (truthfulness: beta and soon are never presented as shipped).
 */

export const FEATURE_STATUS = {
	available: 'available',
	beta: 'beta',
	soon: 'soon'
} as const

export type FeatureStatus = (typeof FEATURE_STATUS)[keyof typeof FEATURE_STATUS]

export type Persona = 'engineering' | 'product' | 'design' | 'support' | 'admins'

export const PERSONAS: readonly Persona[] = ['engineering', 'product', 'design', 'support', 'admins']

export function isPersona(value: unknown): value is Persona {
	return typeof value === 'string' && (PERSONAS as readonly string[]).includes(value)
}

export interface FeatureCapability {
	readonly titleId: MarketingMessageId
	readonly lineId: MarketingMessageId
	readonly status: FeatureStatus
	/** personas this capability matters most to — highlighted when that persona is selected */
	readonly personas?: readonly Persona[] | undefined
}

export interface Hotspot {
	readonly titleId: MarketingMessageId
	readonly bodyId: MarketingMessageId
	/** percentage position over the visual */
	readonly x: number
	readonly y: number
}

export type FeatureVisual =
	| 'tasks'
	| 'docs'
	| 'chat'
	| 'inbox'
	| 'agents'
	| 'search'
	| 'automations'
	| 'mobile'
	| 'security'

export interface FeatureSection {
	readonly id: string
	readonly eyebrowId: MarketingMessageId
	readonly titleId: MarketingMessageId
	readonly ledeId: MarketingMessageId
	readonly visual: FeatureVisual
	readonly hotspots: readonly Hotspot[]
	readonly capabilities: readonly FeatureCapability[]
}

const available = FEATURE_STATUS.available
const beta = FEATURE_STATUS.beta
const soon = FEATURE_STATUS.soon

function caps(
	section: string,
	count: number,
	statuses: Record<number, FeatureStatus> = {},
	personas: Record<number, readonly Persona[]> = {}
): readonly FeatureCapability[] {
	return Array.from({ length: count }, (_, i) => ({
		titleId: `features.${section}.cap${i + 1}.title` as MarketingMessageId,
		lineId: `features.${section}.cap${i + 1}.line` as MarketingMessageId,
		status: statuses[i + 1] ?? available,
		personas: personas[i + 1]
	}))
}

function spots(section: string, positions: readonly (readonly [number, number])[]): readonly Hotspot[] {
	return positions.map(([x, y], i) => ({
		titleId: `features.${section}.h${i + 1}.title` as MarketingMessageId,
		bodyId: `features.${section}.h${i + 1}.body` as MarketingMessageId,
		x,
		y
	}))
}

export const FEATURE_SECTIONS: readonly FeatureSection[] = [
	{
		id: 'tasks',
		eyebrowId: 'features.tasks.eyebrow',
		titleId: 'features.tasks.title',
		ledeId: 'features.tasks.lede',
		visual: 'tasks',
		hotspots: spots('tasks', [
			[70, 16],
			[72, 27],
			[94, 16]
		]),
		capabilities: caps(
			'tasks',
			4,
			{},
			{ 1: ['engineering'], 2: ['engineering', 'design'], 3: ['product'], 4: ['product', 'support'] }
		)
	},
	{
		id: 'docs',
		eyebrowId: 'features.docs.eyebrow',
		titleId: 'features.docs.title',
		ledeId: 'features.docs.lede',
		visual: 'docs',
		hotspots: spots('docs', [
			[93, 13],
			[97, 55],
			[85, 44]
		]),
		capabilities: caps('docs', 4, {}, { 1: ['design', 'product'], 4: ['engineering'] })
	},
	{
		id: 'chat',
		eyebrowId: 'features.chat.eyebrow',
		titleId: 'features.chat.title',
		ledeId: 'features.chat.lede',
		visual: 'chat',
		hotspots: spots('chat', [
			[42, 67],
			[53, 42],
			[90, 16]
		]),
		capabilities: caps('chat', 4, {}, { 3: ['support'], 4: ['design'] })
	},
	{
		id: 'inbox',
		eyebrowId: 'features.inbox.eyebrow',
		titleId: 'features.inbox.title',
		ledeId: 'features.inbox.lede',
		visual: 'inbox',
		hotspots: spots('inbox', [
			[95, 14],
			[97, 33],
			[98, 56]
		]),
		capabilities: caps('inbox', 4, {}, { 1: ['support'], 2: ['support'], 4: ['support', 'product'] })
	},
	{
		id: 'agents',
		eyebrowId: 'features.agents.eyebrow',
		titleId: 'features.agents.title',
		ledeId: 'features.agents.lede',
		visual: 'agents',
		hotspots: spots('agents', [
			[94, 62],
			[96, 16],
			[78, 88]
		]),
		capabilities: caps(
			'agents',
			4,
			{},
			{ 1: ['admins'], 2: ['admins', 'product'], 3: ['admins'], 4: ['engineering'] }
		)
	},
	{
		id: 'search',
		eyebrowId: 'features.search.eyebrow',
		titleId: 'features.search.title',
		ledeId: 'features.search.lede',
		visual: 'search',
		hotspots: spots('search', [
			[99, 31],
			[93, 12],
			[99, 82]
		]),
		capabilities: caps('search', 4, {}, { 3: ['engineering', 'product'] })
	},
	{
		id: 'automations',
		eyebrowId: 'features.automations.eyebrow',
		titleId: 'features.automations.title',
		ledeId: 'features.automations.lede',
		visual: 'automations',
		hotspots: spots('automations', [
			[96, 20],
			[96, 39],
			[98, 64]
		]),
		// automations ship as beta (§6.2) — badged automatically
		capabilities: caps(
			'automations',
			4,
			{ 1: beta, 2: beta, 3: beta, 4: beta },
			{ 1: ['support', 'admins'], 2: ['support'] }
		)
	},
	{
		id: 'mobile',
		eyebrowId: 'features.mobile.eyebrow',
		titleId: 'features.mobile.title',
		ledeId: 'features.mobile.lede',
		visual: 'mobile',
		hotspots: spots('mobile', [
			[63, 70],
			[65, 27],
			[67, 87]
		]),
		// per §6.2: apps + offline/push are beta, PWA available, desktop app soon
		capabilities: caps('mobile', 4, { 1: beta, 2: beta, 3: available, 4: soon }, { 1: ['support', 'design'] })
	},
	{
		id: 'security',
		eyebrowId: 'features.security.eyebrow',
		titleId: 'features.security.title',
		ledeId: 'features.security.lede',
		visual: 'security',
		hotspots: spots('security', [
			[83, 28],
			[49, 15],
			[83, 71]
		]),
		capabilities: caps(
			'security',
			5,
			{ 5: soon },
			{ 1: ['admins'], 2: ['admins'], 3: ['admins'], 4: ['admins'] }
		)
	}
]

/** Sub-nav order — integrations and deploy are simpler bands, not FeatureSections. */
export const FEATURE_NAV_IDS = [
	'tasks',
	'docs',
	'chat',
	'inbox',
	'agents',
	'search',
	'automations',
	'mobile',
	'security',
	'integrations',
	'deploy'
] as const

export type FeatureNavId = (typeof FEATURE_NAV_IDS)[number]

// ——— integrations grid ———

export interface IntegrationEntry {
	readonly name: string
	readonly href?: string
}

export interface IntegrationGroup {
	readonly titleId: MarketingMessageId
	readonly entries: readonly IntegrationEntry[]
}

export const INTEGRATION_GROUPS: readonly IntegrationGroup[] = [
	{
		titleId: 'features.integrations.importers',
		entries: [
			{ name: 'Linear', href: '/import/linear' },
			{ name: 'GitHub Issues', href: '/import/github-issues' },
			{ name: 'Jira', href: '/import/jira' },
			{ name: 'Notion', href: '/import/notion' },
			{ name: 'Slack', href: '/import/slack' },
			{ name: 'Markdown', href: '/import/markdown' }
		]
	},
	{
		titleId: 'features.integrations.mail',
		entries: [{ name: 'Gmail' }, { name: 'Microsoft 365' }, { name: 'IMAP' }]
	},
	{
		titleId: 'features.integrations.ai',
		entries: [{ name: 'OpenAI' }, { name: 'Anthropic' }, { name: 'Ollama' }]
	}
]

// ——— works-with cross-links ———

export interface WorksWithRow {
	readonly id: MarketingMessageId
	readonly sectionIds: readonly string[]
}

export const WORKS_WITH: readonly WorksWithRow[] = [
	{ id: 'features.works.inbox-to-issue', sectionIds: ['inbox', 'tasks'] },
	{ id: 'features.works.issue-to-doc', sectionIds: ['tasks', 'docs'] },
	{ id: 'features.works.chat-to-issue', sectionIds: ['chat', 'tasks'] },
	{ id: 'features.works.doc-to-thread', sectionIds: ['docs', 'chat'] }
]

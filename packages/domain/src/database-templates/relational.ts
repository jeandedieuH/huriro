import type { DatabaseTemplateDef } from './types'

/**
 * 3 paired relational database kits showcasing live Relations, Rollups, Formulas,
 * self-dependencies, and multi-view dashboards.
 */
export const RELATIONAL_DATABASE_TEMPLATES: readonly DatabaseTemplateDef[] = [
	{
		id: 'sales-crm',
		title: 'Sales CRM (Companies ↔ Deals)',
		icon: '💼',
		category: 'sales',
		description:
			'Two linked tables connecting Accounts with Deals, live Weighted Value formula, and Pipeline rollups.',
		featured: true,
		capabilities: ['Relations & Rollups', 'Formulas', 'Board', 'Calendar', 'Table'],
		primaryTableKey: 'deals',
		tables: [
			{
				key: 'companies',
				title: 'Companies',
				icon: '🏢',
				properties: [
					{ key: 'name', name: 'Company', propType: 'title' },
					{
						key: 'segment',
						name: 'Segment',
						propType: 'select',
						config: { options: ['Enterprise', 'Mid-Market', 'Startup'] }
					},
					{ key: 'website', name: 'Website', propType: 'url' },
					{ key: 'region', name: 'Region', propType: 'select', config: { options: ['NA', 'EMEA', 'APAC'] } },
					{
						key: 'deals',
						name: 'Deals',
						propType: 'relation',
						config: { targetType: 'database', targetTableKey: 'deals' }
					},
					{
						key: 'dealCount',
						name: 'Deal Count',
						propType: 'rollup',
						config: { relationPropertyKey: 'deals', aggregation: 'count' }
					},
					{
						key: 'totalPipeline',
						name: 'Total Pipeline',
						propType: 'rollup',
						config: { relationPropertyKey: 'deals', targetPropertyKey: 'amount', aggregation: 'sum' }
					}
				],
				views: [
					{
						key: 'all-companies',
						name: 'All Companies',
						viewType: 'table',
						aggregations: { totalPipeline: 'sum', dealCount: 'sum' }
					},
					{ key: 'by-segment', name: 'By Segment', viewType: 'board', groupByPropertyKey: 'segment' }
				],
				sampleRows: [
					{
						key: 'co-acme',
						title: 'Acme Corp',
						cells: {
							segment: { kind: 'select', value: 'Enterprise' },
							website: { kind: 'text', value: 'https://acme.example' },
							region: { kind: 'select', value: 'NA' },
							deals: { kind: 'relation', rowKeys: ['deal-acme-exp', 'deal-acme-sso'] }
						},
						bodyMarkdown:
							'## Account Notes\n- Key sponsor: VP Operations\n- Interested in self-hosted deployment with SSO.'
					},
					{
						key: 'co-northwind',
						title: 'Northwind Labs',
						cells: {
							segment: { kind: 'select', value: 'Mid-Market' },
							website: { kind: 'text', value: 'https://northwind.example' },
							region: { kind: 'select', value: 'EMEA' },
							deals: { kind: 'relation', rowKeys: ['deal-nw-pilot'] }
						}
					},
					{
						key: 'co-solstice',
						title: 'Solstice Health',
						cells: {
							segment: { kind: 'select', value: 'Enterprise' },
							website: { kind: 'text', value: 'https://solstice.example' },
							region: { kind: 'select', value: 'NA' },
							deals: { kind: 'relation', rowKeys: ['deal-sol-annual'] }
						}
					}
				]
			},
			{
				key: 'deals',
				title: 'Sales Deals',
				icon: '💰',
				properties: [
					{ key: 'name', name: 'Deal Name', propType: 'title' },
					{
						key: 'company',
						name: 'Company',
						propType: 'relation',
						config: { targetType: 'database', targetTableKey: 'companies' }
					},
					{
						key: 'stage',
						name: 'Stage',
						propType: 'status',
						config: { options: ['Lead', 'Qualified', 'Proposal', 'Negotiation', 'Closed Won', 'Closed Lost'] }
					},
					{ key: 'amount', name: 'Amount', propType: 'number', config: { format: 'currency' } },
					{ key: 'probability', name: 'Probability %', propType: 'number', config: { format: 'percent' } },
					{
						key: 'weighted',
						name: 'Weighted Value',
						propType: 'formula',
						config: { formulaSource: 'round(prop("Amount") * prop("Probability %") / 100, 0)' }
					},
					{ key: 'closeDate', name: 'Close Date', propType: 'date' },
					{ key: 'contactEmail', name: 'Contact Email', propType: 'email' }
				],
				views: [
					{ key: 'pipeline-board', name: 'Pipeline Board', viewType: 'board', groupByPropertyKey: 'stage' },
					{
						key: 'all-deals',
						name: 'All Deals',
						viewType: 'table',
						sorts: [{ propertyKey: 'weighted', direction: 'desc' }],
						aggregations: { amount: 'sum', weighted: 'sum' }
					},
					{
						key: 'close-calendar',
						name: 'Close Calendar',
						viewType: 'calendar',
						datePropertyKey: 'closeDate'
					}
				],
				sampleRows: [
					{
						key: 'deal-acme-exp',
						title: 'Acme Global Workspace Rollout',
						cells: {
							company: { kind: 'relation', rowKeys: ['co-acme'] },
							stage: { kind: 'select', value: 'Proposal' },
							amount: { kind: 'number', value: 48000 },
							probability: { kind: 'number', value: 65 },
							closeDate: { kind: 'relativeDate', offsetDays: 14 },
							contactEmail: { kind: 'text', value: 'ops@acme.example' }
						},
						bodyMarkdown:
							'## Discovery Summary\n- Consolidating 3 tools for 150 seats.\n- Security questionnaire returned green.'
					},
					{
						key: 'deal-acme-sso',
						title: 'Acme SSO & Audit Add-on',
						cells: {
							company: { kind: 'relation', rowKeys: ['co-acme'] },
							stage: { kind: 'select', value: 'Qualified' },
							amount: { kind: 'number', value: 12000 },
							probability: { kind: 'number', value: 40 },
							closeDate: { kind: 'relativeDate', offsetDays: 28 },
							contactEmail: { kind: 'text', value: 'it@acme.example' }
						}
					},
					{
						key: 'deal-nw-pilot',
						title: 'Northwind Engineering Pilot',
						cells: {
							company: { kind: 'relation', rowKeys: ['co-northwind'] },
							stage: { kind: 'select', value: 'Negotiation' },
							amount: { kind: 'number', value: 24000 },
							probability: { kind: 'number', value: 85 },
							closeDate: { kind: 'relativeDate', offsetDays: 5 },
							contactEmail: { kind: 'text', value: 'cto@northwind.example' }
						}
					},
					{
						key: 'deal-sol-annual',
						title: 'Solstice Annual Self-Host License',
						cells: {
							company: { kind: 'relation', rowKeys: ['co-solstice'] },
							stage: { kind: 'select', value: 'Closed Won' },
							amount: { kind: 'number', value: 62000 },
							probability: { kind: 'number', value: 100 },
							closeDate: { kind: 'relativeDate', offsetDays: -4 },
							contactEmail: { kind: 'text', value: 'procurement@solstice.example' }
						}
					}
				]
			}
		]
	},
	{
		id: 'okr-tracker',
		title: 'Company OKRs (Objectives ↔ Key Results)',
		icon: '🎯',
		category: 'strategy',
		description:
			'Align quarterly Objectives with measurable Key Results, auto-calculated Progress %, and Health status.',
		featured: true,
		capabilities: ['Relations & Rollups', 'Formulas', 'Board', 'Table'],
		primaryTableKey: 'objectives',
		tables: [
			{
				key: 'objectives',
				title: 'Objectives',
				icon: '🧭',
				properties: [
					{ key: 'name', name: 'Objective', propType: 'title' },
					{
						key: 'quarter',
						name: 'Quarter',
						propType: 'select',
						config: { options: ['Q1 2027', 'Q2 2027', 'Q3 2027'] }
					},
					{
						key: 'team',
						name: 'Team',
						propType: 'select',
						config: { options: ['Company', 'Product', 'Engineering', 'GTM'] }
					},
					{
						key: 'keyResults',
						name: 'Key Results',
						propType: 'relation',
						config: { targetType: 'database', targetTableKey: 'keyResults' }
					},
					{
						key: 'krCount',
						name: 'KR Count',
						propType: 'rollup',
						config: { relationPropertyKey: 'keyResults', aggregation: 'count' }
					},
					{
						key: 'avgProgress',
						name: 'Avg Progress %',
						propType: 'rollup',
						config: {
							relationPropertyKey: 'keyResults',
							targetPropertyKey: 'progressPct',
							aggregation: 'avg'
						}
					}
				],
				views: [
					{
						key: 'okr-table',
						name: 'All Objectives',
						viewType: 'table',
						aggregations: { avgProgress: 'avg', krCount: 'sum' }
					},
					{ key: 'okr-board', name: 'By Team', viewType: 'board', groupByPropertyKey: 'team' }
				],
				sampleRows: [
					{
						key: 'obj-activation',
						title: 'Accelerate new workspace activation',
						cells: {
							quarter: { kind: 'select', value: 'Q1 2027' },
							team: { kind: 'select', value: 'Product' },
							keyResults: { kind: 'relation', rowKeys: ['kr-1', 'kr-2'] }
						},
						bodyMarkdown:
							'## Why this matters\nNew teams should feel the full power of Docs, Whiteboards, and Databases on Day 1.'
					},
					{
						key: 'obj-enterprise',
						title: 'Win enterprise self-hosted adoption',
						cells: {
							quarter: { kind: 'select', value: 'Q1 2027' },
							team: { kind: 'select', value: 'GTM' },
							keyResults: { kind: 'relation', rowKeys: ['kr-3'] }
						}
					}
				]
			},
			{
				key: 'keyResults',
				title: 'Key Results',
				icon: '📈',
				properties: [
					{ key: 'name', name: 'Key Result', propType: 'title' },
					{
						key: 'objective',
						name: 'Objective',
						propType: 'relation',
						config: { targetType: 'database', targetTableKey: 'objectives' }
					},
					{ key: 'current', name: 'Current', propType: 'number', config: { format: 'number' } },
					{ key: 'target', name: 'Target', propType: 'number', config: { format: 'number' } },
					{
						key: 'progressPct',
						name: 'Progress %',
						propType: 'formula',
						config: {
							formulaSource:
								'if(prop("Target") > 0, round(min(100, prop("Current") / prop("Target") * 100), 1), 0)'
						}
					},
					{
						key: 'health',
						name: 'Health',
						propType: 'formula',
						config: {
							formulaSource:
								'ifs(prop("Progress %") >= 75, "On Track", prop("Progress %") >= 40, "At Risk", true, "Behind")'
						}
					},
					{ key: 'dueDate', name: 'Check-In Due', propType: 'date' }
				],
				views: [
					{
						key: 'kr-table',
						name: 'All Key Results',
						viewType: 'table',
						aggregations: { progressPct: 'avg' }
					},
					{ key: 'kr-calendar', name: 'Check-In Calendar', viewType: 'calendar', datePropertyKey: 'dueDate' }
				],
				sampleRows: [
					{
						key: 'kr-1',
						title: 'Lift template adoption from 18% to 45%',
						cells: {
							objective: { kind: 'relation', rowKeys: ['obj-activation'] },
							current: { kind: 'number', value: 36 },
							target: { kind: 'number', value: 45 },
							dueDate: { kind: 'relativeDate', offsetDays: 21 }
						}
					},
					{
						key: 'kr-2',
						title: 'Cut median time-to-first-doc under 2 minutes',
						cells: {
							objective: { kind: 'relation', rowKeys: ['obj-activation'] },
							current: { kind: 'number', value: 55 },
							target: { kind: 'number', value: 100 },
							dueDate: { kind: 'relativeDate', offsetDays: 35 }
						}
					},
					{
						key: 'kr-3',
						title: 'Close 12 enterprise self-hosted pilots',
						cells: {
							objective: { kind: 'relation', rowKeys: ['obj-enterprise'] },
							current: { kind: 'number', value: 4 },
							target: { kind: 'number', value: 12 },
							dueDate: { kind: 'relativeDate', offsetDays: 45 }
						}
					}
				]
			}
		]
	},
	{
		id: 'projects-deliverables',
		title: 'Project Portfolio (Projects ↔ Deliverables)',
		icon: '🗂️',
		category: 'product',
		description:
			'Portfolio tracker linked to task deliverables with self-dependencies, % Complete rollup, and Timeline.',
		featured: true,
		capabilities: ['Relations & Rollups', 'Formulas', 'Timeline', 'Self-Dependencies'],
		primaryTableKey: 'projects',
		tables: [
			{
				key: 'projects',
				title: 'Projects',
				icon: '📦',
				properties: [
					{ key: 'name', name: 'Project', propType: 'title' },
					{
						key: 'status',
						name: 'Status',
						propType: 'status',
						config: { options: ['Planning', 'Active', 'Blocked', 'Shipped'] }
					},
					{ key: 'window', name: 'Schedule', propType: 'date' },
					{
						key: 'deliverables',
						name: 'Deliverables',
						propType: 'relation',
						config: { targetType: 'database', targetTableKey: 'deliverables' }
					},
					{
						key: 'completedPct',
						name: 'Completed %',
						propType: 'rollup',
						config: {
							relationPropertyKey: 'deliverables',
							targetPropertyKey: 'done',
							aggregation: 'percent_checked'
						}
					},
					{
						key: 'totalHours',
						name: 'Est. Hours',
						propType: 'rollup',
						config: { relationPropertyKey: 'deliverables', targetPropertyKey: 'hours', aggregation: 'sum' }
					}
				],
				views: [
					{ key: 'portfolio-timeline', name: 'Timeline', viewType: 'timeline', datePropertyKey: 'window' },
					{
						key: 'portfolio-table',
						name: 'Overview Table',
						viewType: 'table',
						aggregations: { totalHours: 'sum' }
					},
					{ key: 'portfolio-board', name: 'By Status', viewType: 'board', groupByPropertyKey: 'status' }
				],
				sampleRows: [
					{
						key: 'prj-templates',
						title: 'Unified Template System v1',
						cells: {
							status: { kind: 'select', value: 'Active' },
							window: { kind: 'relativeDate', offsetDays: -5, endOffsetDays: 20 },
							deliverables: { kind: 'relation', rowKeys: ['dlv-schema', 'dlv-gallery', 'dlv-qa'] }
						}
					},
					{
						key: 'prj-mobile',
						title: 'Mobile Offline Parity',
						cells: {
							status: { kind: 'select', value: 'Planning' },
							window: { kind: 'relativeDate', offsetDays: 12, endOffsetDays: 45 },
							deliverables: { kind: 'relation', rowKeys: ['dlv-sqlite'] }
						}
					}
				]
			},
			{
				key: 'deliverables',
				title: 'Deliverables',
				icon: '✅',
				properties: [
					{ key: 'name', name: 'Deliverable', propType: 'title' },
					{
						key: 'project',
						name: 'Project',
						propType: 'relation',
						config: { targetType: 'database', targetTableKey: 'projects' }
					},
					{
						key: 'blockedBy',
						name: 'Blocked By',
						propType: 'relation',
						config: { targetType: 'database', targetTableKey: 'self' }
					},
					{ key: 'done', name: 'Done', propType: 'checkbox' },
					{ key: 'hours', name: 'Hours', propType: 'number', config: { format: 'number' } },
					{ key: 'dueDate', name: 'Due Date', propType: 'date' },
					{
						key: 'overdue',
						name: 'Overdue?',
						propType: 'formula',
						config: {
							formulaSource:
								'if(and(not(prop("Done")), dateBetween(prop("Due Date"), today(), "days") < 0), "Overdue", "OK")'
						}
					}
				],
				views: [
					{
						key: 'dlv-timeline',
						name: 'Dependencies Timeline',
						viewType: 'timeline',
						datePropertyKey: 'dueDate',
						dependencyPropertyKey: 'blockedBy'
					},
					{
						key: 'dlv-table',
						name: 'All Deliverables',
						viewType: 'table',
						aggregations: { done: 'percent_checked', hours: 'sum' }
					}
				],
				sampleRows: [
					{
						key: 'dlv-schema',
						title: 'Migration & contract schemas',
						cells: {
							project: { kind: 'relation', rowKeys: ['prj-templates'] },
							done: { kind: 'boolean', value: true },
							hours: { kind: 'number', value: 8 },
							dueDate: { kind: 'relativeDate', offsetDays: -2 }
						}
					},
					{
						key: 'dlv-gallery',
						title: 'Split-pane gallery UI',
						cells: {
							project: { kind: 'relation', rowKeys: ['prj-templates'] },
							blockedBy: { kind: 'relation', rowKeys: ['dlv-schema'] },
							done: { kind: 'boolean', value: false },
							hours: { kind: 'number', value: 16 },
							dueDate: { kind: 'relativeDate', offsetDays: 7 }
						}
					},
					{
						key: 'dlv-qa',
						title: 'Bundle gate & a11y QA',
						cells: {
							project: { kind: 'relation', rowKeys: ['prj-templates'] },
							blockedBy: { kind: 'relation', rowKeys: ['dlv-gallery'] },
							done: { kind: 'boolean', value: false },
							hours: { kind: 'number', value: 6 },
							dueDate: { kind: 'relativeDate', offsetDays: 14 }
						}
					},
					{
						key: 'dlv-sqlite',
						title: 'SQLite template cache sync',
						cells: {
							project: { kind: 'relation', rowKeys: ['prj-mobile'] },
							done: { kind: 'boolean', value: false },
							hours: { kind: 'number', value: 12 },
							dueDate: { kind: 'relativeDate', offsetDays: 25 }
						}
					}
				]
			}
		]
	}
]

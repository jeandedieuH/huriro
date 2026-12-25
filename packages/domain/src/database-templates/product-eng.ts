import type { DatabaseTemplateDef } from './types'

/** 6 Product & Engineering single-table databases with real formulas, filters, and multi-views. */
export const PRODUCT_ENG_DATABASE_TEMPLATES: readonly DatabaseTemplateDef[] = [
	{
		id: 'product-roadmap',
		title: 'Product Roadmap (RICE Scoring)',
		icon: '🗺️',
		category: 'product',
		description:
			'Prioritize initiatives with an automatic RICE Score formula, status Board, and Gantt Timeline.',
		featured: true,
		capabilities: ['Formulas', 'Timeline', 'Board', 'Table'],
		primaryTableKey: 'roadmap',
		tables: [
			{
				key: 'roadmap',
				title: 'Product Roadmap',
				icon: '🗺️',
				properties: [
					{ key: 'name', name: 'Initiative', propType: 'title' },
					{
						key: 'status',
						name: 'Status',
						propType: 'status',
						config: { options: ['Discovery', 'Planned', 'In Progress', 'Shipped'] }
					},
					{ key: 'reach', name: 'Reach', propType: 'number', config: { format: 'number' } },
					{ key: 'impact', name: 'Impact (1-3)', propType: 'number', config: { format: 'number' } },
					{ key: 'confidence', name: 'Confidence %', propType: 'number', config: { format: 'percent' } },
					{ key: 'effort', name: 'Effort (wks)', propType: 'number', config: { format: 'number' } },
					{
						key: 'rice',
						name: 'RICE Score',
						propType: 'formula',
						config: {
							formulaSource:
								'if(prop("Effort (wks)") > 0, round((prop("Reach") * prop("Impact (1-3)") * (prop("Confidence %") / 100)) / prop("Effort (wks)"), 1), 0)'
						}
					},
					{ key: 'window', name: 'Timeline', propType: 'date' }
				],
				views: [
					{
						key: 'table',
						name: 'Prioritized Table',
						viewType: 'table',
						sorts: [{ propertyKey: 'rice', direction: 'desc' }],
						aggregations: { rice: 'avg' }
					},
					{ key: 'board', name: 'By Status', viewType: 'board', groupByPropertyKey: 'status' },
					{ key: 'timeline', name: 'Roadmap Timeline', viewType: 'timeline', datePropertyKey: 'window' }
				],
				sampleRows: [
					{
						key: 'rm-1',
						title: 'Unified Template Gallery',
						cells: {
							status: { kind: 'select', value: 'In Progress' },
							reach: { kind: 'number', value: 1200 },
							impact: { kind: 'number', value: 3 },
							confidence: { kind: 'number', value: 90 },
							effort: { kind: 'number', value: 2 },
							window: { kind: 'relativeDate', offsetDays: -4, endOffsetDays: 14 }
						},
						bodyMarkdown:
							'## Goal\nShip 70 crafted templates across Docs, Whiteboards, Databases, and Starter Kits.'
					},
					{
						key: 'rm-2',
						title: 'Self-Hosted Backup Wizard',
						cells: {
							status: { kind: 'select', value: 'Planned' },
							reach: { kind: 'number', value: 450 },
							impact: { kind: 'number', value: 3 },
							confidence: { kind: 'number', value: 80 },
							effort: { kind: 'number', value: 3 },
							window: { kind: 'relativeDate', offsetDays: 10, endOffsetDays: 32 }
						}
					},
					{
						key: 'rm-3',
						title: 'Mobile Skia Whiteboard Zoom',
						cells: {
							status: { kind: 'select', value: 'Discovery' },
							reach: { kind: 'number', value: 600 },
							impact: { kind: 'number', value: 2 },
							confidence: { kind: 'number', value: 70 },
							effort: { kind: 'number', value: 2 },
							window: { kind: 'relativeDate', offsetDays: 20, endOffsetDays: 38 }
						}
					}
				]
			}
		]
	},
	{
		id: 'bug-issue-tracker',
		title: 'Bug & Issue Tracker',
		icon: '🐞',
		category: 'engineering',
		description:
			'Track defects with Severity, auto-calculated SLA Days Open formula, and filtered Open Triage list.',
		capabilities: ['Formulas', 'Filtered List', 'Board', 'Table'],
		primaryTableKey: 'bugs',
		tables: [
			{
				key: 'bugs',
				title: 'Bug Tracker',
				icon: '🐞',
				properties: [
					{ key: 'name', name: 'Summary', propType: 'title' },
					{
						key: 'status',
						name: 'Status',
						propType: 'status',
						config: { options: ['Triage', 'Investigating', 'Fix Ready', 'Resolved'] }
					},
					{
						key: 'severity',
						name: 'Severity',
						propType: 'select',
						config: { options: ['SEV-1', 'SEV-2', 'SEV-3', 'SEV-4'] }
					},
					{ key: 'reported', name: 'Reported Date', propType: 'date' },
					{
						key: 'daysOpen',
						name: 'Days Open',
						propType: 'formula',
						config: { formulaSource: 'max(0, dateBetween(today(), prop("Reported Date"), "days"))' }
					},
					{ key: 'repro', name: 'Reproducible', propType: 'checkbox' }
				],
				views: [
					{
						key: 'open-triage',
						name: 'Open Triage',
						viewType: 'list',
						filter: { kind: 'predicate', propertyKey: 'status', op: 'neq', value: 'Resolved' }
					},
					{ key: 'board', name: 'Bug Board', viewType: 'board', groupByPropertyKey: 'status' },
					{
						key: 'table',
						name: 'All Bugs',
						viewType: 'table',
						aggregations: { daysOpen: 'avg', repro: 'percent_checked' }
					}
				],
				sampleRows: [
					{
						key: 'bg-1',
						title: 'Board thumbnail clipping on wide frames',
						cells: {
							status: { kind: 'select', value: 'Investigating' },
							severity: { kind: 'select', value: 'SEV-3' },
							reported: { kind: 'relativeDate', offsetDays: -3 },
							repro: { kind: 'boolean', value: true }
						}
					},
					{
						key: 'bg-2',
						title: 'CSV export drops empty trailing column',
						cells: {
							status: { kind: 'select', value: 'Fix Ready' },
							severity: { kind: 'select', value: 'SEV-2' },
							reported: { kind: 'relativeDate', offsetDays: -6 },
							repro: { kind: 'boolean', value: true }
						}
					},
					{
						key: 'bg-3',
						title: 'Dark mode badge contrast warning',
						cells: {
							status: { kind: 'select', value: 'Resolved' },
							severity: { kind: 'select', value: 'SEV-4' },
							reported: { kind: 'relativeDate', offsetDays: -10 },
							repro: { kind: 'boolean', value: true }
						}
					}
				]
			}
		]
	},
	{
		id: 'feature-requests',
		title: 'Customer Feedback & Requests',
		icon: '💡',
		category: 'product',
		description:
			'Capture customer feedback with Upvotes, automatic Priority Score formula, and triage Board.',
		capabilities: ['Formulas', 'Board', 'Table'],
		primaryTableKey: 'requests',
		tables: [
			{
				key: 'requests',
				title: 'Feature Requests',
				icon: '💡',
				properties: [
					{ key: 'name', name: 'Request', propType: 'title' },
					{
						key: 'status',
						name: 'Status',
						propType: 'status',
						config: { options: ['New', 'Under Review', 'Planned', 'Shipped'] }
					},
					{ key: 'votes', name: 'Upvotes', propType: 'number', config: { format: 'number' } },
					{
						key: 'tier',
						name: 'Customer Tier',
						propType: 'select',
						config: { options: ['Enterprise', 'Pro', 'Free'] }
					},
					{
						key: 'priorityScore',
						name: 'Priority Score',
						propType: 'formula',
						config: {
							formulaSource:
								'prop("Upvotes") * ifs(prop("Customer Tier") == "Enterprise", 3, prop("Customer Tier") == "Pro", 2, true, 1)'
						}
					}
				],
				views: [
					{
						key: 'top',
						name: 'Top Requests',
						viewType: 'table',
						sorts: [{ propertyKey: 'priorityScore', direction: 'desc' }],
						aggregations: { votes: 'sum' }
					},
					{ key: 'board', name: 'By Status', viewType: 'board', groupByPropertyKey: 'status' }
				],
				sampleRows: [
					{
						key: 'fr-1',
						title: 'Workspace custom database templates',
						cells: {
							status: { kind: 'select', value: 'Planned' },
							votes: { kind: 'number', value: 42 },
							tier: { kind: 'select', value: 'Enterprise' }
						}
					},
					{
						key: 'fr-2',
						title: 'Export whiteboard directly to PNG 2x',
						cells: {
							status: { kind: 'select', value: 'Under Review' },
							votes: { kind: 'number', value: 18 },
							tier: { kind: 'select', value: 'Pro' }
						}
					},
					{
						key: 'fr-3',
						title: 'Starter kit one-click workspace setup',
						cells: {
							status: { kind: 'select', value: 'Shipped' },
							votes: { kind: 'number', value: 31 },
							tier: { kind: 'select', value: 'Enterprise' }
						}
					}
				]
			}
		]
	},
	{
		id: 'sprint-backlog',
		title: 'Sprint & Engineering Backlog',
		icon: '⚡',
		category: 'engineering',
		description: 'Manage sprint tickets with Story Points sum aggregation, Status Board, and Velocity Table.',
		capabilities: ['Board', 'Aggregations', 'Table'],
		primaryTableKey: 'sprint',
		tables: [
			{
				key: 'sprint',
				title: 'Sprint Backlog',
				icon: '⚡',
				properties: [
					{ key: 'name', name: 'Story', propType: 'title' },
					{
						key: 'status',
						name: 'Status',
						propType: 'status',
						config: { options: ['To Do', 'In Progress', 'In Review', 'Done'] }
					},
					{ key: 'points', name: 'Story Points', propType: 'number', config: { format: 'number' } },
					{
						key: 'area',
						name: 'Area',
						propType: 'multi_select',
						config: { options: ['Backend', 'Web', 'Mobile', 'Docs'] }
					},
					{ key: 'due', name: 'Sprint End', propType: 'date' }
				],
				views: [
					{ key: 'board', name: 'Sprint Board', viewType: 'board', groupByPropertyKey: 'status' },
					{ key: 'table', name: 'All Stories', viewType: 'table', aggregations: { points: 'sum' } }
				],
				sampleRows: [
					{
						key: 'sp-1',
						title: 'Build SVG board preview renderer',
						cells: {
							status: { kind: 'select', value: 'Done' },
							points: { kind: 'number', value: 5 },
							area: { kind: 'multi_select', values: ['Web'] },
							due: { kind: 'relativeDate', offsetDays: 4 }
						}
					},
					{
						key: 'sp-2',
						title: 'Implement starter kit transaction',
						cells: {
							status: { kind: 'select', value: 'In Progress' },
							points: { kind: 'number', value: 8 },
							area: { kind: 'multi_select', values: ['Backend'] },
							due: { kind: 'relativeDate', offsetDays: 4 }
						}
					},
					{
						key: 'sp-3',
						title: 'Verify bundle gzip gate <= 200 KB',
						cells: {
							status: { kind: 'select', value: 'To Do' },
							points: { kind: 'number', value: 3 },
							area: { kind: 'multi_select', values: ['Web', 'Docs'] },
							due: { kind: 'relativeDate', offsetDays: 5 }
						}
					}
				]
			}
		]
	},
	{
		id: 'incident-log',
		title: 'Incident Response Log',
		icon: '🚨',
		category: 'engineering',
		description:
			'Track production incidents with Severity, automatic MTTR (hours) formula, Timeline, and Board.',
		capabilities: ['Formulas', 'Timeline', 'Board', 'Aggregations'],
		primaryTableKey: 'incidents',
		tables: [
			{
				key: 'incidents',
				title: 'Incident Log',
				icon: '🚨',
				properties: [
					{ key: 'name', name: 'Incident', propType: 'title' },
					{
						key: 'severity',
						name: 'Severity',
						propType: 'select',
						config: { options: ['SEV-1', 'SEV-2', 'SEV-3'] }
					},
					{
						key: 'status',
						name: 'Status',
						propType: 'status',
						config: { options: ['Active', 'Mitigated', 'Postmortem Open', 'Closed'] }
					},
					{ key: 'durationMins', name: 'Duration (min)', propType: 'number', config: { format: 'number' } },
					{
						key: 'mttrHrs',
						name: 'MTTR (hrs)',
						propType: 'formula',
						config: { formulaSource: 'round(prop("Duration (min)") / 60, 2)' }
					},
					{ key: 'date', name: 'Occurred', propType: 'date' }
				],
				views: [
					{
						key: 'table',
						name: 'Incident Log',
						viewType: 'table',
						aggregations: { mttrHrs: 'avg', durationMins: 'max' }
					},
					{ key: 'board', name: 'By Status', viewType: 'board', groupByPropertyKey: 'status' },
					{ key: 'timeline', name: 'Incident Timeline', viewType: 'timeline', datePropertyKey: 'date' }
				],
				sampleRows: [
					{
						key: 'inc-1',
						title: 'Elevated API 503 during CSV import',
						cells: {
							severity: { kind: 'select', value: 'SEV-2' },
							status: { kind: 'select', value: 'Postmortem Open' },
							durationMins: { kind: 'number', value: 28 },
							date: { kind: 'relativeDate', offsetDays: -3 }
						}
					},
					{
						key: 'inc-2',
						title: 'Valkey replica failover delay',
						cells: {
							severity: { kind: 'select', value: 'SEV-3' },
							status: { kind: 'select', value: 'Closed' },
							durationMins: { kind: 'number', value: 12 },
							date: { kind: 'relativeDate', offsetDays: -11 }
						}
					}
				]
			}
		]
	},
	{
		id: 'meeting-hub-db',
		title: 'Meeting Notes Hub',
		icon: '📅',
		category: 'meetings',
		description:
			'Searchable meeting archive with Calendar, chronological List, and structured Doc bodies inside every row.',
		capabilities: ['Calendar', 'List', 'Table', 'Row Doc Bodies'],
		primaryTableKey: 'meetings',
		tables: [
			{
				key: 'meetings',
				title: 'Meeting Notes',
				icon: '📅',
				properties: [
					{ key: 'name', name: 'Meeting', propType: 'title' },
					{
						key: 'type',
						name: 'Category',
						propType: 'select',
						config: { options: ['Weekly Sync', '1:1', 'Design Review', 'Retro', 'All-Hands'] }
					},
					{ key: 'date', name: 'Date', propType: 'date' },
					{ key: 'notesReady', name: 'Recap Shared', propType: 'checkbox' }
				],
				views: [
					{ key: 'calendar', name: 'Calendar', viewType: 'calendar', datePropertyKey: 'date' },
					{
						key: 'recent',
						name: 'Recent Meetings',
						viewType: 'list',
						sorts: [{ propertyKey: 'date', direction: 'desc' }]
					},
					{
						key: 'table',
						name: 'Archive Table',
						viewType: 'table',
						aggregations: { notesReady: 'percent_checked' }
					}
				],
				sampleRows: [
					{
						key: 'mt-1',
						title: 'Product & Engineering Sync',
						cells: {
							type: { kind: 'select', value: 'Weekly Sync' },
							date: { kind: 'relativeDate', offsetDays: 0 },
							notesReady: { kind: 'boolean', value: true }
						},
						bodyMarkdown:
							'## Agenda\n1. Template launch checklist\n2. Customer feedback summary\n\n## Actions\n- [ ] Confirm beta rollout date'
					},
					{
						key: 'mt-2',
						title: 'Design Critique — Gallery Preview',
						cells: {
							type: { kind: 'select', value: 'Design Review' },
							date: { kind: 'relativeDate', offsetDays: 2 },
							notesReady: { kind: 'boolean', value: false }
						}
					},
					{
						key: 'mt-3',
						title: 'Sprint 42 Retrospective',
						cells: {
							type: { kind: 'select', value: 'Retro' },
							date: { kind: 'relativeDate', offsetDays: 5 },
							notesReady: { kind: 'boolean', value: false }
						}
					}
				]
			}
		]
	}
]

import type { DatabaseTemplateDef } from './types'

/**
 * 8 AI Ops, Engineering, Support, Fundraising, Finance, Travel, Career, and Fitness databases.
 */
export const LIFE_FINANCE_AI_DATABASE_TEMPLATES: readonly DatabaseTemplateDef[] = [
	{
		id: 'ai-prompt-evals',
		title: 'AI Prompts & Eval Benchmarks',
		icon: '🤖',
		category: 'engineering',
		description:
			'Track model prompts, accuracy, latency, token cost, and auto-calculated Quality / Dollar efficiency score.',
		featured: true,
		capabilities: ['Formulas', 'Board', 'Aggregations'],
		primaryTableKey: 'evals',
		tables: [
			{
				key: 'evals',
				title: 'Prompt Evals',
				icon: '🤖',
				properties: [
					{ key: 'name', name: 'Prompt / Eval Suite', propType: 'title' },
					{
						key: 'status',
						name: 'Status',
						propType: 'status',
						config: { options: ['Draft', 'Benchmarking', 'Production', 'Archived'] }
					},
					{ key: 'accuracy', name: 'F1 Score %', propType: 'number', config: { format: 'percent' } },
					{ key: 'latencyMs', name: 'p95 Latency (ms)', propType: 'number', config: { format: 'number' } },
					{
						key: 'costPer1k',
						name: 'Cost / 1k Runs ($)',
						propType: 'number',
						config: { format: 'currency' }
					},
					{
						key: 'efficiency',
						name: 'Score / Dollar',
						propType: 'formula',
						config: {
							formulaSource:
								'if(prop("Cost / 1k Runs ($)") > 0, round(prop("F1 Score %") / prop("Cost / 1k Runs ($)"), 1), 0)'
						}
					}
				],
				views: [
					{
						key: 'table',
						name: 'Leaderboard',
						viewType: 'table',
						sorts: [{ propertyKey: 'accuracy', direction: 'desc' }],
						aggregations: { accuracy: 'avg', latencyMs: 'avg' }
					},
					{ key: 'board', name: 'By Stage', viewType: 'board', groupByPropertyKey: 'status' }
				],
				sampleRows: [
					{
						key: 'ev-1',
						title: 'Doc Summarizer v3 (Cited)',
						cells: {
							status: { kind: 'select', value: 'Production' },
							accuracy: { kind: 'number', value: 92 },
							latencyMs: { kind: 'number', value: 1450 },
							costPer1k: { kind: 'number', value: 3.4 }
						}
					},
					{
						key: 'ev-2',
						title: 'SQL Filter Generator v2',
						cells: {
							status: { kind: 'select', value: 'Benchmarking' },
							accuracy: { kind: 'number', value: 88 },
							latencyMs: { kind: 'number', value: 980 },
							costPer1k: { kind: 'number', value: 2.1 }
						}
					}
				]
			}
		]
	},
	{
		id: 'feature-flag-registry',
		title: 'Feature Flag Registry',
		icon: '🚩',
		category: 'engineering',
		description:
			'Track rollout percentages, environments, owners, and stale cleanup reminders across releases.',
		capabilities: ['Formulas', 'Board', 'Table'],
		primaryTableKey: 'flags',
		tables: [
			{
				key: 'flags',
				title: 'Feature Flags',
				icon: '🚩',
				properties: [
					{ key: 'name', name: 'Flag Key', propType: 'title' },
					{
						key: 'env',
						name: 'Rollout Stage',
						propType: 'status',
						config: { options: ['Dev', 'Internal', 'Beta', 'GA', 'Retire'] }
					},
					{ key: 'pct', name: 'Traffic %', propType: 'number', config: { format: 'percent' } },
					{ key: 'reviewDate', name: 'Cleanup Date', propType: 'date' },
					{
						key: 'cleanupStatus',
						name: 'Cleanup Status',
						propType: 'formula',
						config: {
							formulaSource:
								'if(dateBetween(prop("Cleanup Date"), today(), "days") < 0, "Stale — Remove", "Active")'
						}
					}
				],
				views: [
					{ key: 'board', name: 'By Stage', viewType: 'board', groupByPropertyKey: 'env' },
					{ key: 'table', name: 'All Flags', viewType: 'table' }
				],
				sampleRows: [
					{
						key: 'ff-1',
						title: 'template_gallery_v2',
						cells: {
							env: { kind: 'select', value: 'Beta' },
							pct: { kind: 'number', value: 25 },
							reviewDate: { kind: 'relativeDate', offsetDays: 20 }
						}
					},
					{
						key: 'ff-2',
						title: 'legacy_markdown_parser',
						cells: {
							env: { kind: 'select', value: 'Retire' },
							pct: { kind: 'number', value: 100 },
							reviewDate: { kind: 'relativeDate', offsetDays: -5 }
						}
					}
				]
			}
		]
	},
	{
		id: 'customer-support-desk',
		title: 'Customer Support & SLA Desk',
		icon: '🎧',
		category: 'hr-ops',
		description:
			'Triage support tickets with tiered SLA compliance formula, Filtered Open List, and Status Board.',
		capabilities: ['Formulas', 'Filtered List', 'Board', 'Aggregations'],
		primaryTableKey: 'tickets',
		tables: [
			{
				key: 'tickets',
				title: 'Support Tickets',
				icon: '🎧',
				properties: [
					{ key: 'name', name: 'Ticket', propType: 'title' },
					{
						key: 'status',
						name: 'Status',
						propType: 'status',
						config: { options: ['Open', 'Waiting', 'Escalated', 'Solved'] }
					},
					{
						key: 'tier',
						name: 'Tier',
						propType: 'select',
						config: { options: ['Enterprise', 'Pro', 'Free'] }
					},
					{ key: 'responseMins', name: 'Response (min)', propType: 'number', config: { format: 'number' } },
					{
						key: 'slaStatus',
						name: 'SLA Met?',
						propType: 'formula',
						config: {
							formulaSource:
								'if(prop("Response (min)") <= ifs(prop("Tier") == "Enterprise", 30, prop("Tier") == "Pro", 120, true, 480), "Met", "Breached")'
						}
					}
				],
				views: [
					{
						key: 'open',
						name: 'Open Queue',
						viewType: 'list',
						filter: { kind: 'predicate', propertyKey: 'status', op: 'neq', value: 'Solved' }
					},
					{ key: 'board', name: 'By Status', viewType: 'board', groupByPropertyKey: 'status' },
					{ key: 'table', name: 'SLA Report', viewType: 'table', aggregations: { responseMins: 'avg' } }
				],
				sampleRows: [
					{
						key: 'tk-1',
						title: 'SAML group mapping question',
						cells: {
							status: { kind: 'select', value: 'Open' },
							tier: { kind: 'select', value: 'Enterprise' },
							responseMins: { kind: 'number', value: 18 }
						}
					},
					{
						key: 'tk-2',
						title: 'Exporting board to PDF dark mode',
						cells: {
							status: { kind: 'select', value: 'Solved' },
							tier: { kind: 'select', value: 'Pro' },
							responseMins: { kind: 'number', value: 94 }
						}
					}
				]
			}
		]
	},
	{
		id: 'investor-fundraising-crm',
		title: 'Startup Fundraising CRM',
		icon: '🏦',
		category: 'finance-legal',
		description:
			'Manage VC & angel outreach with Weighted Commit formula, Stage Board, and Follow-Up Calendar.',
		featured: true,
		capabilities: ['Formulas', 'Board', 'Calendar', 'Aggregations'],
		primaryTableKey: 'investors',
		tables: [
			{
				key: 'investors',
				title: 'Fundraising Pipeline',
				icon: '🏦',
				properties: [
					{ key: 'name', name: 'Firm / Angel', propType: 'title' },
					{
						key: 'stage',
						name: 'Stage',
						propType: 'status',
						config: {
							options: ['Researching', 'Intro Requested', 'Partner Call', 'Diligence', 'Term Sheet', 'Passed']
						}
					},
					{ key: 'checkSize', name: 'Target Check', propType: 'number', config: { format: 'currency' } },
					{ key: 'prob', name: 'Confidence %', propType: 'number', config: { format: 'percent' } },
					{
						key: 'weighted',
						name: 'Weighted Commit',
						propType: 'formula',
						config: { formulaSource: 'round(prop("Target Check") * prop("Confidence %") / 100, 0)' }
					},
					{ key: 'followUp', name: 'Next Follow-Up', propType: 'date' }
				],
				views: [
					{ key: 'board', name: 'Fundraise Board', viewType: 'board', groupByPropertyKey: 'stage' },
					{ key: 'cal', name: 'Follow-Up Calendar', viewType: 'calendar', datePropertyKey: 'followUp' },
					{
						key: 'table',
						name: 'Commit Summary',
						viewType: 'table',
						aggregations: { checkSize: 'sum', weighted: 'sum' }
					}
				],
				sampleRows: [
					{
						key: 'vc-1',
						title: 'Redwood Seed Fund',
						cells: {
							stage: { kind: 'select', value: 'Diligence' },
							checkSize: { kind: 'number', value: 1500000 },
							prob: { kind: 'number', value: 65 },
							followUp: { kind: 'relativeDate', offsetDays: 2 }
						}
					},
					{
						key: 'vc-2',
						title: 'Founders Collective Angel',
						cells: {
							stage: { kind: 'select', value: 'Term Sheet' },
							checkSize: { kind: 'number', value: 250000 },
							prob: { kind: 'number', value: 90 },
							followUp: { kind: 'relativeDate', offsetDays: 1 }
						}
					}
				]
			}
		]
	},
	{
		id: 'trip-travel-budget',
		title: 'Trip Itinerary & Budget',
		icon: '✈️',
		category: 'personal',
		description:
			'Track bookings, estimated vs actual costs with Budget Diff formula, Timeline, and Calendar.',
		capabilities: ['Formulas', 'Timeline', 'Calendar', 'Aggregations'],
		primaryTableKey: 'bookings',
		tables: [
			{
				key: 'bookings',
				title: 'Trip Planner & Budget',
				icon: '✈️',
				properties: [
					{ key: 'name', name: 'Booking / Activity', propType: 'title' },
					{
						key: 'cat',
						name: 'Category',
						propType: 'select',
						config: { options: ['Flights', 'Lodging', 'Food', 'Activities', 'Transit'] }
					},
					{ key: 'planned', name: 'Budgeted', propType: 'number', config: { format: 'currency' } },
					{ key: 'actual', name: 'Actual', propType: 'number', config: { format: 'currency' } },
					{
						key: 'diff',
						name: 'Budget Diff',
						propType: 'formula',
						config: { formulaSource: 'prop("Budgeted") - prop("Actual")' }
					},
					{ key: 'booked', name: 'Booked', propType: 'checkbox' },
					{ key: 'dates', name: 'Dates', propType: 'date' }
				],
				views: [
					{
						key: 'table',
						name: 'Budget Breakdown',
						viewType: 'table',
						aggregations: { planned: 'sum', actual: 'sum', diff: 'sum', booked: 'percent_checked' }
					},
					{ key: 'timeline', name: 'Trip Timeline', viewType: 'timeline', datePropertyKey: 'dates' },
					{ key: 'cal', name: 'Calendar', viewType: 'calendar', datePropertyKey: 'dates' }
				],
				sampleRows: [
					{
						key: 'tr-1',
						title: 'Roundtrip Flights',
						cells: {
							cat: { kind: 'select', value: 'Flights' },
							planned: { kind: 'number', value: 780 },
							actual: { kind: 'number', value: 745 },
							booked: { kind: 'boolean', value: true },
							dates: { kind: 'relativeDate', offsetDays: 20, endOffsetDays: 26 }
						}
					},
					{
						key: 'tr-2',
						title: 'Alfama Boutique Loft (6 nights)',
						cells: {
							cat: { kind: 'select', value: 'Lodging' },
							planned: { kind: 'number', value: 1100 },
							actual: { kind: 'number', value: 1080 },
							booked: { kind: 'boolean', value: true },
							dates: { kind: 'relativeDate', offsetDays: 20, endOffsetDays: 26 }
						}
					}
				]
			}
		]
	},
	{
		id: 'job-hunt-tracker',
		title: 'Job Application Tracker',
		icon: '🧭',
		category: 'personal',
		description:
			'Organize roles from Saved to Offer with Stage Board, Interview Calendar, and Days Since Applied formula.',
		capabilities: ['Formulas', 'Board', 'Calendar'],
		primaryTableKey: 'applications',
		tables: [
			{
				key: 'applications',
				title: 'Job Applications',
				icon: '🧭',
				properties: [
					{ key: 'name', name: 'Company — Role', propType: 'title' },
					{
						key: 'stage',
						name: 'Stage',
						propType: 'status',
						config: { options: ['Saved', 'Applied', 'Screen', 'Onsite', 'Offer', 'Closed'] }
					},
					{ key: 'comp', name: 'Target Base', propType: 'number', config: { format: 'currency' } },
					{ key: 'appliedOn', name: 'Applied Date', propType: 'date' },
					{
						key: 'daysElapsed',
						name: 'Days Since Applied',
						propType: 'formula',
						config: { formulaSource: 'max(0, dateBetween(today(), prop("Applied Date"), "days"))' }
					}
				],
				views: [
					{ key: 'board', name: 'Pipeline Board', viewType: 'board', groupByPropertyKey: 'stage' },
					{ key: 'cal', name: 'Interview Calendar', viewType: 'calendar', datePropertyKey: 'appliedOn' },
					{ key: 'table', name: 'All Roles', viewType: 'table', aggregations: { comp: 'avg' } }
				],
				sampleRows: [
					{
						key: 'jh-1',
						title: 'Linear — Staff Product Engineer',
						cells: {
							stage: { kind: 'select', value: 'Onsite' },
							comp: { kind: 'number', value: 215000 },
							appliedOn: { kind: 'relativeDate', offsetDays: -12 }
						}
					},
					{
						key: 'jh-2',
						title: 'Vercel — Design Engineer',
						cells: {
							stage: { kind: 'select', value: 'Screen' },
							comp: { kind: 'number', value: 195000 },
							appliedOn: { kind: 'relativeDate', offsetDays: -5 }
						}
					}
				]
			}
		]
	},
	{
		id: 'subscription-bill-tracker',
		title: 'Subscriptions & Recurring Bills',
		icon: '💳',
		category: 'finance-legal',
		description:
			'Spot recurring spend leaks with auto-calculated Annualized Cost formula and Renewal Calendar.',
		capabilities: ['Formulas', 'Calendar', 'Aggregations'],
		primaryTableKey: 'bills',
		tables: [
			{
				key: 'bills',
				title: 'Recurring Bills',
				icon: '💳',
				properties: [
					{ key: 'name', name: 'Service', propType: 'title' },
					{
						key: 'category',
						name: 'Category',
						propType: 'select',
						config: { options: ['Software', 'Cloud', 'Media', 'Utilities', 'Health'] }
					},
					{ key: 'monthly', name: 'Monthly Cost', propType: 'number', config: { format: 'currency' } },
					{
						key: 'annual',
						name: 'Annualized Cost',
						propType: 'formula',
						config: { formulaSource: 'round(prop("Monthly Cost") * 12, 2)' }
					},
					{ key: 'renewal', name: 'Next Charge', propType: 'date' },
					{ key: 'keep', name: 'Keep?', propType: 'checkbox' }
				],
				views: [
					{
						key: 'table',
						name: 'Spend Summary',
						viewType: 'table',
						aggregations: { monthly: 'sum', annual: 'sum', keep: 'percent_checked' }
					},
					{ key: 'cal', name: 'Billing Calendar', viewType: 'calendar', datePropertyKey: 'renewal' }
				],
				sampleRows: [
					{
						key: 'sb-1',
						title: 'Domain & DNS Pro',
						cells: {
							category: { kind: 'select', value: 'Cloud' },
							monthly: { kind: 'number', value: 12 },
							renewal: { kind: 'relativeDate', offsetDays: 9 },
							keep: { kind: 'boolean', value: true }
						}
					},
					{
						key: 'sb-2',
						title: 'Unused Analytics Add-on',
						cells: {
							category: { kind: 'select', value: 'Software' },
							monthly: { kind: 'number', value: 49 },
							renewal: { kind: 'relativeDate', offsetDays: 4 },
							keep: { kind: 'boolean', value: false }
						}
					}
				]
			}
		]
	},
	{
		id: 'workout-fitness-log',
		title: 'Workout & Training Log',
		icon: '🏋️',
		category: 'personal',
		description:
			'Log sessions with automatic Total Volume formula (Sets × Reps × Weight), Muscle Group Board, and Calendar.',
		capabilities: ['Formulas', 'Board', 'Calendar', 'Aggregations'],
		primaryTableKey: 'workouts',
		tables: [
			{
				key: 'workouts',
				title: 'Training Log',
				icon: '🏋️',
				properties: [
					{ key: 'name', name: 'Exercise', propType: 'title' },
					{
						key: 'group',
						name: 'Focus',
						propType: 'select',
						config: { options: ['Push', 'Pull', 'Legs', 'Cardio', 'Core'] }
					},
					{ key: 'sets', name: 'Sets', propType: 'number', config: { format: 'number' } },
					{ key: 'reps', name: 'Reps', propType: 'number', config: { format: 'number' } },
					{ key: 'weight', name: 'Weight', propType: 'number', config: { format: 'number' } },
					{
						key: 'volume',
						name: 'Total Volume',
						propType: 'formula',
						config: { formulaSource: 'prop("Sets") * prop("Reps") * prop("Weight")' }
					},
					{ key: 'date', name: 'Date', propType: 'date' }
				],
				views: [
					{ key: 'cal', name: 'Workout Calendar', viewType: 'calendar', datePropertyKey: 'date' },
					{ key: 'board', name: 'By Focus', viewType: 'board', groupByPropertyKey: 'group' },
					{ key: 'table', name: 'Volume Log', viewType: 'table', aggregations: { volume: 'sum' } }
				],
				sampleRows: [
					{
						key: 'wk-1',
						title: 'Barbell Squat',
						cells: {
							group: { kind: 'select', value: 'Legs' },
							sets: { kind: 'number', value: 4 },
							reps: { kind: 'number', value: 8 },
							weight: { kind: 'number', value: 185 },
							date: { kind: 'relativeDate', offsetDays: 0 }
						}
					},
					{
						key: 'wk-2',
						title: 'Overhead Press',
						cells: {
							group: { kind: 'select', value: 'Push' },
							sets: { kind: 'number', value: 3 },
							reps: { kind: 'number', value: 10 },
							weight: { kind: 'number', value: 95 },
							date: { kind: 'relativeDate', offsetDays: -2 }
						}
					}
				]
			}
		]
	}
]

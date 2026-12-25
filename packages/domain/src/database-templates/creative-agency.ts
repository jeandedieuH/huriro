import type { DatabaseTemplateDef } from './types'

/**
 * 8 Agency, Creator, Education, Design, and Personal databases
 * including 3 paired relational kits (Clients ↔ Projects, Courses ↔ Assignments, Recipes ↔ Meal Plan).
 */
export const CREATIVE_AGENCY_DATABASE_TEMPLATES: readonly DatabaseTemplateDef[] = [
	{
		id: 'agency-client-os',
		title: 'Agency Client OS (Clients ↔ Projects)',
		icon: '🏢',
		category: 'agency',
		description:
			'Paired client directory & engagements tracker with live Margin % formula, Revenue & Count rollups, and Timeline.',
		featured: true,
		capabilities: ['Relations & Rollups', 'Formulas', 'Timeline', 'Board'],
		primaryTableKey: 'projects',
		tables: [
			{
				key: 'clients',
				title: 'Agency Clients',
				icon: '🤝',
				properties: [
					{ key: 'name', name: 'Client', propType: 'title' },
					{
						key: 'tier',
						name: 'Retainer Tier',
						propType: 'select',
						config: { options: ['Growth', 'Scale', 'Enterprise'] }
					},
					{
						key: 'projects',
						name: 'Projects',
						propType: 'relation',
						config: { targetType: 'database', targetTableKey: 'projects' }
					},
					{
						key: 'projectCount',
						name: 'Project Count',
						propType: 'rollup',
						config: { relationPropertyKey: 'projects', aggregation: 'count' }
					},
					{
						key: 'totalRevenue',
						name: 'Total Revenue',
						propType: 'rollup',
						config: { relationPropertyKey: 'projects', targetPropertyKey: 'fee', aggregation: 'sum' }
					}
				],
				views: [
					{
						key: 'all',
						name: 'All Clients',
						viewType: 'table',
						aggregations: { totalRevenue: 'sum', projectCount: 'sum' }
					},
					{ key: 'by-tier', name: 'By Tier', viewType: 'board', groupByPropertyKey: 'tier' }
				],
				sampleRows: [
					{
						key: 'ag-c1',
						title: 'Acme Retail Group',
						cells: {
							tier: { kind: 'select', value: 'Enterprise' },
							projects: { kind: 'relation', rowKeys: ['ag-p1', 'ag-p2'] }
						}
					},
					{
						key: 'ag-c2',
						title: 'Nova Biotech',
						cells: {
							tier: { kind: 'select', value: 'Scale' },
							projects: { kind: 'relation', rowKeys: ['ag-p3'] }
						}
					}
				]
			},
			{
				key: 'projects',
				title: 'Client Projects',
				icon: '📦',
				properties: [
					{ key: 'name', name: 'Project', propType: 'title' },
					{
						key: 'client',
						name: 'Client',
						propType: 'relation',
						config: { targetType: 'database', targetTableKey: 'clients' }
					},
					{
						key: 'status',
						name: 'Status',
						propType: 'status',
						config: { options: ['Kickoff', 'In Progress', 'Client Review', 'Delivered'] }
					},
					{ key: 'fee', name: 'Fee', propType: 'number', config: { format: 'currency' } },
					{ key: 'cost', name: 'Delivery Cost', propType: 'number', config: { format: 'currency' } },
					{
						key: 'marginPct',
						name: 'Margin %',
						propType: 'formula',
						config: {
							formulaSource:
								'if(prop("Fee") > 0, round((prop("Fee") - prop("Delivery Cost")) / prop("Fee") * 100, 1), 0)'
						}
					},
					{ key: 'window', name: 'Schedule', propType: 'date' }
				],
				views: [
					{ key: 'board', name: 'Delivery Board', viewType: 'board', groupByPropertyKey: 'status' },
					{ key: 'timeline', name: 'Client Timeline', viewType: 'timeline', datePropertyKey: 'window' },
					{
						key: 'table',
						name: 'Profitability Table',
						viewType: 'table',
						aggregations: { fee: 'sum', cost: 'sum', marginPct: 'avg' }
					}
				],
				sampleRows: [
					{
						key: 'ag-p1',
						title: 'Brand & Design System Refresh',
						cells: {
							client: { kind: 'relation', rowKeys: ['ag-c1'] },
							status: { kind: 'select', value: 'In Progress' },
							fee: { kind: 'number', value: 28000 },
							cost: { kind: 'number', value: 14500 },
							window: { kind: 'relativeDate', offsetDays: -5, endOffsetDays: 21 }
						}
					},
					{
						key: 'ag-p2',
						title: 'Q1 Launch Campaign Site',
						cells: {
							client: { kind: 'relation', rowKeys: ['ag-c1'] },
							status: { kind: 'select', value: 'Kickoff' },
							fee: { kind: 'number', value: 16000 },
							cost: { kind: 'number', value: 9200 },
							window: { kind: 'relativeDate', offsetDays: 10, endOffsetDays: 40 }
						}
					},
					{
						key: 'ag-p3',
						title: 'Interactive Product Tour',
						cells: {
							client: { kind: 'relation', rowKeys: ['ag-c2'] },
							status: { kind: 'select', value: 'Delivered' },
							fee: { kind: 'number', value: 19500 },
							cost: { kind: 'number', value: 10100 },
							window: { kind: 'relativeDate', offsetDays: -28, endOffsetDays: -3 }
						}
					}
				]
			}
		]
	},
	{
		id: 'course-study-os',
		title: 'Student Course OS (Courses ↔ Assignments)',
		icon: '🎓',
		category: 'education',
		description:
			'Academic semester planner linking Courses with Assignments, Days Until Due formula, % Completed & Avg Grade rollups.',
		featured: true,
		capabilities: ['Relations & Rollups', 'Formulas', 'Calendar', 'Board'],
		primaryTableKey: 'assignments',
		tables: [
			{
				key: 'courses',
				title: 'Courses',
				icon: '📚',
				properties: [
					{ key: 'name', name: 'Course', propType: 'title' },
					{ key: 'credits', name: 'Credits', propType: 'number', config: { format: 'number' } },
					{
						key: 'assignments',
						name: 'Assignments',
						propType: 'relation',
						config: { targetType: 'database', targetTableKey: 'assignments' }
					},
					{
						key: 'completedPct',
						name: 'Completed %',
						propType: 'rollup',
						config: {
							relationPropertyKey: 'assignments',
							targetPropertyKey: 'done',
							aggregation: 'percent_checked'
						}
					},
					{
						key: 'avgGrade',
						name: 'Avg Grade',
						propType: 'rollup',
						config: { relationPropertyKey: 'assignments', targetPropertyKey: 'grade', aggregation: 'avg' }
					}
				],
				views: [
					{
						key: 'all',
						name: 'All Courses',
						viewType: 'table',
						aggregations: { credits: 'sum', avgGrade: 'avg' }
					}
				],
				sampleRows: [
					{
						key: 'cr-1',
						title: 'CS 301 — Distributed Systems',
						cells: {
							credits: { kind: 'number', value: 4 },
							assignments: { kind: 'relation', rowKeys: ['asg-1', 'asg-2'] }
						}
					},
					{
						key: 'cr-2',
						title: 'STAT 220 — Probability',
						cells: {
							credits: { kind: 'number', value: 3 },
							assignments: { kind: 'relation', rowKeys: ['asg-3'] }
						}
					}
				]
			},
			{
				key: 'assignments',
				title: 'Assignments & Exams',
				icon: '📝',
				properties: [
					{ key: 'name', name: 'Assignment', propType: 'title' },
					{
						key: 'course',
						name: 'Course',
						propType: 'relation',
						config: { targetType: 'database', targetTableKey: 'courses' }
					},
					{
						key: 'status',
						name: 'Status',
						propType: 'status',
						config: { options: ['Not Started', 'Working', 'Submitted', 'Graded'] }
					},
					{ key: 'dueDate', name: 'Due Date', propType: 'date' },
					{
						key: 'daysLeft',
						name: 'Days Until Due',
						propType: 'formula',
						config: { formulaSource: 'dateBetween(prop("Due Date"), today(), "days")' }
					},
					{ key: 'grade', name: 'Grade %', propType: 'number', config: { format: 'percent' } },
					{ key: 'done', name: 'Done', propType: 'checkbox' }
				],
				views: [
					{ key: 'cal', name: 'Due Calendar', viewType: 'calendar', datePropertyKey: 'dueDate' },
					{ key: 'board', name: 'By Status', viewType: 'board', groupByPropertyKey: 'status' },
					{
						key: 'table',
						name: 'All Work',
						viewType: 'table',
						aggregations: { done: 'percent_checked', grade: 'avg' }
					}
				],
				sampleRows: [
					{
						key: 'asg-1',
						title: 'Raft Lab Implementation',
						cells: {
							course: { kind: 'relation', rowKeys: ['cr-1'] },
							status: { kind: 'select', value: 'Graded' },
							dueDate: { kind: 'relativeDate', offsetDays: -5 },
							grade: { kind: 'number', value: 96 },
							done: { kind: 'boolean', value: true }
						}
					},
					{
						key: 'asg-2',
						title: 'CRDT Essay & Proofs',
						cells: {
							course: { kind: 'relation', rowKeys: ['cr-1'] },
							status: { kind: 'select', value: 'Working' },
							dueDate: { kind: 'relativeDate', offsetDays: 4 },
							done: { kind: 'boolean', value: false }
						}
					},
					{
						key: 'asg-3',
						title: 'Problem Set 4 — Bayes',
						cells: {
							course: { kind: 'relation', rowKeys: ['cr-2'] },
							status: { kind: 'select', value: 'Not Started' },
							dueDate: { kind: 'relativeDate', offsetDays: 9 },
							done: { kind: 'boolean', value: false }
						}
					}
				]
			}
		]
	},
	{
		id: 'recipe-meal-planner',
		title: 'Recipe Book & Meal Planner',
		icon: '🍳',
		category: 'personal',
		description:
			'Paired recipe gallery linked to your weekly meal calendar with automatic Total Mins and Calories rollups.',
		featured: true,
		capabilities: ['Relations & Rollups', 'Formulas', 'Gallery', 'Calendar'],
		primaryTableKey: 'meals',
		tables: [
			{
				key: 'recipes',
				title: 'Recipe Box',
				icon: '🥗',
				properties: [
					{ key: 'name', name: 'Recipe', propType: 'title' },
					{
						key: 'cuisine',
						name: 'Cuisine',
						propType: 'select',
						config: { options: ['Mediterranean', 'Asian', 'Mexican', 'Comfort'] }
					},
					{ key: 'prepMins', name: 'Prep (min)', propType: 'number', config: { format: 'number' } },
					{ key: 'cookMins', name: 'Cook (min)', propType: 'number', config: { format: 'number' } },
					{
						key: 'totalMins',
						name: 'Total Mins',
						propType: 'formula',
						config: { formulaSource: 'prop("Prep (min)") + prop("Cook (min)")' }
					},
					{ key: 'calories', name: 'Calories', propType: 'number', config: { format: 'number' } }
				],
				views: [
					{ key: 'gallery', name: 'Recipe Gallery', viewType: 'gallery' },
					{
						key: 'table',
						name: 'All Recipes',
						viewType: 'table',
						sorts: [{ propertyKey: 'totalMins', direction: 'asc' }]
					}
				],
				sampleRows: [
					{
						key: 'rc-1',
						title: 'Lemon Herb Salmon Bowl',
						cells: {
							cuisine: { kind: 'select', value: 'Mediterranean' },
							prepMins: { kind: 'number', value: 10 },
							cookMins: { kind: 'number', value: 15 },
							calories: { kind: 'number', value: 540 }
						}
					},
					{
						key: 'rc-2',
						title: 'Crispy Tofu Stir-Fry',
						cells: {
							cuisine: { kind: 'select', value: 'Asian' },
							prepMins: { kind: 'number', value: 15 },
							cookMins: { kind: 'number', value: 12 },
							calories: { kind: 'number', value: 480 }
						}
					}
				]
			},
			{
				key: 'meals',
				title: 'Weekly Meal Plan',
				icon: '📅',
				properties: [
					{ key: 'name', name: 'Day / Meal', propType: 'title' },
					{ key: 'date', name: 'Date', propType: 'date' },
					{
						key: 'recipes',
						name: 'Planned Dishes',
						propType: 'relation',
						config: { targetType: 'database', targetTableKey: 'recipes' }
					},
					{
						key: 'totalCal',
						name: 'Total Calories',
						propType: 'rollup',
						config: { relationPropertyKey: 'recipes', targetPropertyKey: 'calories', aggregation: 'sum' }
					},
					{
						key: 'prepTotal',
						name: 'Total Mins',
						propType: 'rollup',
						config: { relationPropertyKey: 'recipes', targetPropertyKey: 'totalMins', aggregation: 'sum' }
					}
				],
				views: [
					{ key: 'cal', name: 'Meal Calendar', viewType: 'calendar', datePropertyKey: 'date' },
					{
						key: 'table',
						name: 'Weekly Summary',
						viewType: 'table',
						aggregations: { totalCal: 'sum', prepTotal: 'sum' }
					}
				],
				sampleRows: [
					{
						key: 'ml-1',
						title: 'Monday Dinner',
						cells: {
							date: { kind: 'relativeDate', offsetDays: 0 },
							recipes: { kind: 'relation', rowKeys: ['rc-1'] }
						}
					},
					{
						key: 'ml-2',
						title: 'Tuesday Dinner',
						cells: {
							date: { kind: 'relativeDate', offsetDays: 1 },
							recipes: { kind: 'relation', rowKeys: ['rc-2'] }
						}
					}
				]
			}
		]
	},
	{
		id: 'youtube-production-hub',
		title: 'YouTube & Video Pipeline',
		icon: '🎬',
		category: 'creator',
		description:
			'Track video ideas from scripting to publish with Board, Calendar, Gallery, and automatic RPM formula.',
		featured: true,
		capabilities: ['Formulas', 'Board', 'Calendar', 'Gallery'],
		primaryTableKey: 'videos',
		tables: [
			{
				key: 'videos',
				title: 'Video Pipeline',
				icon: '🎬',
				properties: [
					{ key: 'name', name: 'Video Title', propType: 'title' },
					{
						key: 'stage',
						name: 'Stage',
						propType: 'status',
						config: { options: ['Idea', 'Scripting', 'Filming', 'Editing', 'Scheduled', 'Published'] }
					},
					{ key: 'publishDate', name: 'Publish Date', propType: 'date' },
					{ key: 'views', name: 'Views', propType: 'number', config: { format: 'number' } },
					{ key: 'revenue', name: 'Revenue', propType: 'number', config: { format: 'currency' } },
					{
						key: 'rpm',
						name: 'RPM ($/1k)',
						propType: 'formula',
						config: {
							formulaSource: 'if(prop("Views") > 0, round(prop("Revenue") / prop("Views") * 1000, 2), 0)'
						}
					}
				],
				views: [
					{ key: 'board', name: 'Production Board', viewType: 'board', groupByPropertyKey: 'stage' },
					{ key: 'cal', name: 'Upload Calendar', viewType: 'calendar', datePropertyKey: 'publishDate' },
					{ key: 'gallery', name: 'Thumbnail Gallery', viewType: 'gallery' },
					{
						key: 'table',
						name: 'Analytics Table',
						viewType: 'table',
						aggregations: { views: 'sum', revenue: 'sum', rpm: 'avg' }
					}
				],
				sampleRows: [
					{
						key: 'vd-1',
						title: 'I Replaced 4 Apps With One Self-Hosted Stack',
						cells: {
							stage: { kind: 'select', value: 'Editing' },
							publishDate: { kind: 'relativeDate', offsetDays: 3 },
							views: { kind: 'number', value: 0 },
							revenue: { kind: 'number', value: 0 }
						}
					},
					{
						key: 'vd-2',
						title: 'Local-First CRDTs Explained in 10 Minutes',
						cells: {
							stage: { kind: 'select', value: 'Published' },
							publishDate: { kind: 'relativeDate', offsetDays: -9 },
							views: { kind: 'number', value: 42000 },
							revenue: { kind: 'number', value: 630 }
						}
					}
				]
			}
		]
	},
	{
		id: 'podcast-episode-tracker',
		title: 'Podcast Production & Guests',
		icon: '🎙️',
		category: 'creator',
		description:
			'Coordinate guests, recording dates, sponsor income, and release calendar across every episode.',
		capabilities: ['Board', 'Calendar', 'Aggregations'],
		primaryTableKey: 'episodes',
		tables: [
			{
				key: 'episodes',
				title: 'Podcast Episodes',
				icon: '🎙️',
				properties: [
					{ key: 'name', name: 'Episode', propType: 'title' },
					{
						key: 'stage',
						name: 'Stage',
						propType: 'status',
						config: { options: ['Pitching', 'Booked', 'Recorded', 'Editing', 'Live'] }
					},
					{ key: 'guest', name: 'Guest', propType: 'text' },
					{ key: 'airDate', name: 'Air Date', propType: 'date' },
					{ key: 'sponsorFee', name: 'Sponsor Fee', propType: 'number', config: { format: 'currency' } }
				],
				views: [
					{ key: 'board', name: 'Episode Board', viewType: 'board', groupByPropertyKey: 'stage' },
					{ key: 'cal', name: 'Release Calendar', viewType: 'calendar', datePropertyKey: 'airDate' },
					{ key: 'table', name: 'All Episodes', viewType: 'table', aggregations: { sponsorFee: 'sum' } }
				],
				sampleRows: [
					{
						key: 'ep-1',
						title: 'Ep. 42 — Local-First Software That Scales',
						cells: {
							stage: { kind: 'select', value: 'Booked' },
							guest: { kind: 'text', value: 'Dr. Elena Torres' },
							airDate: { kind: 'relativeDate', offsetDays: 5 },
							sponsorFee: { kind: 'number', value: 1500 }
						}
					},
					{
						key: 'ep-2',
						title: 'Ep. 41 — Designing Calm Workspaces',
						cells: {
							stage: { kind: 'select', value: 'Live' },
							guest: { kind: 'text', value: 'Samira Patel' },
							airDate: { kind: 'relativeDate', offsetDays: -7 },
							sponsorFee: { kind: 'number', value: 1500 }
						}
					}
				]
			}
		]
	},
	{
		id: 'social-media-scheduler',
		title: 'Social Media Scheduler',
		icon: '📱',
		category: 'creator',
		description:
			'Multi-channel social content calendar with platform tags, approval stage board, and visual gallery.',
		capabilities: ['Calendar', 'Board', 'Gallery'],
		primaryTableKey: 'posts',
		tables: [
			{
				key: 'posts',
				title: 'Social Queue',
				icon: '📱',
				properties: [
					{ key: 'name', name: 'Post Hook', propType: 'title' },
					{
						key: 'platform',
						name: 'Platform',
						propType: 'multi_select',
						config: { options: ['X', 'LinkedIn', 'Threads', 'Bluesky', 'YouTube Shorts'] }
					},
					{
						key: 'status',
						name: 'Status',
						propType: 'status',
						config: { options: ['Draft', 'Approved', 'Scheduled', 'Posted'] }
					},
					{ key: 'postDate', name: 'Publish Date', propType: 'date' }
				],
				views: [
					{ key: 'cal', name: 'Social Calendar', viewType: 'calendar', datePropertyKey: 'postDate' },
					{ key: 'board', name: 'Queue Board', viewType: 'board', groupByPropertyKey: 'status' },
					{ key: 'gallery', name: 'Creative Grid', viewType: 'gallery' }
				],
				sampleRows: [
					{
						key: 'sm-1',
						title: 'Thread: Inside our 125-template launch',
						cells: {
							platform: { kind: 'multi_select', values: ['X', 'Bluesky'] },
							status: { kind: 'select', value: 'Scheduled' },
							postDate: { kind: 'relativeDate', offsetDays: 1 }
						}
					},
					{
						key: 'sm-2',
						title: 'Carousel: 5 Whiteboard facilitation tips',
						cells: {
							platform: { kind: 'multi_select', values: ['LinkedIn'] },
							status: { kind: 'select', value: 'Draft' },
							postDate: { kind: 'relativeDate', offsetDays: 4 }
						}
					}
				]
			}
		]
	},
	{
		id: 'design-component-audit',
		title: 'Design System Registry',
		icon: '🧩',
		category: 'product',
		description:
			'Track UI primitives across Storybook, A11y QA, and Dark Mode with an automatic Readiness formula.',
		capabilities: ['Formulas', 'Gallery', 'Board', 'Aggregations'],
		primaryTableKey: 'components',
		tables: [
			{
				key: 'components',
				title: 'UI Components',
				icon: '🧩',
				properties: [
					{ key: 'name', name: 'Component', propType: 'title' },
					{
						key: 'stage',
						name: 'Status',
						propType: 'status',
						config: { options: ['Draft', 'Review', 'Stable', 'Deprecated'] }
					},
					{ key: 'storybook', name: 'Storybook', propType: 'checkbox' },
					{ key: 'a11y', name: 'A11y QA', propType: 'checkbox' },
					{
						key: 'readiness',
						name: 'Readiness',
						propType: 'formula',
						config: { formulaSource: 'if(and(prop("Storybook"), prop("A11y QA")), "Ship Ready", "Needs QA")' }
					}
				],
				views: [
					{
						key: 'table',
						name: 'Audit Matrix',
						viewType: 'table',
						aggregations: { storybook: 'percent_checked', a11y: 'percent_checked' }
					},
					{ key: 'gallery', name: 'Component Cards', viewType: 'gallery' },
					{ key: 'board', name: 'By Status', viewType: 'board', groupByPropertyKey: 'stage' }
				],
				sampleRows: [
					{
						key: 'ui-1',
						title: 'TemplateGalleryDialog',
						cells: {
							stage: { kind: 'select', value: 'Review' },
							storybook: { kind: 'boolean', value: true },
							a11y: { kind: 'boolean', value: false }
						}
					},
					{
						key: 'ui-2',
						title: 'Button',
						cells: {
							stage: { kind: 'select', value: 'Stable' },
							storybook: { kind: 'boolean', value: true },
							a11y: { kind: 'boolean', value: true }
						}
					}
				]
			}
		]
	},
	{
		id: 'invoice-billing-tracker',
		title: 'Freelance Invoices & Cashflow',
		icon: '🧾',
		category: 'agency',
		description:
			'Stay on top of receivables with auto-computed Payment Status (Paid / Overdue / Pending) and Due Calendar.',
		featured: true,
		capabilities: ['Formulas', 'Calendar', 'Aggregations'],
		primaryTableKey: 'invoices',
		tables: [
			{
				key: 'invoices',
				title: 'Invoices',
				icon: '🧾',
				properties: [
					{ key: 'name', name: 'Invoice # / Client', propType: 'title' },
					{ key: 'amount', name: 'Amount', propType: 'number', config: { format: 'currency' } },
					{ key: 'dueDate', name: 'Due Date', propType: 'date' },
					{ key: 'paid', name: 'Paid', propType: 'checkbox' },
					{
						key: 'paymentStatus',
						name: 'Payment Status',
						propType: 'formula',
						config: {
							formulaSource:
								'ifs(prop("Paid"), "Paid", dateBetween(prop("Due Date"), today(), "days") < 0, "Overdue", true, "Pending")'
						}
					}
				],
				views: [
					{
						key: 'table',
						name: 'Cashflow Ledger',
						viewType: 'table',
						aggregations: { amount: 'sum', paid: 'percent_checked' }
					},
					{ key: 'cal', name: 'Due Calendar', viewType: 'calendar', datePropertyKey: 'dueDate' }
				],
				sampleRows: [
					{
						key: 'iv-1',
						title: 'INV-1042 — Acme Corp',
						cells: {
							amount: { kind: 'number', value: 8400 },
							dueDate: { kind: 'relativeDate', offsetDays: -3 },
							paid: { kind: 'boolean', value: false }
						}
					},
					{
						key: 'iv-2',
						title: 'INV-1041 — Nova Biotech',
						cells: {
							amount: { kind: 'number', value: 6200 },
							dueDate: { kind: 'relativeDate', offsetDays: 14 },
							paid: { kind: 'boolean', value: false }
						}
					},
					{
						key: 'iv-3',
						title: 'INV-1040 — Solstice Health',
						cells: {
							amount: { kind: 'number', value: 12000 },
							dueDate: { kind: 'relativeDate', offsetDays: -12 },
							paid: { kind: 'boolean', value: true }
						}
					}
				]
			}
		]
	}
]

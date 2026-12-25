import type { DatabaseTemplateDef } from './types'

/** 9 Marketing, HR/Ops, Finance, Event, and Personal single-table databases. */
export const GTM_OPS_PERSONAL_DATABASE_TEMPLATES: readonly DatabaseTemplateDef[] = [
	{
		id: 'content-calendar',
		title: 'Content Calendar',
		icon: '🗓️',
		category: 'marketing',
		description:
			'Plan blog posts, videos, and newsletters with Publish Calendar, Stage Board, and Gallery cards.',
		featured: true,
		capabilities: ['Calendar', 'Board', 'Gallery', 'Table'],
		primaryTableKey: 'content',
		tables: [
			{
				key: 'content',
				title: 'Content Calendar',
				icon: '🗓️',
				properties: [
					{ key: 'name', name: 'Title', propType: 'title' },
					{
						key: 'stage',
						name: 'Stage',
						propType: 'status',
						config: { options: ['Idea', 'Drafting', 'Review', 'Scheduled', 'Published'] }
					},
					{
						key: 'channel',
						name: 'Channel',
						propType: 'select',
						config: { options: ['Blog', 'YouTube', 'Newsletter', 'Social'] }
					},
					{ key: 'publishDate', name: 'Publish Date', propType: 'date' },
					{ key: 'seoReady', name: 'SEO Checked', propType: 'checkbox' }
				],
				views: [
					{
						key: 'calendar',
						name: 'Editorial Calendar',
						viewType: 'calendar',
						datePropertyKey: 'publishDate'
					},
					{ key: 'board', name: 'Production Board', viewType: 'board', groupByPropertyKey: 'stage' },
					{ key: 'gallery', name: 'Asset Gallery', viewType: 'gallery' },
					{
						key: 'table',
						name: 'All Content',
						viewType: 'table',
						aggregations: { seoReady: 'percent_checked' }
					}
				],
				sampleRows: [
					{
						key: 'ct-1',
						title: 'Introducing 70 Huriro Templates',
						cells: {
							stage: { kind: 'select', value: 'Review' },
							channel: { kind: 'select', value: 'Blog' },
							publishDate: { kind: 'relativeDate', offsetDays: 2 },
							seoReady: { kind: 'boolean', value: true }
						}
					},
					{
						key: 'ct-2',
						title: '90-Second Starter Kit Tour',
						cells: {
							stage: { kind: 'select', value: 'Drafting' },
							channel: { kind: 'select', value: 'YouTube' },
							publishDate: { kind: 'relativeDate', offsetDays: 6 },
							seoReady: { kind: 'boolean', value: false }
						}
					},
					{
						key: 'ct-3',
						title: 'January Product Dispatch',
						cells: {
							stage: { kind: 'select', value: 'Scheduled' },
							channel: { kind: 'select', value: 'Newsletter' },
							publishDate: { kind: 'relativeDate', offsetDays: 11 },
							seoReady: { kind: 'boolean', value: true }
						}
					}
				]
			}
		]
	},
	{
		id: 'marketing-campaigns',
		title: 'Marketing Campaign Tracker',
		icon: '📣',
		category: 'marketing',
		description: 'Track spend, leads, Budget Remaining, and Cost Per Lead (CPL) formulas across channels.',
		capabilities: ['Formulas', 'Timeline', 'Board', 'Aggregations'],
		primaryTableKey: 'campaigns',
		tables: [
			{
				key: 'campaigns',
				title: 'Marketing Campaigns',
				icon: '📣',
				properties: [
					{ key: 'name', name: 'Campaign', propType: 'title' },
					{
						key: 'status',
						name: 'Status',
						propType: 'status',
						config: { options: ['Planned', 'Live', 'Paused', 'Completed'] }
					},
					{ key: 'budget', name: 'Budget', propType: 'number', config: { format: 'currency' } },
					{ key: 'spend', name: 'Actual Spend', propType: 'number', config: { format: 'currency' } },
					{ key: 'leads', name: 'Leads', propType: 'number', config: { format: 'number' } },
					{
						key: 'remaining',
						name: 'Budget Remaining',
						propType: 'formula',
						config: { formulaSource: 'prop("Budget") - prop("Actual Spend")' }
					},
					{
						key: 'cpl',
						name: 'Cost / Lead',
						propType: 'formula',
						config: {
							formulaSource: 'if(prop("Leads") > 0, round(prop("Actual Spend") / prop("Leads"), 2), 0)'
						}
					},
					{ key: 'dates', name: 'Flight Dates', propType: 'date' }
				],
				views: [
					{
						key: 'table',
						name: 'ROI Table',
						viewType: 'table',
						aggregations: { budget: 'sum', spend: 'sum', leads: 'sum', remaining: 'sum' }
					},
					{ key: 'timeline', name: 'Flight Timeline', viewType: 'timeline', datePropertyKey: 'dates' },
					{ key: 'board', name: 'By Status', viewType: 'board', groupByPropertyKey: 'status' }
				],
				sampleRows: [
					{
						key: 'mc-1',
						title: 'Template Launch Search Ads',
						cells: {
							status: { kind: 'select', value: 'Live' },
							budget: { kind: 'number', value: 5000 },
							spend: { kind: 'number', value: 2100 },
							leads: { kind: 'number', value: 140 },
							dates: { kind: 'relativeDate', offsetDays: -3, endOffsetDays: 21 }
						}
					},
					{
						key: 'mc-2',
						title: 'Self-Host Developer Newsletter',
						cells: {
							status: { kind: 'select', value: 'Planned' },
							budget: { kind: 'number', value: 2500 },
							spend: { kind: 'number', value: 0 },
							leads: { kind: 'number', value: 0 },
							dates: { kind: 'relativeDate', offsetDays: 8, endOffsetDays: 18 }
						}
					}
				]
			}
		]
	},
	{
		id: 'recruitment-ats',
		title: 'Hiring & Candidate Pipeline',
		icon: '👥',
		category: 'hr-ops',
		description: 'Lightweight ATS with hiring Stage Board, Interview Calendar, and Active Candidates table.',
		featured: true,
		capabilities: ['Board', 'Calendar', 'Table'],
		primaryTableKey: 'candidates',
		tables: [
			{
				key: 'candidates',
				title: 'Candidate Pipeline',
				icon: '👥',
				properties: [
					{ key: 'name', name: 'Candidate', propType: 'title' },
					{
						key: 'stage',
						name: 'Stage',
						propType: 'status',
						config: { options: ['Applied', 'Screen', 'Technical', 'Final', 'Offer', 'Hired'] }
					},
					{
						key: 'role',
						name: 'Role',
						propType: 'select',
						config: { options: ['Senior Engineer', 'Product Designer', 'Account Exec', 'Support Lead'] }
					},
					{ key: 'interview', name: 'Next Interview', propType: 'date' },
					{ key: 'email', name: 'Email', propType: 'email' },
					{ key: 'portfolio', name: 'Profile / Link', propType: 'url' }
				],
				views: [
					{ key: 'board', name: 'Pipeline Board', viewType: 'board', groupByPropertyKey: 'stage' },
					{ key: 'calendar', name: 'Interview Calendar', viewType: 'calendar', datePropertyKey: 'interview' },
					{ key: 'table', name: 'All Candidates', viewType: 'table' }
				],
				sampleRows: [
					{
						key: 'cd-1',
						title: 'Alex Rivera',
						cells: {
							stage: { kind: 'select', value: 'Technical' },
							role: { kind: 'select', value: 'Senior Engineer' },
							interview: { kind: 'relativeDate', offsetDays: 2 },
							email: { kind: 'text', value: 'alex@example.com' }
						}
					},
					{
						key: 'cd-2',
						title: 'Samira Patel',
						cells: {
							stage: { kind: 'select', value: 'Final' },
							role: { kind: 'select', value: 'Product Designer' },
							interview: { kind: 'relativeDate', offsetDays: 4 },
							email: { kind: 'text', value: 'samira@example.com' }
						}
					},
					{
						key: 'cd-3',
						title: 'Jordan Lee',
						cells: {
							stage: { kind: 'select', value: 'Screen' },
							role: { kind: 'select', value: 'Account Exec' },
							interview: { kind: 'relativeDate', offsetDays: 7 },
							email: { kind: 'text', value: 'jordan@example.com' }
						}
					}
				]
			}
		]
	},
	{
		id: 'inventory-assets',
		title: 'IT & Hardware Asset Registry',
		icon: '💻',
		category: 'hr-ops',
		description:
			'Track laptops, devices, purchase value, and automatic Warranty Status formula in Gallery & Table views.',
		capabilities: ['Formulas', 'Gallery', 'Table'],
		primaryTableKey: 'assets',
		tables: [
			{
				key: 'assets',
				title: 'IT Assets',
				icon: '💻',
				properties: [
					{ key: 'name', name: 'Asset', propType: 'title' },
					{
						key: 'category',
						name: 'Category',
						propType: 'select',
						config: { options: ['Laptop', 'Monitor', 'Phone', 'Security Key'] }
					},
					{
						key: 'status',
						name: 'Status',
						propType: 'status',
						config: { options: ['Assigned', 'In Stock', 'Repair', 'Retired'] }
					},
					{ key: 'cost', name: 'Cost', propType: 'number', config: { format: 'currency' } },
					{ key: 'warrantyEnd', name: 'Warranty End', propType: 'date' },
					{
						key: 'warrantyStatus',
						name: 'Warranty Status',
						propType: 'formula',
						config: {
							formulaSource:
								'if(dateBetween(prop("Warranty End"), today(), "days") < 0, "Expired", if(dateBetween(prop("Warranty End"), today(), "days") <= 60, "Expiring Soon", "Active"))'
						}
					}
				],
				views: [
					{ key: 'gallery', name: 'Device Gallery', viewType: 'gallery' },
					{ key: 'table', name: 'Registry Table', viewType: 'table', aggregations: { cost: 'sum' } }
				],
				sampleRows: [
					{
						key: 'as-1',
						title: 'MacBook Pro 16" — #ENG-104',
						cells: {
							category: { kind: 'select', value: 'Laptop' },
							status: { kind: 'select', value: 'Assigned' },
							cost: { kind: 'number', value: 2899 },
							warrantyEnd: { kind: 'relativeDate', offsetDays: 240 }
						}
					},
					{
						key: 'as-2',
						title: 'Dell 32" 4K Display — #OPS-019',
						cells: {
							category: { kind: 'select', value: 'Monitor' },
							status: { kind: 'select', value: 'In Stock' },
							cost: { kind: 'number', value: 749 },
							warrantyEnd: { kind: 'relativeDate', offsetDays: 25 }
						}
					}
				]
			}
		]
	},
	{
		id: 'budget-expenses',
		title: 'Department Budget & Expenses',
		icon: '💳',
		category: 'hr-ops',
		description:
			'Monitor planned vs actual spend with Variance formula, Approval Board, and Expense Calendar.',
		capabilities: ['Formulas', 'Aggregations', 'Board', 'Calendar'],
		primaryTableKey: 'expenses',
		tables: [
			{
				key: 'expenses',
				title: 'Budget & Expenses',
				icon: '💳',
				properties: [
					{ key: 'name', name: 'Line Item', propType: 'title' },
					{
						key: 'dept',
						name: 'Department',
						propType: 'select',
						config: { options: ['Engineering', 'Marketing', 'Ops', 'Sales'] }
					},
					{ key: 'budget', name: 'Planned', propType: 'number', config: { format: 'currency' } },
					{ key: 'actual', name: 'Actual', propType: 'number', config: { format: 'currency' } },
					{
						key: 'variance',
						name: 'Variance',
						propType: 'formula',
						config: { formulaSource: 'prop("Planned") - prop("Actual")' }
					},
					{ key: 'approved', name: 'Approved', propType: 'checkbox' },
					{ key: 'date', name: 'Date', propType: 'date' }
				],
				views: [
					{
						key: 'table',
						name: 'Ledger',
						viewType: 'table',
						aggregations: { budget: 'sum', actual: 'sum', variance: 'sum', approved: 'percent_checked' }
					},
					{ key: 'board', name: 'By Department', viewType: 'board', groupByPropertyKey: 'dept' },
					{ key: 'calendar', name: 'Payment Calendar', viewType: 'calendar', datePropertyKey: 'date' }
				],
				sampleRows: [
					{
						key: 'ex-1',
						title: 'Cloud Hosting & Backups',
						cells: {
							dept: { kind: 'select', value: 'Engineering' },
							budget: { kind: 'number', value: 4200 },
							actual: { kind: 'number', value: 3980 },
							approved: { kind: 'boolean', value: true },
							date: { kind: 'relativeDate', offsetDays: -2 }
						}
					},
					{
						key: 'ex-2',
						title: 'Launch Video Production',
						cells: {
							dept: { kind: 'select', value: 'Marketing' },
							budget: { kind: 'number', value: 3000 },
							actual: { kind: 'number', value: 3150 },
							approved: { kind: 'boolean', value: false },
							date: { kind: 'relativeDate', offsetDays: 9 }
						}
					}
				]
			}
		]
	},
	{
		id: 'vendor-contracts',
		title: 'Vendor & SaaS Renewal Tracker',
		icon: '📜',
		category: 'hr-ops',
		description:
			'Never miss an auto-renewal with Days to Renewal formula, Renewal Calendar, and Annual Spend sum.',
		capabilities: ['Formulas', 'Calendar', 'Aggregations'],
		primaryTableKey: 'vendors',
		tables: [
			{
				key: 'vendors',
				title: 'Vendor Renewals',
				icon: '📜',
				properties: [
					{ key: 'name', name: 'Vendor', propType: 'title' },
					{ key: 'annualCost', name: 'Annual Cost', propType: 'number', config: { format: 'currency' } },
					{ key: 'renewal', name: 'Renewal Date', propType: 'date' },
					{
						key: 'daysLeft',
						name: 'Days to Renewal',
						propType: 'formula',
						config: { formulaSource: 'dateBetween(prop("Renewal Date"), today(), "days")' }
					},
					{ key: 'autoRenew', name: 'Auto-Renew', propType: 'checkbox' }
				],
				views: [
					{
						key: 'table',
						name: 'All Vendors',
						viewType: 'table',
						sorts: [{ propertyKey: 'renewal', direction: 'asc' }],
						aggregations: { annualCost: 'sum', autoRenew: 'percent_checked' }
					},
					{ key: 'calendar', name: 'Renewal Calendar', viewType: 'calendar', datePropertyKey: 'renewal' }
				],
				sampleRows: [
					{
						key: 'vd-1',
						title: 'Email Relay Service',
						cells: {
							annualCost: { kind: 'number', value: 2400 },
							renewal: { kind: 'relativeDate', offsetDays: 22 },
							autoRenew: { kind: 'boolean', value: true }
						}
					},
					{
						key: 'vd-2',
						title: 'Observability Cloud',
						cells: {
							annualCost: { kind: 'number', value: 8400 },
							renewal: { kind: 'relativeDate', offsetDays: 68 },
							autoRenew: { kind: 'boolean', value: false }
						}
					}
				]
			}
		]
	},
	{
		id: 'event-planner',
		title: 'Event & Offsite Planner',
		icon: '🎪',
		category: 'meetings',
		description:
			'Coordinate conferences, offsites, or webinars with Timeline, Logistics Board, and Budget Table.',
		capabilities: ['Timeline', 'Board', 'Aggregations', 'Table'],
		primaryTableKey: 'tasks',
		tables: [
			{
				key: 'tasks',
				title: 'Event Planner',
				icon: '🎪',
				properties: [
					{ key: 'name', name: 'Task / Vendor', propType: 'title' },
					{
						key: 'track',
						name: 'Track',
						propType: 'select',
						config: { options: ['Venue', 'Speakers', 'Catering', 'AV & Tech', 'Promo'] }
					},
					{
						key: 'status',
						name: 'Status',
						propType: 'status',
						config: { options: ['To Do', 'Booked', 'Confirmed'] }
					},
					{ key: 'cost', name: 'Cost', propType: 'number', config: { format: 'currency' } },
					{ key: 'window', name: 'Schedule', propType: 'date' }
				],
				views: [
					{ key: 'timeline', name: 'Run-of-Show', viewType: 'timeline', datePropertyKey: 'window' },
					{ key: 'board', name: 'By Status', viewType: 'board', groupByPropertyKey: 'status' },
					{ key: 'budget', name: 'Budget Table', viewType: 'table', aggregations: { cost: 'sum' } }
				],
				sampleRows: [
					{
						key: 'ev-1',
						title: 'Confirm main workshop room & Wi-Fi',
						cells: {
							track: { kind: 'select', value: 'Venue' },
							status: { kind: 'select', value: 'Confirmed' },
							cost: { kind: 'number', value: 3500 },
							window: { kind: 'relativeDate', offsetDays: 10, endOffsetDays: 12 }
						}
					},
					{
						key: 'ev-2',
						title: 'Finalize catering headcount',
						cells: {
							track: { kind: 'select', value: 'Catering' },
							status: { kind: 'select', value: 'Booked' },
							cost: { kind: 'number', value: 1850 },
							window: { kind: 'relativeDate', offsetDays: 16, endOffsetDays: 17 }
						}
					}
				]
			}
		]
	},
	{
		id: 'reading-learning-hub',
		title: 'Reading & Learning Library',
		icon: '📚',
		category: 'personal',
		description:
			'Curate books, articles, and courses with Gallery cards, Status Board, and Top Rated sorting.',
		capabilities: ['Gallery', 'Board', 'Table'],
		primaryTableKey: 'library',
		tables: [
			{
				key: 'library',
				title: 'Reading Library',
				icon: '📚',
				properties: [
					{ key: 'name', name: 'Title', propType: 'title' },
					{ key: 'author', name: 'Author', propType: 'text' },
					{
						key: 'format',
						name: 'Format',
						propType: 'select',
						config: { options: ['Book', 'Paper', 'Article', 'Course'] }
					},
					{
						key: 'status',
						name: 'Status',
						propType: 'status',
						config: { options: ['Want to Read', 'Reading', 'Finished'] }
					},
					{ key: 'rating', name: 'Rating (1-5)', propType: 'number', config: { format: 'number' } },
					{ key: 'url', name: 'Link', propType: 'url' }
				],
				views: [
					{ key: 'gallery', name: 'Shelf Gallery', viewType: 'gallery' },
					{ key: 'board', name: 'Reading List', viewType: 'board', groupByPropertyKey: 'status' },
					{
						key: 'table',
						name: 'Top Rated',
						viewType: 'table',
						sorts: [{ propertyKey: 'rating', direction: 'desc' }],
						aggregations: { rating: 'avg' }
					}
				],
				sampleRows: [
					{
						key: 'lb-1',
						title: 'Designing Data-Intensive Applications',
						cells: {
							author: { kind: 'text', value: 'Martin Kleppmann' },
							format: { kind: 'select', value: 'Book' },
							status: { kind: 'select', value: 'Finished' },
							rating: { kind: 'number', value: 5 }
						}
					},
					{
						key: 'lb-2',
						title: 'A Philosophy of Software Design',
						cells: {
							author: { kind: 'text', value: 'John Ousterhout' },
							format: { kind: 'select', value: 'Book' },
							status: { kind: 'select', value: 'Reading' },
							rating: { kind: 'number', value: 5 }
						}
					},
					{
						key: 'lb-3',
						title: 'Local-First Software',
						cells: {
							author: { kind: 'text', value: 'Ink & Switch' },
							format: { kind: 'select', value: 'Paper' },
							status: { kind: 'select', value: 'Finished' },
							rating: { kind: 'number', value: 5 }
						}
					}
				]
			}
		]
	},
	{
		id: 'habit-goal-tracker',
		title: 'Personal Goals & Habit Tracker',
		icon: '🌱',
		category: 'personal',
		description:
			'Track quarterly personal goals with automatic Days Left formula, Board, and Milestone Calendar.',
		capabilities: ['Formulas', 'Board', 'Calendar', 'Table'],
		primaryTableKey: 'goals',
		tables: [
			{
				key: 'goals',
				title: 'Goals & Habits',
				icon: '🌱',
				properties: [
					{ key: 'name', name: 'Goal / Habit', propType: 'title' },
					{
						key: 'area',
						name: 'Area',
						propType: 'select',
						config: { options: ['Health', 'Learning', 'Career', 'Creative'] }
					},
					{
						key: 'status',
						name: 'Status',
						propType: 'status',
						config: { options: ['Not Started', 'Active', 'Completed'] }
					},
					{ key: 'targetDate', name: 'Target Date', propType: 'date' },
					{
						key: 'daysLeft',
						name: 'Days Left',
						propType: 'formula',
						config: { formulaSource: 'dateBetween(prop("Target Date"), today(), "days")' }
					},
					{ key: 'done', name: 'Completed', propType: 'checkbox' }
				],
				views: [
					{ key: 'board', name: 'Goal Board', viewType: 'board', groupByPropertyKey: 'status' },
					{
						key: 'calendar',
						name: 'Milestone Calendar',
						viewType: 'calendar',
						datePropertyKey: 'targetDate'
					},
					{ key: 'table', name: 'All Goals', viewType: 'table', aggregations: { done: 'percent_checked' } }
				],
				sampleRows: [
					{
						key: 'gl-1',
						title: 'Run 10K consistently',
						cells: {
							area: { kind: 'select', value: 'Health' },
							status: { kind: 'select', value: 'Active' },
							targetDate: { kind: 'relativeDate', offsetDays: 45 },
							done: { kind: 'boolean', value: false }
						}
					},
					{
						key: 'gl-2',
						title: 'Publish 4 technical essays',
						cells: {
							area: { kind: 'select', value: 'Creative' },
							status: { kind: 'select', value: 'Active' },
							targetDate: { kind: 'relativeDate', offsetDays: 60 },
							done: { kind: 'boolean', value: false }
						}
					}
				]
			}
		]
	}
]

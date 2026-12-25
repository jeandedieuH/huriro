import { banner, connect, frame, shape, sticky } from './helpers'
import type { BoardTemplateDef } from './types'

export const BUSINESS_EXTRA_BOARD_TEMPLATES: readonly BoardTemplateDef[] = [
	{
		id: 'story-mapping',
		name: 'User Story Mapping',
		category: 'product',
		description:
			'Horizontal backbone activities sliced vertically into Release 1 (MVP), Release 2, and Later.',
		recommendedBackground: 'dots',
		featured: true,
		capabilities: ['Frames', 'Arrow Stages', 'Sticky-to-Task'],
		elements: [
			...banner(
				'hdr',
				'User Story Map',
				'Read activities left → right; slice priority top → bottom into releases'
			),
			shape('a1', 'arrow-right', 40, 86, 224, 54, '1. Discover', { fill: '#dbeafe', stroke: '#2563eb' }),
			shape('a2', 'arrow-right', 284, 86, 224, 54, '2. Choose', { fill: '#dbeafe', stroke: '#2563eb' }),
			shape('a3', 'arrow-right', 528, 86, 224, 54, '3. Create', { fill: '#dbeafe', stroke: '#2563eb' }),
			shape('a4', 'arrow-right', 772, 86, 224, 54, '4. Share', { fill: '#dbeafe', stroke: '#2563eb' }),
			frame('r1', 'Release 1 — MVP', 40, 158, 956, 134, '#f0fdf4', '#4ade80'),
			frame('r2', 'Release 2 — Delight', 40, 310, 956, 128, '#eff6ff', '#60a5fa'),
			frame('r3', 'Later — Explore', 40, 456, 956, 120, '#faf5ff', '#c084fc'),
			sticky('s1', 56, 194, 'Browse by category', 'sticky-green', { parentRef: 'r1', w: 196, h: 78 }),
			sticky('s2', 300, 194, 'Preview SVG / Schema', 'sticky-green', { parentRef: 'r1', w: 196, h: 78 }),
			sticky('s3', 544, 194, '1-click instantiate', 'sticky-green', { parentRef: 'r1', w: 196, h: 78 }),
			sticky('s4', 788, 194, 'Save workspace copy', 'sticky-green', { parentRef: 'r1', w: 196, h: 78 }),
			sticky('s5', 56, 346, 'Filter by capability', 'sticky-blue', { parentRef: 'r2', w: 196, h: 74 }),
			sticky('s6', 544, 346, 'Sample content toggle', 'sticky-blue', { parentRef: 'r2', w: 196, h: 74 }),
			sticky('s7', 788, 490, 'Cross-workspace packs', 'sticky-purple', { parentRef: 'r3', w: 196, h: 68 })
		]
	},
	{
		id: 'opportunity-solution-tree',
		name: 'Opportunity Solution Tree',
		category: 'product',
		description:
			'Teresa Torres-style discovery tree connecting Outcome → Opportunities → Solutions → Experiments.',
		recommendedBackground: 'dots',
		capabilities: ['Curved Connectors', 'Product Discovery', 'Frames'],
		elements: [
			...banner(
				'hdr',
				'Opportunity Solution Tree',
				'Connect measurable product outcomes directly to customer problems and tests'
			),
			shape('out', 'rounded', 390, 88, 250, 74, 'Desired Outcome\nD7 Activation 45%+', {
				fill: '#ede9fe',
				stroke: '#7c3aed'
			}),
			sticky('o1', 150, 218, 'Opportunity 1:\nBlank canvas anxiety', 'sticky-orange', {
				w: 230,
				h: 86,
				sampleOnly: false
			}),
			sticky('o2', 650, 218, 'Opportunity 2:\nHidden DB formulas', 'sticky-orange', {
				w: 230,
				h: 86,
				sampleOnly: false
			}),
			sticky('sol1', 70, 356, 'Solution:\nStarter Kits (3-in-1)', 'sticky-blue', { w: 200, h: 82 }),
			sticky('sol2', 300, 356, 'Solution:\nInline empty strips', 'sticky-blue', { w: 200, h: 82 }),
			sticky('sol3', 665, 356, 'Solution:\nFormula fx badges', 'sticky-blue', { w: 200, h: 82 }),
			sticky('exp1', 70, 478, 'Test: 1-week beta\ncohort tracking', 'sticky-green', { w: 200, h: 76 }),
			connect('c1', 'out', [0.25, 1], 'o1', [0.5, 0], { route: 'curve' }),
			connect('c2', 'out', [0.75, 1], 'o2', [0.5, 0], { route: 'curve' }),
			connect('c3', 'o1', [0.3, 1], 'sol1', [0.5, 0], { route: 'curve' }),
			connect('c4', 'o1', [0.7, 1], 'sol2', [0.5, 0], { route: 'curve' }),
			connect('c5', 'o2', [0.5, 1], 'sol3', [0.5, 0], { route: 'curve' }),
			connect('c6', 'sol1', [0.5, 1], 'exp1', [0.5, 0], { route: 'straight' })
		]
	},
	{
		id: 'business-model-canvas',
		name: 'Business Model Canvas (9-Block)',
		category: 'strategy',
		description:
			'Classic 9-building-block canvas covering Partners, Activities, Value Prop, Customers, Cost & Revenue.',
		recommendedBackground: 'grid',
		featured: true,
		capabilities: ['Business Strategy', '9-Block Grid', 'Frames'],
		elements: [
			...banner(
				'hdr',
				'Business Model Canvas',
				'Complete 9-block strategic blueprint for validating products and business units'
			),
			frame('kp', 'Key Partners', 40, 86, 184, 300, '#f8fafc', '#94a3b8'),
			frame('ka', 'Key Activities', 238, 86, 184, 144, '#eff6ff', '#60a5fa'),
			frame('kr', 'Key Resources', 238, 242, 184, 144, '#eff6ff', '#60a5fa'),
			frame('vp', 'Value Propositions', 436, 86, 196, 300, '#f0fdf4', '#4ade80'),
			frame('cr', 'Relationships', 646, 86, 184, 144, '#faf5ff', '#c084fc'),
			frame('ch', 'Channels', 646, 242, 184, 144, '#faf5ff', '#c084fc'),
			frame('cs', 'Customer Segments', 844, 86, 184, 300, '#fefce8', '#facc15'),
			frame('co', 'Cost Structure', 40, 402, 488, 134, '#fff1f2', '#fb7185'),
			frame('rv', 'Revenue Streams', 540, 402, 488, 134, '#f0fdf4', '#22c55e'),
			sticky('s1', 452, 134, 'All-in-one self-hosted workspace with 125 templates', 'sticky-green', {
				parentRef: 'vp',
				w: 164,
				h: 120
			}),
			sticky('s2', 860, 134, 'Product, Eng, Agency & Startup teams', 'sticky-yellow', {
				parentRef: 'cs',
				w: 152,
				h: 112
			}),
			sticky('s3', 56, 444, 'Infra, Engineering, Support & Security audits', 'sticky-pink', {
				parentRef: 'co',
				w: 280,
				h: 72
			}),
			sticky('s4', 556, 444, 'Team seats + Enterprise SSO & SLA plans', 'sticky-green', {
				parentRef: 'rv',
				w: 280,
				h: 72
			})
		]
	},
	{
		id: 'gtm-launch-wheel',
		name: 'Go-To-Market Launch Map',
		category: 'strategy',
		description:
			'Hub-and-spoke launch board linking Positioning, Pricing, Channels, Sales Enablement, and Metrics.',
		recommendedBackground: 'dots',
		capabilities: ['Curved Connectors', 'Launch Planning', 'Color-Coded Stickies'],
		elements: [
			...banner(
				'hdr',
				'Go-To-Market Launch Map',
				'Coordinate every cross-functional pillar around your launch milestone'
			),
			shape('hub', 'ellipse', 386, 242, 228, 114, 'Launch Day\nTarget: Q1 2027', {
				fill: '#ede9fe',
				stroke: '#7c3aed',
				fontSize: 16
			}),
			sticky('p1', 70, 104, 'Positioning\nUnified workspace + kits', 'sticky-blue', {
				w: 210,
				h: 98,
				sampleOnly: false
			}),
			sticky('p2', 394, 88, 'Pricing & Packaging\nSelf-host + Cloud tiers', 'sticky-green', {
				w: 210,
				h: 98,
				sampleOnly: false
			}),
			sticky('p3', 720, 104, 'Distribution\nBlog, YouTube, GitHub', 'sticky-yellow', {
				w: 210,
				h: 98,
				sampleOnly: false
			}),
			sticky('p4', 70, 396, 'Enablement\nDemo deck & battlecards', 'sticky-orange', {
				w: 210,
				h: 98,
				sampleOnly: false
			}),
			sticky('p5', 394, 412, 'Success Metrics\nD7 activation & ARR', 'sticky-purple', {
				w: 210,
				h: 98,
				sampleOnly: false
			}),
			sticky('p6', 720, 396, 'Lifecycle\nOnboarding email drip', 'sticky-pink', {
				w: 210,
				h: 98,
				sampleOnly: false
			}),
			connect('c1', 'hub', [0, 0.3], 'p1', [1, 0.7], { route: 'curve', endArrow: 'none' }),
			connect('c2', 'hub', [0.5, 0], 'p2', [0.5, 1], { route: 'curve', endArrow: 'none' }),
			connect('c3', 'hub', [1, 0.3], 'p3', [0, 0.7], { route: 'curve', endArrow: 'none' }),
			connect('c4', 'hub', [0, 0.7], 'p4', [1, 0.3], { route: 'curve', endArrow: 'none' }),
			connect('c5', 'hub', [0.5, 1], 'p5', [0.5, 0], { route: 'curve', endArrow: 'none' }),
			connect('c6', 'hub', [1, 0.7], 'p6', [0, 0.3], { route: 'curve', endArrow: 'none' })
		]
	},
	{
		id: 'sales-funnel-map',
		name: 'Revenue & Growth Funnel',
		category: 'strategy',
		description:
			'Visualize conversion stages from Awareness to Referral with target rates and drop-off fixes.',
		recommendedBackground: 'grid',
		capabilities: ['Arrow Stages', 'Growth Metrics', 'Frames'],
		elements: [
			...banner(
				'hdr',
				'AARRR Revenue & Growth Funnel',
				'Spot the biggest drop-off step and focus your next experiment there'
			),
			shape('f1', 'arrow-right', 40, 128, 178, 70, 'Awareness\n50k visits', {
				fill: '#dbeafe',
				stroke: '#2563eb'
			}),
			shape('f2', 'arrow-right', 234, 128, 178, 70, 'Acquisition\n4,200 signups', {
				fill: '#e0e7ff',
				stroke: '#4f46e5'
			}),
			shape('f3', 'arrow-right', 428, 128, 178, 70, 'Activation\n1,900 kits', {
				fill: '#ede9fe',
				stroke: '#7c3aed'
			}),
			shape('f4', 'arrow-right', 622, 128, 178, 70, 'Revenue\n280 paid', {
				fill: '#dcfce7',
				stroke: '#16a34a'
			}),
			shape('f5', 'arrow-right', 816, 128, 178, 70, 'Referral\n118% NDR', {
				fill: '#fef9c3',
				stroke: '#ca8a04'
			}),
			sticky('k1', 40, 238, 'SEO, OSS repos,\nYouTube demos', 'sticky-blue', { w: 178, h: 112 }),
			sticky('k2', 234, 238, '8.4% visitor →\nsignup rate', 'sticky-purple', { w: 178, h: 112 }),
			sticky('k3', 428, 238, '45% create from\ntemplate in D7', 'sticky-purple', { w: 178, h: 112 }),
			sticky('k4', 622, 238, 'Fix: self-host\nupgrade prompt', 'sticky-green', { w: 178, h: 112 }),
			sticky('k5', 816, 238, 'Shared public\ntemplate links', 'sticky-yellow', { w: 178, h: 112 })
		]
	}
]

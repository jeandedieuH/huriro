import { banner, connect, frame, shape, sticky } from './helpers'
import type { BoardTemplateDef } from './types'

export const PRODUCT_BOARD_TEMPLATES: readonly BoardTemplateDef[] = [
	{
		id: 'user-journey',
		name: 'User Journey Map',
		category: 'product',
		description: 'End-to-end customer journey with chevron stages, actions, emotions, and pain points.',
		recommendedBackground: 'dots',
		featured: true,
		capabilities: ['Arrow Stages', 'Frames', 'Color-Coded Stickies'],
		elements: [
			...banner(
				'hdr',
				'Customer User Journey Map',
				'Track user actions (top), feelings (middle), and opportunities (bottom)'
			),
			frame('f1', 'End-to-End Journey', 40, 86, 1000, 460, '#f8fafc', '#cbd5e1'),
			shape('p1', 'arrow-right', 66, 128, 222, 62, '1. Discover', {
				parentRef: 'f1',
				fill: '#dbeafe',
				stroke: '#2563eb'
			}),
			shape('p2', 'arrow-right', 308, 128, 222, 62, '2. Onboard', {
				parentRef: 'f1',
				fill: '#dcfce7',
				stroke: '#16a34a'
			}),
			shape('p3', 'arrow-right', 550, 128, 222, 62, '3. Collaborate', {
				parentRef: 'f1',
				fill: '#fef3c7',
				stroke: '#d97706'
			}),
			shape('p4', 'arrow-right', 792, 128, 222, 62, '4. Expand', {
				parentRef: 'f1',
				fill: '#ede9fe',
				stroke: '#7c3aed'
			}),
			sticky('a1', 68, 218, 'Finds template showcase\nvia search or docs', 'sticky-blue', {
				parentRef: 'f1',
				w: 218,
				h: 120
			}),
			sticky('a2', 310, 218, 'Launches Starter Kit\nin one click', 'sticky-green', {
				parentRef: 'f1',
				w: 218,
				h: 120
			}),
			sticky('a3', 552, 218, 'Edits Doc & Board live\nwith teammates', 'sticky-yellow', {
				parentRef: 'f1',
				w: 218,
				h: 120
			}),
			sticky('a4', 794, 218, 'Saves workspace\ncustom templates', 'sticky-purple', {
				parentRef: 'f1',
				w: 218,
				h: 120
			}),
			sticky('o1', 68, 366, 'Opportunity:\nInstant preview cards', 'sticky-pink', {
				parentRef: 'f1',
				w: 218,
				h: 112
			}),
			sticky('o2', 310, 366, 'Opportunity:\nPre-filled sample dates', 'sticky-pink', {
				parentRef: 'f1',
				w: 218,
				h: 112
			}),
			sticky('o3', 552, 366, 'Opportunity:\nConvert stickies → tasks', 'sticky-pink', {
				parentRef: 'f1',
				w: 218,
				h: 112
			}),
			sticky('o4', 794, 366, 'Opportunity:\nEmbed live DB views', 'sticky-pink', {
				parentRef: 'f1',
				w: 218,
				h: 112
			})
		]
	},
	{
		id: 'storyboard',
		name: 'Wireframe Storyboard',
		category: 'product',
		description: 'Sequential UI screen frames connected by user transition arrows.',
		recommendedBackground: 'grid',
		capabilities: ['Frames', 'Wireframe Shapes', 'Smart Connectors'],
		elements: [
			...banner(
				'hdr',
				'UI Wireframe Storyboard',
				'Sketch low-fidelity screen transitions before investing in high-fidelity mockups'
			),
			frame('f1', 'Screen 1: Gallery Entry', 40, 86, 280, 390, '#ffffff', '#64748b'),
			frame('f2', 'Screen 2: Detail Preview', 390, 86, 280, 390, '#ffffff', '#64748b'),
			frame('f3', 'Screen 3: Active Workspace', 740, 86, 280, 390, '#ffffff', '#64748b'),
			shape('b1', 'rounded', 66, 130, 228, 46, 'Search + Tabs', {
				parentRef: 'f1',
				fill: '#f1f5f9',
				stroke: '#94a3b8'
			}),
			shape('b2', 'rectangle', 66, 194, 228, 240, 'Thumbnail Card Grid', {
				parentRef: 'f1',
				fill: '#f8fafc',
				stroke: '#cbd5e1'
			}),
			shape('b3', 'rectangle', 416, 130, 228, 180, 'Live SVG / Outline Preview', {
				parentRef: 'f2',
				fill: '#eff6ff',
				stroke: '#93c5fd'
			}),
			shape('b4', 'rounded', 416, 332, 228, 46, 'Toggle: Sample Data', {
				parentRef: 'f2',
				fill: '#fef9c3',
				stroke: '#eab308'
			}),
			shape('b5', 'rounded', 416, 394, 228, 44, 'Use Template', {
				parentRef: 'f2',
				fill: '#dcfce7',
				stroke: '#16a34a'
			}),
			shape('b6', 'rounded', 766, 168, 228, 190, 'Doc / Board / DB\nReady to Edit', {
				parentRef: 'f3',
				fill: '#ede9fe',
				stroke: '#8b5cf6'
			}),
			connect('c1', 'f1', [1, 0.5], 'f2', [0, 0.5], { route: 'straight', text: 'Select' }),
			connect('c2', 'f2', [1, 0.5], 'f3', [0, 0.5], { route: 'straight', text: 'Create' })
		]
	},
	{
		id: 'lean-canvas',
		name: 'Lean Canvas',
		category: 'strategy',
		description: 'One-page business model canvas covering Problem, Solution, UVP, Channels, and Metrics.',
		recommendedBackground: 'dots',
		featured: true,
		capabilities: ['Business Strategy', 'Frames', 'Color-Coded Stickies'],
		elements: [
			...banner(
				'hdr',
				'Lean Canvas — Business Model',
				'Validate assumptions quickly on a single page before building'
			),
			frame('f1', '1. Problem', 40, 86, 210, 260, '#fff1f2', '#fb7185'),
			frame('f2', '4. Solution', 266, 86, 210, 260, '#f0fdf4', '#4ade80'),
			frame('f3', '3. Unique Value Prop', 492, 86, 210, 260, '#eff6ff', '#60a5fa'),
			frame('f4', '5. Channels', 718, 86, 210, 260, '#fefce8', '#facc15'),
			frame('f5', '2. Customer Segments', 944, 86, 210, 260, '#faf5ff', '#c084fc'),
			frame('f6', '6. Cost Structure', 40, 368, 540, 170, '#f8fafc', '#94a3b8'),
			frame('f7', '7. Revenue Streams', 606, 368, 548, 170, '#f0fdf4', '#22c55e'),
			sticky('s1', 56, 134, 'Too many disconnected tools', 'sticky-pink', {
				parentRef: 'f1',
				w: 178,
				h: 112
			}),
			sticky('s2', 282, 134, 'Unified workspace + templates', 'sticky-green', {
				parentRef: 'f2',
				w: 178,
				h: 112
			}),
			sticky('s3', 508, 134, 'One self-hosted stack, zero lock-in', 'sticky-blue', {
				parentRef: 'f3',
				w: 178,
				h: 112
			}),
			sticky('s4', 734, 134, 'OSS GitHub + Product SEO', 'sticky-yellow', {
				parentRef: 'f4',
				w: 178,
				h: 112
			}),
			sticky('s5', 960, 134, 'Product & Eng teams (10–500)', 'sticky-purple', {
				parentRef: 'f5',
				w: 178,
				h: 112
			}),
			sticky('s6', 68, 412, 'Cloud infra, R&D, support', 'sticky-orange', { parentRef: 'f6', w: 280, h: 92 }),
			sticky('s7', 634, 412, 'Pro/Business seats + Enterprise SSO', 'sticky-green', {
				parentRef: 'f7',
				w: 280,
				h: 92
			})
		]
	},
	{
		id: 'empathy-map',
		name: 'Empathy Map',
		category: 'product',
		description: 'Synthesize user research across Says, Thinks, Does, and Feels around a central persona.',
		recommendedBackground: 'dots',
		capabilities: ['UX Research', 'Frames', 'Color-Coded Stickies'],
		elements: [
			...banner(
				'hdr',
				'User Empathy Map',
				'Capture verbatim quotes and observations from customer interviews'
			),
			frame('f1', '💬 Says', 40, 86, 360, 230, '#eff6ff', '#60a5fa'),
			frame('f2', '💭 Thinks', 426, 86, 360, 230, '#faf5ff', '#c084fc'),
			frame('f3', '⚡ Does', 40, 340, 360, 230, '#f0fdf4', '#4ade80'),
			frame('f4', '❤️ Feels', 426, 340, 360, 230, '#fff7ed', '#fb923c'),
			shape('persona', 'ellipse', 322, 272, 182, 114, 'Persona:\nTeam Lead', {
				fill: '#fef9c3',
				stroke: '#ca8a04'
			}),
			sticky('s1', 72, 136, '"Where should our specs live?"', 'sticky-blue', {
				parentRef: 'f1',
				w: 220,
				h: 100
			}),
			sticky('s2', 494, 136, 'Worried about tool sprawl & cost', 'sticky-purple', {
				parentRef: 'f2',
				w: 220,
				h: 100
			}),
			sticky('s3', 72, 392, 'Pastes links across 4 apps daily', 'sticky-green', {
				parentRef: 'f3',
				w: 220,
				h: 100
			}),
			sticky('s4', 494, 392, 'Relieved when kits work instantly', 'sticky-orange', {
				parentRef: 'f4',
				w: 220,
				h: 100
			})
		]
	},
	{
		id: 'service-blueprint',
		name: 'Service Blueprint',
		category: 'product',
		description: 'Align customer touchpoints with frontstage actions, backstage ops, and support systems.',
		recommendedBackground: 'grid',
		capabilities: ['Swimlanes', 'Grid Canvas', 'Systems Mapping'],
		elements: [
			...banner(
				'hdr',
				'Service Blueprint',
				'Connect visible customer moments with the internal systems powering them'
			),
			frame('f1', '1. Customer Actions', 40, 86, 940, 120, '#eff6ff', '#60a5fa'),
			frame('f2', '2. Frontstage (UI / Visible)', 40, 222, 940, 120, '#f0fdf4', '#4ade80'),
			frame('f3', '3. Backstage (Internal APIs)', 40, 358, 940, 120, '#fefce8', '#facc15'),
			frame('f4', '4. Supporting Infrastructure', 40, 494, 940, 120, '#faf5ff', '#c084fc'),
			sticky('c1', 90, 112, 'Browses Template Gallery', 'sticky-blue', { parentRef: 'f1', w: 230, h: 72 }),
			sticky('c2', 390, 112, 'Clicks "Use Starter Kit"', 'sticky-blue', { parentRef: 'f1', w: 230, h: 72 }),
			sticky('c3', 690, 112, 'Invites team to Hub Doc', 'sticky-blue', { parentRef: 'f1', w: 230, h: 72 }),
			sticky('fs1', 90, 248, 'Renders SVG & Doc Preview', 'sticky-green', { parentRef: 'f2', w: 230, h: 72 }),
			sticky('fs2', 390, 248, 'Shows creation toast & opens Hub', 'sticky-green', {
				parentRef: 'f2',
				w: 230,
				h: 72
			}),
			sticky('bs1', 390, 384, 'TX creates DB + Board + Doc', 'sticky-yellow', {
				parentRef: 'f3',
				w: 230,
				h: 72
			}),
			sticky('si1', 390, 520, 'PG19 RLS + Outbox + Valkey', 'sticky-purple', {
				parentRef: 'f4',
				w: 230,
				h: 72
			}),
			connect('l1', 'c2', [0.5, 1], 'fs2', [0.5, 0], { route: 'straight' }),
			connect('l2', 'fs2', [0.5, 1], 'bs1', [0.5, 0], { route: 'straight' }),
			connect('l3', 'bs1', [0.5, 1], 'si1', [0.5, 0], { route: 'straight' })
		]
	}
]

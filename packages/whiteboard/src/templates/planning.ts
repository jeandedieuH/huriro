import { banner, connect, frame, shape, sticky } from './helpers'
import type { BoardTemplateDef } from './types'

export const PLANNING_BOARD_TEMPLATES: readonly BoardTemplateDef[] = [
	{
		id: 'kanban',
		name: 'Kanban Board',
		category: 'planning',
		description:
			'Color-coded To Do, In Progress, Review, and Done columns built for sticky-to-task conversion.',
		recommendedBackground: 'dots',
		featured: true,
		capabilities: ['Frames', 'Sticky-to-Task', 'Drag & Organize'],
		elements: [
			...banner(
				'hdr',
				'Team Kanban Board',
				'Select any sticky note → Convert to Task to push straight into your project tracker'
			),
			frame('f1', 'Backlog / To Do', 40, 86, 250, 440, '#f8fafc', '#94a3b8'),
			frame('f2', 'In Progress', 316, 86, 250, 440, '#eff6ff', '#60a5fa'),
			frame('f3', 'In Review', 592, 86, 250, 440, '#fefce8', '#facc15'),
			frame('f4', 'Done', 868, 86, 250, 440, '#f0fdf4', '#4ade80'),
			sticky('s1', 60, 128, 'Define acceptance gates', 'sticky-yellow', { parentRef: 'f1', w: 210, h: 112 }),
			sticky('s2', 60, 260, 'Draft API contract', 'sticky-yellow', { parentRef: 'f1', w: 210, h: 112 }),
			sticky('s3', 336, 128, 'Build template gallery UI', 'sticky-blue', { parentRef: 'f2', w: 210, h: 112 }),
			sticky('s4', 612, 128, 'Security & RLS review', 'sticky-purple', { parentRef: 'f3', w: 210, h: 112 }),
			sticky('s5', 888, 128, 'Ship core schema v1', 'sticky-green', { parentRef: 'f4', w: 210, h: 112 })
		]
	},
	{
		id: 'swot',
		name: 'SWOT Analysis',
		category: 'strategy',
		description: 'Color-coded 2×2 strategic grid for Strengths, Weaknesses, Opportunities, and Threats.',
		recommendedBackground: 'dots',
		capabilities: ['Frames', '2×2 Matrix', 'Dot Voting Ready'],
		elements: [
			...banner(
				'hdr',
				'SWOT Strategic Analysis',
				'Evaluate internal capabilities (top) and external market forces (bottom)'
			),
			frame('f1', '💪 Strengths (Internal)', 40, 86, 390, 250, '#f0fdf4', '#4ade80'),
			frame('f2', '⚠️ Weaknesses (Internal)', 456, 86, 390, 250, '#fff7ed', '#fb923c'),
			frame('f3', '🚀 Opportunities (External)', 40, 360, 390, 250, '#eff6ff', '#60a5fa'),
			frame('f4', '🛡️ Threats (External)', 456, 360, 390, 250, '#fdf2f8', '#f472b6'),
			sticky('s1', 72, 134, 'Unified Docs + Boards + DBs in one RLS boundary', 'sticky-green', {
				parentRef: 'f1',
				w: 320,
				h: 110
			}),
			sticky('s2', 488, 134, 'Initial blank-canvas learning curve', 'sticky-orange', {
				parentRef: 'f2',
				w: 320,
				h: 110
			}),
			sticky('s3', 72, 408, 'Enterprise demand for self-hosted suites', 'sticky-blue', {
				parentRef: 'f3',
				w: 320,
				h: 110
			}),
			sticky('s4', 488, 408, 'Switching friction from incumbents', 'sticky-pink', {
				parentRef: 'f4',
				w: 320,
				h: 110
			})
		]
	},
	{
		id: 'decision-matrix',
		name: 'Decision Matrix (2×2)',
		category: 'planning',
		description: 'Prioritize initiatives across Impact vs. Effort quadrants to spotlight Quick Wins.',
		recommendedBackground: 'grid',
		featured: true,
		capabilities: ['2×2 Matrix', 'Dot Voting Ready', 'Sticky-to-Task'],
		elements: [
			...banner(
				'hdr',
				'Impact × Effort Decision Matrix',
				'Run a 3-minute Dot Vote to pick your top 3 Quick Wins for the next cycle'
			),
			frame('f1', '⚡ Quick Wins (High Impact · Low Effort)', 40, 86, 380, 256, '#f0fdf4', '#22c55e'),
			frame('f2', '🏔️ Major Bets (High Impact · High Effort)', 444, 86, 380, 256, '#eff6ff', '#3b82f6'),
			frame('f3', '🧩 Fill-Ins (Low Impact · Low Effort)', 40, 364, 380, 256, '#fefce8', '#eab308'),
			frame('f4', '⏸️ Defer (Low Impact · High Effort)', 444, 364, 380, 256, '#fdf2f8', '#ec4899'),
			sticky('s1', 76, 138, 'Template gallery quick-start strips', 'sticky-green', {
				parentRef: 'f1',
				w: 300,
				h: 108
			}),
			sticky('s2', 480, 138, 'Cross-surface Starter Kits', 'sticky-blue', {
				parentRef: 'f2',
				w: 300,
				h: 108
			}),
			sticky('s3', 76, 416, 'Extra cover gradient presets', 'sticky-yellow', {
				parentRef: 'f3',
				w: 300,
				h: 108
			}),
			sticky('s4', 480, 416, 'Custom theme builder', 'sticky-pink', { parentRef: 'f4', w: 300, h: 108 })
		]
	},
	{
		id: 'roadmap-swimlanes',
		name: 'Now / Next / Later Roadmap',
		category: 'planning',
		description: 'Outcome-driven product roadmap swimlanes across Now, Next, and Later horizons.',
		recommendedBackground: 'grid',
		capabilities: ['Frames', 'Swimlanes', 'Arrow Headers'],
		elements: [
			...banner(
				'hdr',
				'Now / Next / Later Product Roadmap',
				'Align stakeholders on priorities without committing to brittle exact dates'
			),
			shape('h1', 'arrow-right', 40, 86, 300, 56, 'NOW (Current Quarter)', {
				fill: '#dcfce7',
				stroke: '#16a34a'
			}),
			shape('h2', 'arrow-right', 360, 86, 300, 56, 'NEXT (1–2 Quarters)', {
				fill: '#dbeafe',
				stroke: '#2563eb'
			}),
			shape('h3', 'arrow-right', 680, 86, 300, 56, 'LATER (Exploring)', {
				fill: '#f3e8ff',
				stroke: '#9333ea'
			}),
			frame('f1', 'Committed', 40, 160, 300, 360, '#f0fdf4', '#86efac'),
			frame('f2', 'Shaping', 360, 160, 300, 360, '#eff6ff', '#93c5fd'),
			frame('f3', 'Discovery', 680, 160, 300, 360, '#faf5ff', '#d8b4fe'),
			sticky('s1', 72, 204, 'Unified Template Gallery\n(70 templates)', 'sticky-green', {
				parentRef: 'f1',
				w: 236,
				h: 112
			}),
			sticky('s2', 392, 204, 'Automated Starter Kit workflows', 'sticky-blue', {
				parentRef: 'f2',
				w: 236,
				h: 112
			}),
			sticky('s3', 712, 204, 'Template sharing across workspaces', 'sticky-purple', {
				parentRef: 'f3',
				w: 236,
				h: 112
			})
		]
	},
	{
		id: 'org-chart',
		name: 'Team Org Chart',
		category: 'planning',
		description: 'Clear reporting hierarchy with leadership root node and department leads.',
		recommendedBackground: 'dots',
		capabilities: ['Smart Connectors', 'Clean Hierarchy', 'Onboarding Ready'],
		elements: [
			...banner(
				'hdr',
				'Team Organization Chart',
				'Click any card to add role titles, focus areas, or @handles'
			),
			shape('ceo', 'rounded', 390, 96, 220, 74, 'CEO / Founder\n@elena', {
				fill: '#ede9fe',
				stroke: '#7c3aed'
			}),
			shape('eng', 'rounded', 80, 240, 210, 74, 'VP Engineering\n@daniel', {
				fill: '#dbeafe',
				stroke: '#2563eb'
			}),
			shape('prod', 'rounded', 395, 240, 210, 74, 'Head of Product\n@maya', {
				fill: '#dcfce7',
				stroke: '#16a34a'
			}),
			shape('ops', 'rounded', 710, 240, 210, 74, 'Head of GTM & Ops\n@priya', {
				fill: '#fef3c7',
				stroke: '#d97706'
			}),
			shape('t1', 'rectangle', 80, 384, 210, 68, 'Platform & Sync\n(6 engineers)', {
				fill: '#ffffff',
				stroke: '#94a3b8',
				sampleOnly: true
			}),
			shape('t2', 'rectangle', 395, 384, 210, 68, 'Design & Research\n(3 designers)', {
				fill: '#ffffff',
				stroke: '#94a3b8',
				sampleOnly: true
			}),
			shape('t3', 'rectangle', 710, 384, 210, 68, 'Sales & Success\n(5 team members)', {
				fill: '#ffffff',
				stroke: '#94a3b8',
				sampleOnly: true
			}),
			connect('c1', 'ceo', [0.5, 1], 'eng', [0.5, 0]),
			connect('c2', 'ceo', [0.5, 1], 'prod', [0.5, 0]),
			connect('c3', 'ceo', [0.5, 1], 'ops', [0.5, 0]),
			connect('c4', 'eng', [0.5, 1], 't1', [0.5, 0], { sampleOnly: true }),
			connect('c5', 'prod', [0.5, 1], 't2', [0.5, 0], { sampleOnly: true }),
			connect('c6', 'ops', [0.5, 1], 't3', [0.5, 0], { sampleOnly: true })
		]
	}
]

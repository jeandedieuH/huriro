import { banner, connect, frame, shape, sticky } from './helpers'
import type { BoardTemplateDef } from './types'

export const WORKSHOP_BOARD_TEMPLATES: readonly BoardTemplateDef[] = [
	{
		id: 'retrospective',
		name: 'Sprint Retrospective',
		category: 'workshop',
		description: 'Reflect on wins, friction points, shout-outs, and concrete next-sprint action items.',
		recommendedBackground: 'dots',
		featured: true,
		capabilities: ['Dot Voting Ready', 'Sticky-to-Task', 'Facilitation Timer'],
		elements: [
			...banner(
				'hdr',
				'Sprint Retrospective',
				'Start a 5-min timer → brainstorm stickies → dot vote top 3 → convert Action Items to tasks'
			),
			frame('f1', '🌟 Went Well', 40, 86, 290, 420, '#f0fdf4', '#4ade80'),
			frame('f2', '🛠️ To Improve', 356, 86, 290, 420, '#fff7ed', '#fb923c'),
			frame('f3', '⚡ Action Items', 672, 86, 290, 420, '#faf5ff', '#c084fc'),
			sticky('s1', 74, 136, 'Zero regressions in latest release', 'sticky-green', {
				parentRef: 'f1',
				w: 222,
				h: 112
			}),
			sticky('s2', 74, 270, 'Clear RFC review turnaround', 'sticky-green', {
				parentRef: 'f1',
				w: 222,
				h: 112
			}),
			sticky('s3', 390, 136, 'Earlier design handoff before sprint kickoff', 'sticky-orange', {
				parentRef: 'f2',
				w: 222,
				h: 112
			}),
			sticky('s4', 706, 136, 'Schedule weekly 30m pairing block', 'sticky-purple', {
				parentRef: 'f3',
				w: 222,
				h: 112
			})
		]
	},
	{
		id: 'affinity-map',
		name: 'Affinity Map',
		category: 'workshop',
		description: 'Cluster brainstorming notes into emergent themes for fast team synthesis.',
		recommendedBackground: 'dots',
		capabilities: ['Frames', 'AI Cluster Ready', 'Dot Voting Ready'],
		elements: [
			...banner(
				'hdr',
				'Brainstorm & Affinity Map',
				'Drop unsorted notes on the left, then group into themes (or run AI Cluster)'
			),
			frame('f1', 'Inbox (Unsorted)', 40, 86, 280, 400, '#fefce8', '#facc15'),
			frame('f2', 'Theme A: Onboarding', 350, 86, 280, 400, '#eff6ff', '#60a5fa'),
			frame('f3', 'Theme B: Performance', 660, 86, 280, 400, '#f0fdf4', '#4ade80'),
			sticky('s1', 74, 134, 'Add sample dates to DBs', 'sticky-yellow', { parentRef: 'f1', w: 210, h: 100 }),
			sticky('s2', 74, 254, 'Show formula tooltips', 'sticky-yellow', { parentRef: 'f1', w: 210, h: 100 }),
			sticky('s3', 384, 134, 'Interactive empty states', 'sticky-blue', { parentRef: 'f2', w: 210, h: 100 }),
			sticky('s4', 694, 134, 'Lazy-load gallery chunk', 'sticky-green', { parentRef: 'f3', w: 210, h: 100 })
		]
	},
	{
		id: 'icebreaker-checkin',
		name: 'Team Icebreaker Check-In',
		category: 'workshop',
		description: 'Warm, fast team opener with energy spectrum, current win, and fun prompt.',
		recommendedBackground: 'dots',
		capabilities: ['Workshop Ready', 'Color-Coded Stickies', 'Remote Friendly'],
		elements: [
			...banner(
				'hdr',
				'Team Check-In & Icebreaker',
				'Grab a sticky note, add your name, and answer each prompt in 2 minutes'
			),
			frame('f1', '🔋 Energy Level (1–5)', 40, 86, 290, 320, '#eff6ff', '#60a5fa'),
			frame('f2', '🏆 Small Win This Week', 356, 86, 290, 320, '#f0fdf4', '#4ade80'),
			frame('f3', '🎲 Fun Prompt', 672, 86, 290, 320, '#fdf2f8', '#f472b6'),
			sticky('s1', 74, 136, 'Maya — 4/5 (coffee helped!)', 'sticky-blue', {
				parentRef: 'f1',
				w: 222,
				h: 100
			}),
			sticky('s2', 390, 136, 'Daniel — Shipped fast SVG previews', 'sticky-green', {
				parentRef: 'f2',
				w: 222,
				h: 100
			}),
			sticky('s3', 706, 136, 'Best meal you cooked recently?', 'sticky-pink', {
				parentRef: 'f3',
				w: 222,
				h: 100
			})
		]
	},
	{
		id: 'root-cause-fishbone',
		name: 'Root Cause Fishbone',
		category: 'workshop',
		description: 'Ishikawa cause-and-effect diagram organizing incident factors across 4 branches.',
		recommendedBackground: 'grid',
		capabilities: ['Incident Review', 'Smart Connectors', 'Frames'],
		elements: [
			...banner(
				'hdr',
				'Root Cause Analysis (Fishbone)',
				'Trace contributing causes from each branch directly to the problem statement'
			),
			shape('head', 'hexagon', 760, 224, 220, 110, 'Problem Statement\n(e.g. API 503 Spike)', {
				fill: '#fee2e2',
				stroke: '#dc2626'
			}),
			shape('b1', 'rounded', 120, 110, 190, 62, 'People & Process', { fill: '#dbeafe', stroke: '#2563eb' }),
			shape('b2', 'rounded', 420, 110, 190, 62, 'Code & Config', { fill: '#fef3c7', stroke: '#d97706' }),
			shape('b3', 'rounded', 120, 384, 190, 62, 'Infrastructure', { fill: '#dcfce7', stroke: '#16a34a' }),
			shape('b4', 'rounded', 420, 384, 190, 62, 'Monitoring / Alerts', {
				fill: '#ede9fe',
				stroke: '#7c3aed'
			}),
			shape('spine', 'rounded', 64, 256, 140, 44, 'Root Factors', { fill: '#f1f5f9', stroke: '#64748b' }),
			sticky('s1', 420, 184, 'Pool bulkhead defaulted to 0', 'sticky-yellow', { w: 210, h: 66 }),
			sticky('s2', 120, 304, 'No staging load test for CSV import', 'sticky-green', { w: 220, h: 66 }),
			connect('c0', 'spine', [1, 0.5], 'head', [0, 0.5], { route: 'straight' }),
			connect('c1', 'b1', [1, 1], 'head', [0.1, 0.1], { route: 'straight', stroke: '#2563eb' }),
			connect('c2', 'b2', [1, 1], 'head', [0.3, 0], { route: 'straight', stroke: '#d97706' }),
			connect('c3', 'b3', [1, 0], 'head', [0.1, 0.9], { route: 'straight', stroke: '#16a34a' }),
			connect('c4', 'b4', [1, 0], 'head', [0.3, 1], { route: 'straight', stroke: '#7c3aed' })
		]
	},
	{
		id: 'design-critique',
		name: 'Async Design Critique',
		category: 'workshop',
		description: 'Structured review board for Roses (likes), Thorns (risks), Buds (ideas), and Questions.',
		recommendedBackground: 'dots',
		capabilities: ['Design Review', 'Dot Voting Ready', 'Frames'],
		elements: [
			...banner(
				'hdr',
				'Async Design Critique Board',
				'Drop screenshots in the center frame, then collect feedback around the edges'
			),
			frame('f0', '🖼️ Place Designs / Mockups Here', 336, 160, 360, 290, '#f8fafc', '#64748b'),
			frame('f1', '🌹 Works Well', 40, 86, 266, 200, '#f0fdf4', '#4ade80'),
			frame('f2', '🤔 Questions', 40, 312, 266, 200, '#eff6ff', '#60a5fa'),
			frame('f3', '🌵 Concerns / Risks', 726, 86, 266, 200, '#fff1f2', '#fb7185'),
			frame('f4', '🌱 New Ideas', 726, 312, 266, 200, '#faf5ff', '#c084fc'),
			sticky('s1', 64, 134, 'Clear visual hierarchy on cards', 'sticky-green', {
				parentRef: 'f1',
				w: 214,
				h: 96
			}),
			sticky('s2', 64, 360, 'Should mobile show tabs or chips?', 'sticky-blue', {
				parentRef: 'f2',
				w: 214,
				h: 96
			}),
			sticky('s3', 750, 134, 'Check contrast on muted labels', 'sticky-pink', {
				parentRef: 'f3',
				w: 214,
				h: 96
			}),
			sticky('s4', 750, 360, 'Add keyboard "/" search focus', 'sticky-purple', {
				parentRef: 'f4',
				w: 214,
				h: 96
			})
		]
	}
]

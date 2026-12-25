import { banner, connect, frame, shape, sticky } from './helpers'
import type { BoardTemplateDef } from './types'

export const CREATIVE_BOARD_TEMPLATES: readonly BoardTemplateDef[] = [
	{
		id: 'sail-boat-retro',
		name: 'Sailboat Retrospective',
		category: 'workshop',
		description:
			'Visual team retro with Wind (pushing forward), Anchors (holding back), Rocks (risks), and Island Goal.',
		recommendedBackground: 'dots',
		featured: true,
		capabilities: ['Dot Voting Ready', 'Facilitation Timer', 'Color-Coded Stickies'],
		elements: [
			...banner(
				'hdr',
				'Sailboat Retrospective',
				'Brainstorm across Wind, Anchors, and Rocks — then dot-vote the top action to unblock'
			),
			frame('wind', '💨 Wind (What pushed us forward)', 40, 86, 310, 210, '#f0fdf4', '#4ade80'),
			frame('goal', '🏝️ Island Goal (Where we are heading)', 690, 86, 290, 210, '#fefce8', '#facc15'),
			frame('anchor', '⚓ Anchors (What slowed us down)', 40, 320, 460, 200, '#fff7ed', '#fb923c'),
			frame('rocks', '🪨 Rocks (Upcoming risks)', 524, 320, 456, 200, '#fff1f2', '#fb7185'),
			shape('boat', 'hexagon', 418, 134, 206, 108, '⛵ Our Team\nSprint 42', {
				fill: '#dbeafe',
				stroke: '#2563eb'
			}),
			sticky('w1', 68, 134, 'Strong pairing on template gallery', 'sticky-green', {
				parentRef: 'wind',
				w: 248,
				h: 100
			}),
			sticky('g1', 718, 134, 'Hit 45% workspace activation', 'sticky-yellow', {
				parentRef: 'goal',
				w: 234,
				h: 100
			}),
			sticky('a1', 68, 368, 'Slow staging DB resets', 'sticky-orange', {
				parentRef: 'anchor',
				w: 220,
				h: 98
			}),
			sticky('r1', 552, 368, 'Enterprise SSO edge cases', 'sticky-pink', {
				parentRef: 'rocks',
				w: 220,
				h: 98
			}),
			connect('c1', 'wind', [1, 0.5], 'boat', [0, 0.5], { route: 'straight', stroke: '#22c55e' }),
			connect('c2', 'boat', [1, 0.5], 'goal', [0, 0.5], { route: 'straight', stroke: '#ca8a04' })
		]
	},
	{
		id: 'crazy-8s-sketch',
		name: 'Crazy 8s Rapid Ideation',
		category: 'workshop',
		description:
			'Classic 4×2 sketching grid (8 minutes, 8 ideas) designed for rapid design sprints and dot voting.',
		recommendedBackground: 'grid',
		capabilities: ['Design Sprint', 'Dot Voting Ready', '8 Frames'],
		elements: [
			...banner(
				'hdr',
				'Crazy 8s — Rapid Ideation',
				'Set an 8-minute timer: sketch or drop one bold concept inside each frame (1 min each)'
			),
			frame('c1', '1. Idea One', 40, 86, 224, 194, '#ffffff', '#94a3b8'),
			frame('c2', '2. Idea Two', 284, 86, 224, 194, '#ffffff', '#94a3b8'),
			frame('c3', '3. Idea Three', 528, 86, 224, 194, '#ffffff', '#94a3b8'),
			frame('c4', '4. Idea Four', 772, 86, 224, 194, '#ffffff', '#94a3b8'),
			frame('c5', '5. Idea Five', 40, 300, 224, 194, '#ffffff', '#94a3b8'),
			frame('c6', '6. Idea Six', 284, 300, 224, 194, '#ffffff', '#94a3b8'),
			frame('c7', '7. Idea Seven', 528, 300, 224, 194, '#ffffff', '#94a3b8'),
			frame('c8', '8. Idea Eight', 772, 300, 224, 194, '#ffffff', '#94a3b8'),
			sticky('s1', 64, 134, 'Quick sketch or\nconcept note #1', 'sticky-yellow', {
				parentRef: 'c1',
				w: 176,
				h: 108
			}),
			sticky('s2', 308, 134, 'Wildest opposite\napproach', 'sticky-blue', { parentRef: 'c2', w: 176, h: 108 })
		]
	},
	{
		id: 'persona-canvas',
		name: 'Customer Persona Canvas',
		category: 'product',
		description:
			'Research-backed persona sheet with profile, quote bubble, goals, frustrations, and buying triggers.',
		recommendedBackground: 'dots',
		capabilities: ['UX Research', 'Speech Bubble', 'Frames'],
		elements: [
			...banner(
				'hdr',
				'Customer Persona Canvas',
				'Keep this board pinned next to PRDs to anchor product choices in real user needs'
			),
			frame('prof', '👤 Profile', 40, 86, 270, 390, '#eff6ff', '#60a5fa'),
			shape('avatar', 'ellipse', 100, 134, 148, 118, 'Taylor Chen\nVP Engineering', {
				parentRef: 'prof',
				fill: '#dbeafe',
				stroke: '#2563eb'
			}),
			shape('quote', 'speech', 58, 286, 234, 108, '"I want one secure tool\nmy team actually loves."', {
				parentRef: 'prof',
				fill: '#ffffff',
				stroke: '#3b82f6'
			}),
			frame('goals', '🎯 Goals & Motivations', 336, 86, 310, 184, '#f0fdf4', '#4ade80'),
			frame('pain', '😖 Frustrations & Blockers', 670, 86, 310, 184, '#fff1f2', '#fb7185'),
			frame('tools', '🛠️ Current Tools & Stack', 336, 292, 310, 184, '#fefce8', '#facc15'),
			frame('trig', '⚡ Buying Triggers', 670, 292, 310, 184, '#faf5ff', '#c084fc'),
			sticky('g1', 362, 134, 'Consolidate docs, boards & tasks with SSO', 'sticky-green', {
				parentRef: 'goals',
				w: 258,
				h: 102
			}),
			sticky('p1', 696, 134, 'Scattered knowledge & rising SaaS seat costs', 'sticky-pink', {
				parentRef: 'pain',
				w: 258,
				h: 102
			}),
			sticky('t1', 362, 340, 'GitHub, Slack, Notion, Miro, Jira', 'sticky-yellow', {
				parentRef: 'tools',
				w: 258,
				h: 102
			}),
			sticky('tr1', 696, 340, 'Annual renewal spike or audit request', 'sticky-purple', {
				parentRef: 'trig',
				w: 258,
				h: 102
			})
		]
	},
	{
		id: 'video-storyboard-grid',
		name: 'Video & Podcast Storyboard',
		category: 'creative',
		description:
			'Six sequential scene frames (Hook, Problem, Demo, Proof, Twist, CTA) for creators and video teams.',
		recommendedBackground: 'grid',
		featured: true,
		capabilities: ['Creator Studio', '6 Scene Frames', 'Smart Connectors'],
		elements: [
			...banner(
				'hdr',
				'Video Storyboard — 6-Beat Arc',
				'Map visuals, transitions, and voiceover beats before hitting record'
			),
			frame('b1', '1. Hook (0:00–0:15)', 40, 86, 290, 186, '#fff1f2', '#fb7185'),
			frame('b2', '2. Problem (0:15–1:00)', 360, 86, 290, 186, '#fff7ed', '#fb923c'),
			frame('b3', '3. Live Demo (1:00–3:30)', 680, 86, 290, 186, '#eff6ff', '#60a5fa'),
			frame('b4', '4. Proof / Metrics', 40, 310, 290, 186, '#f0fdf4', '#4ade80'),
			frame('b5', '5. Key Insight / Twist', 360, 310, 290, 186, '#faf5ff', '#c084fc'),
			frame('b6', '6. CTA & End Card', 680, 310, 290, 186, '#fefce8', '#facc15'),
			sticky('s1', 68, 136, 'Open with 4-tab chaos → 1 clean kit click', 'sticky-pink', {
				parentRef: 'b1',
				w: 234,
				h: 102
			}),
			sticky('s2', 388, 136, 'Show time lost syncing wiki & tasks', 'sticky-orange', {
				parentRef: 'b2',
				w: 234,
				h: 102
			}),
			sticky('s3', 708, 136, 'Record Template Gallery live tour', 'sticky-blue', {
				parentRef: 'b3',
				w: 234,
				h: 102
			}),
			sticky('s4', 68, 360, 'Reveal 45% activation jump chart', 'sticky-green', {
				parentRef: 'b4',
				w: 234,
				h: 102
			}),
			sticky('s5', 388, 360, 'Zero lock-in: self-host in 2 min', 'sticky-purple', {
				parentRef: 'b5',
				w: 234,
				h: 102
			}),
			sticky('s6', 708, 360, 'Link starter kit guide + subscribe', 'sticky-yellow', {
				parentRef: 'b6',
				w: 234,
				h: 102
			}),
			connect('c1', 'b1', [1, 0.5], 'b2', [0, 0.5], { route: 'straight' }),
			connect('c2', 'b2', [1, 0.5], 'b3', [0, 0.5], { route: 'straight' }),
			connect('c3', 'b4', [1, 0.5], 'b5', [0, 0.5], { route: 'straight' }),
			connect('c4', 'b5', [1, 0.5], 'b6', [0, 0.5], { route: 'straight' })
		]
	},
	{
		id: 'moodboard-brand-kit',
		name: 'Brand Identity & Moodboard',
		category: 'creative',
		description:
			'Visual direction board organizing color swatches, typography scale, voice & tone, and imagery mood.',
		recommendedBackground: 'dots',
		capabilities: ['Brand Design', 'Color Swatches', 'Frames'],
		elements: [
			...banner(
				'hdr',
				'Brand Identity & Moodboard',
				'Align designers and stakeholders on palette, type, voice, and visual references'
			),
			frame('pal', '🎨 Color Palette', 40, 86, 440, 180, '#f8fafc', '#94a3b8'),
			shape('sw1', 'rounded', 64, 134, 88, 96, 'Primary', {
				parentRef: 'pal',
				fill: '#6366f1',
				stroke: '#4f46e5',
				textColor: '#ffffff'
			}),
			shape('sw2', 'rounded', 166, 134, 88, 96, 'Surface', {
				parentRef: 'pal',
				fill: '#f8fafc',
				stroke: '#cbd5e1',
				textColor: '#0f172a'
			}),
			shape('sw3', 'rounded', 268, 134, 88, 96, 'Accent', {
				parentRef: 'pal',
				fill: '#14b8a6',
				stroke: '#0d9488',
				textColor: '#ffffff'
			}),
			shape('sw4', 'rounded', 370, 134, 88, 96, 'Ink', {
				parentRef: 'pal',
				fill: '#0f172a',
				stroke: '#020617',
				textColor: '#ffffff'
			}),
			frame('type', 'Aa Typography Scale', 506, 86, 440, 180, '#ffffff', '#94a3b8'),
			shape('t1', 'rounded', 532, 132, 388, 48, 'Display / Heading — Tight tracking', {
				parentRef: 'type',
				fill: '#f1f5f9',
				stroke: '#cbd5e1',
				fontSize: 16
			}),
			shape('t2', 'rounded', 532, 192, 388, 48, 'Body UI — Readable sans, tabular nums', {
				parentRef: 'type',
				fill: '#f8fafc',
				stroke: '#e2e8f0',
				fontSize: 13
			}),
			frame('voice', '🗣️ Voice & Tone', 40, 290, 440, 200, '#faf5ff', '#c084fc'),
			frame('ref', '🖼️ Imagery & References', 506, 290, 440, 200, '#eff6ff', '#60a5fa'),
			sticky('v1', 64, 340, 'Clear, calm, direct.\nNo hype or filler.', 'sticky-purple', {
				parentRef: 'voice',
				w: 386,
				h: 112
			}),
			sticky('r1', 532, 340, 'Drop screenshot references or paste URLs here', 'sticky-blue', {
				parentRef: 'ref',
				w: 386,
				h: 112
			})
		]
	},
	{
		id: 'concept-study-map',
		name: 'Cornell & Concept Study Map',
		category: 'education',
		description:
			'Visual study canvas connecting a central thesis to definitions, examples, questions, and summary.',
		recommendedBackground: 'dots',
		featured: true,
		capabilities: ['Education & Study', 'Curved Connectors', 'Color-Coded Stickies'],
		elements: [
			...banner(
				'hdr',
				'Concept Study Map (Visual Cornell)',
				'Connect core definitions with worked examples and active recall questions'
			),
			shape('core', 'ellipse', 370, 224, 240, 114, 'Core Topic\n(e.g. CRDTs & Sync)', {
				fill: '#dbeafe',
				stroke: '#2563eb',
				fontSize: 16
			}),
			sticky(
				'def',
				64,
				104,
				'Definitions:\n• Strong eventual consistency\n• Semilattice join',
				'sticky-blue',
				{ w: 230, h: 118, sampleOnly: false }
			),
			sticky('ex', 686, 104, 'Worked Example:\nTwo offline edits merge\nwithout conflicts', 'sticky-green', {
				w: 230,
				h: 118,
				sampleOnly: false
			}),
			sticky(
				'q',
				64,
				348,
				'Active Recall Questions:\n1. Why is idempotency required?\n2. When do tombstones grow?',
				'sticky-yellow',
				{ w: 230, h: 118, sampleOnly: false }
			),
			sticky(
				'sum',
				686,
				348,
				'2-Sentence Summary:\nWrite in your own words\nfor exam mastery.',
				'sticky-purple',
				{ w: 230, h: 118, sampleOnly: false }
			),
			connect('c1', 'core', [0, 0.3], 'def', [1, 0.6], {
				route: 'curve',
				endArrow: 'none',
				stroke: '#3b82f6'
			}),
			connect('c2', 'core', [1, 0.3], 'ex', [0, 0.6], {
				route: 'curve',
				endArrow: 'none',
				stroke: '#22c55e'
			}),
			connect('c3', 'core', [0, 0.7], 'q', [1, 0.4], { route: 'curve', endArrow: 'none', stroke: '#eab308' }),
			connect('c4', 'core', [1, 0.7], 'sum', [0, 0.4], {
				route: 'curve',
				endArrow: 'none',
				stroke: '#8b5cf6'
			})
		]
	}
]

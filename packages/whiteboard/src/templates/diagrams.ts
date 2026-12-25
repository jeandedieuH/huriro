import { banner, connect, frame, shape, sticky } from './helpers'
import type { BoardTemplateDef } from './types'

export const DIAGRAM_BOARD_TEMPLATES: readonly BoardTemplateDef[] = [
	{
		id: 'flowchart',
		name: 'Flowchart',
		category: 'diagram',
		description: 'Decision flow with start, validation, diamond branching, success, and retry paths.',
		recommendedBackground: 'dots',
		featured: true,
		capabilities: ['Smart Connectors', 'Shapes & Diamonds', 'Frames'],
		elements: [
			...banner(
				'hdr',
				'Process Decision Flowchart',
				'Double-click any shape or connector label to customize your workflow'
			),
			frame('f1', 'Process Flow', 40, 82, 920, 420, '#f8fafc', '#cbd5e1'),
			shape('n1', 'rounded', 76, 240, 150, 72, 'Start Request', {
				parentRef: 'f1',
				fill: '#dbeafe',
				stroke: '#2563eb'
			}),
			shape('n2', 'rectangle', 278, 240, 170, 72, 'Validate Input', {
				parentRef: 'f1',
				fill: '#ffffff',
				stroke: '#334155'
			}),
			shape('n3', 'diamond', 506, 222, 146, 108, 'Valid?', {
				parentRef: 'f1',
				fill: '#fef9c3',
				stroke: '#ca8a04'
			}),
			shape('n4', 'rounded', 724, 152, 180, 72, 'Approve & Publish', {
				parentRef: 'f1',
				fill: '#dcfce7',
				stroke: '#16a34a'
			}),
			shape('n5', 'rounded', 724, 316, 180, 72, 'Return 422 Error', {
				parentRef: 'f1',
				fill: '#fee2e2',
				stroke: '#dc2626'
			}),
			connect('c1', 'n1', [1, 0.5], 'n2', [0, 0.5], { parentRef: 'f1' }),
			connect('c2', 'n2', [1, 0.5], 'n3', [0, 0.5], { parentRef: 'f1' }),
			connect('c3', 'n3', [0.5, 0], 'n4', [0, 0.5], { parentRef: 'f1', text: 'Yes', stroke: '#16a34a' }),
			connect('c4', 'n3', [0.5, 1], 'n5', [0, 0.5], { parentRef: 'f1', text: 'No', stroke: '#dc2626' })
		]
	},
	{
		id: 'mind-map',
		name: 'Mind Map',
		category: 'diagram',
		description: 'Central concept branching radially into color-coded strategic themes.',
		recommendedBackground: 'dots',
		featured: true,
		capabilities: ['Curved Connectors', 'Color-Coded Stickies', 'Infinite Canvas'],
		elements: [
			...banner(
				'hdr',
				'Concept Mind Map',
				'Branch outward with curved connectors to explore themes and dependencies'
			),
			shape('center', 'ellipse', 380, 250, 220, 108, 'Central Topic', {
				fill: '#ede9fe',
				stroke: '#7c3aed',
				fontSize: 16
			}),
			sticky('b1', 80, 110, 'Users & Pain Points\n• Fast onboarding\n• Clear defaults', 'sticky-blue', {
				w: 210,
				h: 120,
				sampleOnly: false
			}),
			sticky('b2', 690, 110, 'Architecture\n• Local-first CRDT\n• Postgres RLS', 'sticky-green', {
				w: 210,
				h: 120,
				sampleOnly: false
			}),
			sticky('b3', 80, 386, 'Risks & Limits\n• Bundle <= 200KB\n• Mobile parity', 'sticky-pink', {
				w: 210,
				h: 120,
				sampleOnly: false
			}),
			sticky('b4', 690, 386, 'Milestones\n• Beta launch\n• Team enablement', 'sticky-orange', {
				w: 210,
				h: 120,
				sampleOnly: false
			}),
			connect('c1', 'center', [0, 0.5], 'b1', [1, 0.5], {
				route: 'curve',
				endArrow: 'none',
				stroke: '#3b82f6'
			}),
			connect('c2', 'center', [1, 0.5], 'b2', [0, 0.5], {
				route: 'curve',
				endArrow: 'none',
				stroke: '#22c55e'
			}),
			connect('c3', 'center', [0, 0.5], 'b3', [1, 0.5], {
				route: 'curve',
				endArrow: 'none',
				stroke: '#ec4899'
			}),
			connect('c4', 'center', [1, 0.5], 'b4', [0, 0.5], {
				route: 'curve',
				endArrow: 'none',
				stroke: '#f97316'
			})
		]
	},
	{
		id: 'architecture',
		name: 'System Architecture',
		category: 'diagram',
		description: 'Modern cloud/self-hosted topology with clients, API gateway, worker, Postgres, and Valkey.',
		recommendedBackground: 'grid',
		featured: true,
		capabilities: ['Grid Canvas', 'Cloud & DB Shapes', 'Smart Connectors', 'Frames'],
		elements: [
			...banner(
				'hdr',
				'Service Architecture Topology',
				'Client tier, API/realtime plane, background workers, and durable storage'
			),
			frame('f1', 'Production Boundary', 40, 84, 960, 440, '#f8fafc', '#94a3b8'),
			shape('edge', 'cloud', 72, 240, 146, 86, 'Web / Mobile\nDesktop', {
				parentRef: 'f1',
				fill: '#e0f2fe',
				stroke: '#0284c7'
			}),
			shape('api', 'rectangle', 292, 180, 186, 84, 'API + Realtime\n(Elysia / WS)', {
				parentRef: 'f1',
				fill: '#ffffff',
				stroke: '#1e293b'
			}),
			shape('worker', 'rounded', 292, 326, 186, 80, 'Async Worker\n(Jobs & Sync)', {
				parentRef: 'f1',
				fill: '#fef3c7',
				stroke: '#d97706'
			}),
			shape('db', 'cylinder', 586, 134, 166, 98, 'PostgreSQL 19\n(+ pgvector)', {
				parentRef: 'f1',
				fill: '#dcfce7',
				stroke: '#15803d'
			}),
			shape('cache', 'hexagon', 586, 294, 166, 92, 'Valkey\nPub/Sub & RL', {
				parentRef: 'f1',
				fill: '#fce7f3',
				stroke: '#be185d'
			}),
			shape('s3', 'cylinder', 804, 214, 160, 96, 'Object Storage\n(Files / Snapshots)', {
				parentRef: 'f1',
				fill: '#ede9fe',
				stroke: '#6d28d9'
			}),
			connect('c1', 'edge', [1, 0.5], 'api', [0, 0.5], { parentRef: 'f1', text: 'HTTPS / WS' }),
			connect('c2', 'api', [1, 0.3], 'db', [0, 0.5], { parentRef: 'f1', text: 'RLS TX' }),
			connect('c3', 'api', [1, 0.7], 'cache', [0, 0.4], { parentRef: 'f1' }),
			connect('c4', 'worker', [1, 0.5], 'cache', [0, 0.7], { parentRef: 'f1' }),
			connect('c5', 'worker', [1, 0.2], 'db', [0, 0.8], { parentRef: 'f1' }),
			connect('c6', 'api', [1, 0.5], 's3', [0, 0.3], { parentRef: 'f1' })
		]
	},
	{
		id: 'er-diagram',
		name: 'ER & Data Schema Diagram',
		category: 'diagram',
		description:
			'Entity-relationship diagram mapping workspace-scoped tables, primary keys, and foreign keys.',
		recommendedBackground: 'grid',
		capabilities: ['Grid Canvas', 'Bound Connectors', 'Engineering Docs'],
		elements: [
			...banner(
				'hdr',
				'Relational Schema (ER Diagram)',
				'Every tenant table enforces composite (workspace_id, id) foreign keys + RLS'
			),
			frame('f1', 'Schema Domain', 40, 84, 940, 410, '#f8fafc', '#cbd5e1'),
			shape('ws', 'rectangle', 76, 178, 190, 128, 'workspaces\n──────────\nPK id (uuid)\nslug\nplan_tier', {
				parentRef: 'f1',
				fill: '#dbeafe',
				stroke: '#1d4ed8',
				fontSize: 12
			}),
			shape(
				'db',
				'rectangle',
				360,
				122,
				220,
				146,
				'doc_databases\n──────────\nPK id (uuid)\nFK workspace_id\ntitle\nis_template (bool)',
				{
					parentRef: 'f1',
					fill: '#dcfce7',
					stroke: '#15803d',
					fontSize: 12
				}
			),
			shape(
				'prop',
				'rectangle',
				686,
				110,
				240,
				140,
				'doc_database_properties\n──────────\nPK id (uuid)\nFK database_id\nprop_type\nconfig (jsonb)',
				{
					parentRef: 'f1',
					fill: '#fef9c3',
					stroke: '#ca8a04',
					fontSize: 12
				}
			),
			shape(
				'row',
				'rectangle',
				686,
				290,
				240,
				146,
				'doc_database_rows\n──────────\nPK id (uuid)\nFK database_id\nFK page_id (nullable)\ntitle',
				{
					parentRef: 'f1',
					fill: '#ede9fe',
					stroke: '#7c3aed',
					fontSize: 12
				}
			),
			connect('c1', 'ws', [1, 0.3], 'db', [0, 0.5], { parentRef: 'f1', text: '1 : N' }),
			connect('c2', 'db', [1, 0.35], 'prop', [0, 0.5], { parentRef: 'f1', text: '1 : N' }),
			connect('c3', 'db', [1, 0.75], 'row', [0, 0.5], { parentRef: 'f1', text: '1 : N' })
		]
	},
	{
		id: 'event-storming',
		name: 'Event Storming',
		category: 'diagram',
		description: 'Map domain commands, events, policies, and read models across a left-to-right timeline.',
		recommendedBackground: 'dots',
		capabilities: ['Color-Coded Stickies', 'Workshop Ready', 'Sticky-to-Task'],
		elements: [
			...banner(
				'hdr',
				'Domain Event Storming',
				'Legend: Blue = Command  ·  Orange = Domain Event  ·  Purple = Policy  ·  Green = Read Model'
			),
			frame('f1', 'Timeline Flow (Left → Right)', 40, 84, 960, 390, '#f8fafc', '#cbd5e1'),
			sticky('cmd1', 76, 178, 'Command:\nInstantiate Template', 'sticky-blue', {
				parentRef: 'f1',
				w: 185,
				h: 112,
				sampleOnly: false
			}),
			sticky('evt1', 300, 178, 'Event:\nTemplateInstantiated', 'sticky-orange', {
				parentRef: 'f1',
				w: 185,
				h: 112,
				sampleOnly: false
			}),
			sticky('pol1', 524, 178, 'Policy:\nRecalculate Formulas\n& Rollups', 'sticky-purple', {
				parentRef: 'f1',
				w: 185,
				h: 112,
				sampleOnly: false
			}),
			sticky('rm1', 748, 178, 'Read Model:\nPopulated Board /\nTable View', 'sticky-green', {
				parentRef: 'f1',
				w: 185,
				h: 112,
				sampleOnly: false
			}),
			sticky('q1', 300, 326, 'Hotspot:\nWhat if offline client\ncreates twice?', 'sticky-pink', {
				parentRef: 'f1',
				w: 185,
				h: 100
			}),
			connect('c1', 'cmd1', [1, 0.5], 'evt1', [0, 0.5], { parentRef: 'f1' }),
			connect('c2', 'evt1', [1, 0.5], 'pol1', [0, 0.5], { parentRef: 'f1' }),
			connect('c3', 'pol1', [1, 0.5], 'rm1', [0, 0.5], { parentRef: 'f1' })
		]
	}
]

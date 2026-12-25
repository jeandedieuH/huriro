import { banner, connect, frame, shape, sticky } from './helpers'
import type { BoardTemplateDef } from './types'

export const ENGINEERING_EXTRA_BOARD_TEMPLATES: readonly BoardTemplateDef[] = [
	{
		id: 'c4-container-diagram',
		name: 'C4 Container Architecture',
		category: 'diagram',
		description: 'C4 system context & container diagram separating actors, apps, workers, and data stores.',
		recommendedBackground: 'grid',
		featured: true,
		capabilities: ['Grid Canvas', 'C4 Architecture', 'Smart Connectors', 'Frames'],
		elements: [
			...banner(
				'hdr',
				'C4 Container Architecture',
				'System boundary showing client apps, APIs, background workers, and storage'
			),
			shape('user', 'ellipse', 40, 224, 148, 92, 'Workspace User\n(Browser / Mobile)', {
				fill: '#fef9c3',
				stroke: '#ca8a04'
			}),
			frame('sys', 'Huriro System Boundary', 246, 86, 760, 420, '#f8fafc', '#64748b'),
			shape('web', 'rounded', 284, 134, 180, 82, 'Web SPA (React 19)\n[Vite / Tailwind]', {
				parentRef: 'sys',
				fill: '#dbeafe',
				stroke: '#2563eb'
			}),
			shape('mob', 'rounded', 284, 286, 180, 82, 'Mobile App\n[Expo / Skia]', {
				parentRef: 'sys',
				fill: '#dbeafe',
				stroke: '#2563eb'
			}),
			shape('api', 'rectangle', 536, 206, 190, 92, 'API + Collab Server\n[Elysia / Hocuspocus]', {
				parentRef: 'sys',
				fill: '#ffffff',
				stroke: '#1e293b'
			}),
			shape('pg', 'cylinder', 804, 118, 168, 92, 'PostgreSQL 19\n[RLS + pgvector]', {
				parentRef: 'sys',
				fill: '#dcfce7',
				stroke: '#15803d'
			}),
			shape('vk', 'hexagon', 804, 246, 168, 86, 'Valkey Bus\n[Pub/Sub + RL]', {
				parentRef: 'sys',
				fill: '#fce7f3',
				stroke: '#be185d'
			}),
			shape('obj', 'cylinder', 804, 368, 168, 92, 'Object Store\n[Files / Snapshots]', {
				parentRef: 'sys',
				fill: '#ede9fe',
				stroke: '#6d28d9'
			}),
			connect('c1', 'user', [1, 0.3], 'web', [0, 0.5], { text: 'HTTPS' }),
			connect('c2', 'user', [1, 0.7], 'mob', [0, 0.5], { text: 'HTTPS' }),
			connect('c3', 'web', [1, 0.5], 'api', [0, 0.3], { parentRef: 'sys', text: 'REST/WS' }),
			connect('c4', 'mob', [1, 0.5], 'api', [0, 0.7], { parentRef: 'sys', text: 'Sync' }),
			connect('c5', 'api', [1, 0.25], 'pg', [0, 0.5], { parentRef: 'sys', text: 'SQL' }),
			connect('c6', 'api', [1, 0.55], 'vk', [0, 0.5], { parentRef: 'sys' }),
			connect('c7', 'api', [1, 0.85], 'obj', [0, 0.5], { parentRef: 'sys' })
		]
	},
	{
		id: 'sequence-flow-board',
		name: 'Visual API Sequence Flow',
		category: 'diagram',
		description:
			'Four vertical participant lanes mapping request, auth verification, DB write, and response.',
		recommendedBackground: 'grid',
		capabilities: ['Swimlanes', 'Grid Canvas', 'Bound Connectors'],
		elements: [
			...banner(
				'hdr',
				'API Sequence Flow',
				'Trace step-by-step calls across Client, Auth, Service, and Database lanes'
			),
			frame('l1', '1. Client App', 40, 86, 210, 420, '#eff6ff', '#60a5fa'),
			frame('l2', '2. Auth & RBAC', 278, 86, 210, 420, '#fefce8', '#facc15'),
			frame('l3', '3. Domain Service', 516, 86, 210, 420, '#faf5ff', '#c084fc'),
			frame('l4', '4. PostgreSQL (RLS)', 754, 86, 210, 420, '#f0fdf4', '#4ade80'),
			shape('s1', 'rounded', 64, 144, 162, 54, 'POST /from-template', {
				parentRef: 'l1',
				fill: '#ffffff',
				stroke: '#2563eb'
			}),
			shape('s2', 'rounded', 302, 198, 162, 54, 'Verify JWT + Role', {
				parentRef: 'l2',
				fill: '#ffffff',
				stroke: '#ca8a04'
			}),
			shape('s3', 'rounded', 540, 260, 162, 54, 'Build DB + Rows', {
				parentRef: 'l3',
				fill: '#ffffff',
				stroke: '#7c3aed'
			}),
			shape('s4', 'cylinder', 778, 314, 162, 66, 'Commit TX + Cursor', {
				parentRef: 'l4',
				fill: '#ffffff',
				stroke: '#15803d'
			}),
			shape('s5', 'rounded', 64, 412, 162, 54, '201 Created + Sync', {
				parentRef: 'l1',
				fill: '#dcfce7',
				stroke: '#16a34a'
			}),
			connect('c1', 's1', [1, 0.5], 's2', [0, 0.5], { route: 'straight', text: '1' }),
			connect('c2', 's2', [1, 0.5], 's3', [0, 0.5], { route: 'straight', text: '2' }),
			connect('c3', 's3', [1, 0.5], 's4', [0, 0.5], { route: 'straight', text: '3' }),
			connect('c4', 's4', [0, 0.85], 's5', [1, 0.5], {
				route: 'elbow',
				text: '4 · Return DTO',
				stroke: '#16a34a'
			})
		]
	},
	{
		id: 'ci-cd-pipeline',
		name: 'CI/CD Release Pipeline',
		category: 'diagram',
		description:
			'Automated delivery stages from PR commit through lint, tests, canary gate, prod, and rollback.',
		recommendedBackground: 'grid',
		capabilities: ['Smart Connectors', 'Grid Canvas', 'DevOps Workflow'],
		elements: [
			...banner(
				'hdr',
				'CI/CD Release Pipeline',
				'Every merge must pass automated quality gates before progressive rollout'
			),
			frame('f1', 'Delivery Pipeline', 40, 86, 980, 380, '#f8fafc', '#94a3b8'),
			shape('pr', 'rounded', 66, 200, 134, 70, 'Git Push /\nPull Request', {
				parentRef: 'f1',
				fill: '#dbeafe',
				stroke: '#2563eb'
			}),
			shape('lint', 'rectangle', 238, 200, 148, 70, 'Lint + Types\n+ Boundaries', {
				parentRef: 'f1',
				fill: '#ffffff',
				stroke: '#334155'
			}),
			shape('test', 'rectangle', 424, 200, 144, 70, 'Unit + Bundle\n<= 200KB gz', {
				parentRef: 'f1',
				fill: '#ffffff',
				stroke: '#334155'
			}),
			shape('gate', 'diamond', 606, 180, 132, 110, 'Canary\nHealthy?', {
				parentRef: 'f1',
				fill: '#fef9c3',
				stroke: '#ca8a04'
			}),
			shape('prod', 'rounded', 806, 132, 174, 68, 'Deploy 100%\nProduction', {
				parentRef: 'f1',
				fill: '#dcfce7',
				stroke: '#16a34a'
			}),
			shape('rb', 'rounded', 806, 290, 174, 68, 'Auto Rollback\n+ Alert', {
				parentRef: 'f1',
				fill: '#fee2e2',
				stroke: '#dc2626'
			}),
			connect('c1', 'pr', [1, 0.5], 'lint', [0, 0.5], { parentRef: 'f1' }),
			connect('c2', 'lint', [1, 0.5], 'test', [0, 0.5], { parentRef: 'f1' }),
			connect('c3', 'test', [1, 0.5], 'gate', [0, 0.5], { parentRef: 'f1' }),
			connect('c4', 'gate', [0.5, 0], 'prod', [0, 0.5], { parentRef: 'f1', text: 'Yes', stroke: '#16a34a' }),
			connect('c5', 'gate', [0.5, 1], 'rb', [0, 0.5], { parentRef: 'f1', text: 'No', stroke: '#dc2626' })
		]
	},
	{
		id: 'data-pipeline-etl',
		name: 'Data & AI RAG Pipeline',
		category: 'diagram',
		description:
			'End-to-end retrieval-augmented generation flow from ingestion and pgvector indexing to cited answers.',
		recommendedBackground: 'grid',
		featured: true,
		capabilities: ['AI Architecture', 'Grid Canvas', 'Cloud & DB Shapes'],
		elements: [
			...banner(
				'hdr',
				'AI RAG & Search Pipeline',
				'ACL-aware ingestion, hybrid vector + BM25 retrieval, and grounded citations'
			),
			frame('f1', 'Indexing & Retrieval Flow', 40, 86, 980, 390, '#f8fafc', '#94a3b8'),
			shape('src', 'cloud', 68, 198, 148, 86, 'Docs, Boards\n& Tasks', {
				parentRef: 'f1',
				fill: '#e0f2fe',
				stroke: '#0284c7'
			}),
			shape('chunk', 'rectangle', 258, 204, 152, 74, 'Chunk + Embed\n(Worker Job)', {
				parentRef: 'f1',
				fill: '#fef3c7',
				stroke: '#d97706'
			}),
			shape('vec', 'cylinder', 454, 194, 152, 92, 'pgvector +\nFTS Index', {
				parentRef: 'f1',
				fill: '#dcfce7',
				stroke: '#15803d'
			}),
			shape('acl', 'hexagon', 648, 196, 148, 88, 'Query-Time\nACL Filter', {
				parentRef: 'f1',
				fill: '#fce7f3',
				stroke: '#be185d'
			}),
			shape('llm', 'rounded', 836, 198, 152, 84, 'LLM Synth\n+ Citations', {
				parentRef: 'f1',
				fill: '#ede9fe',
				stroke: '#6d28d9'
			}),
			sticky(
				'note',
				454,
				326,
				'Security invariant:\nnever retrieve chunks outside caller RLS scope',
				'sticky-pink',
				{ parentRef: 'f1', w: 340, h: 92 }
			),
			connect('c1', 'src', [1, 0.5], 'chunk', [0, 0.5], { parentRef: 'f1' }),
			connect('c2', 'chunk', [1, 0.5], 'vec', [0, 0.5], { parentRef: 'f1' }),
			connect('c3', 'vec', [1, 0.5], 'acl', [0, 0.5], { parentRef: 'f1' }),
			connect('c4', 'acl', [1, 0.5], 'llm', [0, 0.5], { parentRef: 'f1' })
		]
	}
]

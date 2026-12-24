import { generateKeyBetween } from '@huriro/domain'
import { createRandomId } from '@huriro/editor'
import type * as Y from 'yjs'
import { type CreateBoardElementInput, createElement } from '../ops/mutations'
import { getBoardMetaMap, listBoardElements } from '../schema/board-doc'

export interface BoardTemplateElementSpec
	extends Omit<CreateBoardElementInput, 'id' | 'parentId' | 'start' | 'end'> {
	readonly ref: string
	readonly parentRef?: string | undefined
	readonly startRef?:
		| { readonly ref: string; readonly anchor: { readonly x: number; readonly y: number } }
		| undefined
	readonly endRef?:
		| { readonly ref: string; readonly anchor: { readonly x: number; readonly y: number } }
		| undefined
	readonly startPoint?: { readonly x: number; readonly y: number } | undefined
	readonly endPoint?: { readonly x: number; readonly y: number } | undefined
}

export interface BoardTemplateDef {
	readonly id: string
	readonly name: string
	readonly category: 'diagram' | 'planning' | 'workshop' | 'product'
	readonly description: string
	readonly elements: readonly BoardTemplateElementSpec[]
}

export const BUILTIN_BOARD_TEMPLATES: readonly BoardTemplateDef[] = [
	{
		id: 'flowchart',
		name: 'Flowchart',
		category: 'diagram',
		description: 'Decision flow with start, process steps, decision diamond, and outcomes.',
		elements: [
			{ ref: 'f1', type: 'frame', x: 40, y: 40, w: 860, h: 460, title: 'Process Flow' },
			{
				ref: 'n1',
				parentRef: 'f1',
				type: 'shape',
				shape: 'rounded',
				x: 80,
				y: 200,
				w: 150,
				h: 72,
				text: 'Start'
			},
			{
				ref: 'n2',
				parentRef: 'f1',
				type: 'shape',
				shape: 'rectangle',
				x: 290,
				y: 200,
				w: 170,
				h: 72,
				text: 'Validate Input'
			},
			{
				ref: 'n3',
				parentRef: 'f1',
				type: 'shape',
				shape: 'diamond',
				x: 520,
				y: 186,
				w: 140,
				h: 100,
				text: 'Valid?'
			},
			{
				ref: 'n4',
				parentRef: 'f1',
				type: 'shape',
				shape: 'rounded',
				x: 720,
				y: 120,
				w: 150,
				h: 72,
				text: 'Publish',
				style: { fill: '#dcfce7' }
			},
			{
				ref: 'n5',
				parentRef: 'f1',
				type: 'shape',
				shape: 'rounded',
				x: 720,
				y: 280,
				w: 150,
				h: 72,
				text: 'Return Error',
				style: { fill: '#fee2e2' }
			},
			{
				ref: 'c1',
				parentRef: 'f1',
				type: 'connector',
				route: 'elbow',
				startRef: { ref: 'n1', anchor: { x: 1, y: 0.5 } },
				endRef: { ref: 'n2', anchor: { x: 0, y: 0.5 } },
				endArrow: 'arrow'
			},
			{
				ref: 'c2',
				parentRef: 'f1',
				type: 'connector',
				route: 'elbow',
				startRef: { ref: 'n2', anchor: { x: 1, y: 0.5 } },
				endRef: { ref: 'n3', anchor: { x: 0, y: 0.5 } },
				endArrow: 'arrow'
			},
			{
				ref: 'c3',
				parentRef: 'f1',
				type: 'connector',
				route: 'elbow',
				startRef: { ref: 'n3', anchor: { x: 0.5, y: 0 } },
				endRef: { ref: 'n4', anchor: { x: 0, y: 0.5 } },
				endArrow: 'arrow',
				text: 'Yes'
			},
			{
				ref: 'c4',
				parentRef: 'f1',
				type: 'connector',
				route: 'elbow',
				startRef: { ref: 'n3', anchor: { x: 0.5, y: 1 } },
				endRef: { ref: 'n5', anchor: { x: 0, y: 0.5 } },
				endArrow: 'arrow',
				text: 'No'
			}
		]
	},
	{
		id: 'kanban',
		name: 'Kanban Board',
		category: 'planning',
		description: 'Three-column To Do, In Progress, and Done sticky board.',
		elements: [
			{ ref: 'f1', type: 'frame', x: 40, y: 40, w: 260, h: 480, title: 'To Do' },
			{ ref: 'f2', type: 'frame', x: 330, y: 40, w: 260, h: 480, title: 'In Progress' },
			{ ref: 'f3', type: 'frame', x: 620, y: 40, w: 260, h: 480, title: 'Done' },
			{
				ref: 's1',
				parentRef: 'f1',
				type: 'sticky',
				x: 70,
				y: 80,
				w: 200,
				h: 140,
				colorToken: 'sticky-yellow',
				text: 'Define requirements'
			},
			{
				ref: 's2',
				parentRef: 'f1',
				type: 'sticky',
				x: 70,
				y: 240,
				w: 200,
				h: 140,
				colorToken: 'sticky-yellow',
				text: 'Draft API contract'
			},
			{
				ref: 's3',
				parentRef: 'f2',
				type: 'sticky',
				x: 360,
				y: 80,
				w: 200,
				h: 140,
				colorToken: 'sticky-blue',
				text: 'Build interactive canvas'
			},
			{
				ref: 's4',
				parentRef: 'f3',
				type: 'sticky',
				x: 650,
				y: 80,
				w: 200,
				h: 140,
				colorToken: 'sticky-green',
				text: 'Ship core schema'
			}
		]
	},
	{
		id: 'retrospective',
		name: 'Sprint Retrospective',
		category: 'workshop',
		description: 'Reflect on what went well, what to improve, and concrete action items.',
		elements: [
			{ ref: 'f1', type: 'frame', x: 40, y: 40, w: 270, h: 460, title: 'Went Well' },
			{ ref: 'f2', type: 'frame', x: 340, y: 40, w: 270, h: 460, title: 'To Improve' },
			{ ref: 'f3', type: 'frame', x: 640, y: 40, w: 270, h: 460, title: 'Action Items' },
			{
				ref: 's1',
				parentRef: 'f1',
				type: 'sticky',
				x: 75,
				y: 80,
				w: 200,
				h: 140,
				colorToken: 'sticky-green',
				text: 'Zero regressions in release'
			},
			{
				ref: 's2',
				parentRef: 'f2',
				type: 'sticky',
				x: 375,
				y: 80,
				w: 200,
				h: 140,
				colorToken: 'sticky-orange',
				text: 'Earlier design handoff'
			},
			{
				ref: 's3',
				parentRef: 'f3',
				type: 'sticky',
				x: 675,
				y: 80,
				w: 200,
				h: 140,
				colorToken: 'sticky-purple',
				text: 'Schedule weekly pairing'
			}
		]
	},
	{
		id: 'mind-map',
		name: 'Mind Map',
		category: 'diagram',
		description: 'Central concept branching outward into four themes.',
		elements: [
			{
				ref: 'center',
				type: 'shape',
				shape: 'ellipse',
				x: 360,
				y: 220,
				w: 200,
				h: 100,
				text: 'Central Topic'
			},
			{
				ref: 'b1',
				type: 'sticky',
				x: 80,
				y: 80,
				w: 180,
				h: 120,
				colorToken: 'sticky-blue',
				text: 'Users & Needs'
			},
			{
				ref: 'b2',
				type: 'sticky',
				x: 660,
				y: 80,
				w: 180,
				h: 120,
				colorToken: 'sticky-green',
				text: 'Architecture'
			},
			{
				ref: 'b3',
				type: 'sticky',
				x: 80,
				y: 340,
				w: 180,
				h: 120,
				colorToken: 'sticky-pink',
				text: 'Risks & Limits'
			},
			{
				ref: 'b4',
				type: 'sticky',
				x: 660,
				y: 340,
				w: 180,
				h: 120,
				colorToken: 'sticky-orange',
				text: 'Milestones'
			},
			{
				ref: 'c1',
				type: 'connector',
				route: 'curve',
				startRef: { ref: 'center', anchor: { x: 0, y: 0.5 } },
				endRef: { ref: 'b1', anchor: { x: 1, y: 0.5 } },
				endArrow: 'none'
			},
			{
				ref: 'c2',
				type: 'connector',
				route: 'curve',
				startRef: { ref: 'center', anchor: { x: 1, y: 0.5 } },
				endRef: { ref: 'b2', anchor: { x: 0, y: 0.5 } },
				endArrow: 'none'
			},
			{
				ref: 'c3',
				type: 'connector',
				route: 'curve',
				startRef: { ref: 'center', anchor: { x: 0, y: 0.5 } },
				endRef: { ref: 'b3', anchor: { x: 1, y: 0.5 } },
				endArrow: 'none'
			},
			{
				ref: 'c4',
				type: 'connector',
				route: 'curve',
				startRef: { ref: 'center', anchor: { x: 1, y: 0.5 } },
				endRef: { ref: 'b4', anchor: { x: 0, y: 0.5 } },
				endArrow: 'none'
			}
		]
	},
	{
		id: 'architecture',
		name: 'System Architecture',
		category: 'diagram',
		description: 'Client, API gateway, worker, and Postgres + Valkey storage topology.',
		elements: [
			{ ref: 'f1', type: 'frame', x: 40, y: 40, w: 860, h: 420, title: 'Service Topology' },
			{
				ref: 'client',
				parentRef: 'f1',
				type: 'shape',
				shape: 'rounded',
				x: 80,
				y: 200,
				w: 150,
				h: 80,
				text: 'Web & Mobile'
			},
			{
				ref: 'api',
				parentRef: 'f1',
				type: 'shape',
				shape: 'rectangle',
				x: 310,
				y: 200,
				w: 170,
				h: 80,
				text: 'API + Realtime'
			},
			{
				ref: 'db',
				parentRef: 'f1',
				type: 'shape',
				shape: 'cylinder',
				x: 580,
				y: 110,
				w: 150,
				h: 90,
				text: 'PostgreSQL 19'
			},
			{
				ref: 'cache',
				parentRef: 'f1',
				type: 'shape',
				shape: 'hexagon',
				x: 580,
				y: 270,
				w: 150,
				h: 86,
				text: 'Valkey Pub/Sub'
			},
			{
				ref: 'c1',
				parentRef: 'f1',
				type: 'connector',
				route: 'elbow',
				startRef: { ref: 'client', anchor: { x: 1, y: 0.5 } },
				endRef: { ref: 'api', anchor: { x: 0, y: 0.5 } },
				endArrow: 'arrow',
				text: 'HTTPS / WS'
			},
			{
				ref: 'c2',
				parentRef: 'f1',
				type: 'connector',
				route: 'elbow',
				startRef: { ref: 'api', anchor: { x: 1, y: 0.5 } },
				endRef: { ref: 'db', anchor: { x: 0, y: 0.5 } },
				endArrow: 'arrow'
			},
			{
				ref: 'c3',
				parentRef: 'f1',
				type: 'connector',
				route: 'elbow',
				startRef: { ref: 'api', anchor: { x: 1, y: 0.5 } },
				endRef: { ref: 'cache', anchor: { x: 0, y: 0.5 } },
				endArrow: 'arrow'
			}
		]
	},
	{
		id: 'user-journey',
		name: 'User Journey Map',
		category: 'product',
		description: 'End-to-end user phases from discovery to retention.',
		elements: [
			{ ref: 'f1', type: 'frame', x: 40, y: 40, w: 940, h: 420, title: 'User Journey' },
			{
				ref: 'p1',
				parentRef: 'f1',
				type: 'shape',
				shape: 'arrow-right',
				x: 70,
				y: 80,
				w: 200,
				h: 64,
				text: '1. Discover'
			},
			{
				ref: 'p2',
				parentRef: 'f1',
				type: 'shape',
				shape: 'arrow-right',
				x: 290,
				y: 80,
				w: 200,
				h: 64,
				text: '2. Onboard'
			},
			{
				ref: 'p3',
				parentRef: 'f1',
				type: 'shape',
				shape: 'arrow-right',
				x: 510,
				y: 80,
				w: 200,
				h: 64,
				text: '3. Collaborate'
			},
			{
				ref: 'p4',
				parentRef: 'f1',
				type: 'shape',
				shape: 'arrow-right',
				x: 730,
				y: 80,
				w: 200,
				h: 64,
				text: '4. Share'
			},
			{
				ref: 's1',
				parentRef: 'f1',
				type: 'sticky',
				x: 70,
				y: 180,
				w: 200,
				h: 160,
				colorToken: 'sticky-yellow',
				text: 'Lands on template gallery'
			},
			{
				ref: 's2',
				parentRef: 'f1',
				type: 'sticky',
				x: 290,
				y: 180,
				w: 200,
				h: 160,
				colorToken: 'sticky-blue',
				text: 'Creates first board in 1 click'
			},
			{
				ref: 's3',
				parentRef: 'f1',
				type: 'sticky',
				x: 510,
				y: 180,
				w: 200,
				h: 160,
				colorToken: 'sticky-green',
				text: 'Invites teammates live'
			},
			{
				ref: 's4',
				parentRef: 'f1',
				type: 'sticky',
				x: 730,
				y: 180,
				w: 200,
				h: 160,
				colorToken: 'sticky-purple',
				text: 'Exports PDF or embeds in doc'
			}
		]
	},
	{
		id: 'swot',
		name: 'SWOT Analysis',
		category: 'planning',
		description: '2×2 grid for Strengths, Weaknesses, Opportunities, and Threats.',
		elements: [
			{ ref: 'f1', type: 'frame', x: 40, y: 40, w: 320, h: 260, title: 'Strengths' },
			{ ref: 'f2', type: 'frame', x: 390, y: 40, w: 320, h: 260, title: 'Weaknesses' },
			{ ref: 'f3', type: 'frame', x: 40, y: 330, w: 320, h: 260, title: 'Opportunities' },
			{ ref: 'f4', type: 'frame', x: 390, y: 330, w: 320, h: 260, title: 'Threats' },
			{
				ref: 's1',
				parentRef: 'f1',
				type: 'sticky',
				x: 80,
				y: 80,
				w: 200,
				h: 150,
				colorToken: 'sticky-green',
				text: 'Unified workspace model'
			},
			{
				ref: 's2',
				parentRef: 'f2',
				type: 'sticky',
				x: 430,
				y: 80,
				w: 200,
				h: 150,
				colorToken: 'sticky-orange',
				text: 'Onboarding complexity'
			},
			{
				ref: 's3',
				parentRef: 'f3',
				type: 'sticky',
				x: 80,
				y: 370,
				w: 200,
				h: 150,
				colorToken: 'sticky-blue',
				text: 'Self-hosted enterprise demand'
			},
			{
				ref: 's4',
				parentRef: 'f4',
				type: 'sticky',
				x: 430,
				y: 370,
				w: 200,
				h: 150,
				colorToken: 'sticky-pink',
				text: 'Incumbent switching inertia'
			}
		]
	},
	{
		id: 'affinity-map',
		name: 'Affinity Map',
		category: 'workshop',
		description: 'Cluster brainstorm ideas into themed groups for synthesis.',
		elements: [
			{
				ref: 't1',
				type: 'text',
				x: 40,
				y: 30,
				w: 420,
				h: 40,
				text: 'Brainstorm & Affinity Clustering',
				style: { fontSize: 22 }
			},
			{ ref: 'f1', type: 'frame', x: 40, y: 90, w: 280, h: 360, title: 'Theme A' },
			{ ref: 'f2', type: 'frame', x: 350, y: 90, w: 280, h: 360, title: 'Theme B' },
			{
				ref: 's1',
				parentRef: 'f1',
				type: 'sticky',
				x: 75,
				y: 120,
				w: 200,
				h: 130,
				colorToken: 'sticky-yellow',
				text: 'Idea 1'
			},
			{
				ref: 's2',
				parentRef: 'f1',
				type: 'sticky',
				x: 75,
				y: 270,
				w: 200,
				h: 130,
				colorToken: 'sticky-yellow',
				text: 'Idea 2'
			},
			{
				ref: 's3',
				parentRef: 'f2',
				type: 'sticky',
				x: 385,
				y: 120,
				w: 200,
				h: 130,
				colorToken: 'sticky-blue',
				text: 'Idea 3'
			},
			{
				ref: 's4',
				parentRef: 'f2',
				type: 'sticky',
				x: 385,
				y: 270,
				w: 200,
				h: 130,
				colorToken: 'sticky-blue',
				text: 'Idea 4'
			}
		]
	},
	{
		id: 'storyboard',
		name: 'Wireframe Storyboard',
		category: 'product',
		description: 'Sequential UI screen frames connected by user transitions.',
		elements: [
			{ ref: 'f1', type: 'frame', x: 40, y: 40, w: 280, h: 380, title: 'Screen 1: Entry' },
			{ ref: 'f2', type: 'frame', x: 380, y: 40, w: 280, h: 380, title: 'Screen 2: Detail' },
			{ ref: 'f3', type: 'frame', x: 720, y: 40, w: 280, h: 380, title: 'Screen 3: Confirm' },
			{
				ref: 'b1',
				parentRef: 'f1',
				type: 'shape',
				shape: 'rounded',
				x: 70,
				y: 90,
				w: 220,
				h: 48,
				text: 'Header / Search'
			},
			{
				ref: 'b2',
				parentRef: 'f1',
				type: 'shape',
				shape: 'rectangle',
				x: 70,
				y: 160,
				w: 220,
				h: 180,
				text: 'Card List'
			},
			{
				ref: 'b3',
				parentRef: 'f2',
				type: 'shape',
				shape: 'rectangle',
				x: 410,
				y: 90,
				w: 220,
				h: 250,
				text: 'Editor Form'
			},
			{
				ref: 'b4',
				parentRef: 'f3',
				type: 'shape',
				shape: 'rounded',
				x: 750,
				y: 150,
				w: 220,
				h: 120,
				text: 'Success State'
			},
			{
				ref: 'c1',
				type: 'connector',
				route: 'straight',
				startRef: { ref: 'f1', anchor: { x: 1, y: 0.5 } },
				endRef: { ref: 'f2', anchor: { x: 0, y: 0.5 } },
				endArrow: 'arrow'
			},
			{
				ref: 'c2',
				type: 'connector',
				route: 'straight',
				startRef: { ref: 'f2', anchor: { x: 1, y: 0.5 } },
				endRef: { ref: 'f3', anchor: { x: 0, y: 0.5 } },
				endArrow: 'arrow'
			}
		]
	},
	{
		id: 'decision-matrix',
		name: 'Decision Matrix (2×2)',
		category: 'planning',
		description: 'Prioritize initiatives across Impact vs. Effort quadrants.',
		elements: [
			{ ref: 'f1', type: 'frame', x: 40, y: 40, w: 320, h: 260, title: 'High Impact · Low Effort' },
			{ ref: 'f2', type: 'frame', x: 380, y: 40, w: 320, h: 260, title: 'High Impact · High Effort' },
			{ ref: 'f3', type: 'frame', x: 40, y: 320, w: 320, h: 260, title: 'Low Impact · Low Effort' },
			{ ref: 'f4', type: 'frame', x: 380, y: 320, w: 320, h: 260, title: 'Low Impact · High Effort' },
			{
				ref: 's1',
				parentRef: 'f1',
				type: 'sticky',
				x: 90,
				y: 90,
				w: 200,
				h: 140,
				colorToken: 'sticky-green',
				text: 'Quick Win: Keyboard shortcuts'
			},
			{
				ref: 's2',
				parentRef: 'f2',
				type: 'sticky',
				x: 430,
				y: 90,
				w: 200,
				h: 140,
				colorToken: 'sticky-blue',
				text: 'Major Bet: Live voting'
			},
			{
				ref: 's3',
				parentRef: 'f3',
				type: 'sticky',
				x: 90,
				y: 370,
				w: 200,
				h: 140,
				colorToken: 'sticky-yellow',
				text: 'Fill-in: Extra sticky tints'
			},
			{
				ref: 's4',
				parentRef: 'f4',
				type: 'sticky',
				x: 430,
				y: 370,
				w: 200,
				h: 140,
				colorToken: 'sticky-pink',
				text: 'Defer for now'
			}
		]
	}
]

export function getBuiltinBoardTemplate(id: string): BoardTemplateDef | null {
	return BUILTIN_BOARD_TEMPLATES.find((t) => t.id === id) ?? null
}

/**
 * Instantiate a built-in template onto a whiteboard `Y.Doc`, generating fresh UUIDs
 * and preserving frame parenting and connector bindings.
 */
export function applyBoardTemplate(
	doc: Y.Doc,
	templateId: string,
	origin = 'huriro:template',
	offset: { readonly x: number; readonly y: number } = { x: 0, y: 0 }
): string[] {
	const tpl = getBuiltinBoardTemplate(templateId)
	if (!tpl) return []

	const idMap = new Map<string, string>()
	for (const spec of tpl.elements) {
		idMap.set(spec.ref, createRandomId())
	}

	const createdIds: string[] = []
	doc.transact(() => {
		const meta = getBoardMetaMap(doc)
		if (!meta.has('createdFromTemplate')) {
			meta.set('createdFromTemplate', tpl.id)
		}

		let prevZ: string | null = listBoardElements(doc).at(-1)?.z ?? null
		for (const spec of tpl.elements) {
			const id = idMap.get(spec.ref)!
			prevZ = generateKeyBetween(prevZ, null)
			const parentId = spec.parentRef ? (idMap.get(spec.parentRef) ?? null) : null
			const start = spec.startRef
				? { elementId: idMap.get(spec.startRef.ref)!, anchor: spec.startRef.anchor }
				: spec.startPoint
					? { x: spec.startPoint.x + offset.x, y: spec.startPoint.y + offset.y }
					: undefined
			const end = spec.endRef
				? { elementId: idMap.get(spec.endRef.ref)!, anchor: spec.endRef.anchor }
				: spec.endPoint
					? { x: spec.endPoint.x + offset.x, y: spec.endPoint.y + offset.y }
					: undefined

			createElement(
				doc,
				{
					...spec,
					id,
					z: prevZ,
					x: (spec.x ?? 0) + offset.x,
					y: (spec.y ?? 0) + offset.y,
					parentId,
					...(start ? { start } : {}),
					...(end ? { end } : {})
				},
				origin
			)
			createdIds.push(id)
		}
	}, origin)

	return createdIds
}

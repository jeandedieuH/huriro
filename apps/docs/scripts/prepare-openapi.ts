import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { generateFiles } from 'fumadocs-openapi'
import { createOpenAPI } from 'fumadocs-openapi/server'

interface OpenApiDocument {
	paths?: Record<string, unknown>
	[key: string]: unknown
}

const root = process.cwd()
const schemaPath = path.resolve(root, '../../docs/api/openapi.json')
const schemaOutDir = path.resolve(root, 'src/generated/api-schemas')
const contentOutDir = path.resolve(root, 'content/api/reference')

interface SurfaceSpec {
	readonly title: string
	readonly description: string
	readonly segments: readonly string[]
}

// Intentional information architecture: REST resources are grouped by reader
// task, not by whichever path segment happened to come first in the schema.
const SURFACES = {
	work: {
		title: 'Work management',
		description: 'Tasks, projects, cycles, initiatives, labels, statuses, views, and mutation workflows.',
		segments: [
			'tasks',
			'projects',
			'cycles',
			'initiatives',
			'labels',
			'statuses',
			'views',
			'mutations',
			'intake',
			'project-templates',
			'task-templates',
			'task-recurrences',
			'releases',
			'roadmap-publications',
			'reports',
			'worklogs'
		]
	},
	workspace: {
		title: 'Workspace and people',
		description:
			'Workspaces, membership, invitations, teamspaces, settings, identity SSO/SCIM, and the current user.',
		segments: [
			'workspaces',
			'members',
			'invitations',
			'roles',
			'teamspaces',
			'settings',
			'me',
			'users',
			'auth',
			'identity',
			'scim'
		]
	},
	content: {
		title: 'Content and knowledge',
		description: 'Docs, files, imports, graph traversal, and search across workspace knowledge.',
		segments: ['docs', 'files', 'imports', 'graph', 'search']
	},
	communication: {
		title: 'Communication',
		description: 'Chat, shared-inbox mail, meetings, and notification operations.',
		segments: ['chat', 'mail', 'meetings', 'notifications']
	},
	agents: {
		title: 'Agents and automation',
		description: 'AI agents, approvals, automations, and AI-provider operations.',
		segments: ['agents', 'agent', 'ai', 'approvals', 'automations']
	},
	integrations: {
		title: 'Integrations and sync',
		description: 'External integrations, webhooks, realtime delivery, and offline sync.',
		segments: ['integrations', 'webhooks', 'realtime', 'sync']
	},
	administration: {
		title: 'Administration',
		description:
			'Access control, billing, availability, feature flags, governance, setup, and system operations.',
		segments: [
			'acl',
			'availability',
			'billing',
			'flags',
			'governance',
			'public',
			'setup',
			'system',
			'metrics',
			'ready'
		]
	}
} as const satisfies Record<string, SurfaceSpec>

type SurfaceKey = keyof typeof SURFACES
const SURFACE_ORDER = Object.keys(SURFACES) as SurfaceKey[]
const SEGMENT_TO_SURFACE = new Map<string, SurfaceKey>(
	SURFACE_ORDER.flatMap((surface) => SURFACES[surface].segments.map((segment) => [segment, surface] as const))
)

const HTTP_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'trace'])

function humanizeSegment(segment: string) {
	return segment
		.replaceAll('-', ' ')
		.replace(/([a-z0-9])([A-Z])/g, '$1 $2')
		.toLowerCase()
}

function singularize(word: string) {
	if (word.endsWith('ies')) return `${word.slice(0, -3)}y`
	if (word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1)
	return word
}

function resourceName(parts: string[]) {
	const staticParts = parts.filter((part) => !part.startsWith('{'))
	return humanizeSegment(singularize(staticParts.at(-1) ?? 'resource'))
}

function isParameter(part: string | undefined) {
	return part?.startsWith('{') && part.endsWith('}')
}

function operationSummary(method: string, apiPath: string) {
	const rawParts = apiPath.split('/').filter(Boolean).slice(2)
	const last = rawParts.at(-1) ?? ''
	const previous = rawParts.at(-2)
	const staticParts = rawParts.filter((part) => !isParameter(part))
	const leaf = humanizeSegment(staticParts.at(-1) ?? 'resource')
	const singularLeaf = singularize(leaf)
	const parent = resourceName(rawParts.slice(0, -1))
	const actionVerbs = new Set([
		'accept',
		'approve',
		'bulk',
		'cancel',
		'decide',
		'deny',
		'export',
		'import',
		'move',
		'query',
		'read',
		'restore',
		'rotate',
		'send',
		'simulate',
		'sync',
		'undo',
		'unlock',
		'use',
		'verify'
	])

	if (!isParameter(last) && isParameter(previous)) {
		if (method === 'get' && !actionVerbs.has(leaf)) return `List ${leaf}`
		if (actionVerbs.has(leaf)) return `${leaf.charAt(0).toUpperCase()}${leaf.slice(1)} ${parent}`
		if (method === 'post') return `Create ${singularLeaf}`
	}

	if (isParameter(last)) {
		if (method === 'get') return `Get ${singularLeaf}`
		if (method === 'patch') return `Update ${singularLeaf}`
		if (method === 'put') return `Replace ${singularLeaf}`
		if (method === 'delete') return `Delete ${singularLeaf}`
	}

	if (!isParameter(last) && actionVerbs.has(leaf))
		return `${leaf.charAt(0).toUpperCase()}${leaf.slice(1)} ${parent === 'resource' ? singularLeaf : parent}`
	if (method === 'get') return staticParts.length > 1 ? `List ${leaf}` : `List ${leaf}`
	if (method === 'post') return `Create ${singularLeaf}`
	if (method === 'patch') return `Update ${singularLeaf}`
	if (method === 'put') return `Replace ${singularLeaf}`
	if (method === 'delete') return `Delete ${singularLeaf}`
	return `${method.toUpperCase()} ${leaf}`
}

function groupForPath(apiPath: string): SurfaceKey {
	const parts = apiPath.split('/').filter(Boolean)
	const segment = parts[0] === 'api' && parts[1] === 'v1' ? parts[2] : parts[0]
	const surface = segment ? SEGMENT_TO_SURFACE.get(segment) : undefined
	if (!surface) {
		throw new Error(`OpenAPI path ${apiPath} has no curated documentation surface; update SURFACES`)
	}
	return surface
}

async function main() {
	const document = JSON.parse(await readFile(schemaPath, 'utf8')) as OpenApiDocument
	const groupedPaths = new Map<SurfaceKey, Record<string, unknown>>()

	for (const [apiPath, pathItem] of Object.entries(document.paths ?? {})) {
		const group = groupForPath(apiPath)
		const paths = groupedPaths.get(group) ?? {}
		const operations = { ...(pathItem as Record<string, unknown>) }
		for (const method of Object.keys(operations)) {
			if (!HTTP_METHODS.has(method)) continue
			const operation = operations[method]
			if (operation && typeof operation === 'object' && !('summary' in operation)) {
				operations[method] = { ...operation, summary: operationSummary(method, apiPath) }
			}
		}
		paths[apiPath] = operations
		groupedPaths.set(group, paths)
	}

	await rm(schemaOutDir, { recursive: true, force: true })
	await rm(contentOutDir, { recursive: true, force: true })
	await mkdir(schemaOutDir, { recursive: true })
	await mkdir(contentOutDir, { recursive: true })

	const input: Record<string, OpenApiDocument> = {}
	for (const [group, paths] of [...groupedPaths.entries()].sort(
		([a], [b]) => SURFACE_ORDER.indexOf(a) - SURFACE_ORDER.indexOf(b)
	)) {
		const operations = Object.values(paths).reduce<number>(
			(count, pathItem) =>
				count +
				Object.keys(pathItem as Record<string, unknown>).filter((method) => HTTP_METHODS.has(method)).length,
			0
		)
		const split: OpenApiDocument = {
			...document,
			info: {
				...(document['info'] as Record<string, unknown>),
				title: `Huriro API — ${SURFACES[group].title}`,
				description: `${SURFACES[group].description} ${operations} operations.`
			},
			paths
		}
		input[group] = split
		await writeFile(path.join(schemaOutDir, `${group}.json`), `${JSON.stringify(split)}\n`)
	}

	const openapi = createOpenAPI({ input: input as never, includeDocument: false })
	await generateFiles({
		input: openapi,
		output: contentOutDir,
		per: 'file',
		includeDescription: true,
		addGeneratedComment:
			'Generated by scripts/prepare-openapi.ts from docs/api/openapi.json. Do not edit directly.'
	})

	// `generateFiles({ meta: true })` writes once per input schema rather than
	// merging inputs, so the docs app owns the folder ordering metadata itself.
	const pages = SURFACE_ORDER.filter((surface) => surface in input)
	await writeFile(
		path.join(contentOutDir, 'meta.json'),
		`${JSON.stringify({ title: 'Reference', description: 'Operations grouped by API surface', pages }, null, 2)}
`
	)
}

await main()

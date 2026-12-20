/**
 * Module-boundary rules (Â§5.4, Â§7.2).
 *
 * Enforced invariants:
 *  - no app imports another app
 *  - packages/domain stays pure (no I/O-capable imports, no other workspace packages)
 *  - a server module may not import another module's repo/service/policy internals â€”
 *    cross-module access goes through the other module's exported service seam
 *  - no circular dependencies anywhere in our code
 *  - server-only packages (@huriro/db) may not be imported by client bundles (apps/web,
 *    apps/mobile) when those exist â€” rule lives here already so it can't be forgotten
 */

// Server modules and the schema file each one owns in packages/db.
// New module? Add it here AND give it a schema file â€” one place per kind of code.
const MODULE_SCHEMA_OWNERSHIP = {
	identity: ['identity'],
	tenancy: ['tenancy'],
	tasks: ['tasks'],
	docs: ['docs'],
	chat: ['chat'],
	availability: ['availability'],
	mail: ['mail'],
	notifications: ['notifications'],
	search: ['search'],
	ai: ['ai'],
	agents: ['agents'],
	imports: ['imports'],
	files: ['files'],
	webhooks: ['webhooks'],
	integrations: ['integrations'],
	billing: ['billing'],
	governance: ['governance'],
	audit: ['audit'],
	sync: ['sync'],
	graph: ['graph'],
	automations: ['automations'],
	admin: ['admin']
}

const modules = Object.keys(MODULE_SCHEMA_OWNERSHIP)

// Backreference rules (apps/(?!\1)...) proved unreliable across cruiser
// versions â€” enumerate the apps/ directory and emit one rule per app pair so
// "no app imports another app" stays exact and readable in the report.
const fs = require('node:fs')
const path = require('node:path')
const appsDir = path.resolve(__dirname, '../../apps')
const appNames = fs.existsSync(appsDir)
	? fs
			.readdirSync(appsDir, { withFileTypes: true })
			.filter((d) => d.isDirectory())
			.map((d) => d.name)
	: []
const appPairRules = appNames.flatMap((a) =>
	appNames
		.filter((b) => b !== a)
		.map((b) => ({
			name: `no-app-to-app-${a}-to-${b}`,
			severity: 'error',
			comment: `apps/${a} must not import apps/${b}; shared code lives in packages/* (Â§7.2)`,
			from: { path: `apps/${a}/` },
			to: { path: `apps/${b}/` }
		}))
)

// For module X: forbid importing db schema files that belong to other modules.
const schemaBoundaryRules = modules.map((mod) => {
	const owned = MODULE_SCHEMA_OWNERSHIP[mod].join('|')
	return {
		name: `module-${mod}-schema-boundary`,
		severity: 'error',
		comment: `modules/${mod} may only use @huriro/db schema files it owns (${MODULE_SCHEMA_OWNERSHIP[mod].join(', ')})`,
		from: { path: `apps/server/src/modules/${mod}/` },
		to: { path: `packages/db/src/schema/(?!${owned}\\.ts)[a-z]+\\.ts` }
	}
})

// For module X: forbid reaching into another module's internals (repo/service/policy).
const moduleInternalRules = modules.map((mod) => {
	const others = modules.filter((m) => m !== mod).join('|')
	return {
		name: `module-${mod}-no-foreign-internals`,
		severity: 'error',
		comment: `modules/${mod} must not import another module's internals; use its exported service (Â§7.3)`,
		from: { path: `apps/server/src/modules/${mod}/` },
		to: { path: `apps/server/src/modules/(${others})/(repo|policy|service|schema|events)\\.ts` }
	}
})

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
	forbidden: [
		{
			name: 'no-circular',
			severity: 'error',
			comment: 'No circular dependencies (Â§7.2 â€” they break tree-shaking and reasoning)',
			from: {},
			to: { circular: true }
		},
		{
			name: 'domain-is-pure',
			severity: 'error',
			comment: 'packages/domain is pure: no I/O, no workspace packages, no node builtins (Â§7.2)',
			from: {
				path: 'packages/domain/src/',
				// Test files may pull in bun:test â€” dev-only, never shipped.
				pathNot: '\\.test\\.ts$'
			},
			to: {
				path: '^(?!packages/domain/).+',
				pathNot: '\\.(css|json)$'
			}
		},
		{
			name: 'no-server-only-in-clients',
			severity: 'error',
			comment: 'Server-only code must never reach a client bundle (§7.4)',
			from: {
				path: '(apps/(platform|mobile|marketing|docs|admin|desktop)|packages/(sync-client|editor|whiteboard))/'
			},
			to: { path: '(packages/(db|test-utils)|apps/server)/' }
		},
		{
			name: 'desktop-allowed-deps',
			severity: 'error',
			comment:
				'apps/desktop is a thin Electron shell: contracts/design-tokens/env only — never server internals, db, editor, whiteboard, sync-client, domain, or ui (ADR-0044)',
			from: { path: 'apps/desktop/' },
			to: {
				path: '(packages/(db|test-utils|editor|whiteboard|sync-client|cli|i18n|domain|ui|agent-tools)|apps/server)/'
			}
		},
		{
			name: 'admin-allowed-deps',
			severity: 'error',
			comment:
				'apps/admin is a Cloud-only pure SPA: design-tokens/env/ui/contracts/domain only — never server internals, db, i18n, editor, or whiteboard (ADR-0041)',
			from: { path: 'apps/admin/' },
			to: { path: '(packages/(db|test-utils|editor|whiteboard|sync-client|cli|i18n)|apps/server)/' }
		},
		{
			name: 'whiteboard-core-is-pure',
			severity: 'error',
			comment:
				'packages/whiteboard is pure TS: no React, PixiJS, DOM/browser UI, db, or apps/* (whiteboard-plan §3)',
			from: {
				path: 'packages/whiteboard/src/',
				pathNot: '\\.test\\.ts$'
			},
			to: {
				path: '(^node_modules/(react|react-dom|pixi\\.js)/|packages/(db|test-utils)/|apps/)'
			}
		},
		{
			name: 'pixi-only-in-whiteboard-renderer',
			severity: 'error',
			comment:
				'PixiJS may only be imported under apps/platform/src/features/whiteboard/renderer/ (whiteboard-plan §3)',
			from: {
				path: '^(apps|packages)/',
				pathNot: '^apps/platform/src/features/whiteboard/renderer/'
			},
			to: { path: 'node_modules/pixi\\.js/' }
		},
		{
			name: 'docs-allowed-deps',
			severity: 'error',
			comment:
				'apps/docs is the static public documentation tier: design-tokens/env/ui/contracts/agent-tools generation inputs only — never server internals or product runtime code (ADR-0038)',
			from: { path: 'apps/docs/' },
			to: { path: '(packages/(db|sync-client|editor|whiteboard|test-utils|domain|cli)|apps/server)/' }
		},
		{
			name: 'marketing-allowed-deps',
			severity: 'error',
			comment:
				'apps/marketing is the static public tier (Â§22): only design-tokens/env/i18n/ui â€” never server-side or product-runtime code (ADR-0036)',
			from: { path: 'apps/marketing/' },
			to: {
				path: '(packages/(db|sync-client|editor|whiteboard|test-utils|domain|contracts|agent-tools|cli)|apps/server)/'
			}
		},
		{
			name: 'cli-is-client-only',
			severity: 'error',
			comment:
				'packages/cli ships as the public `huriro` client: only the agent-tools manifest, no server internals (ADR-0021)',
			from: { path: 'packages/cli/' },
			to: { path: '(packages/(db|test-utils|env)|apps/)/' }
		},
		...appPairRules,
		...moduleInternalRules,
		...schemaBoundaryRules
	],
	options: {
		// Generated/bundled artifacts are not source: Nitro output (.output),
		// apps/admin Vite build output (apps/admin/dist), static Storybook bundle,
		// Expo native build dirs, and TanStack's generated route tree.
		exclude: {
			path: '\\.output/|apps/admin/dist/|apps/desktop/dist/|apps/desktop/release/|storybook-static/|\\.expo/|android/|ios/|routeTree\\.gen\\.[tj]sx?$'
		},
		doNotFollow: { path: 'node_modules' },
		tsPreCompilationDeps: true,
		enhancedResolveOptions: {
			exportsFields: ['exports'],
			conditionNames: ['import', 'require', 'default', 'types']
		},
		reporterOptions: {
			text: { highlightFocused: true }
		}
	}
}

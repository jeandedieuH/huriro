'use client'

import { createShikiHighlighter } from 'fumadocs-core/highlight/shiki'
import type { Document } from 'fumadocs-openapi'
import { createOpenAPIPageBase } from 'fumadocs-openapi/ui/base'
import { createHighlighter } from 'shiki'
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript'

type JsonModule = { readonly default: Document }

// The splitter emits one JSON module per API group. Vite turns each module into
// a lazy chunk, so a reference page downloads only the schema slice it renders
// and never needs a runtime server function.
const schemaModules = import.meta.glob<JsonModule>('../generated/api-schemas/*.json')

async function loadDocument(id: string) {
	const load = schemaModules[`../generated/api-schemas/${id}.json`]
	if (!load) throw new Error(`Unknown OpenAPI document: ${id}`)
	return (await load()).default
}

// Use Shiki's pure-JS regex engine instead of the default Oniguruma WASM engine
// so client-side navigation to OpenAPI pages complies with our strict CSP
// (`script-src 'self'`, without `'wasm-unsafe-eval'`).
const highlighter = createShikiHighlighter(
	() =>
		createHighlighter({
			themes: [],
			langs: [],
			engine: createJavaScriptRegexEngine({ forgiving: true })
		}),
	{
		themes: {
			light: 'github-light',
			dark: 'github-dark'
		},
		defaultColor: false
	}
)

const BaseOpenAPIPage = createOpenAPIPageBase({
	loadDocument,
	highlighter,
	playground: { enabled: false }
})

type OpenAPIPageProps = Parameters<typeof BaseOpenAPIPage>[0]

// Generated MDX supplies only the document id. The upstream component expects
// `payload` to exist before it falls back to `loadDocument`, so provide an
// empty payload at the boundary while keeping support for preloaded documents.
export function OpenAPIPage(props: OpenAPIPageProps) {
	if ('preloaded' in props || 'payload' in props) return <BaseOpenAPIPage {...props} />
	const withPayload = { ...(props as Record<string, unknown>), payload: {} } as OpenAPIPageProps
	return <BaseOpenAPIPage {...withPayload} />
}

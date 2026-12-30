/**
 * Lazy-loaded upstream Mermaid renderer (§4.2). This module is only reached
 * through dynamic import from the editor NodeView, keeping the large parser and
 * layout dependencies out of the initial application shell.
 */

export type MermaidRenderResult =
	{ readonly ok: true; readonly svg: string } | { readonly ok: false; readonly error: string }

let renderSequence = 0
let activeTheme: 'dark' | 'neutral' | null = null

function errorMessage(error: unknown): string {
	if (error instanceof Error) return error.message
	return String(error)
}

function resolveTheme(override?: 'dark' | 'neutral'): 'dark' | 'neutral' {
	if (override) return override
	if (typeof document !== 'undefined' && document.documentElement.classList.contains('dark')) {
		return 'dark'
	}
	return 'neutral'
}

function cleanupOrphanMermaidNodes(id: string) {
	if (typeof document === 'undefined') return
	document.getElementById(id)?.remove()
	document.getElementById(`d${id}`)?.remove()
}

/** Render Mermaid source to SVG with upstream grammar support. Strict security
 * mode keeps diagram labels interactive-safe and sanitizes generated markup. */
export async function renderMermaidSvg(
	rawCode: string,
	themeOverride?: 'dark' | 'neutral'
): Promise<MermaidRenderResult> {
	const code = rawCode.trim()
	if (!code) return { ok: false, error: 'Mermaid source is empty' }
	renderSequence += 1
	const id = `huriro-mermaid-${renderSequence}`
	try {
		const { default: mermaid } = await import('mermaid')
		const nextTheme = resolveTheme(themeOverride)
		if (activeTheme !== nextTheme) {
			mermaid.initialize({
				startOnLoad: false,
				securityLevel: 'strict',
				theme: nextTheme,
				sequence: { useMaxWidth: true }
			})
			activeTheme = nextTheme
		}
		const rendered = await mermaid.render(id, code)
		return { ok: true, svg: rendered.svg }
	} catch (error) {
		cleanupOrphanMermaidNodes(id)
		return { ok: false, error: errorMessage(error) }
	}
}

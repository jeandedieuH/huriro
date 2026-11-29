#!/usr/bin/env bun
/**
 * Pseudo-locale generator (§17.8): wraps every en string in ⟪ ⟫, doubles vowels,
 * and pads ~35% to expose truncation/overflow — the classic pseudo-loc recipe.
 * Processes BOTH catalogs: locales/en.ts → locales/pseudo.ts (app) and
 * locales/marketing/en.ts → locales/marketing/pseudo.ts (marketing site).
 * Emits pseudo files; run via `gen`, drift checked via `gen:check`.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = join(import.meta.dir, '..')
const CHECK = process.argv.includes('--check')

const VOWELS = 'aeiouyAEIOUY'
const ACCENTS: Record<string, string> = {
	a: 'à',
	e: 'é',
	i: 'í',
	o: 'ó',
	u: 'ú',
	y: 'ý',
	A: 'À',
	E: 'É',
	I: 'Í',
	O: 'Ó',
	U: 'Ú',
	Y: 'Ý'
}

function pseudoize(s: string): string {
	const accented = s
		.split('')
		.map((c) => (VOWELS.includes(c) ? `${ACCENTS[c] ?? c}${ACCENTS[c]?.toLowerCase() ?? c}` : c))
		.join('')
	return `⟪${accented}⟫ ${'~'.repeat(Math.max(1, Math.round(s.length * 0.35)))}`
}

function renderPseudo(src: string, exportName: string, sourceName: string): { out: string; count: number } {
	const pairs = [...src.matchAll(/'([^']+)':\s*'((?:[^'\\]|\\.)*)'/g)]
	const body = pairs
		.map((m, idx) => {
			const val = `'${pseudoize(m[2] ?? '').replaceAll("'", "\\'")}'`
			const single = `\t'${m[1]}': ${val}`
			// Match Biome's 110-col formatter (indentWidth: 2, trailing comma except last)
			const visualWidth = 2 + (single.length - 1) + (idx < pairs.length - 1 ? 1 : 0)
			if (visualWidth > 110) {
				return `\t'${m[1]}':\n\t\t${val}`
			}
			return single
		})
		.join(',\n')

	const out = `// GENERATED from ${sourceName} by pseudo-gen.ts — do not edit (bun run gen)
export const ${exportName} = {
${body}
} as const
`
	return { out, count: pairs.length }
}

const catalogs = [
	{
		src: join(ROOT, 'locales', 'en.ts'),
		target: join(ROOT, 'locales', 'pseudo.ts'),
		exportName: 'pseudo',
		sourceName: 'en.ts'
	},
	{
		src: join(ROOT, 'locales', 'marketing', 'en.ts'),
		target: join(ROOT, 'locales', 'marketing', 'pseudo.ts'),
		exportName: 'marketingPseudo',
		sourceName: 'marketing/en.ts'
	}
]

let drift = false
for (const catalog of catalogs) {
	const src = readFileSync(catalog.src, 'utf8')
	const { out, count } = renderPseudo(src, catalog.exportName, catalog.sourceName)
	const existing = (() => {
		try {
			return readFileSync(catalog.target, 'utf8')
		} catch {
			return null
		}
	})()
	const rel = catalog.target.slice(ROOT.length + 1).replaceAll('\\', '/')
	if (CHECK) {
		if (existing !== out) {
			console.error(`stale: ${rel} — run \`bun run gen\` in @huriro/i18n`)
			drift = true
		} else {
			console.log(`${rel} up to date`)
		}
	} else {
		writeFileSync(catalog.target, out)
		console.log(`wrote ${rel} (${count} messages)`)
	}
}
if (CHECK && drift) process.exit(1)

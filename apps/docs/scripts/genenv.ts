/**
 * `bun run gen` — emit .env.example FROM the docs env schema in @huriro/env
 * (single source of truth, §7.5). `--check` fails CI if the file drifted.
 */
import { renderEnvExample } from '@huriro/env'
import { docsSchemas } from '@huriro/env/docs'

export function renderDocsEnvExample(): string {
	return renderEnvExample({
		schemas: docsSchemas,
		generatedBy: '`bun run gen`',
		source: 'packages/env/docs'
	})
}

export async function genenv(args: string[]): Promise<void> {
	const target = `${import.meta.dir}/../.env.example`
	if (args.includes('--check')) {
		const current = await Bun.file(target)
			.text()
			.catch(() => '')
		if (current !== renderDocsEnvExample()) {
			console.error(`${target} is stale — run \`bun run --cwd apps/docs gen\``)
			process.exit(1)
		}
		console.log(`${target} is up to date`)
		return
	}
	await Bun.write(target, renderDocsEnvExample())
	console.log(`wrote ${target}`)
}

if (import.meta.main) await genenv(Bun.argv.slice(2))

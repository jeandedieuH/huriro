/**
 * `bun run gen` — emit .env.example FROM the desktop env schema in @huriro/env/desktop
 * (single source of truth, §7.5). `--check` fails CI if the file drifted.
 */
import { renderEnvExample } from '@huriro/env'
import { desktopSchemas } from '@huriro/env/desktop'

export function renderDesktopEnvExample(): string {
	return renderEnvExample({
		schemas: desktopSchemas,
		generatedBy: '`bun run gen`',
		source: 'packages/env/desktop'
	})
}

export async function genenv(args: string[]): Promise<void> {
	const target = `${import.meta.dir}/../.env.example`
	if (args.includes('--check')) {
		const current = await Bun.file(target)
			.text()
			.catch(() => '')
		if (current !== renderDesktopEnvExample()) {
			console.error(`${target} is stale — run \`bun run --cwd apps/desktop gen\``)
			process.exit(1)
		}
		console.log(`${target} is up to date`)
		return
	}
	await Bun.write(target, renderDesktopEnvExample())
	console.log(`wrote ${target}`)
}

if (import.meta.main) await genenv(Bun.argv.slice(2))

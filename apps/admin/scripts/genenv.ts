/**
 * `bun run gen` — emit .env.example FROM the admin env schema in @huriro/env/admin
 * (single source of truth, §7.5). `--check` fails CI if the file drifted.
 */
import { renderEnvExample } from '@huriro/env'
import { adminSchemas } from '@huriro/env/admin'

export function renderAdminEnvExample(): string {
	return renderEnvExample({
		schemas: adminSchemas,
		generatedBy: '`bun run gen`',
		source: 'packages/env/admin'
	})
}

export async function genenv(args: string[]): Promise<void> {
	const target = `${import.meta.dir}/../.env.example`
	if (args.includes('--check')) {
		const current = await Bun.file(target)
			.text()
			.catch(() => '')
		if (current !== renderAdminEnvExample()) {
			console.error(`${target} is stale — run \`bun run --cwd apps/admin gen\``)
			process.exit(1)
		}
		console.log(`${target} is up to date`)
		return
	}
	await Bun.write(target, renderAdminEnvExample())
	console.log(`wrote ${target}`)
}

if (import.meta.main) await genenv(Bun.argv.slice(2))

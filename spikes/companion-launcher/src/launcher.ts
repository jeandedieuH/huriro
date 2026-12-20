/**
 * Headless command dispatcher & minimal CLI entrypoint for the V2-P6
 * companion launcher spike.
 *
 * Commands:
 *   capture task <title>
 *   capture note <title>
 *   search <query>
 *   approval <id>
 *   metrics
 */
import { type CompanionClient, createCompanionClient, redactSecrets } from './client'
import type { SecretStore } from './keychain'
import { createFileSecretStore } from './keychain'

export interface MemoryMetrics {
	readonly rssMb: number
	readonly heapUsedMb: number
	readonly heapTotalMb: number
}

export interface DispatchOutcome {
	readonly exitCode: number
	readonly output: Record<string, unknown>
}

export function readMemoryMetrics(): MemoryMetrics {
	const usage = process.memoryUsage()
	const toMb = (bytes: number) => Number((bytes / (1024 * 1024)).toFixed(2))
	return {
		rssMb: toMb(usage.rss),
		heapUsedMb: toMb(usage.heapUsed),
		heapTotalMb: toMb(usage.heapTotal)
	}
}

function tokenKeyFor(client: CompanionClient): string {
	return `${client.origin}::${client.workspaceId}`
}

/** Dispatch a single companion command against the injected REST client & store. */
export async function dispatchCommand(
	argv: readonly string[],
	deps: {
		readonly client: CompanionClient
		readonly store: SecretStore
		readonly tokenOverride?: string | undefined
	}
): Promise<DispatchOutcome> {
	const [cmd, sub, ...rest] = argv
	if (!cmd) {
		return {
			exitCode: 2,
			output: { error: 'usage', message: 'Expected: capture task|note, search, approval, or metrics' }
		}
	}

	if (cmd === 'metrics') {
		return { exitCode: 0, output: { metrics: readMemoryMetrics() } }
	}

	const token = deps.tokenOverride ?? (await deps.store.get(tokenKeyFor(deps.client)))
	if (!token) {
		return {
			exitCode: 3,
			output: { error: 'auth_required', message: 'No credential found in secret store' }
		}
	}

	if (cmd === 'capture' && sub === 'task') {
		const title = rest.join(' ').trim()
		if (!title) return { exitCode: 2, output: { error: 'usage', message: 'Task title is required' } }
		const res = await deps.client.captureTask(token, { title })
		if (!res.ok)
			return {
				exitCode: res.error.status === 401 || res.error.status === 403 ? 3 : 1,
				output: { error: res.error }
			}
		return { exitCode: 0, output: { result: res.value } }
	}

	if (cmd === 'capture' && sub === 'note') {
		const title = rest.join(' ').trim()
		if (!title) return { exitCode: 2, output: { error: 'usage', message: 'Note title is required' } }
		const res = await deps.client.captureNote(token, { title })
		if (!res.ok)
			return {
				exitCode: res.error.status === 401 || res.error.status === 403 ? 3 : 1,
				output: { error: res.error }
			}
		return { exitCode: 0, output: { result: res.value } }
	}

	if (cmd === 'search') {
		const query = [sub, ...rest].filter(Boolean).join(' ').trim()
		if (!query) return { exitCode: 2, output: { error: 'usage', message: 'Search query is required' } }
		const res = await deps.client.searchUnified(token, { query, limit: 10 })
		if (!res.ok)
			return {
				exitCode: res.error.status === 401 || res.error.status === 403 ? 3 : 1,
				output: { error: res.error }
			}
		return { exitCode: 0, output: { result: res.value } }
	}

	if (cmd === 'approval') {
		const approvalId = (sub ?? '').trim()
		if (!approvalId) {
			return { exitCode: 2, output: { error: 'usage', message: 'Approval ID is required' } }
		}
		const res = await deps.client.getApprovalStatus(token, approvalId)
		if (!res.ok)
			return {
				exitCode: res.error.status === 401 || res.error.status === 403 ? 3 : 1,
				output: { error: res.error }
			}
		return { exitCode: 0, output: { result: res.value } }
	}

	return {
		exitCode: 2,
		output: { error: 'usage', message: `Unknown command: ${redactSecrets(cmd)}` }
	}
}

export async function runCli(
	argv: readonly string[] = process.argv.slice(2),
	env: Readonly<Record<string, string | undefined>> = process.env
): Promise<number> {
	const serverUrl = env['HURIRO_COMPANION_SERVER_URL'] ?? 'https://app.huriro.xyz'
	const workspaceId = env['HURIRO_COMPANION_WORKSPACE_ID'] ?? 'default'
	const tokenOverride = env['HURIRO_COMPANION_TOKEN']
	const storePath = env['HURIRO_COMPANION_STORE_FILE'] ?? '.huriro-companion-secrets.json'

	if (argv[0] === 'metrics') {
		process.stdout.write(`${JSON.stringify({ metrics: readMemoryMetrics() }, null, '\t')}\n`)
		return 0
	}

	try {
		const client = createCompanionClient({ serverUrl, workspaceId })
		const store = createFileSecretStore(storePath)
		const outcome = await dispatchCommand(argv, { client, store, tokenOverride })
		const target = outcome.exitCode === 0 ? process.stdout : process.stderr
		target.write(`${JSON.stringify(outcome.output, null, '\t')}\n`)
		return outcome.exitCode
	} catch (err) {
		const msg = err instanceof Error ? err.message : String(err)
		process.stderr.write(`${JSON.stringify({ error: redactSecrets(msg) })}\n`)
		return 1
	}
}

if (import.meta.main) {
	runCli().then((code) => {
		process.exitCode = code
	})
}

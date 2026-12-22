// huriro — user/agent client CLI (ADR-0021). Dispatch only; transport lives in
// http.ts, auth in device.ts, storage in store.ts.
import { ALIASES } from './aliases'
import { isArgsError, parseArgs } from './args'
import { CLI_CLIENT_ID, pollDeviceTokens, refreshTokens, revokeToken, startDeviceFlow } from './device'
import { GENERATED_TOOLS } from './generated/commands'
import { callTool, EXIT, getJson, type ToolResult } from './http'
import type { Io } from './io'
import {
	DEFAULT_PROFILE,
	deleteCredential,
	getCredential,
	listCredentialServers,
	normalizeProfile,
	normalizeServer,
	redactSecret,
	type StoredCredential,
	setCredential
} from './store'
import { formatValidationErrors, type JsonSchema, parseToolFlags, validateJsonSchema } from './validate'

export { EXIT }

const READ_SCOPES = 'tasks.read docs.read chat.read search.read'
const WRITE_SCOPES = 'tasks.write docs.write'

interface Session {
	readonly server: string
	readonly token: string
	readonly workspaceId: string
	readonly profile: string
	readonly cred?: StoredCredential
}

interface Membership {
	readonly id: string
	readonly slug: string
	readonly name: string
}

function usage(io: Io): number {
	io.stderr(`huriro — workspace agent CLI
  huriro login --url <server> [--workspace <id|slug>] [--write] [--scope a,b] [--profile name]
  huriro logout | whoami
  huriro workspace list|use <id|slug>|describe
  huriro queue [--md|--json]
  huriro task view|list|search|create|update|comment|status …
  huriro doc get|search|create|append …
  huriro search <query>
  huriro approvals status|wait <id> [--timeout s]
  huriro tool <name> [--input JSON|--input-file f|flags…] [--md|--json] (complex arrays/objects: use --input)
Global: --url --workspace --profile --no-input --json --md
Env: HURIRO_URL HURIRO_WORKSPACE HURIRO_PROFILE HURIRO_TOKEN HURIRO_API_KEY`)
	return EXIT.usage
}

function profileFrom(io: Io, flags: Record<string, string | boolean>): string {
	return normalizeProfile(String(flags['profile'] ?? io.env['HURIRO_PROFILE'] ?? ''))
}

function explicitServerFrom(io: Io, flags: Record<string, string | boolean>): string {
	return normalizeServer(String(flags['url'] ?? io.env['HURIRO_URL'] ?? ''))
}

/**
 * Resolve the target server: explicit --url/HURIRO_URL wins; otherwise accept
 * the sole configured server for the selected profile and reject ambiguity.
 */
function resolveServer(
	io: Io,
	flags: Record<string, string | boolean>
): { server: string } | { code: number } {
	const explicit = explicitServerFrom(io, flags)
	if (explicit) return { server: explicit }
	const profile = profileFrom(io, flags)
	const servers = listCredentialServers(io, profile)
	if (servers.length === 1 && servers[0]) return { server: servers[0] }
	if (servers.length === 0) {
		io.stderr(
			profile === DEFAULT_PROFILE
				? 'no server — pass --url or set HURIRO_URL'
				: `no server configured for profile ${profile} — pass --url or set HURIRO_URL`
		)
		return { code: EXIT.usage }
	}
	io.stderr(
		`multiple servers configured for profile ${profile} — pass --url to choose one of: ${servers.join(', ')}`
	)
	return { code: EXIT.usage }
}

async function loadMemberships(
	io: Io,
	server: string,
	token: string
): Promise<{ ok: true; memberships: Membership[] } | { ok: false; status: number }> {
	const res = await getJson(io, server, '/api/v1/agent/workspaces', {
		authorization: `Bearer ${token}`
	})
	if (!res.ok) return { ok: false, status: res.status }
	const memberships = Array.isArray(res.json['data']) ? (res.json['data'] as Membership[]) : []
	return { ok: true, memberships }
}

async function resolveWorkspaceMembership(
	io: Io,
	server: string,
	token: string,
	target: string
): Promise<{ ok: true; membership: Membership } | { ok: false; message: string; auth?: boolean }> {
	const loaded = await loadMemberships(io, server, token)
	if (!loaded.ok) {
		return {
			ok: false,
			message: `workspace lookup failed (${loaded.status})`,
			...(loaded.status === 401 || loaded.status === 403 ? { auth: true } : {})
		}
	}
	const match = loaded.memberships.find((m) => m.id === target || m.slug === target)
	if (match) return { ok: true, membership: match }
	const available = loaded.memberships.map((m) => `${m.slug} (${m.id})`).join(', ') || '(none)'
	return { ok: false, message: `workspace "${target}" not found — available: ${available}` }
}

async function resolveSession(
	io: Io,
	flags: Record<string, string | boolean>
): Promise<Session | { code: number }> {
	const serverRes = resolveServer(io, flags)
	if ('code' in serverRes) return serverRes
	const server = serverRes.server
	const profile = profileFrom(io, flags)
	const token = io.env['HURIRO_TOKEN'] ?? io.env['HURIRO_API_KEY']
	const workspace = String(flags['workspace'] ?? io.env['HURIRO_WORKSPACE'] ?? '')
	if (token) {
		if (!workspace) {
			io.stderr('HURIRO_TOKEN/API_KEY auth requires --workspace or HURIRO_WORKSPACE')
			return { code: EXIT.usage }
		}
		return { server, token, workspaceId: workspace, profile }
	}
	const cred = getCredential(io, server, profile)
	if (!cred) {
		io.stderr(
			`not logged in to ${server}${profile === DEFAULT_PROFILE ? '' : ` (profile ${profile})`} — run \`huriro login --url ${server}\``
		)
		return { code: EXIT.auth }
	}
	// Refresh when expired (rotating refresh: persist new token BEFORE use).
	if (cred.kind === 'oauth' && cred.expiresAt && cred.expiresAt <= io.now()) {
		if (!cred.refreshToken) return { code: EXIT.auth }
		const fresh = await refreshTokens(io, server, cred.refreshToken)
		if (!fresh) {
			io.stderr('session expired — run `huriro login` again')
			return { code: EXIT.auth }
		}
		const next: StoredCredential = {
			...cred,
			accessToken: fresh.accessToken,
			refreshToken: fresh.refreshToken ?? cred.refreshToken,
			expiresAt: fresh.expiresIn ? io.now() + fresh.expiresIn * 1000 : cred.expiresAt
		}
		setCredential(io, server, next, profile)
		return {
			server,
			token: next.accessToken,
			workspaceId: workspace || (next.workspaceId ?? ''),
			profile,
			cred: next
		}
	}
	return {
		server,
		token: cred.accessToken,
		workspaceId: workspace || cred.workspaceId || '',
		profile,
		cred
	}
}

function emitResult(io: Io, r: ToolResult, flags: Record<string, string | boolean>): number {
	if (flags['json']) {
		io.stdout(
			JSON.stringify({ data: r.data, markdown: r.markdown, trust: r.trust, nextCursor: r.nextCursor })
		)
	} else if (r.markdown) {
		io.stdout(r.markdown)
	} else {
		io.stdout(JSON.stringify(r.data ?? r))
	}
	return EXIT.ok
}

function approvalResult(io: Io, r: ToolResult, flags: Record<string, string | boolean>): number {
	if (flags['json']) {
		io.stdout(
			JSON.stringify({
				status: 'approval_required',
				approvalId: r.approvalId,
				approveUrl: r.approveUrl,
				expiresAt: r.expiresAt
			})
		)
	} else {
		io.stderr(`approval required — ${r.approvalId}${r.approveUrl ? `\napprove: ${r.approveUrl}` : ''}`)
	}
	return EXIT.approval
}

async function runTool(
	io: Io,
	session: Session,
	tool: string,
	input: Record<string, unknown>,
	flags: Record<string, string | boolean>
): Promise<number> {
	const spec = GENERATED_TOOLS.find((t) => t.name === tool)
	const { result, failure } = await callTool(io, session.server, {
		tool,
		input,
		token: session.token,
		workspaceId: session.workspaceId,
		idempotencyKey: flags['idempotency-key'] ? String(flags['idempotency-key']) : undefined,
		isWrite: spec ? spec.kind !== 'read' : true
	})
	if (failure) {
		if (!failure.message.startsWith('auth')) io.stderr(failure.message)
		return failure.code
	}
	if (!result) return EXIT.error
	if (result.status === 'approval_required') return approvalResult(io, result, flags)
	return emitResult(io, result, flags)
}

async function cmdLogin(io: Io, flags: Record<string, string | boolean>): Promise<number> {
	const server = explicitServerFrom(io, flags)
	if (!server) {
		io.stderr('login requires --url <server>')
		return EXIT.usage
	}
	const profile = profileFrom(io, flags)
	const scopes = flags['scope']
		? String(flags['scope']).replace(/,/g, ' ')
		: `${READ_SCOPES}${flags['write'] ? ` ${WRITE_SCOPES}` : ''}`
	const start = await startDeviceFlow(io, server, scopes)
	if ('error' in start) {
		io.stderr(start.error)
		return EXIT.error
	}
	io.stderr(
		`verify: ${start.verificationUriComplete ?? start.verificationUri ?? server} — code ${start.userCode}`
	)
	const tokens = await pollDeviceTokens(io, server, start.deviceCode, start)
	if ('error' in tokens) {
		io.stderr(tokens.error)
		return EXIT.auth
	}
	// Workspace selection: list memberships via the REST credential.
	const loaded = await loadMemberships(io, server, tokens.accessToken)
	if (!loaded.ok) {
		io.stderr(`workspace lookup failed (${loaded.status})`)
		return EXIT.auth
	}
	const memberships = loaded.memberships
	let workspaceId = ''
	const requested = String(flags['workspace'] ?? io.env['HURIRO_WORKSPACE'] ?? '').trim()
	if (requested) {
		const match = memberships.find((m) => m.id === requested || m.slug === requested)
		if (!match) {
			const available = memberships.map((m) => `${m.slug} (${m.id})`).join(', ') || '(none)'
			io.stderr(`workspace "${requested}" not found — available: ${available}`)
			return EXIT.usage
		}
		workspaceId = match.id
	} else if (memberships.length === 1) {
		workspaceId = memberships[0]?.id ?? ''
	} else if (memberships.length === 0) {
		io.stderr('connected, but this account has no workspaces')
		return EXIT.error
	} else if (io.env['HURIRO_NO_INPUT'] || flags['no-input']) {
		io.stderr(
			`multiple workspaces — pass --workspace <id|slug>: ${memberships.map((m) => m.slug).join(', ')}`
		)
		return EXIT.usage
	} else {
		io.stderr(`workspaces: ${memberships.map((m, i) => `${i + 1}) ${m.slug}`).join('  ')}`)
		const answer = (await io.readStdin()).trim()
		const pick =
			memberships[Number(answer) - 1] ?? memberships.find((m) => m.slug === answer || m.id === answer)
		if (!pick) {
			io.stderr('no matching workspace selected')
			return EXIT.usage
		}
		workspaceId = pick.id
	}
	setCredential(
		io,
		server,
		{
			accessToken: tokens.accessToken,
			refreshToken: tokens.refreshToken,
			expiresAt: tokens.expiresIn ? io.now() + tokens.expiresIn * 1000 : undefined,
			scopes: tokens.scope?.split(' '),
			clientId: CLI_CLIENT_ID,
			workspaceId,
			kind: 'oauth'
		},
		profile
	)
	io.stdout(
		`logged in to ${server} (workspace ${workspaceId}${profile === DEFAULT_PROFILE ? '' : `, profile ${profile}`})`
	)
	return EXIT.ok
}

export async function main(argv: string[], io: Io): Promise<number> {
	const parsed = parseArgs(argv)
	if (isArgsError(parsed)) {
		io.stderr(parsed.message)
		return EXIT.usage
	}
	const { positional, flags } = parsed
	const [cmd, sub] = [positional[0], positional[1]]
	try {
		if (cmd === 'login') return await cmdLogin(io, flags)
		if (!cmd || flags['help'] || cmd === 'help') return usage(io)

		if (cmd === 'logout') {
			const profile = profileFrom(io, flags)
			let server = explicitServerFrom(io, flags)
			if (!server) {
				const servers = listCredentialServers(io, profile)
				if (servers.length === 1) server = servers[0] ?? ''
				else if (servers.length > 1) {
					io.stderr(
						`multiple servers configured for profile ${profile} — pass --url to choose one of: ${servers.join(', ')}`
					)
					return EXIT.usage
				}
			}
			const cred = server ? getCredential(io, server, profile) : undefined
			if (cred?.refreshToken && server) await revokeToken(io, server, cred.refreshToken)
			if (server) deleteCredential(io, server, profile)
			io.stdout('logged out')
			return EXIT.ok
		}

		if (cmd === 'whoami') {
			const s = await resolveSession(io, flags)
			if ('code' in s) return s.code
			const me = await getJson(io, s.server, '/api/v1/agent/tools', { authorization: `Bearer ${s.token}` })
			if (!me.ok) {
				io.stderr(`whoami failed (${me.status})`)
				return EXIT.auth
			}
			io.stdout(
				JSON.stringify({
					server: s.server,
					workspace: s.workspaceId,
					profile: s.profile,
					client: s.cred?.clientId ?? 'api-key',
					kind: s.cred?.kind ?? 'api-key',
					scopes: s.cred?.scopes ?? []
				})
			)
			return EXIT.ok
		}

		if (cmd === 'workspace' && sub === 'list') {
			const s = await resolveSession(io, flags)
			if ('code' in s) return s.code
			const res = await getJson(io, s.server, '/api/v1/agent/workspaces', {
				authorization: `Bearer ${s.token}`
			})
			if (!res.ok) return EXIT.auth
			io.stdout(JSON.stringify(res.json['data']))
			return EXIT.ok
		}
		if (cmd === 'workspace' && sub === 'use') {
			const target = positional[2]
			if (!target) {
				io.stderr('usage: huriro workspace use <id|slug> [--url server] [--profile name]')
				return EXIT.usage
			}
			const s = await resolveSession(io, flags)
			if ('code' in s) return s.code
			if (!s.cred) {
				io.stderr('workspace use requires a logged-in session')
				return EXIT.usage
			}
			const resolved = await resolveWorkspaceMembership(io, s.server, s.token, target)
			if (!resolved.ok) {
				io.stderr(resolved.message)
				return resolved.auth ? EXIT.auth : EXIT.usage
			}
			setCredential(io, s.server, { ...s.cred, workspaceId: resolved.membership.id }, s.profile)
			io.stdout(`workspace → ${resolved.membership.slug} (${resolved.membership.id})`)
			return EXIT.ok
		}

		if (cmd === 'approvals' && sub === 'wait') {
			const s = await resolveSession(io, flags)
			if ('code' in s) return s.code
			const id = positional[2]
			if (!id) return EXIT.usage
			const deadline = io.now() + Number(flags['timeout'] ?? 300) * 1000
			for (;;) {
				const status = await pollStatus(io, s, id)
				if (status === 'executed') return EXIT.ok
				if (status === 'denied' || status === 'expired' || status === 'failed') {
					io.stderr(`approval ${id}: ${status}`)
					return EXIT.error
				}
				if (io.now() > deadline) {
					io.stderr(`timeout waiting for ${id}`)
					return EXIT.error
				}
				await io.sleep(2000)
			}
		}

		if (cmd === 'tool') {
			const s = await resolveSession(io, flags)
			if ('code' in s) return s.code
			const name = sub
			const spec = name ? GENERATED_TOOLS.find((t) => t.name === name) : undefined
			if (!name || !spec) {
				io.stderr(`unknown tool "${name ?? ''}" — known: ${GENERATED_TOOLS.map((t) => t.name).join(', ')}`)
				return EXIT.usage
			}
			let input: Record<string, unknown> = {}
			if (flags['input']) input = JSON.parse(String(flags['input'])) as Record<string, unknown>
			else if (flags['input-file'])
				input = JSON.parse(io.readFile(String(flags['input-file']))) as Record<string, unknown>
			else {
				const parsedFlags = parseToolFlags(flags, spec.inputSchema as JsonSchema)
				if ('error' in parsedFlags) {
					io.stderr(`invalid input for ${name}: ${parsedFlags.message} (use --input JSON for complex inputs)`)
					return EXIT.usage
				}
				input = parsedFlags.input
			}
			const errors = validateJsonSchema(spec.inputSchema as JsonSchema, input)
			if (errors.length > 0) {
				io.stderr(`invalid input for ${name}: ${formatValidationErrors(errors)}`)
				return EXIT.usage
			}
			return await runTool(io, s, name, input, flags)
		}

		const aliasKey = [cmd, sub].filter(Boolean).join(' ')
		const alias = ALIASES[aliasKey] ?? ALIASES[cmd ?? '']
		if (alias) {
			const s = await resolveSession(io, flags)
			if ('code' in s) return s.code
			const pos = ALIASES[aliasKey] ? positional.slice(2) : positional.slice(1)
			const input = alias.build(pos, flags)
			const missing = Object.entries(input).filter(([, v]) => v === '')
			if (missing.length > 0) {
				io.stderr(`usage: ${alias.usage}`)
				return EXIT.usage
			}
			const spec = GENERATED_TOOLS.find((t) => t.name === alias.tool)
			if (spec) {
				const errors = validateJsonSchema(spec.inputSchema as JsonSchema, input)
				if (errors.length > 0) {
					io.stderr(`invalid input for ${alias.tool}: ${formatValidationErrors(errors)}`)
					return EXIT.usage
				}
			}
			return await runTool(io, s, alias.tool, input, flags)
		}

		io.stderr(`unknown command "${cmd}"`)
		return usage(io)
	} catch (err) {
		io.stderr(`error: ${redactSecret(err instanceof Error ? err.message : String(err))}`)
		return EXIT.error
	}
}

async function pollStatus(io: Io, s: Session, id: string): Promise<string> {
	const { result } = await callTool(io, s.server, {
		tool: 'approvals.status',
		input: { approvalId: id },
		token: s.token,
		workspaceId: s.workspaceId,
		isWrite: false
	})
	const data = result?.data as { status?: string } | undefined
	return data?.status ?? (result?.status === 'executed' ? 'executed' : 'pending')
}

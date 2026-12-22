import { mkdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { ERROR_CODES, type ErrorCode } from '@huriro/contracts/errors'

const outDir = path.resolve(process.cwd(), 'content/errors')

const groups: [match: RegExp, label: string, action: string, retry: string][] = [
	[
		/^(validation_failed|unauthorized|forbidden|not_found|conflict|rate_limited|internal|not_implemented)$/,
		'Generic API',
		'Inspect the machine-readable detail, correct the request or credential, and verify the current resource state.',
		'Retry only after correcting the cause; use backoff for rate limits.'
	],
	[
		/^(stale_version|sync_|idempotency_|bulk_restore_conflict)/,
		'Sync and concurrency',
		'Refresh or rebootstrap state, merge the intended change carefully, and respect idempotency semantics.',
		'Usually safe after re-reading state; never reuse a mismatched idempotency key.'
	],
	[
		/^(workspace_|not_workspace_member|insufficient_role|resource_private)/,
		'Tenancy and authorization',
		'Check workspace context, membership, role, resource visibility, and workspace creation policy.',
		'Not retryable until access or policy changes.'
	],
	[
		/^(session_|credential_|mfa_|setup_)/,
		'Authentication and setup',
		'Complete sign-in, MFA, or first-run setup and use the credential type and audience expected by this surface.',
		'Not retryable with the same expired or mismatched credential.'
	],
	[
		/^automation_/,
		'Workflow automation',
		'Validate cron expressions, YAML structure, rule ownership, and permissions before updating the automation.',
		'Retry after correcting the automation definition.'
	],
	[
		/^(agent_|insufficient_scope|tool_|approval_|token_audience_mismatch)/,
		'Agents and MCP',
		'Review agent connection state, granted scopes, risk-tier approvals, token audience, and workspace agent policy.',
		'Retry only after scopes, approvals, credentials, or backoff state change.'
	],
	[
		/^(doc_|invalid_public_doc_password|collab_)/,
		'Collaborative documents',
		'Check document size, lock state, public-link credentials, collaboration lease generation, and session health.',
		'Refresh the collaboration session before retrying.'
	],
	[
		/^(file_|ssrf_|egress_|webhook_|channel_archived)/,
		'Files, egress, and webhooks',
		'Inspect scan state, size/type limits, egress policy, webhook secrets, raw-body verification, and channel state.',
		'Retry only after the relevant state changes; never bypass malware or SSRF protections.'
	],
	[
		/^ai_/,
		'AI gateway',
		'Check AI enablement, provider credentials, model configuration, quota, and provider availability.',
		'Retry after configuration or provider recovery.'
	],
	[
		/^mail_/,
		'Shared inbox',
		'Check domain verification, provider configuration, draft locks, review requirements, send windows, and message size.',
		'Retry after the mail state or configuration changes.'
	],
	[
		/^email_/,
		'Email notifications',
		'Configure or repair the outbound email provider and inspect delivery logs.',
		'Retry after provider configuration or recovery.'
	],
	[
		/^(read_only_mode|billing_|web_only_billing|export_)/,
		'Instance, billing, and export',
		'Check instance mode, billing configuration, entitlement, export status, and operator announcements.',
		'Writes and billing operations are not retryable until instance state changes.'
	]
]

const specific = new Map<string, string>([
	['validation_failed', 'The request body, query string, or path parameters did not satisfy the API schema.'],
	['unauthorized', 'The request has no valid session, token, or API key for the target surface.'],
	['forbidden', 'The authenticated principal is recognized but cannot perform this action.'],
	['not_found', 'The resource does not exist or is not visible to this principal.'],
	['rate_limited', 'The principal, workspace, token, or endpoint exceeded a rate limit.'],
	['stale_version', 'The write was based on an older resource version than the current version.'],
	['sync_cursor_expired', 'The sync cursor is too old or is no longer retained by the server.'],
	['idempotency_conflict', 'An idempotency key was reused with a different payload.'],
	['idempotency_in_flight', 'Another request using the same idempotency key is still processing.'],
	['agent_scope_exceeded', 'An agent attempted an action outside its granted scope ceiling.'],
	['insufficient_scope', 'The credential lacks a scope required by this endpoint or tool.'],
	['approval_expired', 'A high-risk action approval expired before decision or execution.'],
	[
		'tool_timeout',
		'A tool or approval execution exceeded its transport or per-tool deadline and was rolled back.'
	],
	['tool_cancelled', 'A tool or AI request was cancelled before completion; writes were rolled back.'],
	['token_audience_mismatch', 'A REST credential was used for MCP or an MCP credential was used for REST.'],
	['doc_too_large', 'The document exceeds the configured collaborative-document size limit.'],
	['file_infected', 'The file failed malware scanning and must not be used.'],
	['file_pending_scan', 'The file is waiting for asynchronous malware scanning.'],
	['ssrf_blocked', 'A server-side outbound request was blocked by egress or SSRF protections.'],
	['webhook_signature_invalid', 'The webhook signature did not match the configured secret.'],
	['ai_provider_unconfigured', 'No usable AI provider is configured for this workspace or instance.'],
	['mail_domain_unverified', 'The mail domain has not completed DNS verification.'],
	['mail_review_required', 'The message requires human review before it can be sent.'],
	['email_not_configured', 'The instance has no configured outbound email provider.'],
	['read_only_mode', 'The instance or workspace is in operator-controlled read-only mode.']
])

function words(code: string) {
	return code.replaceAll('_', ' ')
}

function explain(code: ErrorCode) {
	const group = groups.find(([match]) => match.test(code)) ?? groups[0]
	if (!group) throw new Error(`No error explanation group matched ${code}`)
	return {
		label: group[1],
		summary:
			specific.get(code) ??
			`The ${words(code)} condition prevents the requested operation from completing in the current state.`,
		action: group[2],
		retry: group[3]
	}
}

function page(code: ErrorCode) {
	const info = explain(code)
	return `---
title: ${code}
description: ${info.summary}
---

## Meaning

${info.summary}

Branch on the stable \`code\` value, never on \`title\` or \`detail\`.

## What to do

${info.action}

## Retry guidance

${info.retry}

## Response shape

\`\`\`json
{
  "type": "https://docs.huriro.xyz/errors/${code}",
  "title": "Human-readable summary",
  "status": 4xx,
  "code": "${code}",
  "detail": "Optional context for developers",
  "requestId": "req_..."
}
\`\`\`

Use \`requestId\` to correlate API logs, audit events, support reports, and operator runbooks. Endpoints may add machine-readable extension fields.
`
}

await rm(outDir, { recursive: true, force: true })
await mkdir(outDir, { recursive: true })
const byGroup = new Map<string, ErrorCode[]>()
for (const code of ERROR_CODES) {
	const info = explain(code)
	byGroup.set(info.label, [...(byGroup.get(info.label) ?? []), code])
	await writeFile(path.join(outDir, `${code}.mdx`), page(code))
}
const sections = [...byGroup]
	.map(
		([label, codes]) =>
			`## ${label}\n\n${codes.map((code) => `- [\`${code}\`](/errors/${code}) — ${explain(code).summary}`).join('\n')}`
	)
	.join('\n\n')
await writeFile(
	path.join(outDir, 'index.mdx'),
	`---
title: Error reference
description: Stable machine-readable error codes returned by the Huriro API.
---

Huriro errors use RFC 9457 \`problem+json\` with a stable \`code\`, a documentation URL in \`type\`, and a \`requestId\` for correlation.

${sections}
`
)
await writeFile(
	path.join(outDir, 'meta.json'),
	`${JSON.stringify({ title: 'Errors', root: true, pages: ['index', ...ERROR_CODES] }, null, 2)}\n`
)

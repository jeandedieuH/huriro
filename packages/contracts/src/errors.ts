/**
 * API error contract — RFC 9457 Problem Details + stable machine-readable `code`
 * (§16.2). Every code is enumerated here with a doc URL so clients can localize
 * and MCP/CLI tooling can branch on `code`, never on `title`.
 */
import { type Static, Type } from 'typebox'

export const ERROR_CODES = [
	// generic
	'validation_failed',
	'unauthorized',
	'forbidden',
	'not_found',
	'conflict',
	'rate_limited',
	'internal',
	'not_implemented',
	// sync & concurrency
	'stale_version',
	'sync_cursor_expired',
	'idempotency_conflict',
	'idempotency_in_flight',
	'bulk_restore_conflict',
	'task_not_deleted',
	// tenancy & authz
	'workspace_required',
	'not_workspace_member',
	'insufficient_role',
	'workspace_creation_restricted',
	'resource_private',
	// auth & sessions
	'session_expired',
	'credential_type_mismatch',
	'mfa_required',
	'setup_required',
	'setup_completed',
	// workflow automation (ADR-0028)
	'automation_invalid_cron',
	'automation_invalid_yaml',
	// agents & MCP
	'agent_scope_exceeded',
	'agent_not_connected',
	'agent_suspended',
	'insufficient_scope',
	'tool_rate_limited',
	'tool_timeout',
	'tool_cancelled',
	'approval_expired',
	'tool_unknown',
	'agent_revoked',
	'agents_disabled',
	'token_audience_mismatch',
	// collaborative docs & whiteboards
	'doc_too_large',
	'doc_locked',
	'invalid_public_doc_password',
	'collab_lease_conflict',
	'collab_ticket_invalid',
	'board_too_large',
	'board_element_limit',
	'board_frame_locked',
	'vote_session_closed',
	// M4 files, chat, SSRF, webhooks
	'file_infected',
	'file_pending_scan',
	'file_too_large',
	'ssrf_blocked',
	'egress_failed',
	'webhook_signature_invalid',
	'channel_archived',
	// AI gateway (§11.3)
	'ai_disabled',
	'ai_provider_unconfigured',
	'ai_provider_error',
	'ai_byok_disabled_cloud',
	'ai_addon_required',
	'ai_credits_exhausted',
	'member_cap_exceeded',
	'ai_unavailable',
	'ai_model_unavailable',
	'embedding_index_missing',
	// Meetings & Huddles
	'meetings_byok_disabled_cloud',
	// M5 shared inbox (§14)
	'mail_domain_unverified',
	'mail_draft_locked',
	'mail_provider_unconfigured',
	'mail_send_window_expired',
	'mail_review_required',
	'mail_message_too_large',
	// email notification pipeline
	'email_not_configured',
	'email_delivery_failed',
	// M6 mobile, billing, governance, hardening (§19–§22)
	'read_only_mode',
	'billing_disabled',
	'web_only_billing',
	'export_failed',
	'seat_limit_exceeded',
	'storage_limit_exceeded',
	'file_size_limit_exceeded',
	'mail_inbox_limit_exceeded',
	'mail_account_limit_exceeded',
	'automation_rule_limit_exceeded',
	'automation_run_limit_exceeded',
	'webhook_limit_exceeded',
	'api_key_limit_exceeded',
	'agent_limit_exceeded',
	'plan_upgrade_required',
	'payment_intent_invalid',
	'payment_verification_failed',
	'payment_replay_detected',
	// Cloud admin backoffice (ADR-0041)
	'workspace_suspended',
	'workspace_limits_exempt',
	'account_suspended',
	'mfa_step_up_required',
	'admin_forbidden',
	'admin_cloud_only',
	'admin_already_bootstrapped',
	'invalid_bootstrap_token'
] as const

export type ErrorCode = (typeof ERROR_CODES)[number]

/** Public base URL for error documentation (see docs/api). */
export const ERROR_DOC_BASE = 'https://docs.huriro.xyz/errors/'

export const ProblemDetails = Type.Object(
	{
		type: Type.String({ format: 'uri', description: 'Doc URL for this error code' }),
		title: Type.String({ description: 'Human-readable summary (not localized)' }),
		status: Type.Integer({ minimum: 400, maximum: 599 }),
		code: Type.String({ description: 'Stable machine code — branch on this' }),
		detail: Type.Optional(Type.String()),
		instance: Type.Optional(Type.String()),
		requestId: Type.String({ description: 'Correlation id for support/log lookup' })
	},
	{
		$id: 'ProblemDetails',
		description: 'RFC 9457 problem+json extended with `code` and `requestId` (§16.2)',
		additionalProperties: true // extensions like currentVersion/yourVersion are allowed
	}
)

export type ProblemDetails = Static<typeof ProblemDetails>

/** Build a problem+json body. Extra machine fields (versions, retry hints) go in `ext`. */
export function problem(
	init: {
		status: number
		code: ErrorCode
		title: string
		detail?: string
		instance?: string
		requestId: string
	},
	ext?: Record<string, unknown>
): ProblemDetails {
	return {
		type: `${ERROR_DOC_BASE}${init.code}`,
		title: init.title,
		status: init.status,
		code: init.code,
		...(init.detail !== undefined ? { detail: init.detail } : {}),
		...(init.instance !== undefined ? { instance: init.instance } : {}),
		requestId: init.requestId,
		...ext
	}
}

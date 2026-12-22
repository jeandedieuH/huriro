import type {
	AiAssistantMessageDto,
	AiScopedAvailabilityResponse,
	DecideApprovalResult
} from '@huriro/contracts'

export type MobileAiUnavailableReason = NonNullable<AiScopedAvailabilityResponse['reason']>

const QUOTA_CODES = new Set(['ai_addon_required', 'ai_credits_exhausted', 'member_cap_exceeded'])

export function mobileAiUnavailableMessage(reason: MobileAiUnavailableReason): string {
	switch (reason) {
		case 'ai_disabled':
			return 'AI is disabled for this workspace.'
		case 'ai_provider_unconfigured':
			return 'No AI provider is configured for this workspace.'
		case 'ai_credits_exhausted':
			return 'AI credits are unavailable or exhausted. Workspace admins can manage the AI add-on on the web app.'
		case 'ai_unavailable':
			return 'AI is temporarily unavailable.'
	}
}

export function isMobileQuotaError(status: number | undefined, code: string | undefined): boolean {
	if (status === 402) return true
	return code !== undefined && QUOTA_CODES.has(code)
}

/**
 * Member-safe mobile error copy. Keeps quota/session/disabled failures explicit
 * instead of dumping raw server details into the assistant sheet.
 */
export function mobileAssistantErrorMessage(err: unknown): string {
	const candidate = err as Error & { status?: number; code?: string }
	const status = candidate?.status
	const code = candidate?.code
	if (status === 401 || code === 'session_expired' || code === 'unauthorized') {
		return 'Session expired — sign in again to use Huriro AI.'
	}
	if (isMobileQuotaError(status, code)) {
		if (code === 'member_cap_exceeded') {
			return 'Your monthly AI credit allocation limit has been reached. Ask a workspace admin for more credits.'
		}
		return 'Cloud AI credits are unavailable or exhausted. Workspace admins can manage the AI add-on on the Huriro web app.'
	}
	if (code === 'ai_disabled') return mobileAiUnavailableMessage('ai_disabled')
	if (code === 'ai_provider_unconfigured') return mobileAiUnavailableMessage('ai_provider_unconfigured')
	if (code === 'ai_unavailable') return mobileAiUnavailableMessage('ai_unavailable')
	return err instanceof Error && err.message ? err.message : 'Unable to send prompt'
}

/** Never blend local-replica answers with server assistant answers silently. */
export function assistantMessageAuthorLabel(msg: AiAssistantMessageDto): string {
	if (msg.role !== 'assistant') return 'You'
	if (msg.model === 'local-replica-snapshot') return 'Local replica · offline snapshot'
	if (msg.model) return `Huriro AI · ${msg.model}`
	return 'Huriro AI'
}

export function isLocalReplicaMessage(msg: AiAssistantMessageDto): boolean {
	return msg.role === 'assistant' && msg.model === 'local-replica-snapshot'
}

export function approvalOutcomeLabel(result: DecideApprovalResult): string {
	if (result.status === 'executed') return 'Executed'
	if (result.status === 'failed') {
		const detail = typeof result.executionResult === 'string' ? result.executionResult : 'unknown'
		return `Failed: ${detail}`
	}
	return result.status === 'denied'
		? 'Denied'
		: result.status === 'expired'
			? 'Expired'
			: result.status === 'executing'
				? 'Executing…'
				: 'Pending'
}

export function undoStaleMessage(err: unknown): string {
	const message = err instanceof Error ? err.message : ''
	if (/stale|changed|conflict/i.test(message)) {
		return 'Undo unavailable — the item changed after the agent edit. Nothing was overwritten.'
	}
	return message || 'Undo failed'
}

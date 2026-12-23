/**
 * Typed RFC 9457 problem+json API client for apps/admin (ADR-0041).
 * Automatically triggers the interactive MFA/password step-up dialog on 403 `mfa_step_up_required`.
 */
import type {
	AdminAcceptInviteResultDto,
	AdminActiveMeetingDto,
	AdminAiChatModelDto,
	AdminAiLedgerDto,
	AdminAiModelsDto,
	AdminAiRunDto,
	AdminAiSettingsDto,
	AdminAiUsageSummaryDto,
	AdminAuditLogDto,
	AdminBootstrapResultDto,
	AdminBootstrapStatusDto,
	AdminCreateInviteResultDto,
	AdminDeadLetterDetailDto,
	AdminDeadLetterDto,
	AdminDependencyHealthDto,
	AdminFeatureFlagDto,
	AdminInstanceSettingDto,
	AdminInviteDto,
	AdminInvitePreviewDto,
	AdminOverviewDto,
	AdminPagedResponse,
	AdminPaymentAuditDto,
	AdminPaymentIntentDto,
	AdminPolarWebhookDto,
	AdminPostureDto,
	AdminStepUpResponseDto,
	AdminStuckJobsDto,
	AdminTeamMemberDto,
	AdminUserDetailDto,
	AdminUserListItemDto,
	AdminWorkspaceDetailDto,
	AdminWorkspaceListItemDto,
	ProblemDetails
} from '@huriro/contracts'
import type { PlatformAdminRole } from '@huriro/domain'
import { useAdminUiStore } from '@/stores/admin-ui-store'
import { API_BASE } from './env'

export class AdminApiError extends Error {
	readonly status: number
	readonly code: string
	readonly requestId?: string | undefined
	readonly detail?: string | undefined

	constructor(problem: Partial<ProblemDetails> & { status: number; code: string; title: string }) {
		super(problem.detail ?? problem.title)
		this.name = 'AdminApiError'
		this.status = problem.status
		this.code = problem.code
		this.requestId = problem.requestId
		this.detail = problem.detail
	}
}

async function rawRequest<T>(path: string, init?: RequestInit): Promise<T> {
	const headers = new Headers(init?.headers)
	headers.set('x-huriro-client', 'admin-web')
	if (init?.body && !headers.has('content-type')) {
		headers.set('content-type', 'application/json')
	}

	const res = await fetch(`${API_BASE}${path}`, {
		...init,
		headers,
		credentials: 'include'
	})

	if (!res.ok) {
		const fallback = {
			status: res.status,
			code: res.status === 401 ? 'unauthorized' : res.status === 404 ? 'not_found' : 'internal',
			title: res.statusText || 'Request failed'
		}
		let parsed: Partial<ProblemDetails> | null = null
		try {
			parsed = (await res.json()) as Partial<ProblemDetails>
		} catch {
			parsed = null
		}
		throw new AdminApiError({
			status: parsed?.status ?? fallback.status,
			code: parsed?.code ?? fallback.code,
			title: parsed?.title ?? fallback.title,
			...(parsed?.detail !== undefined ? { detail: parsed.detail } : {}),
			...(parsed?.requestId !== undefined ? { requestId: parsed.requestId } : {})
		})
	}

	const contentType = res.headers.get('content-type') ?? ''
	if (contentType.includes('application/json')) {
		return (await res.json()) as T
	}
	return (await res.text()) as unknown as T
}

/**
 * Executes an admin API request and handles automatic 15-min step-up re-authentication
 * once if the server responds with `403 mfa_step_up_required`.
 */
export async function adminFetch<T>(path: string, init?: RequestInit, allowStepUpRetry = true): Promise<T> {
	try {
		return await rawRequest<T>(path, init)
	} catch (err) {
		if (
			allowStepUpRetry &&
			err instanceof AdminApiError &&
			err.status === 403 &&
			err.code === 'mfa_step_up_required'
		) {
			const verified = await useAdminUiStore.getState().requestStepUp()
			if (verified) {
				return rawRequest<T>(path, init)
			}
		}
		throw err
	}
}

function buildQuery(params: Record<string, string | number | boolean | undefined>): string {
	const qs = new URLSearchParams()
	for (const [k, v] of Object.entries(params)) {
		if (v !== undefined && v !== '') qs.set(k, String(v))
	}
	const str = qs.toString()
	return str ? `?${str}` : ''
}

export const adminApi = {
	// Auth, Bootstrap, Invites & Step-Up
	getMe: () => adminFetch<AdminPostureDto>('/api/v1/admin/me'),
	getBootstrapStatus: () => rawRequest<AdminBootstrapStatusDto>('/api/v1/admin/bootstrap/status'),
	completeBootstrap: (body: { token: string; email: string; displayName: string; password: string }) =>
		rawRequest<AdminBootstrapResultDto>('/api/v1/admin/bootstrap', {
			method: 'POST',
			body: JSON.stringify(body)
		}),
	stepUp: (body: { method: 'password' | 'totp'; secret: string }) =>
		rawRequest<AdminStepUpResponseDto>('/api/v1/admin/auth/step-up', {
			method: 'POST',
			body: JSON.stringify(body)
		}),
	signInEmail: (body: { email: string; password: string }) =>
		rawRequest<{ user?: { id: string; email: string }; twoFactorRedirect?: boolean }>(
			'/api/auth/sign-in/email',
			{
				method: 'POST',
				body: JSON.stringify(body)
			}
		),
	enableTwoFactor: (body: { password: string; issuer?: string }) =>
		rawRequest<{ method: 'totp' | 'otp'; totpURI?: string; backupCodes?: string[] }>(
			'/api/auth/two-factor/enable',
			{
				method: 'POST',
				body: JSON.stringify({ ...body, method: 'totp' })
			}
		),
	verifyTotpSignIn: (code: string) =>
		rawRequest<{ status: boolean }>('/api/auth/two-factor/verify-totp', {
			method: 'POST',
			body: JSON.stringify({ code, trustDevice: false })
		}),
	signOut: () => rawRequest<unknown>('/api/auth/sign-out', { method: 'POST', body: '{}' }),
	previewInvite: (token: string) =>
		rawRequest<AdminInvitePreviewDto>('/api/v1/admin/invites/preview', {
			method: 'POST',
			body: JSON.stringify({ token })
		}),
	acceptInvite: (body: { token: string; displayName?: string; password: string }) =>
		rawRequest<AdminAcceptInviteResultDto>('/api/v1/admin/invites/accept', {
			method: 'POST',
			body: JSON.stringify(body)
		}),

	// Overview
	getOverview: () => adminFetch<AdminOverviewDto>('/api/v1/admin/overview'),

	// Workspaces
	listWorkspaces: (params: {
		q?: string
		plan?: string
		status?: string
		suspended?: string
		limitsExempt?: string
		limit?: number
		offset?: number
	}) =>
		adminFetch<AdminPagedResponse<AdminWorkspaceListItemDto>>(
			`/api/v1/admin/workspaces${buildQuery(params)}`
		),
	getWorkspace: (id: string) => adminFetch<AdminWorkspaceDetailDto>(`/api/v1/admin/workspaces/${id}`),
	suspendWorkspace: (id: string, body: { reason: string; allowExportWhenSuspended?: boolean }) =>
		adminFetch(`/api/v1/admin/workspaces/${id}/suspend`, { method: 'POST', body: JSON.stringify(body) }),
	unsuspendWorkspace: (id: string, body: { reason: string }) =>
		adminFetch(`/api/v1/admin/workspaces/${id}/unsuspend`, { method: 'POST', body: JSON.stringify(body) }),
	softDeleteWorkspace: (id: string, body: { reason: string }) =>
		adminFetch(`/api/v1/admin/workspaces/${id}/soft-delete`, { method: 'POST', body: JSON.stringify(body) }),
	restoreWorkspace: (id: string, body: { reason: string }) =>
		adminFetch(`/api/v1/admin/workspaces/${id}/restore`, { method: 'POST', body: JSON.stringify(body) }),
	overrideWorkspacePlan: (
		id: string,
		body: {
			plan: 'free' | 'pro' | 'business' | 'enterprise'
			expiresAt?: string | null
			seatLimitOverride?: number | null
			storageLimitBytesOverride?: number | null
			reason: string
		}
	) =>
		adminFetch(`/api/v1/admin/workspaces/${id}/plan-override`, {
			method: 'POST',
			body: JSON.stringify(body)
		}),
	setWorkspaceLimitsExemption: (
		id: string,
		body: { exempt: boolean; expiresAt?: string | null; reason: string }
	) =>
		adminFetch(`/api/v1/admin/workspaces/${id}/limits-exemption`, {
			method: 'POST',
			body: JSON.stringify(body)
		}),
	extendGrace: (id: string, body: { gracePeriodEndsAt: string; reason: string }) =>
		adminFetch(`/api/v1/admin/workspaces/${id}/extend-grace`, { method: 'POST', body: JSON.stringify(body) }),
	grantAiCredits: (id: string, body: { creditsDelta: number; reason: string }) =>
		adminFetch(`/api/v1/admin/workspaces/${id}/credits-grant`, {
			method: 'POST',
			body: JSON.stringify(body)
		}),
	grantMeetingMinutes: (id: string, body: { minutesDelta: number; reason: string }) =>
		adminFetch(`/api/v1/admin/workspaces/${id}/minutes-grant`, {
			method: 'POST',
			body: JSON.stringify(body)
		}),

	// Users
	listUsers: (params: { q?: string; banned?: string; mfaOnly?: string; limit?: number; offset?: number }) =>
		adminFetch<AdminPagedResponse<AdminUserListItemDto>>(`/api/v1/admin/users${buildQuery(params)}`),
	getUser: (id: string) => adminFetch<AdminUserDetailDto>(`/api/v1/admin/users/${id}`),
	revokeSessions: (id: string, body: { reason: string }) =>
		adminFetch(`/api/v1/admin/users/${id}/revoke-sessions`, { method: 'POST', body: JSON.stringify(body) }),
	resetPassword: (id: string, body: { reason: string }) =>
		adminFetch(`/api/v1/admin/users/${id}/reset-password`, { method: 'POST', body: JSON.stringify(body) }),
	resetMfa: (id: string, body: { reason: string }) =>
		adminFetch(`/api/v1/admin/users/${id}/reset-mfa`, { method: 'POST', body: JSON.stringify(body) }),
	banUser: (id: string, body: { reason: string }) =>
		adminFetch(`/api/v1/admin/users/${id}/ban`, { method: 'POST', body: JSON.stringify(body) }),
	unbanUser: (id: string, body: { reason: string }) =>
		adminFetch(`/api/v1/admin/users/${id}/unban`, { method: 'POST', body: JSON.stringify(body) }),

	// Billing, MoMo, Polar, AI & Meetings
	listIntents: (params: {
		status?: string
		provider?: string
		workspaceId?: string
		limit?: number
		offset?: number
	}) =>
		adminFetch<AdminPagedResponse<AdminPaymentIntentDto>>(
			`/api/v1/admin/billing/intents${buildQuery(params)}`
		),
	getIntentAudit: (id: string) =>
		adminFetch<{ data: AdminPaymentAuditDto[] }>(`/api/v1/admin/billing/intents/${id}/audit`),
	reconcileIntent: (id: string, body: { reason: string }) =>
		adminFetch(`/api/v1/admin/billing/intents/${id}/reconcile`, {
			method: 'POST',
			body: JSON.stringify(body)
		}),
	listWebhooks: (params: { failedOnly?: string; limit?: number; offset?: number }) =>
		adminFetch<AdminPagedResponse<AdminPolarWebhookDto>>(
			`/api/v1/admin/billing/webhooks${buildQuery(params)}`
		),
	replayWebhook: (id: string, body: { reason: string }) =>
		adminFetch(`/api/v1/admin/billing/webhooks/${encodeURIComponent(id)}/replay`, {
			method: 'POST',
			body: JSON.stringify(body)
		}),
	listAiLedger: (params: { workspaceId?: string; entryType?: string; limit?: number; offset?: number }) =>
		adminFetch<AdminPagedResponse<AdminAiLedgerDto>>(`/api/v1/admin/billing/ai-ledger${buildQuery(params)}`),
	listActiveMeetings: () =>
		adminFetch<{ data: AdminActiveMeetingDto[] }>('/api/v1/admin/billing/meetings/active'),
	terminateMeeting: (workspaceId: string, meetingId: string, body: { reason: string }) =>
		adminFetch(`/api/v1/admin/billing/meetings/${workspaceId}/${meetingId}/terminate`, {
			method: 'POST',
			body: JSON.stringify(body)
		}),

	// AI Management (ADR-0043)
	getAiModels: () => adminFetch<AdminAiModelsDto>('/api/v1/admin/ai/models'),
	updateAiChatModel: (
		tier: 'fast' | 'balanced' | 'deep',
		body: {
			gatewayModelId: string
			label: string
			description: string
			estimatedUsdMicrosPer1kChars: number
			active: boolean
			reason: string
		}
	) =>
		adminFetch<AdminAiChatModelDto>(`/api/v1/admin/ai/chat-models/${tier}`, {
			method: 'PUT',
			body: JSON.stringify(body)
		}),
	createAiEmbeddingModel: (body: { id: string; provider: string; dimensions: number; reason: string }) =>
		adminFetch<AdminAiModelsDto>('/api/v1/admin/ai/embedding-models', {
			method: 'POST',
			body: JSON.stringify(body)
		}),
	updateAiEmbeddingModel: (body: { id: string; provider: string; dimensions: number; reason: string }) =>
		adminFetch<AdminAiModelsDto>('/api/v1/admin/ai/embedding-models', {
			method: 'PUT',
			body: JSON.stringify(body)
		}),
	deleteAiEmbeddingModel: (body: { id: string; reason: string }) =>
		adminFetch<AdminAiModelsDto>('/api/v1/admin/ai/embedding-models', {
			method: 'DELETE',
			body: JSON.stringify(body)
		}),
	activateAiEmbeddingModel: (body: { id: string; reason: string }) =>
		adminFetch<AdminAiModelsDto>('/api/v1/admin/ai/embedding-models/activate', {
			method: 'POST',
			body: JSON.stringify(body)
		}),
	getAiSettings: () => adminFetch<AdminAiSettingsDto>('/api/v1/admin/ai/settings'),
	updateAiSetting: (
		key: 'ai_kill_switch' | 'ai_default_model_tier' | 'ai_cost_multiplier' | 'ai_embedding_monthly_char_cap',
		body: { value: unknown; reason: string }
	) =>
		adminFetch<AdminAiSettingsDto>(`/api/v1/admin/ai/settings/${encodeURIComponent(key)}`, {
			method: 'PUT',
			body: JSON.stringify(body)
		}),
	getAiUsageSummary: (params: {
		range?: string
		workspaceId?: string
		model?: string
		modelTier?: string
		outcome?: string
		runType?: string
		userId?: string
	}) => adminFetch<AdminAiUsageSummaryDto>(`/api/v1/admin/ai/usage/summary${buildQuery(params)}`),
	listAiRuns: (params: {
		range?: string
		workspaceId?: string
		model?: string
		modelTier?: string
		outcome?: string
		runType?: string
		userId?: string
		limit?: number
		offset?: number
	}) => adminFetch<AdminPagedResponse<AdminAiRunDto>>(`/api/v1/admin/ai/usage/runs${buildQuery(params)}`),

	// Flags & Settings
	listFlags: () => adminFetch<{ data: AdminFeatureFlagDto[] }>('/api/v1/admin/flags'),
	upsertFlag: (
		key: string,
		body: { description?: string; enabled: boolean; rollout: number; reason: string }
	) =>
		adminFetch<AdminFeatureFlagDto>(`/api/v1/admin/flags/${encodeURIComponent(key)}`, {
			method: 'PUT',
			body: JSON.stringify(body)
		}),
	setFlagOverride: (
		key: string,
		body: { scopeType: 'workspace' | 'user'; scopeId: string; enabled: boolean; reason: string }
	) =>
		adminFetch(`/api/v1/admin/flags/${encodeURIComponent(key)}/overrides`, {
			method: 'PUT',
			body: JSON.stringify(body)
		}),
	deleteFlagOverride: (
		key: string,
		scopeType: 'workspace' | 'user',
		scopeId: string,
		body: { reason: string }
	) =>
		adminFetch(`/api/v1/admin/flags/${encodeURIComponent(key)}/overrides/${scopeType}/${scopeId}`, {
			method: 'DELETE',
			body: JSON.stringify(body)
		}),
	listSettings: () => adminFetch<{ data: AdminInstanceSettingDto[] }>('/api/v1/admin/settings'),
	updateSetting: (
		key: 'workspace_creation' | 'maintenance_read_only' | 'global_announcement_banner',
		body: { value: unknown; reason: string }
	) => adminFetch(`/api/v1/admin/settings/${key}`, { method: 'PUT', body: JSON.stringify(body) }),

	// Ops & Health
	getHealth: () => adminFetch<{ data: AdminDependencyHealthDto[] }>('/api/v1/admin/ops/health'),
	listDeadLetters: (params: { limit?: number; offset?: number }) =>
		adminFetch<AdminPagedResponse<AdminDeadLetterDto>>(`/api/v1/admin/ops/dead-letters${buildQuery(params)}`),
	getDeadLetter: (id: string) => adminFetch<AdminDeadLetterDetailDto>(`/api/v1/admin/ops/dead-letters/${id}`),
	replayDeadLetters: (body: { ids?: string[]; reason: string }) =>
		adminFetch<{ replayed: number }>('/api/v1/admin/ops/dead-letters/replay', {
			method: 'POST',
			body: JSON.stringify(body)
		}),
	listStuckJobs: () => adminFetch<AdminStuckJobsDto>('/api/v1/admin/ops/jobs'),

	// Audit & Team
	queryAudit: (params: {
		workspaceId?: string
		actorId?: string
		action?: string
		from?: string
		to?: string
		limit?: number
		offset?: number
	}) => adminFetch<AdminPagedResponse<AdminAuditLogDto>>(`/api/v1/admin/audit${buildQuery(params)}`),
	exportAuditCsvUrl: (params: { workspaceId?: string; actorId?: string; action?: string }) =>
		`${API_BASE}/api/v1/admin/audit${buildQuery({ ...params, format: 'csv', limit: 200 })}`,
	listTeam: () => adminFetch<{ data: AdminTeamMemberDto[] }>('/api/v1/admin/team'),
	addTeamMember: (body: { email: string; role: PlatformAdminRole; reason: string }) =>
		adminFetch('/api/v1/admin/team', { method: 'POST', body: JSON.stringify(body) }),
	listTeamInvites: () => adminFetch<{ data: AdminInviteDto[] }>('/api/v1/admin/team/invites'),
	createTeamInvite: (body: {
		email: string
		role: PlatformAdminRole
		expiresInHours?: number
		reason: string
	}) =>
		adminFetch<AdminCreateInviteResultDto>('/api/v1/admin/team/invites', {
			method: 'POST',
			body: JSON.stringify(body)
		}),
	revokeTeamInvite: (id: string, body: { reason: string }) =>
		adminFetch(`/api/v1/admin/team/invites/${id}`, { method: 'DELETE', body: JSON.stringify(body) }),
	updateTeamMember: (userId: string, body: { role: PlatformAdminRole; reason: string }) =>
		adminFetch(`/api/v1/admin/team/${userId}`, { method: 'PATCH', body: JSON.stringify(body) }),
	revokeTeamMember: (userId: string, body: { reason: string }) =>
		adminFetch(`/api/v1/admin/team/${userId}`, { method: 'DELETE', body: JSON.stringify(body) })
}

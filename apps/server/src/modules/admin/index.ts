/**
 * Cloud internal admin controller (`/api/v1/admin/*`, ADR-0041).
 *
 * Mounted ONLY when `HURIRO_MODE=cloud`, and every route sets `detail: { hide: true }`
 * so public customer OpenAPI / `llms.txt` snapshots remain unchanged.
 */
import { isPlatformAdminRole } from '@huriro/domain'
import { Elysia } from 'elysia'
import { HttpError } from '../../api/error'
import { requireSession } from '../identity'
import { getSelfPosture } from './repo'
import {
	AdminAcceptInviteBody,
	AdminAddTeamBody,
	AdminAiChatModelParams,
	AdminAiChatModelUpdateBody,
	AdminAiEmbeddingModelActionBody,
	AdminAiEmbeddingModelCreateBody,
	AdminAiEmbeddingModelUpdateBody,
	AdminAiLedgerQuery,
	AdminAiSettingKeyParam,
	AdminAiSettingUpdateBody,
	AdminAiUsageQuery,
	AdminAuditQuery,
	AdminBillingIntentsQuery,
	AdminBootstrapBody,
	AdminCreateInviteBody,
	AdminEventIdParam,
	AdminExtendGraceBody,
	AdminFlagKeyParam,
	AdminFlagOverrideBody,
	AdminFlagOverrideParams,
	AdminGrantCreditsBody,
	AdminGrantMinutesBody,
	AdminInvitePreviewBody,
	AdminMeetingParams,
	AdminPaginationQuery,
	AdminPlanOverrideBody,
	AdminPolarWebhooksQuery,
	AdminReasonOnlyBody,
	AdminReplayDeadLettersBody,
	AdminSetLimitsExemptionBody,
	AdminSettingKeyParam,
	AdminStepUpRequestBody,
	AdminSuspendWorkspaceBody,
	AdminUpdateSettingBody,
	AdminUpdateTeamBody,
	AdminUpsertFlagBody,
	AdminUserIdParam,
	AdminUsersQuery,
	AdminUuidParam,
	AdminWorkspacesQuery
} from './schema'
import {
	type AdminModuleDeps,
	type AdminRequestContext,
	acceptAdminInviteService,
	activateAdminAiEmbeddingModel,
	banAdminUser,
	completeAdminBootstrapService,
	createAdminAiEmbeddingModel,
	createAdminInvite,
	deleteAdminAiEmbeddingModel,
	extendWorkspaceGrace,
	getAdminAiModels,
	getAdminAiSettings,
	getAdminAiUsageSummary,
	getAdminBootstrapStatusService,
	getAdminDeadLetter,
	getAdminDependenciesHealth,
	getAdminIntentAudit,
	getAdminOverview,
	getAdminUserDetail,
	getAdminWorkspaceDetail,
	grantWorkspaceAiCredits,
	grantWorkspaceMeetingMinutes,
	listAdminActiveMeetings,
	listAdminAiLedger,
	listAdminAiRuns,
	listAdminDeadLetters,
	listAdminFlags,
	listAdminInvites,
	listAdminPaymentIntents,
	listAdminPolarWebhooks,
	listAdminSettings,
	listAdminStuckJobs,
	listAdminTeam,
	listAdminUsers,
	listAdminWorkspaces,
	overrideWorkspacePlan,
	performAdminStepUp,
	previewAdminInvite,
	queryAdminAudit,
	reconcileAdminIntent,
	removeAdminFlagOverride,
	replayAdminDeadLetters,
	replayAdminPolarWebhook,
	resetAdminUserMfa,
	revokeAdminInvite,
	revokeAdminTeamMember,
	revokeAdminUserSessions,
	setAdminAiSetting,
	setAdminFlagOverride,
	setAdminWorkspaceLimitsExemption,
	softDeleteAdminWorkspace,
	suspendAdminWorkspace,
	terminateAdminMeeting,
	toAdminPostureDto,
	triggerAdminUserPasswordReset,
	updateAdminAiChatModel,
	updateAdminAiEmbeddingModel,
	updateAdminSetting,
	updateAdminTeamMemberRole,
	upsertAdminFlag,
	upsertAdminTeamMember
} from './service'

export {
	AdminBootstrapError,
	type AdminBootstrapTokenEnsureResult,
	type EnsureAdminBootstrapTokenOptions,
	ensureAdminBootstrapToken,
	hashAdminBootstrapToken,
	rotateAdminBootstrapToken
} from './bootstrap'
export type { AdminModuleDeps }

function escapeCsvCell(value: unknown): string {
	const raw = typeof value === 'string' ? value : JSON.stringify(value ?? '')
	if (/[",\n\r]/.test(raw)) {
		return `"${raw.replaceAll('"', '""')}"`
	}
	return raw
}

/**
 * Unauthenticated Cloud admin onboarding endpoints (bootstrap status/completion
 * and staff invite preview/acceptance). Mounted ONLY when `HURIRO_MODE=cloud`.
 */
export function adminPublicModule(deps: AdminModuleDeps) {
	return new Elysia({ name: 'huriro.adminPublic' })
		.onBeforeHandle(() => {
			if (deps.mode !== 'cloud') {
				throw new HttpError(404, 'admin_cloud_only', 'Admin backoffice is only enabled in Huriro Cloud')
			}
		})
		.get('/admin/bootstrap/status', { detail: { hide: true } }, () => getAdminBootstrapStatusService(deps))
		.post('/admin/bootstrap', { body: AdminBootstrapBody, detail: { hide: true } }, ({ body }) =>
			completeAdminBootstrapService(deps, body)
		)
		.post('/admin/invites/preview', { body: AdminInvitePreviewBody, detail: { hide: true } }, ({ body }) =>
			previewAdminInvite(deps, body.token)
		)
		.post('/admin/invites/accept', { body: AdminAcceptInviteBody, detail: { hide: true } }, ({ body }) =>
			acceptAdminInviteService(deps, body)
		)
}

export function adminModule(deps: AdminModuleDeps) {
	return (
		new Elysia({ name: 'huriro.admin' })
			.derive(async ({ request, store }): Promise<{ readonly adminCtx: AdminRequestContext }> => {
				if (deps.mode !== 'cloud') {
					throw new HttpError(404, 'admin_cloud_only', 'Admin backoffice is only enabled in Huriro Cloud')
				}
				if (!deps.auth) {
					throw new HttpError(501, 'not_implemented', 'Auth not configured')
				}
				const requestId = (store as { requestId?: string } | undefined)?.requestId ?? 'req_unknown'
				const session = await requireSession(deps.auth, request, deps.sql)
				const posture = await getSelfPosture(deps.sql, session.userId, session.sessionId)
				if (!posture?.isAdmin || !isPlatformAdminRole(posture.role)) {
					throw new HttpError(403, 'admin_forbidden', 'Active Huriro Cloud platform admin role required')
				}
				if (posture.bannedAt) {
					throw new HttpError(403, 'account_suspended', 'Account has been suspended')
				}
				const hasMfa = posture.mfaEnabled || posture.passkeyCount > 0
				const allowDevMfaBypass = deps.env === 'development' && deps.devBypassMfa === true
				if (!hasMfa && !allowDevMfaBypass) {
					throw new HttpError(
						403,
						'mfa_required',
						'MFA or passkey enrollment is required for Cloud admin access'
					)
				}
				return {
					adminCtx: {
						userId: session.userId,
						email: session.email,
						sessionId: session.sessionId,
						role: posture.role,
						stepUpExpiresAt: posture.stepUpExpiresAt,
						requestId,
						posture,
						mfaBypassedInDev: !hasMfa && allowDevMfaBypass
					}
				}
			})
			.get('/admin/me', { detail: { hide: true } }, ({ adminCtx }) => toAdminPostureDto(adminCtx))
			.post(
				'/admin/auth/step-up',
				{ body: AdminStepUpRequestBody, detail: { hide: true } },
				({ body, request, adminCtx }) => performAdminStepUp(deps, adminCtx, request, body)
			)
			.get('/admin/overview', { detail: { hide: true } }, ({ adminCtx }) => getAdminOverview(deps, adminCtx))
			// ---- Workspaces ----
			.get(
				'/admin/workspaces',
				{ query: AdminWorkspacesQuery, detail: { hide: true } },
				({ query, adminCtx }) => listAdminWorkspaces(deps, adminCtx, query)
			)
			.get(
				'/admin/workspaces/:id',
				{ params: AdminUuidParam, detail: { hide: true } },
				({ params, adminCtx }) => getAdminWorkspaceDetail(deps, adminCtx, params.id)
			)
			.post(
				'/admin/workspaces/:id/suspend',
				{ params: AdminUuidParam, body: AdminSuspendWorkspaceBody, detail: { hide: true } },
				({ params, body, adminCtx }) => suspendAdminWorkspace(deps, adminCtx, params.id, true, body)
			)
			.post(
				'/admin/workspaces/:id/unsuspend',
				{ params: AdminUuidParam, body: AdminReasonOnlyBody, detail: { hide: true } },
				({ params, body, adminCtx }) => suspendAdminWorkspace(deps, adminCtx, params.id, false, body)
			)
			.post(
				'/admin/workspaces/:id/soft-delete',
				{ params: AdminUuidParam, body: AdminReasonOnlyBody, detail: { hide: true } },
				({ params, body, adminCtx }) => softDeleteAdminWorkspace(deps, adminCtx, params.id, true, body)
			)
			.post(
				'/admin/workspaces/:id/restore',
				{ params: AdminUuidParam, body: AdminReasonOnlyBody, detail: { hide: true } },
				({ params, body, adminCtx }) => softDeleteAdminWorkspace(deps, adminCtx, params.id, false, body)
			)
			.post(
				'/admin/workspaces/:id/plan-override',
				{ params: AdminUuidParam, body: AdminPlanOverrideBody, detail: { hide: true } },
				({ params, body, adminCtx }) => overrideWorkspacePlan(deps, adminCtx, params.id, body)
			)
			.post(
				'/admin/workspaces/:id/limits-exemption',
				{ params: AdminUuidParam, body: AdminSetLimitsExemptionBody, detail: { hide: true } },
				({ params, body, adminCtx }) => setAdminWorkspaceLimitsExemption(deps, adminCtx, params.id, body)
			)
			.post(
				'/admin/workspaces/:id/extend-grace',
				{ params: AdminUuidParam, body: AdminExtendGraceBody, detail: { hide: true } },
				({ params, body, adminCtx }) => extendWorkspaceGrace(deps, adminCtx, params.id, body)
			)
			.post(
				'/admin/workspaces/:id/credits-grant',
				{ params: AdminUuidParam, body: AdminGrantCreditsBody, detail: { hide: true } },
				({ params, body, adminCtx }) => grantWorkspaceAiCredits(deps, adminCtx, params.id, body)
			)
			.post(
				'/admin/workspaces/:id/minutes-grant',
				{ params: AdminUuidParam, body: AdminGrantMinutesBody, detail: { hide: true } },
				({ params, body, adminCtx }) => grantWorkspaceMeetingMinutes(deps, adminCtx, params.id, body)
			)
			// ---- Users ----
			.get('/admin/users', { query: AdminUsersQuery, detail: { hide: true } }, ({ query, adminCtx }) =>
				listAdminUsers(deps, adminCtx, query)
			)
			.get('/admin/users/:id', { params: AdminUuidParam, detail: { hide: true } }, ({ params, adminCtx }) =>
				getAdminUserDetail(deps, adminCtx, params.id)
			)
			.post(
				'/admin/users/:id/revoke-sessions',
				{ params: AdminUuidParam, body: AdminReasonOnlyBody, detail: { hide: true } },
				({ params, body, adminCtx }) => revokeAdminUserSessions(deps, adminCtx, params.id, body)
			)
			.post(
				'/admin/users/:id/reset-password',
				{ params: AdminUuidParam, body: AdminReasonOnlyBody, detail: { hide: true } },
				({ params, body, adminCtx }) => triggerAdminUserPasswordReset(deps, adminCtx, params.id, body)
			)
			.post(
				'/admin/users/:id/reset-mfa',
				{ params: AdminUuidParam, body: AdminReasonOnlyBody, detail: { hide: true } },
				({ params, body, adminCtx }) => resetAdminUserMfa(deps, adminCtx, params.id, body)
			)
			.post(
				'/admin/users/:id/ban',
				{ params: AdminUuidParam, body: AdminReasonOnlyBody, detail: { hide: true } },
				({ params, body, adminCtx }) => banAdminUser(deps, adminCtx, params.id, true, body)
			)
			.post(
				'/admin/users/:id/unban',
				{ params: AdminUuidParam, body: AdminReasonOnlyBody, detail: { hide: true } },
				({ params, body, adminCtx }) => banAdminUser(deps, adminCtx, params.id, false, body)
			)
			// ---- Billing, MoMo, Polar, AI & Meetings ----
			.get(
				'/admin/billing/intents',
				{ query: AdminBillingIntentsQuery, detail: { hide: true } },
				({ query, adminCtx }) => listAdminPaymentIntents(deps, adminCtx, query)
			)
			.get(
				'/admin/billing/intents/:id/audit',
				{ params: AdminUuidParam, detail: { hide: true } },
				({ params, adminCtx }) => getAdminIntentAudit(deps, adminCtx, params.id)
			)
			.post(
				'/admin/billing/intents/:id/reconcile',
				{ params: AdminUuidParam, body: AdminReasonOnlyBody, detail: { hide: true } },
				({ params, body, adminCtx }) => reconcileAdminIntent(deps, adminCtx, params.id, body)
			)
			.get(
				'/admin/billing/webhooks',
				{ query: AdminPolarWebhooksQuery, detail: { hide: true } },
				({ query, adminCtx }) => listAdminPolarWebhooks(deps, adminCtx, query)
			)
			.post(
				'/admin/billing/webhooks/:id/replay',
				{ params: AdminEventIdParam, body: AdminReasonOnlyBody, detail: { hide: true } },
				({ params, body, adminCtx }) => replayAdminPolarWebhook(deps, adminCtx, params.id, body)
			)
			.get(
				'/admin/billing/ai-ledger',
				{ query: AdminAiLedgerQuery, detail: { hide: true } },
				({ query, adminCtx }) => listAdminAiLedger(deps, adminCtx, query)
			)
			.get('/admin/billing/meetings/active', { detail: { hide: true } }, ({ adminCtx }) =>
				listAdminActiveMeetings(deps, adminCtx)
			)
			.post(
				'/admin/billing/meetings/:workspaceId/:meetingId/terminate',
				{ params: AdminMeetingParams, body: AdminReasonOnlyBody, detail: { hide: true } },
				({ params, body, adminCtx }) =>
					terminateAdminMeeting(deps, adminCtx, params.workspaceId, params.meetingId, body)
			)
			// ---- Cloud AI Management (ADR-0043) ----
			.get('/admin/ai/models', { detail: { hide: true } }, ({ adminCtx }) => getAdminAiModels(deps, adminCtx))
			.put(
				'/admin/ai/chat-models/:tier',
				{ params: AdminAiChatModelParams, body: AdminAiChatModelUpdateBody, detail: { hide: true } },
				({ params, body, adminCtx }) => updateAdminAiChatModel(deps, adminCtx, params.tier, body)
			)
			.post(
				'/admin/ai/embedding-models',
				{ body: AdminAiEmbeddingModelCreateBody, detail: { hide: true } },
				({ body, adminCtx }) => createAdminAiEmbeddingModel(deps, adminCtx, body)
			)
			.put(
				'/admin/ai/embedding-models',
				{ body: AdminAiEmbeddingModelUpdateBody, detail: { hide: true } },
				({ body, adminCtx }) => updateAdminAiEmbeddingModel(deps, adminCtx, body)
			)
			.delete(
				'/admin/ai/embedding-models',
				{ body: AdminAiEmbeddingModelActionBody, detail: { hide: true } },
				({ body, adminCtx }) => deleteAdminAiEmbeddingModel(deps, adminCtx, body)
			)
			.post(
				'/admin/ai/embedding-models/activate',
				{ body: AdminAiEmbeddingModelActionBody, detail: { hide: true } },
				({ body, adminCtx }) => activateAdminAiEmbeddingModel(deps, adminCtx, body)
			)
			.get('/admin/ai/settings', { detail: { hide: true } }, ({ adminCtx }) =>
				getAdminAiSettings(deps, adminCtx)
			)
			.put(
				'/admin/ai/settings/:key',
				{ params: AdminAiSettingKeyParam, body: AdminAiSettingUpdateBody, detail: { hide: true } },
				({ params, body, adminCtx }) => setAdminAiSetting(deps, adminCtx, params.key, body)
			)
			.get(
				'/admin/ai/usage/summary',
				{ query: AdminAiUsageQuery, detail: { hide: true } },
				({ query, adminCtx }) => getAdminAiUsageSummary(deps, adminCtx, query)
			)
			.get(
				'/admin/ai/usage/runs',
				{ query: AdminAiUsageQuery, detail: { hide: true } },
				({ query, adminCtx }) => listAdminAiRuns(deps, adminCtx, query)
			)
			// ---- Flags & Settings ----
			.get('/admin/flags', { detail: { hide: true } }, ({ adminCtx }) => listAdminFlags(deps, adminCtx))
			.put(
				'/admin/flags/:key',
				{ params: AdminFlagKeyParam, body: AdminUpsertFlagBody, detail: { hide: true } },
				({ params, body, adminCtx }) => upsertAdminFlag(deps, adminCtx, params.key, body)
			)
			.put(
				'/admin/flags/:key/overrides',
				{ params: AdminFlagKeyParam, body: AdminFlagOverrideBody, detail: { hide: true } },
				({ params, body, adminCtx }) => setAdminFlagOverride(deps, adminCtx, params.key, body)
			)
			.delete(
				'/admin/flags/:key/overrides/:scopeType/:scopeId',
				{ params: AdminFlagOverrideParams, body: AdminReasonOnlyBody, detail: { hide: true } },
				({ params, body, adminCtx }) => removeAdminFlagOverride(deps, adminCtx, params, body)
			)
			.get('/admin/settings', { detail: { hide: true } }, ({ adminCtx }) => listAdminSettings(deps, adminCtx))
			.put(
				'/admin/settings/:key',
				{ params: AdminSettingKeyParam, body: AdminUpdateSettingBody, detail: { hide: true } },
				({ params, body, adminCtx }) => updateAdminSetting(deps, adminCtx, params.key, body)
			)
			// ---- Operations & Health ----
			.get('/admin/ops/health', { detail: { hide: true } }, ({ adminCtx }) =>
				getAdminDependenciesHealth(deps, adminCtx)
			)
			.get(
				'/admin/ops/dead-letters',
				{ query: AdminPaginationQuery, detail: { hide: true } },
				({ query, adminCtx }) => listAdminDeadLetters(deps, adminCtx, query)
			)
			.get(
				'/admin/ops/dead-letters/:id',
				{ params: AdminUuidParam, detail: { hide: true } },
				({ params, adminCtx }) => getAdminDeadLetter(deps, adminCtx, params.id)
			)
			.post(
				'/admin/ops/dead-letters/replay',
				{ body: AdminReplayDeadLettersBody, detail: { hide: true } },
				({ body, adminCtx }) => replayAdminDeadLetters(deps, adminCtx, body)
			)
			.get('/admin/ops/jobs', { detail: { hide: true } }, ({ adminCtx }) =>
				listAdminStuckJobs(deps, adminCtx)
			)
			// ---- Audit & Team ----
			.get(
				'/admin/audit',
				{ query: AdminAuditQuery, detail: { hide: true } },
				async ({ query, adminCtx }) => {
					const res = await queryAdminAudit(deps, adminCtx, query)
					if (query.format === 'csv') {
						const header =
							'id,createdAt,workspaceId,actorType,actorId,actorEmail,action,targetType,targetId,metadata'
						const lines = res.data.map((row) =>
							[
								row.id,
								row.createdAt,
								row.workspaceId ?? '',
								row.actorType,
								row.actorId ?? '',
								row.actorEmail ?? '',
								row.action,
								row.targetType ?? '',
								row.targetId ?? '',
								row.metadata
							]
								.map(escapeCsvCell)
								.join(',')
						)
						return new Response([header, ...lines].join('\n'), {
							status: 200,
							headers: {
								'content-type': 'text/csv; charset=utf-8',
								'content-disposition': 'attachment; filename="huriro-admin-audit.csv"',
								'cache-control': 'no-store'
							}
						})
					}
					return res
				}
			)
			.get('/admin/team', { detail: { hide: true } }, ({ adminCtx }) => listAdminTeam(deps, adminCtx))
			.post('/admin/team', { body: AdminAddTeamBody, detail: { hide: true } }, ({ body, adminCtx }) =>
				upsertAdminTeamMember(deps, adminCtx, body)
			)
			.get('/admin/team/invites', { detail: { hide: true } }, ({ adminCtx }) =>
				listAdminInvites(deps, adminCtx)
			)
			.post(
				'/admin/team/invites',
				{ body: AdminCreateInviteBody, detail: { hide: true } },
				({ body, adminCtx }) => createAdminInvite(deps, adminCtx, body)
			)
			.delete(
				'/admin/team/invites/:id',
				{ params: AdminUuidParam, body: AdminReasonOnlyBody, detail: { hide: true } },
				({ params, body, adminCtx }) => revokeAdminInvite(deps, adminCtx, params.id, body)
			)
			.patch(
				'/admin/team/:userId',
				{ params: AdminUserIdParam, body: AdminUpdateTeamBody, detail: { hide: true } },
				({ params, body, adminCtx }) => updateAdminTeamMemberRole(deps, adminCtx, params.userId, body)
			)
			.delete(
				'/admin/team/:userId',
				{ params: AdminUserIdParam, body: AdminReasonOnlyBody, detail: { hide: true } },
				({ params, body, adminCtx }) => revokeAdminTeamMember(deps, adminCtx, params.userId, body)
			)
	)
}

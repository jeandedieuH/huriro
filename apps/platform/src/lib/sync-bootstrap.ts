/**
 * Workspace bootstrap & auxiliary HTTP/preview API bridge.
 *
 * Online: attaches `HttpSyncTransport` + `WsSignalClient` to live server endpoints.
 * Standalone preview / unit tests (no authenticated server): seeds an offline-first
 * local preview replica so all M1 workflows operate without blocking spinners (§9.5).
 */
import type {
	AgentApprovalDto,
	AgentAuditExportResponse,
	AgentInspectorResponse,
	AgentPrincipalDto,
	AiAssistantChatResponse,
	AiAssistantThreadDetailResponse,
	AiAssistantThreadDto,
	AiContextualActionResponse,
	AiCreditsSummaryDto,
	AiDocBlockAssistResponse,
	AiMailAssistResponse,
	AiMemberCapDto,
	AiProviderDto,
	AiScopedAvailabilityResponse,
	AiScopedResponse,
	AiSettingsResponse,
	AvailabilityWindowDto,
	BatchTaskUpdateResponse,
	BillingLocalQuoteDto,
	BillingPortalDto,
	BillingSummaryResponse,
	BoardAiClusterBody,
	BoardAiGenerateBody,
	BoardAiProposalResponse,
	BoardAiSummarizeBody,
	BoardAiSummarizeResponse,
	BoardCardDto,
	BoardVoteSessionDto,
	BookmarkMetadataDto,
	BulkTasksResponse,
	CalendarConnectionDto,
	CalendarConnectStartResponseDto,
	ChannelChangesResponse,
	ChatCanvasDto,
	ChatChannelBookmarkDto,
	ChatChannelCanvasResponse,
	ChatChannelDto,
	ChatChannelMemberDto,
	ChatDraftDto,
	ChatHuddleJoinDto,
	ChatHuddleSessionDto,
	ChatMessageDto,
	ChatPinnedMessageDto,
	ChatPollDto,
	ChatSavedItemDto,
	ChatScheduledMessageDto,
	ChatSidebarSectionDto,
	ChatSidebarSectionItemDto,
	ChatThreadSummaryDto,
	CheckoutSessionDto,
	CollabTicketResponse,
	ContactDto,
	ContactOrganizationDto,
	ConvertBoardStickiesResponse,
	CreateAvailabilityWindowBody,
	CreateBoardVoteSessionBody,
	CreateMeetingBoardBody,
	CreateScimTokenResponse,
	CreateWebhookResponse,
	CycleCompletionPreviewDto,
	CycleCompletionResultDto,
	CycleDailySnapshotDto,
	CycleDto,
	DecideApprovalResult,
	DocCommentDto,
	DocDatabaseDetailDto,
	DocDatabaseDto,
	DocExportHtmlResponse,
	DocExportMarkdownResponse,
	DocPageDetailDto,
	DocPageDto,
	DocPublicShareDto,
	DocSuggestionDto,
	DocSyncedBlockDto,
	DocVerificationDto,
	DocVersionDetailDto,
	DocVersionDto,
	EmailPipelineStatusDto,
	EntityLinkDto,
	EraseAccountResponse,
	FileDto,
	GithubInstallationDto,
	ImportDocDatabaseRowsResultDto,
	ImportDryRunPreviewDto,
	ImportJobDto,
	InstantiateDatabaseTemplateResponse,
	InstantiateStarterKitResponse,
	IntakeConfigDto,
	IntakeRequestDto,
	KnowledgeGraphResponse,
	LabelDto,
	ListMessagesResponse,
	MailAccountDto,
	MailBulkTriageResultDto,
	MailConversationDto,
	MailDraftDto,
	MailIdentityDto,
	MailInboxDto,
	MailMacroDto,
	MailNoteDto,
	MailOAuthProvidersDto,
	MailOutboundResultDto,
	MailRouteResultDto,
	MailRoutingConfigDto,
	MailSlaAnalyticsDto,
	MailSlaPolicyDto,
	MailSplitResultDto,
	MailSyncResponseDto,
	MailTagDto,
	MailTemplateDto,
	MailTimelineDto,
	MeetingBoardDto,
	MeetingChatMessageDto,
	MeetingDto,
	MeetingGuestRequestDto,
	MeetingJoinTokenDto,
	MeetingProviderConfigDto,
	MeetingQuotaDto,
	MoveTaskPreviewDto,
	NotificationPreferencesDto,
	PeekCardDto,
	ProjectAccessDto,
	ProjectAnalyticsDto,
	ProjectDto,
	ProjectLabelLinkDto,
	ProjectModuleDetailDto,
	ProjectModuleDto,
	ProjectOverviewDto,
	ProjectPageLinkDto,
	ProjectPageSummaryDto,
	ProjectStatusDto,
	RenderedMailTemplateDto,
	RestoredTaskDto,
	RetentionHoldDto,
	RetireStatusResponse,
	SavedViewDto,
	ScimTokenDto,
	SearchResponse,
	SendTestEmailResponse,
	SendTestWebPushResponse,
	SsoProviderDto,
	StartMailOAuthResponseDto,
	SubmitIntakeRequestResponse,
	TaskActivityPage,
	TaskAttachmentDto,
	TaskCommentDto,
	TaskDto,
	TaskGithubLinkDto,
	TaskLinkDto,
	TaskModulesResultDto,
	TaskPageSummaryDto,
	TaskRelationDto,
	TaskSubscriptionDto,
	TaskTrashPage,
	TeamspaceDto,
	TeamspaceMemberDto,
	TestAiProviderResponse,
	TriageSuggestionsDto,
	UpdateAvailabilityWindowBody,
	UpdateMyAvailabilityBody,
	UserAvailabilityDto,
	UserGroupDto,
	UserProfileDto,
	UserWorkspaceProfileDto,
	VerifyFlutterwaveIntentResponse,
	WebhookDeliveryDto,
	WebhookEndpointDto,
	WebPushSubscriptionDto,
	WorkspaceEmojiDto,
	WorkspaceExportDto,
	WsDocPresencePage
} from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { generateUuidV7, HttpSyncTransport, HuriroSyncEngine, type ReplicaStorage } from '@huriro/sync-client'
import { useUiStore } from '@/stores/ui-store'
import { resolveActiveWorkspaceId } from './active-workspace'
import type {
	AgentApiKeyDto,
	BootResult,
	BootstrappedWorkspace,
	CreatedApiKeyDto,
	CreateInvitationResponse,
	ListApprovalsResult,
	ResourceAclItemDto,
	TaskAdvancedApiBridge,
	TaskApiBridge,
	WorkspaceInvitationSummary
} from './api-bridge'
import { PREVIEW_USER_ID } from './api-bridge'
import type { SocialProviderId } from './auth'
import { env } from './env'
import { API_BASE, api } from './http'

export type {
	AgentApiKeyDto,
	ApprovalStatusFilter,
	AuthRequired,
	BootResult,
	BootstrappedWorkspace,
	CreateApiKeyBody,
	CreatedApiKeyDto,
	ListApprovalsResult,
	OnboardingRequired,
	ResourceAclItemDto,
	TaskApiBridge,
	WorkspaceMemberSummary,
	WorkspaceMembershipSummary
} from './api-bridge'
// The bridge contract (TaskApiBridge, boot gates, preview ids) lives in
// ./api-bridge — extracted so the lazy preview-workspace import below stays a
// one-directional edge (§7.2, no-circular). Re-exported so existing
// '@/lib/sync-bootstrap' consumer imports keep working.
export {
	isAuthRequired,
	isOnboardingRequired,
	PREVIEW_PROJECT_ENG_ID,
	PREVIEW_PROJECT_SEC_ID,
	PREVIEW_USER_ID,
	PREVIEW_WORKSPACE_ID
} from './api-bridge'

/**
 * Normalizes `GET /api/v1/flags` payloads into a flat `flagKey -> boolean` map.
 * Supports the server's keyed `{ [key]: { enabled, rollout } }` object as well as
 * flat boolean maps or legacy `{ flags: [{ key, enabled }] }` arrays.
 */
export function parseFeatureFlagsResponse(res: unknown): Record<string, boolean> {
	if (!res || typeof res !== 'object') return {}
	const map: Record<string, boolean> = {}
	const maybeLegacy = (res as { readonly flags?: unknown }).flags
	if (Array.isArray(maybeLegacy)) {
		for (const item of maybeLegacy) {
			if (item && typeof item === 'object' && typeof (item as { key?: unknown }).key === 'string') {
				map[(item as { key: string }).key] = Boolean((item as { enabled?: unknown }).enabled)
			}
		}
		return map
	}
	for (const [key, value] of Object.entries(res)) {
		if (typeof value === 'boolean') {
			map[key] = value
		} else if (value && typeof value === 'object' && 'enabled' in value) {
			map[key] = Boolean((value as { readonly enabled?: unknown }).enabled)
		}
	}
	return map
}

export function createLiveApiBridge(workspaceId: string): Omit<TaskApiBridge, keyof TaskAdvancedApiBridge> {
	// `init` keeps a fetch-shaped surface (method/headers/body-string) so bridge
	// call sites stay unchanged; transport is the shared axios client.
	async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
		const res = await api.request<T>({
			url: path,
			...(init?.method ? { method: init.method } : {}),
			...(init?.signal ? { signal: init.signal } : {}),
			data: init?.body,
			headers: {
				'content-type': 'application/json',
				'x-workspace-id': workspaceId,
				...(init?.headers as Record<string, string> | undefined)
			}
		})
		if (res.status >= 300) {
			const problemBody = (typeof res.data === 'object' ? res.data : null) as {
				code?: string
				type?: string
				detail?: string
				title?: string
			} | null
			if (
				res.status === 503 &&
				(problemBody?.code === 'read_only_mode' || problemBody?.type?.includes('read_only_mode'))
			) {
				useUiStore.getState().setServerReadOnly(true)
			}
			const message =
				problemBody?.title && problemBody?.detail?.startsWith('Reference ')
					? `${problemBody.title} (${problemBody.detail})`
					: (problemBody?.detail ?? problemBody?.title ?? `Request to ${path} failed (${res.status})`)
			const err = new Error(message) as Error & { status?: number; code?: string }
			err.status = res.status
			if (problemBody?.code) err.code = problemBody.code
			throw err
		}
		return res.data as T
	}

	function scopedAiStreamError(data: unknown): Error & { code?: string } {
		const body =
			typeof data === 'object' && data !== null ? (data as { message?: unknown; code?: unknown }) : null
		const message =
			typeof body?.message === 'string'
				? body.message
				: typeof data === 'string' && data.trim()
					? data
					: 'Scoped AI request failed'
		const err = new Error(message) as Error & { code?: string }
		if (typeof body?.code === 'string') err.code = body.code
		return err
	}

	/**
	 * Parses SSE wire format rather than line-splitting naively: data may span
	 * several `data:` lines and events may be CRLF-terminated. Malformed JSON is
	 * passed through as a string so text deltas do not disappear.
	 */
	async function readScopedAiEventStream(
		response: Response,
		onEvent: (event: string, data: unknown) => void
	): Promise<AiScopedResponse> {
		if (!response.body) throw new Error('Scoped AI stream had no response body')
		const reader = response.body.getReader()
		const decoder = new TextDecoder()
		let buffer = ''
		let donePayload: AiScopedResponse | null = null

		const handleEvent = (rawEvent: string) => {
			let eventName = 'message'
			const dataLines: string[] = []
			for (const line of rawEvent.split(/\r\n|\n|\r/)) {
				if (!line || line.startsWith(':')) continue
				const colon = line.indexOf(':')
				const field = colon === -1 ? line : line.slice(0, colon)
				let value = colon === -1 ? '' : line.slice(colon + 1)
				if (value.startsWith(' ')) value = value.slice(1)
				if (field === 'event') eventName = value.trim() || 'message'
				else if (field === 'data') dataLines.push(value)
			}
			if (dataLines.length === 0) return
			const rawData = dataLines.join('\n')
			let parsed: unknown = rawData
			try {
				parsed = JSON.parse(rawData)
			} catch {
				// Plain-text delta frames are valid for forward-compatible scoped actions.
			}
			onEvent(eventName, parsed)
			if (eventName === 'done') donePayload = parsed as AiScopedResponse
			if (eventName === 'error') throw scopedAiStreamError(parsed)
		}

		const drainCompleteEvents = () => {
			const boundary = /\r?\n\r?\n|\r\r/
			let match = boundary.exec(buffer)
			while (match) {
				const rawEvent = buffer.slice(0, match.index)
				buffer = buffer.slice(match.index + match[0].length)
				if (rawEvent.trim()) handleEvent(rawEvent)
				match = boundary.exec(buffer)
			}
		}

		while (true) {
			const { done, value } = await reader.read()
			if (done) break
			buffer += decoder.decode(value, { stream: true })
			drainCompleteEvents()
		}
		buffer += decoder.decode()
		drainCompleteEvents()
		// Be liberal with lightweight local/providers that omit the final blank line.
		if (buffer.trim()) handleEvent(buffer)
		if (!donePayload) throw new Error('Scoped AI stream ended without a completion payload')
		return donePayload
	}

	async function readProblemResponse(
		response: Response,
		fallback: string
	): Promise<Error & { status: number; code?: string }> {
		const errText = await response.text().catch(() => '')
		let parsedProblem: { code?: string; detail?: string; title?: string } | null = null
		try {
			parsedProblem = JSON.parse(errText) as { code?: string; detail?: string; title?: string }
		} catch {
			// Non problem+json bodies are still useful as a fallback message.
		}
		const err = new Error(
			parsedProblem?.detail ?? parsedProblem?.title ?? (errText || `${fallback} (${response.status})`)
		) as Error & { status: number; code?: string }
		err.status = response.status
		if (parsedProblem?.code) err.code = parsedProblem.code
		return err
	}

	return {
		async listMembers() {
			const res = await apiFetch<{
				data: {
					userId: string
					displayName: string
					email: string
					roleKey: string
					avatarUrl?: string | null
					status?: 'active' | 'suspended'
				}[]
			}>('/api/v1/members')
			return res.data.map((m) => ({
				userId: m.userId,
				displayName: m.displayName,
				email: m.email,
				role: m.roleKey,
				...(m.avatarUrl !== undefined ? { avatarUrl: m.avatarUrl } : {}),
				...(m.status ? { status: m.status } : {})
			}))
		},
		async listComments(taskId) {
			const data = await apiFetch<{ comments: TaskCommentDto[] }>(
				`/api/v1/tasks/${encodeURIComponent(taskId)}`
			)
			return data.comments
		},
		async createComment(taskId, bodyText, parentCommentId) {
			return apiFetch<TaskCommentDto>(`/api/v1/tasks/${encodeURIComponent(taskId)}/comments`, {
				method: 'POST',
				headers: { 'idempotency-key': generateUuidV7() },
				body: JSON.stringify({
					body: bodyText,
					bodyText,
					...(parentCommentId ? { parentCommentId } : {})
				})
			})
		},
		async updateComment(taskId, commentId, body) {
			return apiFetch<TaskCommentDto>(
				`/api/v1/tasks/${encodeURIComponent(taskId)}/comments/${encodeURIComponent(commentId)}`,
				{ method: 'PATCH', body: JSON.stringify(body) }
			)
		},
		async deleteComment(taskId, commentId) {
			await apiFetch(
				`/api/v1/tasks/${encodeURIComponent(taskId)}/comments/${encodeURIComponent(commentId)}`,
				{
					method: 'DELETE'
				}
			)
		},
		async addCommentReaction(taskId, commentId, emoji) {
			return apiFetch<TaskCommentDto>(
				`/api/v1/tasks/${encodeURIComponent(taskId)}/comments/${encodeURIComponent(commentId)}/reactions`,
				{ method: 'POST', body: JSON.stringify({ emoji }) }
			)
		},
		async removeCommentReaction(taskId, commentId, emoji) {
			return apiFetch<TaskCommentDto>(
				`/api/v1/tasks/${encodeURIComponent(taskId)}/comments/${encodeURIComponent(commentId)}/reactions/${encodeURIComponent(emoji)}`,
				{ method: 'DELETE' }
			)
		},
		async listModules(projectId, archived = 'active') {
			const res = await apiFetch<{ data: ProjectModuleDto[] }>(
				`/api/v1/projects/${encodeURIComponent(projectId)}/modules?archived=${archived}`
			)
			return res.data
		},
		async createModule(projectId, body) {
			return apiFetch<ProjectModuleDto>(`/api/v1/projects/${encodeURIComponent(projectId)}/modules`, {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async getModuleDetail(projectId, moduleId) {
			return apiFetch<ProjectModuleDetailDto>(
				`/api/v1/projects/${encodeURIComponent(projectId)}/modules/${encodeURIComponent(moduleId)}`
			)
		},
		async updateModule(projectId, moduleId, body) {
			return apiFetch<ProjectModuleDto>(
				`/api/v1/projects/${encodeURIComponent(projectId)}/modules/${encodeURIComponent(moduleId)}`,
				{ method: 'PATCH', body: JSON.stringify(body) }
			)
		},
		async setTaskModules(taskId, body) {
			return apiFetch<TaskModulesResultDto>(`/api/v1/tasks/${encodeURIComponent(taskId)}/modules`, {
				method: 'PUT',
				body: JSON.stringify(body)
			})
		},
		async listTaskActivity(taskId, cursor, limit) {
			const params = new URLSearchParams()
			if (cursor) params.set('cursor', cursor)
			if (limit) params.set('limit', String(limit))
			const qs = params.toString()
			return apiFetch<TaskActivityPage>(
				`/api/v1/tasks/${encodeURIComponent(taskId)}/activity${qs ? `?${qs}` : ''}`
			)
		},
		async listTaskAttachments(taskId) {
			const res = await apiFetch<{ data: TaskAttachmentDto[] }>(
				`/api/v1/tasks/${encodeURIComponent(taskId)}/attachments`
			)
			return res.data
		},
		async linkTaskAttachment(taskId, fileId) {
			return apiFetch<TaskAttachmentDto>(`/api/v1/tasks/${encodeURIComponent(taskId)}/attachments`, {
				method: 'POST',
				body: JSON.stringify({ fileId })
			})
		},
		async unlinkTaskAttachment(taskId, fileId) {
			await apiFetch(
				`/api/v1/tasks/${encodeURIComponent(taskId)}/attachments/${encodeURIComponent(fileId)}`,
				{ method: 'DELETE' }
			)
		},
		async listTaskLinks(taskId) {
			const res = await apiFetch<{ data: TaskLinkDto[] }>(`/api/v1/tasks/${encodeURIComponent(taskId)}/links`)
			return res.data
		},
		async createTaskLink(taskId, body) {
			return apiFetch<TaskLinkDto>(`/api/v1/tasks/${encodeURIComponent(taskId)}/links`, {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async deleteTaskLink(taskId, linkId) {
			await apiFetch(`/api/v1/tasks/${encodeURIComponent(taskId)}/links/${encodeURIComponent(linkId)}`, {
				method: 'DELETE'
			})
		},
		async listTaskPages(taskId) {
			const res = await apiFetch<{ data: TaskPageSummaryDto[] }>(
				`/api/v1/tasks/${encodeURIComponent(taskId)}/pages`
			)
			return res.data
		},
		async linkTaskPage(taskId, pageId) {
			return apiFetch<TaskPageSummaryDto>(`/api/v1/tasks/${encodeURIComponent(taskId)}/pages`, {
				method: 'POST',
				body: JSON.stringify({ pageId })
			})
		},
		async unlinkTaskPage(taskId, pageId) {
			await apiFetch(`/api/v1/tasks/${encodeURIComponent(taskId)}/pages/${encodeURIComponent(pageId)}`, {
				method: 'DELETE'
			})
		},
		async getTaskSubscription(taskId) {
			return apiFetch<TaskSubscriptionDto>(`/api/v1/tasks/${encodeURIComponent(taskId)}/subscription`)
		},
		async updateTaskSubscription(taskId, body) {
			return apiFetch<TaskSubscriptionDto>(`/api/v1/tasks/${encodeURIComponent(taskId)}/subscription`, {
				method: 'PUT',
				body: JSON.stringify(body)
			})
		},
		async duplicateTask(taskId, body, idempotencyKey) {
			return apiFetch<TaskDto>(`/api/v1/tasks/${encodeURIComponent(taskId)}/duplicate`, {
				method: 'POST',
				headers: { 'idempotency-key': idempotencyKey ?? generateUuidV7() },
				body: JSON.stringify(body)
			})
		},
		async previewTaskMove(taskId, body) {
			return apiFetch<MoveTaskPreviewDto>(`/api/v1/tasks/${encodeURIComponent(taskId)}/move-preview`, {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async batchUpdateTasks(body) {
			return apiFetch<BatchTaskUpdateResponse>('/api/v1/tasks/batch', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async getProjectIntakeConfig(projectId) {
			return apiFetch<IntakeConfigDto>(`/api/v1/projects/${encodeURIComponent(projectId)}/intake/config`)
		},
		async updateProjectIntakeConfig(projectId, body) {
			return apiFetch<IntakeConfigDto>(`/api/v1/projects/${encodeURIComponent(projectId)}/intake/config`, {
				method: 'PUT',
				body: JSON.stringify(body)
			})
		},
		async listIntakeRequests(projectId, state = 'pending') {
			const path = projectId
				? `/api/v1/projects/${encodeURIComponent(projectId)}/intake?state=${state}`
				: `/api/v1/intake?state=${state}`
			return apiFetch<IntakeRequestDto[]>(path)
		},
		async submitIntakeRequest(projectId, body) {
			return apiFetch<SubmitIntakeRequestResponse>(
				`/api/v1/projects/${encodeURIComponent(projectId)}/intake/requests`,
				{
					method: 'POST',
					headers: { 'idempotency-key': generateUuidV7() },
					body: JSON.stringify(body)
				}
			)
		},
		async getProjectAnalytics(projectId, query) {
			const params = new URLSearchParams()
			if (query?.from) params.set('from', query.from)
			if (query?.to) params.set('to', query.to)
			if (query?.cycleId) params.set('cycleId', query.cycleId)
			const qs = params.toString()
			return apiFetch<ProjectAnalyticsDto>(
				`/api/v1/projects/${encodeURIComponent(projectId)}/analytics${qs ? `?${qs}` : ''}`
			)
		},
		async listRelations(taskId) {
			const data = await apiFetch<{ relations: TaskRelationDto[] }>(
				`/api/v1/tasks/${encodeURIComponent(taskId)}`
			)
			return data.relations
		},
		async createRelation(taskId, targetTaskId, kind) {
			return apiFetch<TaskRelationDto>(`/api/v1/tasks/${encodeURIComponent(taskId)}/relations`, {
				method: 'POST',
				headers: { 'idempotency-key': generateUuidV7() },
				body: JSON.stringify({ targetTaskId, kind })
			})
		},
		async searchTasks(query) {
			const data = await apiFetch<SearchResponse>(`/api/v1/search?q=${encodeURIComponent(query)}`)
			return data.hits
		},
		async markAllNotificationsRead() {
			await apiFetch('/api/v1/notifications/read-all', {
				method: 'POST',
				headers: { 'idempotency-key': generateUuidV7() }
			})
		},
		async archiveNotification(notificationId) {
			await apiFetch(`/api/v1/notifications/${encodeURIComponent(notificationId)}/archive`, {
				method: 'POST',
				headers: { 'idempotency-key': generateUuidV7() }
			})
		},
		async importDryRun(body) {
			return apiFetch<ImportDryRunPreviewDto>('/api/v1/imports/dry-run', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async importExecute(body) {
			return apiFetch<ImportJobDto>('/api/v1/imports/execute', {
				method: 'POST',
				headers: { 'idempotency-key': generateUuidV7() },
				body: JSON.stringify(body)
			})
		},
		async getDocBySlug(slug) {
			return apiFetch<DocPageDetailDto>(`/api/v1/docs/by-slug/${encodeURIComponent(slug)}`)
		},
		async getDocDetail(pageId) {
			return apiFetch<DocPageDetailDto>(`/api/v1/docs/${encodeURIComponent(pageId)}`)
		},
		async createWhiteboard(body) {
			return apiFetch<DocPageDto>('/api/v1/docs/whiteboards', {
				method: 'POST',
				headers: { 'idempotency-key': generateUuidV7() },
				body: JSON.stringify(body)
			})
		},
		async instantiateDatabaseTemplate(body) {
			return apiFetch<InstantiateDatabaseTemplateResponse>('/api/v1/docs/databases/from-template', {
				method: 'POST',
				headers: { 'idempotency-key': generateUuidV7() },
				body: JSON.stringify(body)
			})
		},
		async instantiateStarterKit(body) {
			return apiFetch<InstantiateStarterKitResponse>('/api/v1/docs/starter-kits/instantiate', {
				method: 'POST',
				headers: { 'idempotency-key': generateUuidV7() },
				body: JSON.stringify(body)
			})
		},
		async getBoardCards(pageId, refs) {
			const ids = refs.map((ref) => `${ref.entityType}:${ref.entityId}`).join(',')
			const res = await apiFetch<{ data: BoardCardDto[] }>(
				`/api/v1/docs/pages/${encodeURIComponent(pageId)}/board/cards?ids=${encodeURIComponent(ids)}`
			)
			return res.data
		},
		async convertBoardStickies(pageId, body) {
			return apiFetch<ConvertBoardStickiesResponse>(
				`/api/v1/docs/pages/${encodeURIComponent(pageId)}/board/convert-stickies`,
				{
					method: 'POST',
					headers: { 'idempotency-key': generateUuidV7() },
					body: JSON.stringify(body)
				}
			)
		},
		async undoBoardStickyConversion(pageId, undoToken) {
			const res = await apiFetch<{ data: { restored: number; archivedTaskIds: string[] } }>(
				`/api/v1/docs/pages/${encodeURIComponent(pageId)}/board/undo-sticky-conversion`,
				{ method: 'POST', body: JSON.stringify({ undoToken }) }
			)
			return res.data
		},
		async listBoardVoteSessions(pageId) {
			const res = await apiFetch<{ data: BoardVoteSessionDto[] }>(
				`/api/v1/docs/pages/${encodeURIComponent(pageId)}/board/vote-sessions`
			)
			return res.data
		},
		async createBoardVoteSession(pageId, body: CreateBoardVoteSessionBody) {
			const res = await apiFetch<{ data: BoardVoteSessionDto }>(
				`/api/v1/docs/pages/${encodeURIComponent(pageId)}/board/vote-sessions`,
				{ method: 'POST', body: JSON.stringify(body) }
			)
			return res.data
		},
		async castBoardVote(pageId, sessionId, elementId) {
			const res = await apiFetch<{ data: BoardVoteSessionDto }>(
				`/api/v1/docs/pages/${encodeURIComponent(pageId)}/board/vote-sessions/${encodeURIComponent(sessionId)}/votes`,
				{ method: 'POST', body: JSON.stringify({ elementId }) }
			)
			return res.data
		},
		async removeBoardVote(pageId, sessionId, elementId) {
			const res = await apiFetch<{ data: BoardVoteSessionDto }>(
				`/api/v1/docs/pages/${encodeURIComponent(pageId)}/board/vote-sessions/${encodeURIComponent(sessionId)}/votes/${encodeURIComponent(elementId)}`,
				{ method: 'DELETE' }
			)
			return res.data
		},
		async updateBoardVoteSession(pageId, sessionId, action) {
			const res = await apiFetch<{ data: BoardVoteSessionDto }>(
				`/api/v1/docs/pages/${encodeURIComponent(pageId)}/board/vote-sessions/${encodeURIComponent(sessionId)}/actions`,
				{ method: 'POST', body: JSON.stringify({ action }) }
			)
			return res.data
		},
		async listFeatureFlags() {
			const res = await apiFetch<unknown>('/api/v1/flags')
			return parseFeatureFlagsResponse(res)
		},
		async aiGenerateBoardDiagram(body: BoardAiGenerateBody) {
			return apiFetch<BoardAiProposalResponse>('/api/v1/ai/whiteboard/generate-diagram', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async aiClusterBoardStickies(body: BoardAiClusterBody) {
			return apiFetch<BoardAiProposalResponse>('/api/v1/ai/whiteboard/cluster-stickies', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async aiSummarizeBoard(body: BoardAiSummarizeBody) {
			return apiFetch<BoardAiSummarizeResponse>('/api/v1/ai/whiteboard/summarize', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async acceptBoardGhostProposal(pageId, proposalId, opts) {
			const qs = opts?.appliedLocally ? '?appliedLocally=1' : ''
			return apiFetch<{ accepted: boolean; opsCount: number }>(
				`/api/v1/docs/pages/${encodeURIComponent(pageId)}/board/ghost/${encodeURIComponent(proposalId)}/accept${qs}`,
				{ method: 'POST' }
			)
		},
		async discardBoardGhostProposal(pageId, proposalId) {
			return apiFetch<{ discarded: boolean }>(
				`/api/v1/docs/pages/${encodeURIComponent(pageId)}/board/ghost/${encodeURIComponent(proposalId)}`,
				{ method: 'DELETE' }
			)
		},
		async exportBoardSvg(pageId, opts) {
			const params = new URLSearchParams()
			if (opts?.dark) params.set('dark', '1')
			if (opts?.frameId) params.set('frameId', opts.frameId)
			if (opts?.transparent) params.set('transparent', '1')
			const qs = params.toString()
			const url = `/api/v1/docs/pages/${encodeURIComponent(pageId)}/board.svg${qs ? `?${qs}` : ''}`
			const res = await fetch(url, {
				method: 'GET',
				credentials: 'include',
				headers: {
					'x-huriro-client': 'huriro-web',
					'x-workspace-id': workspaceId
				}
			})
			if (!res.ok) throw new Error(`SVG export failed (${res.status})`)
			return res.text()
		},
		async exportBoardPdfHtml(pageId, opts) {
			const params = new URLSearchParams()
			if (opts?.dark) params.set('dark', '1')
			if (opts?.autoPrint) params.set('autoPrint', '1')
			const qs = params.toString()
			const url = `/api/v1/docs/pages/${encodeURIComponent(pageId)}/board.pdf-html${qs ? `?${qs}` : ''}`
			const res = await fetch(url, {
				method: 'GET',
				credentials: 'include',
				headers: {
					'x-huriro-client': 'huriro-web',
					'x-workspace-id': workspaceId
				}
			})
			if (!res.ok) throw new Error(`PDF HTML export failed (${res.status})`)
			return res.text()
		},
		async updateDocPage(pageId, body) {
			return apiFetch<DocPageDto>(`/api/v1/docs/${encodeURIComponent(pageId)}`, {
				method: 'PATCH',
				body: JSON.stringify(body)
			})
		},
		async duplicateDocPage(pageId, body) {
			return apiFetch<DocPageDto>(`/api/v1/docs/${encodeURIComponent(pageId)}/duplicate`, {
				method: 'POST',
				headers: { 'idempotency-key': generateUuidV7() },
				body: JSON.stringify(body ?? {})
			})
		},
		async issueCollabTicket(pageId) {
			return apiFetch<CollabTicketResponse>(`/api/v1/docs/${encodeURIComponent(pageId)}/collab-ticket`, {
				method: 'POST',
				headers: { 'idempotency-key': generateUuidV7() }
			})
		},
		async setDocFavorite(pageId, favorite) {
			const res = await apiFetch<{ data: DocPageDto }>(
				`/api/v1/docs/${encodeURIComponent(pageId)}/favorite`,
				{
					method: favorite ? 'POST' : 'DELETE',
					headers: { 'idempotency-key': generateUuidV7() }
				}
			)
			return res.data
		},
		async splitDocPage(pageId, title, headingBlockId, markdown) {
			return apiFetch<DocPageDto>(`/api/v1/docs/${encodeURIComponent(pageId)}/split`, {
				method: 'POST',
				headers: { 'idempotency-key': generateUuidV7() },
				body: JSON.stringify({
					title,
					...(headingBlockId ? { headingBlockId } : {}),
					...(markdown ? { markdown } : {})
				})
			})
		},
		async appendDocPage(pageId, body) {
			return apiFetch<DocPageDetailDto>(`/api/v1/docs/${encodeURIComponent(pageId)}/append`, {
				method: 'POST',
				headers: { 'idempotency-key': generateUuidV7() },
				body: JSON.stringify(body)
			})
		},
		async exportDocMarkdown(pageId) {
			return apiFetch<DocExportMarkdownResponse>(
				`/api/v1/docs/${encodeURIComponent(pageId)}/export?format=markdown`
			)
		},
		async importDocMarkdown(body) {
			return apiFetch<DocPageDto>('/api/v1/docs/import/markdown', {
				method: 'POST',
				headers: { 'idempotency-key': generateUuidV7() },
				body: JSON.stringify(body)
			})
		},
		async listDocVersions(pageId) {
			const res = await apiFetch<{ data: DocVersionDto[] }>(
				`/api/v1/docs/${encodeURIComponent(pageId)}/versions`
			)
			return res.data
		},
		async createDocVersion(pageId, label) {
			return apiFetch<DocVersionDto>(`/api/v1/docs/${encodeURIComponent(pageId)}/versions`, {
				method: 'POST',
				headers: { 'idempotency-key': generateUuidV7() },
				body: JSON.stringify({ label })
			})
		},
		async getDocVersionDetail(pageId, versionId) {
			return apiFetch<DocVersionDetailDto>(
				`/api/v1/docs/${encodeURIComponent(pageId)}/versions/${encodeURIComponent(versionId)}`
			)
		},
		async restoreDocVersion(pageId, versionId, label) {
			return apiFetch<{ readonly detail: DocPageDetailDto; readonly checkpointVersion: DocVersionDto }>(
				`/api/v1/docs/${encodeURIComponent(pageId)}/versions/${encodeURIComponent(versionId)}/restore`,
				{
					method: 'POST',
					headers: { 'idempotency-key': generateUuidV7() },
					body: JSON.stringify(label ? { label } : {})
				}
			)
		},
		async createDocComment(pageId, body) {
			return apiFetch<DocCommentDto>(`/api/v1/docs/${encodeURIComponent(pageId)}/comments`, {
				method: 'POST',
				headers: { 'idempotency-key': generateUuidV7() },
				body: JSON.stringify(body)
			})
		},
		async updateDocComment(pageId, commentId, body) {
			return apiFetch<DocCommentDto>(
				`/api/v1/docs/${encodeURIComponent(pageId)}/comments/${encodeURIComponent(commentId)}`,
				{ method: 'PATCH', body: JSON.stringify(body) }
			)
		},
		async resolveDocComment(pageId, commentId, resolved) {
			return apiFetch<DocCommentDto>(
				`/api/v1/docs/${encodeURIComponent(pageId)}/comments/${encodeURIComponent(commentId)}/resolve`,
				{ method: 'POST', body: JSON.stringify({ resolved }) }
			)
		},
		async deleteDocComment(pageId, commentId) {
			await apiFetch(`/api/v1/docs/${encodeURIComponent(pageId)}/comments/${encodeURIComponent(commentId)}`, {
				method: 'DELETE'
			})
		},
		async listResourceAcls(resourceType, resourceId) {
			const res = await apiFetch<{ data: ResourceAclItemDto[] }>(
				`/api/v1/acl?resourceType=${encodeURIComponent(resourceType)}&resourceId=${encodeURIComponent(resourceId)}`
			)
			return res.data
		},
		async grantResourceAcl(input) {
			return apiFetch<ResourceAclItemDto>('/api/v1/acl', {
				method: 'POST',
				headers: { 'idempotency-key': generateUuidV7() },
				body: JSON.stringify(input)
			})
		},
		async updateResourceAcl(aclId, permission) {
			return apiFetch<ResourceAclItemDto>(`/api/v1/acl/${encodeURIComponent(aclId)}`, {
				method: 'PATCH',
				body: JSON.stringify({ permission })
			})
		},
		async revokeResourceAcl(aclId) {
			await apiFetch(`/api/v1/acl/${encodeURIComponent(aclId)}`, { method: 'DELETE' })
		},
		async listRoles() {
			const res = await apiFetch<{
				data: Array<{
					readonly id: string
					readonly key: string
					readonly name: string
					readonly rank: number
				}>
			}>('/api/v1/roles')
			return res.data ?? []
		},
		async listChannels() {
			const res = await apiFetch<{ data: ChatChannelDto[] }>('/api/v1/chat/channels')
			return res.data
		},
		async getChannel(channelId) {
			return apiFetch<ChatChannelDto>(`/api/v1/chat/channels/${encodeURIComponent(channelId)}`)
		},
		async createChannel(body) {
			return apiFetch<ChatChannelDto>('/api/v1/chat/channels', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async createOrGetDm(body) {
			return apiFetch<ChatChannelDto>('/api/v1/chat/dms', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async updateChannel(channelId, body) {
			return apiFetch<ChatChannelDto>(`/api/v1/chat/channels/${encodeURIComponent(channelId)}`, {
				method: 'PATCH',
				body: JSON.stringify(body)
			})
		},
		async addChannelMember(channelId, body) {
			return apiFetch<ChatChannelMemberDto>(
				`/api/v1/chat/channels/${encodeURIComponent(channelId)}/members`,
				{ method: 'POST', body: JSON.stringify(body) }
			)
		},
		async removeChannelMember(channelId, principalId) {
			await apiFetch(
				`/api/v1/chat/channels/${encodeURIComponent(channelId)}/members/${encodeURIComponent(principalId)}`,
				{ method: 'DELETE' }
			)
		},
		async listMessages(channelId, beforeSeq) {
			const qs = beforeSeq !== undefined ? `?beforeSeq=${beforeSeq}` : ''
			return apiFetch<ListMessagesResponse>(
				`/api/v1/chat/channels/${encodeURIComponent(channelId)}/messages${qs}`
			)
		},
		async listChannelChanges(channelId, sinceRev) {
			return apiFetch<ChannelChangesResponse>(
				`/api/v1/chat/channels/${encodeURIComponent(channelId)}/changes?since=${sinceRev}`
			)
		},
		async sendMessage(channelId, body) {
			return apiFetch<ChatMessageDto>(`/api/v1/chat/channels/${encodeURIComponent(channelId)}/messages`, {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async updateMessage(messageId, body) {
			return apiFetch<ChatMessageDto>(`/api/v1/chat/messages/${encodeURIComponent(messageId)}`, {
				method: 'PATCH',
				body: JSON.stringify(body)
			})
		},
		async deleteMessage(messageId) {
			return apiFetch<ChatMessageDto>(`/api/v1/chat/messages/${encodeURIComponent(messageId)}`, {
				method: 'DELETE'
			})
		},
		async listThread(parentMessageId) {
			return apiFetch<{ readonly parent: ChatMessageDto; readonly replies: ChatMessageDto[] }>(
				`/api/v1/chat/messages/${encodeURIComponent(parentMessageId)}/thread`
			)
		},
		async addReaction(messageId, emoji) {
			return apiFetch<ChatMessageDto>(`/api/v1/chat/messages/${encodeURIComponent(messageId)}/reactions`, {
				method: 'POST',
				body: JSON.stringify({ emoji })
			})
		},
		async removeReaction(messageId, emoji) {
			return apiFetch<ChatMessageDto>(
				`/api/v1/chat/messages/${encodeURIComponent(messageId)}/reactions/${encodeURIComponent(emoji)}`,
				{ method: 'DELETE' }
			)
		},
		async markChannelRead(channelId, seq) {
			return apiFetch<{
				readonly channelId: string
				readonly lastReadSeq: number
				readonly unreadCount: number
			}>(`/api/v1/chat/channels/${encodeURIComponent(channelId)}/read`, {
				method: 'POST',
				body: JSON.stringify({ seq })
			})
		},
		async updateChannelMute(channelId, muted, opts) {
			return apiFetch<{
				readonly channelId: string
				readonly muted: boolean
				readonly notifyLevel?: 'default' | 'all' | 'mentions' | 'none'
				readonly mutedUntil?: string | null
			}>(`/api/v1/chat/channels/${encodeURIComponent(channelId)}/mute`, {
				method: 'PATCH',
				body: JSON.stringify({ muted, ...opts })
			})
		},
		async listPinnedMessages(channelId) {
			const res = await apiFetch<{ data: ChatPinnedMessageDto[] }>(
				`/api/v1/chat/channels/${encodeURIComponent(channelId)}/pins`
			)
			return res.data
		},
		async pinMessage(messageId) {
			return apiFetch(`/api/v1/chat/messages/${encodeURIComponent(messageId)}/pin`, { method: 'POST' })
		},
		async unpinMessage(messageId) {
			return apiFetch(`/api/v1/chat/messages/${encodeURIComponent(messageId)}/pin`, { method: 'DELETE' })
		},
		async listThreads() {
			const res = await apiFetch<{ data: ChatThreadSummaryDto[] }>('/api/v1/chat/threads')
			return res.data
		},
		async listChatDrafts() {
			const res = await apiFetch<{ data: ChatDraftDto[] }>('/api/v1/chat/drafts')
			return res.data
		},
		async upsertChatDraft(channelId, body) {
			return apiFetch<
				| ChatDraftDto
				| { readonly deleted: true; readonly channelId: string; readonly threadParentId: string | null }
			>(`/api/v1/chat/channels/${encodeURIComponent(channelId)}/draft`, {
				method: 'PUT',
				body: JSON.stringify(body)
			})
		},
		async deleteChatDraft(draftId) {
			await apiFetch(`/api/v1/chat/drafts/${encodeURIComponent(draftId)}`, { method: 'DELETE' })
		},
		async listScheduledChatMessages() {
			const res = await apiFetch<{ data: ChatScheduledMessageDto[] }>('/api/v1/chat/scheduled')
			return res.data
		},
		async scheduleChatMessage(channelId, body) {
			return apiFetch<ChatScheduledMessageDto>(
				`/api/v1/chat/channels/${encodeURIComponent(channelId)}/scheduled`,
				{ method: 'POST', body: JSON.stringify(body) }
			)
		},
		async cancelScheduledChatMessage(id, version) {
			return apiFetch<{ readonly id: string; readonly status: string; readonly version: number }>(
				`/api/v1/chat/scheduled/${encodeURIComponent(id)}/cancel`,
				{ method: 'POST', body: JSON.stringify({ version }) }
			)
		},
		async listSavedChatItems() {
			const res = await apiFetch<{ data: ChatSavedItemDto[] }>('/api/v1/chat/saved')
			return res.data
		},
		async createSavedChatItem(body) {
			return apiFetch<ChatSavedItemDto>('/api/v1/chat/saved', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async updateSavedChatItem(id, body) {
			return apiFetch<ChatSavedItemDto>(`/api/v1/chat/saved/${encodeURIComponent(id)}`, {
				method: 'PATCH',
				body: JSON.stringify(body)
			})
		},
		async deleteSavedChatItem(id) {
			await apiFetch(`/api/v1/chat/saved/${encodeURIComponent(id)}`, { method: 'DELETE' })
		},
		async listChatSidebarSections() {
			const res = await apiFetch<{ data: ChatSidebarSectionDto[] }>('/api/v1/chat/sidebar/sections')
			return res.data
		},
		async createChatSidebarSection(body) {
			return apiFetch<ChatSidebarSectionDto>('/api/v1/chat/sidebar/sections', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async updateChatSidebarSection(id, body) {
			return apiFetch<ChatSidebarSectionDto>(`/api/v1/chat/sidebar/sections/${encodeURIComponent(id)}`, {
				method: 'PATCH',
				body: JSON.stringify(body)
			})
		},
		async deleteChatSidebarSection(id) {
			await apiFetch(`/api/v1/chat/sidebar/sections/${encodeURIComponent(id)}`, { method: 'DELETE' })
		},
		async addChatSidebarSectionItem(sectionId, body) {
			return apiFetch<ChatSidebarSectionItemDto>(
				`/api/v1/chat/sidebar/sections/${encodeURIComponent(sectionId)}/items`,
				{ method: 'POST', body: JSON.stringify(body) }
			)
		},
		async removeChatSidebarSectionItem(sectionId, channelId) {
			await apiFetch(
				`/api/v1/chat/sidebar/sections/${encodeURIComponent(sectionId)}/items/${encodeURIComponent(channelId)}`,
				{ method: 'DELETE' }
			)
		},
		async listChannelBookmarks(channelId) {
			const res = await apiFetch<{ data: ChatChannelBookmarkDto[] }>(
				`/api/v1/chat/channels/${encodeURIComponent(channelId)}/bookmarks`
			)
			return res.data
		},
		async createChannelBookmark(channelId, body) {
			return apiFetch<ChatChannelBookmarkDto>(
				`/api/v1/chat/channels/${encodeURIComponent(channelId)}/bookmarks`,
				{ method: 'POST', body: JSON.stringify(body) }
			)
		},
		async deleteChannelBookmark(id) {
			await apiFetch(`/api/v1/chat/bookmarks/${encodeURIComponent(id)}`, { method: 'DELETE' })
		},
		async getMyChatStatus() {
			return apiFetch<UserWorkspaceProfileDto>('/api/v1/chat/me/status')
		},
		async updateMyChatStatus(body) {
			return apiFetch<UserWorkspaceProfileDto>('/api/v1/chat/me/status', {
				method: 'PUT',
				body: JSON.stringify(body)
			})
		},
		async listWorkspaceAvailability() {
			const res = await apiFetch<{ data: UserAvailabilityDto[] }>('/api/v1/availability')
			return res.data
		},
		async getMyAvailability() {
			return apiFetch<UserAvailabilityDto>('/api/v1/availability/me')
		},
		async updateMyAvailability(body: UpdateMyAvailabilityBody) {
			return apiFetch<UserAvailabilityDto>('/api/v1/availability/me', {
				method: 'PUT',
				body: JSON.stringify(body)
			})
		},
		async listAvailabilityWindows() {
			const res = await apiFetch<{ data: AvailabilityWindowDto[] }>('/api/v1/availability/windows')
			return res.data
		},
		async createAvailabilityWindow(body: CreateAvailabilityWindowBody) {
			return apiFetch<AvailabilityWindowDto>('/api/v1/availability/windows', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async updateAvailabilityWindow(id: string, body: UpdateAvailabilityWindowBody) {
			return apiFetch<AvailabilityWindowDto>(`/api/v1/availability/windows/${encodeURIComponent(id)}`, {
				method: 'PATCH',
				body: JSON.stringify(body)
			})
		},
		async deleteAvailabilityWindow(id: string) {
			await apiFetch(`/api/v1/availability/windows/${encodeURIComponent(id)}`, { method: 'DELETE' })
			return { deleted: true as const }
		},
		async listUserGroups() {
			const res = await apiFetch<{ data: UserGroupDto[] }>('/api/v1/chat/user-groups')
			return res.data
		},
		async createUserGroup(body) {
			return apiFetch<UserGroupDto>('/api/v1/chat/user-groups', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async setUserGroupMembers(groupId, memberIds) {
			return apiFetch<{ readonly memberIds: readonly string[] }>(
				`/api/v1/chat/user-groups/${encodeURIComponent(groupId)}/members`,
				{ method: 'PUT', body: JSON.stringify({ memberIds }) }
			)
		},
		async listWorkspaceEmojis() {
			const res = await apiFetch<{ data: WorkspaceEmojiDto[] }>('/api/v1/chat/emojis')
			return res.data
		},
		async createWorkspaceEmoji(body) {
			return apiFetch<WorkspaceEmojiDto>('/api/v1/chat/emojis', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async deleteWorkspaceEmoji(id) {
			await apiFetch(`/api/v1/chat/emojis/${encodeURIComponent(id)}`, { method: 'DELETE' })
		},
		async listChannelPolls(channelId) {
			const res = await apiFetch<{ data: ChatPollDto[] }>(
				`/api/v1/chat/channels/${encodeURIComponent(channelId)}/polls`
			)
			return res.data
		},
		async createChatPoll(channelId, body) {
			return apiFetch<ChatPollDto>(`/api/v1/chat/channels/${encodeURIComponent(channelId)}/polls`, {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async getChatPoll(pollId) {
			return apiFetch<ChatPollDto>(`/api/v1/chat/polls/${encodeURIComponent(pollId)}`)
		},
		async voteChatPoll(pollId, body) {
			return apiFetch(`/api/v1/chat/polls/${encodeURIComponent(pollId)}/vote`, {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async closeChatPoll(pollId) {
			return apiFetch<{ readonly id: string; readonly status: string; readonly version: number }>(
				`/api/v1/chat/polls/${encodeURIComponent(pollId)}/close`,
				{ method: 'POST' }
			)
		},
		async forwardChatMessage(messageId, body) {
			return apiFetch<ChatMessageDto>(`/api/v1/chat/messages/${encodeURIComponent(messageId)}/forward`, {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async getChannelCanvas(channelId, kind) {
			const suffix = kind ? `?kind=${kind}` : ''
			return apiFetch<ChatChannelCanvasResponse>(
				`/api/v1/chat/channels/${encodeURIComponent(channelId)}/canvas${suffix}`
			)
		},
		async ensureChannelCanvas(channelId, body) {
			return apiFetch<ChatCanvasDto>(`/api/v1/chat/channels/${encodeURIComponent(channelId)}/canvas`, {
				method: 'POST',
				body: JSON.stringify(body ?? {})
			})
		},
		async getActiveChannelHuddle(channelId) {
			const res = await apiFetch<{ huddle: ChatHuddleSessionDto | null }>(
				`/api/v1/chat/channels/${encodeURIComponent(channelId)}/huddle`
			)
			return res.huddle
		},
		async startChatHuddle(channelId, tier) {
			return apiFetch<ChatHuddleSessionDto>('/api/v1/chat/huddles', {
				method: 'POST',
				body: JSON.stringify(tier ? { channelId, tier } : { channelId })
			})
		},
		async joinChatHuddle(huddleId) {
			return apiFetch<ChatHuddleJoinDto>(`/api/v1/chat/huddles/${encodeURIComponent(huddleId)}/join`, {
				method: 'POST'
			})
		},
		async endChatHuddle(huddleId) {
			return apiFetch<{ readonly id: string; readonly status: string }>(
				`/api/v1/chat/huddles/${encodeURIComponent(huddleId)}/end`,
				{ method: 'POST' }
			)
		},
		async uploadFile(file) {
			const init = await apiFetch<{ file: FileDto; uploadUrl: string }>('/api/v1/files/uploads', {
				method: 'POST',
				body: JSON.stringify({
					filename: file.name,
					contentType: file.type || 'application/octet-stream',
					byteSize: file.size
				})
			})
			const bytes = await file.arrayBuffer()
			const putRes = await api.put(init.uploadUrl, bytes, {
				headers: {
					'content-type': file.type || 'application/octet-stream',
					'x-workspace-id': workspaceId
				}
			})
			if (putRes.status >= 300) {
				throw new Error(`Upload content failed (${putRes.status})`)
			}
			return apiFetch<FileDto>(`/api/v1/files/${encodeURIComponent(init.file.id)}/finalize`, {
				method: 'POST'
			})
		},
		async getNotificationPreferences() {
			return apiFetch<NotificationPreferencesDto>('/api/v1/notifications/preferences')
		},
		async updateNotificationPreferences(body) {
			return apiFetch<NotificationPreferencesDto>('/api/v1/notifications/preferences', {
				method: 'PATCH',
				body: JSON.stringify(body)
			})
		},
		async getEmailStatus() {
			return apiFetch<EmailPipelineStatusDto>('/api/v1/notifications/email/status')
		},
		async sendTestEmail(to) {
			return apiFetch<SendTestEmailResponse>('/api/v1/notifications/email/test', {
				method: 'POST',
				body: JSON.stringify(to ? { to } : {})
			})
		},
		async createInvitation(body) {
			return apiFetch<CreateInvitationResponse>('/api/v1/invitations', {
				method: 'POST',
				body: JSON.stringify({ workspaceId, email: body.email, role: body.role })
			})
		},
		async getVapidPublicKey() {
			const res = await apiFetch<{ publicKey: string | null }>('/api/v1/notifications/push/vapid-key')
			return res.publicKey
		},
		async listWebPushSubscriptions() {
			return apiFetch<WebPushSubscriptionDto[]>('/api/v1/notifications/push/subscriptions')
		},
		async registerWebPushSubscription(body) {
			return apiFetch<WebPushSubscriptionDto>('/api/v1/notifications/push/subscriptions', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async deleteWebPushSubscription(id) {
			await apiFetch(`/api/v1/notifications/push/subscriptions/${encodeURIComponent(id)}`, {
				method: 'DELETE'
			})
		},
		async sendTestWebPush() {
			return apiFetch<SendTestWebPushResponse>('/api/v1/notifications/push/test', {
				method: 'POST'
			})
		},
		async listWebhooks() {
			const res = await apiFetch<{ data: WebhookEndpointDto[] }>('/api/v1/webhooks')
			return res.data
		},
		async createWebhook(body) {
			return apiFetch<CreateWebhookResponse>('/api/v1/webhooks', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async updateWebhook(id, body) {
			return apiFetch<{ readonly endpoint: WebhookEndpointDto; readonly signingSecret?: string | undefined }>(
				`/api/v1/webhooks/${encodeURIComponent(id)}`,
				{ method: 'PATCH', body: JSON.stringify(body) }
			)
		},
		async deleteWebhook(id) {
			await apiFetch(`/api/v1/webhooks/${encodeURIComponent(id)}`, { method: 'DELETE' })
		},
		async listWebhookDeliveries(endpointId) {
			const res = await apiFetch<{ data: WebhookDeliveryDto[] }>(
				`/api/v1/webhooks/${encodeURIComponent(endpointId)}/deliveries`
			)
			return res.data
		},
		async replayWebhookDelivery(deliveryId) {
			return apiFetch<WebhookDeliveryDto>(
				`/api/v1/webhooks/deliveries/${encodeURIComponent(deliveryId)}/replay`,
				{ method: 'POST' }
			)
		},
		async listGithubInstallations() {
			const res = await apiFetch<{ data: GithubInstallationDto[] }>(
				'/api/v1/integrations/github/installations'
			)
			return res.data
		},
		async createGithubInstallation(body) {
			return apiFetch<GithubInstallationDto>('/api/v1/integrations/github/installations', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async updateGithubInstallation(id, body) {
			return apiFetch<GithubInstallationDto>(
				`/api/v1/integrations/github/installations/${encodeURIComponent(id)}`,
				{ method: 'PATCH', body: JSON.stringify(body) }
			)
		},
		async deleteGithubInstallation(id) {
			await apiFetch(`/api/v1/integrations/github/installations/${encodeURIComponent(id)}`, {
				method: 'DELETE'
			})
		},
		async listTaskGithubLinks(taskId) {
			const res = await apiFetch<{ data: TaskGithubLinkDto[] }>(
				`/api/v1/tasks/${encodeURIComponent(taskId)}/github-links`
			)
			return res.data
		},
		async createTaskGithubLink(body) {
			return apiFetch<TaskGithubLinkDto>('/api/v1/integrations/github/links', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async deleteTaskGithubLink(id) {
			await apiFetch(`/api/v1/integrations/github/links/${encodeURIComponent(id)}`, { method: 'DELETE' })
		},
		async retryTaskGithubPush(linkId) {
			return apiFetch<TaskGithubLinkDto>(
				`/api/v1/integrations/github/links/${encodeURIComponent(linkId)}/retry`,
				{ method: 'POST' }
			)
		},
		// ── M3: agents, API keys, approvals, AI settings ─────────────────
		async listConnectedApps() {
			const res = await apiFetch<{ data: AgentPrincipalDto[] }>('/api/v1/me/connected-apps')
			return res.data
		},
		async revokeConnectedApp(agentId) {
			await apiFetch(`/api/v1/me/connected-apps/${encodeURIComponent(agentId)}`, { method: 'DELETE' })
		},
		async listAgents() {
			const res = await apiFetch<{ data: AgentPrincipalDto[] }>('/api/v1/agents')
			return res.data
		},
		async updateAgent(id, body) {
			const res = await apiFetch<{ data: AgentPrincipalDto }>(`/api/v1/agents/${encodeURIComponent(id)}`, {
				method: 'PATCH',
				body: JSON.stringify(body)
			})
			return res.data
		},
		async revokeAgent(id) {
			await apiFetch(`/api/v1/agents/${encodeURIComponent(id)}`, { method: 'DELETE' })
		},
		async listApiKeys() {
			const res = await apiFetch<{ data: AgentApiKeyDto[] }>('/api/v1/agents/api-keys')
			return res.data
		},
		async createApiKey(body) {
			const res = await apiFetch<{ data: CreatedApiKeyDto }>('/api/v1/agents/api-keys', {
				method: 'POST',
				body: JSON.stringify(body)
			})
			return res.data
		},
		async revokeApiKey(id) {
			await apiFetch(`/api/v1/agents/api-keys/${encodeURIComponent(id)}`, { method: 'DELETE' })
		},
		async listApprovals(status) {
			const query = status ? `?status=${encodeURIComponent(status)}` : ''
			return apiFetch<ListApprovalsResult>(`/api/v1/approvals${query}`)
		},
		async getApproval(id) {
			const res = await apiFetch<{ data: AgentApprovalDto }>(`/api/v1/approvals/${encodeURIComponent(id)}`)
			return res.data
		},
		async decideApproval(id, body) {
			const res = await apiFetch<{ data: DecideApprovalResult }>(
				`/api/v1/approvals/${encodeURIComponent(id)}/decide`,
				{ method: 'POST', body: JSON.stringify(body) }
			)
			return res.data
		},
		async getAiSettings() {
			return apiFetch<AiSettingsResponse>('/api/v1/ai/settings')
		},
		async updateAiSettings(body) {
			return apiFetch<AiSettingsResponse>('/api/v1/ai/settings', {
				method: 'PATCH',
				body: JSON.stringify(body)
			})
		},
		async upsertAiProvider(body) {
			const res = await apiFetch<{ data: AiProviderDto }>('/api/v1/ai/providers', {
				method: 'PUT',
				body: JSON.stringify(body)
			})
			return res.data
		},
		async testAiProvider(body) {
			return apiFetch<TestAiProviderResponse>('/api/v1/ai/providers/test', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async deleteAiProvider(id) {
			await apiFetch(`/api/v1/ai/providers/${encodeURIComponent(id)}`, { method: 'DELETE' })
		},
		async getAiCredits() {
			return apiFetch<AiCreditsSummaryDto>('/api/v1/ai/credits')
		},
		async upsertAiMemberCap(userId, body) {
			return apiFetch<AiMemberCapDto>(`/api/v1/ai/credits/member-caps/${encodeURIComponent(userId)}`, {
				method: 'PUT',
				body: JSON.stringify(body)
			})
		},
		async deleteAiMemberCap(userId) {
			await apiFetch(`/api/v1/ai/credits/member-caps/${encodeURIComponent(userId)}`, { method: 'DELETE' })
		},
		async listInvitations() {
			const res = await apiFetch<{ data: WorkspaceInvitationSummary[] }>('/api/v1/invitations')
			return res.data
		},
		async revokeInvitation(invitationId) {
			return apiFetch<{ revoked: boolean; id: string }>(
				`/api/v1/invitations/${encodeURIComponent(invitationId)}`,
				{ method: 'DELETE' }
			)
		},
		async updateMemberStatus(userId, status) {
			return apiFetch<{ userId: string; status: 'active' | 'suspended' }>(
				`/api/v1/members/${encodeURIComponent(userId)}/status`,
				{
					method: 'PATCH',
					body: JSON.stringify({ status })
				}
			)
		},
		async removeMember(userId) {
			return apiFetch<{ removed: boolean; userId: string }>(`/api/v1/members/${encodeURIComponent(userId)}`, {
				method: 'DELETE'
			})
		},
		// M5: shared inbox mail
		async listMailAccounts() {
			const res = await apiFetch<{ data: MailAccountDto[] }>('/api/v1/mail/accounts')
			return res.data
		},
		async createMailAccount(body) {
			return apiFetch<MailAccountDto>('/api/v1/mail/accounts', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async updateMailAccount(id, body) {
			return apiFetch<MailAccountDto>(`/api/v1/mail/accounts/${encodeURIComponent(id)}`, {
				method: 'PATCH',
				body: JSON.stringify(body)
			})
		},
		async deleteMailAccount(id) {
			await apiFetch(`/api/v1/mail/accounts/${encodeURIComponent(id)}`, { method: 'DELETE' })
		},
		async verifyMailAccountDomain(id) {
			return apiFetch<{ verified: boolean; missingRecords: string[] }>(
				`/api/v1/mail/accounts/${encodeURIComponent(id)}/verify-domain`,
				{ method: 'POST' }
			)
		},
		async syncMailAccount(id) {
			return apiFetch<MailSyncResponseDto>(`/api/v1/mail/accounts/${encodeURIComponent(id)}/sync`, {
				method: 'POST',
				body: JSON.stringify({})
			})
		},
		async getMailOAuthProviders() {
			return apiFetch<MailOAuthProvidersDto>('/api/v1/mail/oauth/providers')
		},
		async startMailOAuth(provider, body) {
			return apiFetch<StartMailOAuthResponseDto>(`/api/v1/mail/oauth/${encodeURIComponent(provider)}/start`, {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async completeMailOAuth(body) {
			return apiFetch<MailAccountDto>('/api/v1/mail/oauth/complete', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async listMailIdentities(accountId) {
			const q = accountId ? `?accountId=${encodeURIComponent(accountId)}` : ''
			const res = await apiFetch<{ data: MailIdentityDto[] }>(`/api/v1/mail/identities${q}`)
			return res.data
		},
		async createMailIdentity(body) {
			return apiFetch<MailIdentityDto>('/api/v1/mail/identities', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async listMailInboxes() {
			const res = await apiFetch<{ data: MailInboxDto[] }>('/api/v1/mail/inboxes')
			return res.data
		},
		async createMailInbox(body) {
			return apiFetch<MailInboxDto>('/api/v1/mail/inboxes', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async deleteMailInbox(id) {
			await apiFetch(`/api/v1/mail/inboxes/${encodeURIComponent(id)}`, { method: 'DELETE' })
		},
		async listMailConversations(filter) {
			const qs = new URLSearchParams()
			if (filter.inboxId) qs.set('inboxId', filter.inboxId)
			if (filter.status) qs.set('status', filter.status)
			if (filter.assignee) qs.set('assignee', filter.assignee)
			if (filter.tagId) qs.set('tagId', filter.tagId)
			if (filter.q) qs.set('q', filter.q)
			if (filter.cursor) qs.set('cursor', filter.cursor)
			const suffix = qs.size > 0 ? `?${qs.toString()}` : ''
			return apiFetch<{ data: MailConversationDto[]; nextCursor: string | null }>(
				`/api/v1/mail/conversations${suffix}`
			)
		},
		async getMailTimeline(id) {
			return apiFetch<MailTimelineDto>(`/api/v1/mail/conversations/${encodeURIComponent(id)}/timeline`)
		},
		async fetchMailImage(url) {
			// Native <img> requests cannot carry X-Workspace-Id, so remote images
			// must be fetched through the authenticated axios client and surfaced
			// to the sandboxed iframe as blob: object URLs.
			const res = await api.request<Blob>({
				url: '/api/v1/mail/image-proxy',
				method: 'GET',
				params: { url },
				responseType: 'blob',
				headers: { 'x-workspace-id': workspaceId }
			})
			if (res.status >= 300) {
				throw new Error(`Mail image proxy failed (${res.status})`)
			}
			return res.data
		},
		async updateMailConversation(id, body) {
			return apiFetch<MailConversationDto>(`/api/v1/mail/conversations/${encodeURIComponent(id)}`, {
				method: 'PATCH',
				body: JSON.stringify(body)
			})
		},
		async createMailNote(conversationId, body) {
			return apiFetch<MailNoteDto>(`/api/v1/mail/conversations/${encodeURIComponent(conversationId)}/notes`, {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async linkMailConversation(id, body) {
			await apiFetch(`/api/v1/mail/conversations/${encodeURIComponent(id)}/links`, {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async unlinkMailTask(id, taskId) {
			await apiFetch(
				`/api/v1/mail/conversations/${encodeURIComponent(id)}/links/tasks/${encodeURIComponent(taskId)}`,
				{ method: 'DELETE' }
			)
		},
		async unlinkMailDoc(id, pageId) {
			await apiFetch(
				`/api/v1/mail/conversations/${encodeURIComponent(id)}/links/docs/${encodeURIComponent(pageId)}`,
				{ method: 'DELETE' }
			)
		},
		async convertMailToTask(id, body) {
			return apiFetch<{ taskId: string; identifier: string }>(
				`/api/v1/mail/conversations/${encodeURIComponent(id)}/convert-to-task`,
				{ method: 'POST', body: JSON.stringify(body) }
			)
		},
		async upsertMailDraft(conversationId, body) {
			return apiFetch<MailDraftDto>(
				`/api/v1/mail/conversations/${encodeURIComponent(conversationId)}/drafts`,
				{
					method: 'POST',
					body: JSON.stringify(body)
				}
			)
		},
		async updateMailDraft(draftId, body) {
			return apiFetch<MailDraftDto>(`/api/v1/mail/drafts/${encodeURIComponent(draftId)}`, {
				method: 'PATCH',
				body: JSON.stringify(body)
			})
		},
		async issueMailDraftCollabTicket(draftId) {
			return apiFetch<CollabTicketResponse>(
				`/api/v1/mail/drafts/${encodeURIComponent(draftId)}/collab-ticket`,
				{ method: 'POST' }
			)
		},
		async sendMailDraft(draftId, body) {
			return apiFetch<MailDraftDto>(`/api/v1/mail/drafts/${encodeURIComponent(draftId)}/send`, {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async undoMailDraft(draftId) {
			return apiFetch<MailDraftDto>(`/api/v1/mail/drafts/${encodeURIComponent(draftId)}/undo`, {
				method: 'POST'
			})
		},
		async discardMailDraft(draftId) {
			await apiFetch(`/api/v1/mail/drafts/${encodeURIComponent(draftId)}`, { method: 'DELETE' })
		},
		async listMailTags(inboxId) {
			const qs = inboxId ? `?inboxId=${encodeURIComponent(inboxId)}` : ''
			return apiFetch<MailTagDto[]>(`/api/v1/mail/tags${qs}`)
		},
		async createMailTag(body) {
			return apiFetch<MailTagDto>('/api/v1/mail/tags', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async deleteMailTag(id) {
			await apiFetch(`/api/v1/mail/tags/${encodeURIComponent(id)}`, { method: 'DELETE' })
		},
		async listConversationTags(conversationId) {
			return apiFetch<MailTagDto[]>(`/api/v1/mail/conversations/${encodeURIComponent(conversationId)}/tags`)
		},
		async setConversationTags(conversationId, body) {
			return apiFetch<{ readonly tagIds: readonly string[] }>(
				`/api/v1/mail/conversations/${encodeURIComponent(conversationId)}/tags`,
				{ method: 'PUT', body: JSON.stringify(body) }
			)
		},
		async listMailTemplates(filter) {
			const params = new URLSearchParams()
			if (filter?.inboxId) params.set('inboxId', filter.inboxId)
			if (filter?.personal !== undefined) params.set('personal', String(filter.personal))
			const qs = params.toString()
			return apiFetch<MailTemplateDto[]>(`/api/v1/mail/templates${qs ? `?${qs}` : ''}`)
		},
		async upsertMailTemplate(body, id) {
			const path = id ? `/api/v1/mail/templates/${encodeURIComponent(id)}` : '/api/v1/mail/templates'
			return apiFetch<MailTemplateDto>(path, {
				method: id ? 'PATCH' : 'POST',
				body: JSON.stringify(body)
			})
		},
		async deleteMailTemplate(id) {
			await apiFetch(`/api/v1/mail/templates/${encodeURIComponent(id)}`, { method: 'DELETE' })
		},
		async renderMailTemplate(id, body) {
			return apiFetch<RenderedMailTemplateDto>(`/api/v1/mail/templates/${encodeURIComponent(id)}/render`, {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async listMailMacros(inboxId) {
			const qs = inboxId ? `?inboxId=${encodeURIComponent(inboxId)}` : ''
			return apiFetch<MailMacroDto[]>(`/api/v1/mail/macros${qs}`)
		},
		async upsertMailMacro(body, id) {
			const path = id ? `/api/v1/mail/macros/${encodeURIComponent(id)}` : '/api/v1/mail/macros'
			return apiFetch<MailMacroDto>(path, {
				method: id ? 'PATCH' : 'POST',
				body: JSON.stringify(body)
			})
		},
		async deleteMailMacro(id) {
			await apiFetch(`/api/v1/mail/macros/${encodeURIComponent(id)}`, { method: 'DELETE' })
		},
		async applyMailMacro(id, body) {
			return apiFetch<{ readonly appliedCount: number }>(
				`/api/v1/mail/macros/${encodeURIComponent(id)}/apply`,
				{ method: 'POST', body: JSON.stringify(body) }
			)
		},
		async createOutboundConversation(body) {
			return apiFetch<MailOutboundResultDto>('/api/v1/mail/outbound', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async forwardConversation(conversationId, body) {
			return apiFetch<MailOutboundResultDto>(
				`/api/v1/mail/conversations/${encodeURIComponent(conversationId)}/forward`,
				{ method: 'POST', body: JSON.stringify(body) }
			)
		},
		async splitConversation(conversationId, body) {
			return apiFetch<MailSplitResultDto>(
				`/api/v1/mail/conversations/${encodeURIComponent(conversationId)}/split`,
				{ method: 'POST', body: JSON.stringify(body) }
			)
		},
		async bulkTriageConversations(body) {
			return apiFetch<MailBulkTriageResultDto>('/api/v1/mail/bulk-triage', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async listContacts(q) {
			const qs = q ? `?q=${encodeURIComponent(q)}` : ''
			return apiFetch<ContactDto[]>(`/api/v1/mail/contacts${qs}`)
		},
		async upsertContact(body, id) {
			const path = id ? `/api/v1/mail/contacts/${encodeURIComponent(id)}` : '/api/v1/mail/contacts'
			return apiFetch<ContactDto>(path, {
				method: id ? 'PATCH' : 'POST',
				body: JSON.stringify(body)
			})
		},
		async listContactOrganizations() {
			return apiFetch<ContactOrganizationDto[]>('/api/v1/mail/contact-organizations')
		},
		async upsertContactOrganization(body, id) {
			const path = id
				? `/api/v1/mail/contact-organizations/${encodeURIComponent(id)}`
				: '/api/v1/mail/contact-organizations'
			return apiFetch<ContactOrganizationDto>(path, {
				method: id ? 'PATCH' : 'POST',
				body: JSON.stringify(body)
			})
		},
		async getMailRoutingConfig(inboxId) {
			return apiFetch<MailRoutingConfigDto>(`/api/v1/mail/inboxes/${encodeURIComponent(inboxId)}/routing`)
		},
		async upsertMailRoutingConfig(inboxId, body) {
			return apiFetch<MailRoutingConfigDto>(`/api/v1/mail/inboxes/${encodeURIComponent(inboxId)}/routing`, {
				method: 'PUT',
				body: JSON.stringify(body)
			})
		},
		async routeConversationRoundRobin(conversationId) {
			return apiFetch<MailRouteResultDto>(
				`/api/v1/mail/conversations/${encodeURIComponent(conversationId)}/route`,
				{ method: 'POST' }
			)
		},
		async listMailSlaPolicies(inboxId) {
			const qs = inboxId ? `?inboxId=${encodeURIComponent(inboxId)}` : ''
			return apiFetch<MailSlaPolicyDto[]>(`/api/v1/mail/sla-policies${qs}`)
		},
		async upsertMailSlaPolicy(body, id) {
			const path = id ? `/api/v1/mail/sla-policies/${encodeURIComponent(id)}` : '/api/v1/mail/sla-policies'
			return apiFetch<MailSlaPolicyDto>(path, {
				method: id ? 'PATCH' : 'POST',
				body: JSON.stringify(body)
			})
		},
		async deleteMailSlaPolicy(id) {
			await apiFetch(`/api/v1/mail/sla-policies/${encodeURIComponent(id)}`, { method: 'DELETE' })
		},
		async getMailSlaAnalytics(inboxId) {
			const qs = inboxId ? `?inboxId=${encodeURIComponent(inboxId)}` : ''
			return apiFetch<MailSlaAnalyticsDto>(`/api/v1/mail/sla-analytics${qs}`)
		},
		async requestMailDraftReview(draftId, body) {
			return apiFetch<MailDraftDto>(`/api/v1/mail/drafts/${encodeURIComponent(draftId)}/review`, {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async completeMailDraftReview(draftId, body) {
			return apiFetch<MailDraftDto>(`/api/v1/mail/drafts/${encodeURIComponent(draftId)}/review/complete`, {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async updateMailInboxSettings(inboxId, body) {
			return apiFetch<MailInboxDto>(`/api/v1/mail/inboxes/${encodeURIComponent(inboxId)}/settings`, {
				method: 'PATCH',
				body: JSON.stringify(body)
			})
		},
		async assistMailWithAi(body) {
			return apiFetch<AiMailAssistResponse>('/api/v1/ai/mail/assist', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async assistDocBlockWithAi(body) {
			return apiFetch<AiDocBlockAssistResponse>('/api/v1/ai/docs/block-assist', {
				method: 'POST',
				headers: { 'idempotency-key': generateUuidV7() },
				body: JSON.stringify(body)
			})
		},
		async getBillingSubscription() {
			return apiFetch<BillingSummaryResponse>('/api/v1/billing/subscription')
		},
		async getBillingQuote(item, countryCode) {
			return apiFetch<BillingLocalQuoteDto>(
				`/api/v1/billing/quote?item=${encodeURIComponent(item)}&country=${encodeURIComponent(countryCode)}`
			)
		},
		async getFlutterwaveIntent(intentId) {
			return apiFetch(`/api/v1/billing/flutterwave/intents/${encodeURIComponent(intentId)}`)
		},
		async verifyFlutterwaveIntent(intentId) {
			return apiFetch<VerifyFlutterwaveIntentResponse>(
				`/api/v1/billing/flutterwave/intents/${encodeURIComponent(intentId)}/verify`,
				{ method: 'POST' }
			)
		},
		async createBillingCheckout(body) {
			return apiFetch<CheckoutSessionDto>('/api/v1/billing/checkout', {
				method: 'POST',
				headers: { 'idempotency-key': generateUuidV7() },
				body: JSON.stringify(body)
			})
		},
		async createBillingPortal(body) {
			return apiFetch<BillingPortalDto>('/api/v1/billing/portal', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async listWorkspaceExports() {
			const res = await apiFetch<{ data: WorkspaceExportDto[] }>('/api/v1/governance/exports')
			return res.data
		},
		async createWorkspaceExport(body) {
			return apiFetch<WorkspaceExportDto>('/api/v1/governance/exports', {
				method: 'POST',
				headers: { 'idempotency-key': generateUuidV7() },
				body: JSON.stringify(body ?? {})
			})
		},
		getWorkspaceExportDownloadUrl(exportId) {
			return `${API_BASE}/api/v1/governance/exports/${encodeURIComponent(exportId)}/download`
		},
		async eraseMyAccount(body) {
			return apiFetch<EraseAccountResponse>('/api/v1/governance/erase-me', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async listAssistantThreads() {
			const res = await apiFetch<{ data: AiAssistantThreadDto[] }>('/api/v1/ai/assistant/threads')
			return res.data
		},
		async getAssistantThread(threadId) {
			return apiFetch<AiAssistantThreadDetailResponse>(
				`/api/v1/ai/assistant/threads/${encodeURIComponent(threadId)}`
			)
		},
		async deleteAssistantThread(threadId) {
			await apiFetch(`/api/v1/ai/assistant/threads/${encodeURIComponent(threadId)}`, {
				method: 'DELETE'
			})
		},
		async chatWithAssistant(body, opts) {
			if (!opts?.onEvent) {
				return apiFetch<AiAssistantChatResponse>('/api/v1/ai/assistant/chat', {
					method: 'POST',
					body: JSON.stringify(body)
				})
			}
			const url = `${API_BASE}/api/v1/ai/assistant/chat`
			const response = await fetch(url, {
				method: 'POST',
				credentials: 'include',
				...(opts.signal ? { signal: opts.signal } : {}),
				headers: {
					'content-type': 'application/json',
					accept: 'text/event-stream',
					'x-workspace-id': workspaceId,
					'x-huriro-client': 'huriro-web'
				},
				body: JSON.stringify(body)
			})
			if (!response.ok) {
				const errText = await response.text().catch(() => '')
				let parsedProblem: { code?: string; detail?: string; title?: string } | null = null
				try {
					parsedProblem = JSON.parse(errText) as { code?: string; detail?: string; title?: string }
				} catch {
					// non-JSON response body
				}
				const err = new Error(
					parsedProblem?.detail ?? parsedProblem?.title ?? (errText || `HTTP ${response.status}`)
				) as Error & { status?: number; code?: string }
				err.status = response.status
				if (parsedProblem?.code) err.code = parsedProblem.code
				throw err
			}
			const contentType = response.headers.get('content-type') ?? ''
			if (!contentType.includes('text/event-stream') || !response.body) {
				const json = (await response.json()) as AiAssistantChatResponse
				opts.onEvent('done', json)
				return json
			}
			const reader = response.body.getReader()
			const decoder = new TextDecoder()
			let buffer = ''
			let donePayload: AiAssistantChatResponse | null = null
			while (true) {
				const { done, value } = await reader.read()
				if (done) break
				buffer += decoder.decode(value, { stream: true })
				let boundary = buffer.indexOf('\n\n')
				while (boundary >= 0) {
					const rawEvent = buffer.slice(0, boundary)
					buffer = buffer.slice(boundary + 2)
					let eventName = 'message'
					let dataStr = ''
					for (const line of rawEvent.split('\n')) {
						if (line.startsWith('event:')) eventName = line.slice(6).trim()
						else if (line.startsWith('data:')) dataStr += line.slice(5).trim()
					}
					if (dataStr) {
						try {
							const parsed = JSON.parse(dataStr) as unknown
							opts.onEvent(eventName, parsed)
							if (eventName === 'done') donePayload = parsed as AiAssistantChatResponse
							if (eventName === 'error') {
								const msg = (parsed as { message?: string })?.message ?? 'Assistant failed'
								throw new Error(msg)
							}
						} catch (e) {
							if (e instanceof Error && eventName === 'error') throw e
						}
					}
					boundary = buffer.indexOf('\n\n')
				}
			}
			if (!donePayload) throw new Error('Assistant stream ended without completion payload')
			return donePayload
		},
		async runContextualAi(body) {
			return apiFetch<AiContextualActionResponse>('/api/v1/ai/contextual', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async getScopedAiAvailability() {
			return apiFetch<AiScopedAvailabilityResponse>('/api/v1/ai/availability')
		},
		async runScopedAi(body, opts) {
			if (!opts?.onEvent) {
				return apiFetch<AiScopedResponse>('/api/v1/ai/scoped', {
					method: 'POST',
					...(opts?.signal ? { signal: opts.signal } : {}),
					body: JSON.stringify(body)
				})
			}
			const response = await fetch(`${API_BASE}/api/v1/ai/scoped`, {
				method: 'POST',
				credentials: 'include',
				cache: 'no-store',
				...(opts.signal ? { signal: opts.signal } : {}),
				headers: {
					'content-type': 'application/json',
					accept: 'text/event-stream',
					'x-workspace-id': workspaceId,
					'x-huriro-client': 'huriro-web'
				},
				body: JSON.stringify(body)
			})
			if (!response.ok) throw await readProblemResponse(response, 'Scoped AI request failed')
			const contentType = response.headers.get('content-type') ?? ''
			if (!contentType.includes('text/event-stream')) {
				const json = (await response.json()) as AiScopedResponse
				opts.onEvent('done', json)
				return json
			}
			return readScopedAiEventStream(response, opts.onEvent)
		},
		async getAgentInspector(agentId) {
			const suffix = agentId ? `?agentId=${encodeURIComponent(agentId)}` : ''
			return apiFetch<AgentInspectorResponse>(`/api/v1/agents/inspector${suffix}`)
		},
		async getAgentAuditExport(opts) {
			const params = new URLSearchParams()
			if (opts?.agentId) params.set('agentId', opts.agentId)
			if (opts?.limit !== undefined) params.set('limit', String(opts.limit))
			const query = params.toString()
			const res = await apiFetch<{ data: AgentAuditExportResponse }>(
				`/api/v1/agents/audit/export${query ? `?${query}` : ''}`
			)
			return res.data
		},
		async pauseAgent(id) {
			const res = await apiFetch<{ data: AgentPrincipalDto }>(
				`/api/v1/agents/${encodeURIComponent(id)}/pause`,
				{ method: 'POST' }
			)
			return res.data
		},
		async resumeAgent(id) {
			const res = await apiFetch<{ data: AgentPrincipalDto }>(
				`/api/v1/agents/${encodeURIComponent(id)}/resume`,
				{ method: 'POST' }
			)
			return res.data
		},
		async undoAgentAction(undoId) {
			return apiFetch<{ readonly undone: boolean }>(
				`/api/v1/agents/activity/${encodeURIComponent(undoId)}/undo`,
				{ method: 'POST' }
			)
		},
		async listSsoProviders() {
			const res = await apiFetch<{ data: SsoProviderDto[] }>('/api/v1/identity/sso/providers')
			return res.data
		},
		async upsertSsoProvider(body) {
			return apiFetch<SsoProviderDto>('/api/v1/identity/sso/providers', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async patchSsoProvider(id, body) {
			return apiFetch<SsoProviderDto>(`/api/v1/identity/sso/providers/${encodeURIComponent(id)}`, {
				method: 'PATCH',
				body: JSON.stringify(body)
			})
		},
		async deleteSsoProvider(id) {
			await apiFetch(`/api/v1/identity/sso/providers/${encodeURIComponent(id)}`, { method: 'DELETE' })
		},
		async listScimTokens() {
			const res = await apiFetch<{ data: ScimTokenDto[] }>('/api/v1/identity/scim/tokens')
			return res.data
		},
		async createScimToken(body) {
			return apiFetch<CreateScimTokenResponse>('/api/v1/identity/scim/tokens', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async revokeScimToken(id) {
			const res = await apiFetch<{ data: ScimTokenDto }>(
				`/api/v1/identity/scim/tokens/${encodeURIComponent(id)}`,
				{ method: 'DELETE' }
			)
			return res.data
		},
		async listRetentionHolds() {
			const res = await apiFetch<{ data: RetentionHoldDto[] }>('/api/v1/governance/holds')
			return res.data
		},
		async createRetentionHold(body) {
			return apiFetch<RetentionHoldDto>('/api/v1/governance/holds', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async releaseRetentionHold(id) {
			return apiFetch<RetentionHoldDto>(`/api/v1/governance/holds/${encodeURIComponent(id)}/release`, {
				method: 'POST'
			})
		},
		async listTriageQueue(projectId, state) {
			const suffix = state ? `?state=${encodeURIComponent(state)}` : ''
			const res = await apiFetch<{ data: TaskDto[] }>(
				`/api/v1/projects/${encodeURIComponent(projectId)}/triage${suffix}`
			)
			return res.data
		},
		async triageTask(taskId, body) {
			return apiFetch<TaskDto>(`/api/v1/tasks/${encodeURIComponent(taskId)}/triage`, {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async getTriageSuggestions(taskId) {
			return apiFetch<TriageSuggestionsDto>(`/api/v1/tasks/${encodeURIComponent(taskId)}/triage-suggestions`)
		},
		async resolveTask(ref) {
			const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(ref)
			try {
				if (isUuid) {
					const data = await apiFetch<{ task: TaskDto }>(`/api/v1/tasks/${encodeURIComponent(ref)}`)
					return data.task
				}
				const data = await apiFetch<{ task: TaskDto }>(`/api/v1/tasks/by-key/${encodeURIComponent(ref)}`)
				return data.task
			} catch {
				return null
			}
		},
		async listTaskTrash(cursor) {
			const suffix = cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''
			return apiFetch<TaskTrashPage>(`/api/v1/tasks/trash${suffix}`)
		},
		async restoreTask(taskId, version, idempotencyKey) {
			return apiFetch<RestoredTaskDto>(`/api/v1/tasks/${encodeURIComponent(taskId)}/restore`, {
				method: 'POST',
				headers: { 'idempotency-key': idempotencyKey },
				body: JSON.stringify({ version })
			})
		},
		async bulkUpdateTasks(body) {
			return apiFetch<BulkTasksResponse>('/api/v1/tasks/bulk', {
				method: 'POST',
				headers: { 'idempotency-key': generateUuidV7() },
				body: JSON.stringify(body)
			})
		},
		async bulkRestoreTasks(body) {
			return apiFetch<{ restored: number }>('/api/v1/tasks/bulk/restore', {
				method: 'POST',
				headers: { 'idempotency-key': generateUuidV7() },
				body: JSON.stringify(body)
			})
		},
		async queryTasks(body) {
			return apiFetch<{ data: TaskDto[]; nextCursor: string | null; hasMore: boolean }>(
				'/api/v1/tasks/query',
				{ method: 'POST', body: JSON.stringify(body) }
			)
		},
		async createCycle(body) {
			return apiFetch<CycleDto>('/api/v1/cycles', {
				method: 'POST',
				headers: { 'idempotency-key': generateUuidV7() },
				body: JSON.stringify(body)
			})
		},
		async listCycleSnapshots(cycleId) {
			const res = await apiFetch<{ data: CycleDailySnapshotDto[] }>(
				`/api/v1/cycles/${encodeURIComponent(cycleId)}/snapshots`
			)
			return res.data
		},
		async listArchivedProjects() {
			const res = await apiFetch<{ data: ProjectDto[] }>('/api/v1/projects/archived')
			return res.data
		},
		async patchProject(projectId, body) {
			return apiFetch<ProjectDto>(`/api/v1/projects/${encodeURIComponent(projectId)}`, {
				method: 'PATCH',
				body: JSON.stringify(body)
			})
		},
		async setProjectFavorite(projectId, favorite) {
			return apiFetch<{ readonly favorited: boolean }>(
				`/api/v1/projects/${encodeURIComponent(projectId)}/favorite`,
				{ method: favorite ? 'POST' : 'DELETE' }
			)
		},
		async setSavedViewFavorite(viewId, favorite) {
			return apiFetch<{ readonly favorited: boolean }>(
				`/api/v1/views/${encodeURIComponent(viewId)}/favorite`,
				{ method: favorite ? 'POST' : 'DELETE' }
			)
		},
		async getProjectOverview(projectId) {
			return apiFetch<ProjectOverviewDto>(`/api/v1/projects/${encodeURIComponent(projectId)}/overview`)
		},
		async getProjectAccess(projectId) {
			return apiFetch<ProjectAccessDto>(`/api/v1/projects/${encodeURIComponent(projectId)}/access`)
		},
		async listProjectLabels(projectId) {
			const res = await apiFetch<{ data: ProjectLabelLinkDto[] }>(
				`/api/v1/projects/${encodeURIComponent(projectId)}/labels`
			)
			return res.data
		},
		async setProjectLabels(projectId, body) {
			return apiFetch<{ readonly data: ProjectLabelLinkDto[] }>(
				`/api/v1/projects/${encodeURIComponent(projectId)}/labels`,
				{ method: 'PUT', body: JSON.stringify(body) }
			)
		},
		async listProjectPages(projectId) {
			const res = await apiFetch<{ data: ProjectPageSummaryDto[] }>(
				`/api/v1/projects/${encodeURIComponent(projectId)}/pages`
			)
			return res.data
		},
		async linkProjectPage(projectId, pageId, pinned) {
			return apiFetch<ProjectPageLinkDto>(`/api/v1/projects/${encodeURIComponent(projectId)}/pages`, {
				method: 'POST',
				body: JSON.stringify({ pageId, ...(pinned !== undefined ? { pinned } : {}) })
			})
		},
		async updateProjectPageLink(projectId, pageId, body) {
			return apiFetch<ProjectPageLinkDto>(
				`/api/v1/projects/${encodeURIComponent(projectId)}/pages/${encodeURIComponent(pageId)}`,
				{ method: 'PATCH', body: JSON.stringify(body) }
			)
		},
		async unlinkProjectPage(projectId, pageId) {
			await apiFetch<unknown>(
				`/api/v1/projects/${encodeURIComponent(projectId)}/pages/${encodeURIComponent(pageId)}`,
				{ method: 'DELETE' }
			)
		},
		async createProjectStatus(projectId, body) {
			return apiFetch<ProjectStatusDto>(`/api/v1/projects/${encodeURIComponent(projectId)}/statuses`, {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async updateProjectStatus(statusId, body) {
			return apiFetch<ProjectStatusDto>(`/api/v1/statuses/${encodeURIComponent(statusId)}`, {
				method: 'PATCH',
				body: JSON.stringify(body)
			})
		},
		async retireProjectStatus(statusId, body) {
			return apiFetch<RetireStatusResponse>(`/api/v1/statuses/${encodeURIComponent(statusId)}/retire`, {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async createLabel(body) {
			return apiFetch<LabelDto>('/api/v1/labels', { method: 'POST', body: JSON.stringify(body) })
		},
		async updateLabel(labelId, body) {
			return apiFetch<LabelDto>(`/api/v1/labels/${encodeURIComponent(labelId)}`, {
				method: 'PATCH',
				body: JSON.stringify(body)
			})
		},
		async deleteLabel(labelId) {
			await apiFetch<unknown>(`/api/v1/labels/${encodeURIComponent(labelId)}`, { method: 'DELETE' })
		},
		async updateSavedView(viewId, body) {
			return apiFetch<SavedViewDto>(`/api/v1/views/${encodeURIComponent(viewId)}`, {
				method: 'PATCH',
				body: JSON.stringify(body)
			})
		},
		async deleteSavedView(viewId) {
			await apiFetch<unknown>(`/api/v1/views/${encodeURIComponent(viewId)}`, { method: 'DELETE' })
		},
		async updateCycle(cycleId, body) {
			return apiFetch<CycleDto>(`/api/v1/cycles/${encodeURIComponent(cycleId)}`, {
				method: 'PATCH',
				body: JSON.stringify(body)
			})
		},
		async previewCycleCompletion(cycleId, rolloverMode) {
			const qs = rolloverMode ? `?rolloverMode=${encodeURIComponent(rolloverMode)}` : ''
			return apiFetch<CycleCompletionPreviewDto>(
				`/api/v1/cycles/${encodeURIComponent(cycleId)}/completion-preview${qs}`
			)
		},
		async completeCycle(cycleId, body) {
			return apiFetch<CycleCompletionResultDto>(`/api/v1/cycles/${encodeURIComponent(cycleId)}/complete`, {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async listEntityLinks(type, id) {
			const res = await apiFetch<{ data: EntityLinkDto[] }>(
				`/api/v1/graph/links?type=${encodeURIComponent(type)}&id=${encodeURIComponent(id)}`
			)
			return res.data
		},
		async createEntityLink(body) {
			return apiFetch<EntityLinkDto>('/api/v1/graph/links', {
				method: 'POST',
				headers: { 'idempotency-key': generateUuidV7() },
				body: JSON.stringify(body)
			})
		},
		async deleteEntityLink(linkId) {
			await apiFetch<unknown>(`/api/v1/graph/links/${encodeURIComponent(linkId)}`, { method: 'DELETE' })
		},
		async peekEntity(type, id) {
			try {
				return await apiFetch<PeekCardDto>(
					`/api/v1/graph/peek?type=${encodeURIComponent(type)}&id=${encodeURIComponent(id)}`
				)
			} catch (err) {
				// Hidden entities (visibility-scoped) surface as 404 — the peek card
				// renders a privacy-safe "no access" tile instead of an error.
				if ((err as { status?: number }).status === 404) return null
				throw err
			}
		},
		async listTeamspaces() {
			const res = await apiFetch<{ data: TeamspaceDto[] }>('/api/v1/teamspaces')
			return res.data
		},
		async createTeamspace(body) {
			return apiFetch<TeamspaceDto>('/api/v1/teamspaces', {
				method: 'POST',
				headers: { 'idempotency-key': generateUuidV7() },
				body: JSON.stringify(body)
			})
		},
		async updateTeamspace(id, body) {
			return apiFetch<TeamspaceDto>(`/api/v1/teamspaces/${encodeURIComponent(id)}`, {
				method: 'PATCH',
				body: JSON.stringify(body)
			})
		},
		async archiveTeamspace(id, version) {
			const q = version !== undefined ? `?version=${version}` : ''
			await apiFetch(`/api/v1/teamspaces/${encodeURIComponent(id)}${q}`, { method: 'DELETE' })
		},
		async listTeamspaceMembers(id) {
			const res = await apiFetch<{ data: TeamspaceMemberDto[] }>(
				`/api/v1/teamspaces/${encodeURIComponent(id)}/members`
			)
			return res.data
		},
		async addTeamspaceMember(id, body) {
			return apiFetch<TeamspaceMemberDto>(`/api/v1/teamspaces/${encodeURIComponent(id)}/members`, {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async removeTeamspaceMember(id, userId) {
			await apiFetch(`/api/v1/teamspaces/${encodeURIComponent(id)}/members/${encodeURIComponent(userId)}`, {
				method: 'DELETE'
			})
		},
		async listSyncedBlocks() {
			const res = await apiFetch<{ data: DocSyncedBlockDto[] }>('/api/v1/docs/synced-blocks')
			return res.data
		},
		async createSyncedBlock(body) {
			return apiFetch<DocSyncedBlockDto>('/api/v1/docs/synced-blocks', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async getSyncedBlock(id) {
			return apiFetch<DocSyncedBlockDto>(`/api/v1/docs/synced-blocks/${encodeURIComponent(id)}`)
		},
		async updateSyncedBlock(id, body) {
			return apiFetch<DocSyncedBlockDto>(`/api/v1/docs/synced-blocks/${encodeURIComponent(id)}`, {
				method: 'PATCH',
				body: JSON.stringify(body)
			})
		},
		async issueSyncedBlockCollabTicket(id) {
			return apiFetch<CollabTicketResponse>(
				`/api/v1/docs/synced-blocks/${encodeURIComponent(id)}/collab-ticket`,
				{ method: 'POST' }
			)
		},
		async listDocSuggestions(pageId) {
			const res = await apiFetch<{ data: DocSuggestionDto[] }>(
				`/api/v1/docs/${encodeURIComponent(pageId)}/suggestions`
			)
			return res.data
		},
		async proposeDocSuggestion(pageId, body) {
			return apiFetch<DocSuggestionDto>(`/api/v1/docs/${encodeURIComponent(pageId)}/suggestions`, {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async decideDocSuggestion(pageId, groupId, decision) {
			return apiFetch<DocSuggestionDto>(
				`/api/v1/docs/${encodeURIComponent(pageId)}/suggestions/${encodeURIComponent(groupId)}/decision`,
				{ method: 'POST', body: JSON.stringify({ decision }) }
			)
		},
		async decideAllDocSuggestions(pageId, decision) {
			return apiFetch<{ readonly updatedCount: number }>(
				`/api/v1/docs/${encodeURIComponent(pageId)}/suggestions/decide-all`,
				{ method: 'POST', body: JSON.stringify({ decision }) }
			)
		},
		async getDocVerification(pageId) {
			const res = await apiFetch<{ verification: DocVerificationDto | null }>(
				`/api/v1/docs/${encodeURIComponent(pageId)}/verification`
			)
			return res.verification
		},
		async setDocVerification(pageId, body) {
			return apiFetch<DocVerificationDto>(`/api/v1/docs/${encodeURIComponent(pageId)}/verification`, {
				method: 'PUT',
				body: JSON.stringify(body)
			})
		},
		async clearDocVerification(pageId) {
			await apiFetch(`/api/v1/docs/${encodeURIComponent(pageId)}/verification`, { method: 'DELETE' })
		},
		async getDocPublicShare(pageId) {
			const res = await apiFetch<{ share: DocPublicShareDto | null }>(
				`/api/v1/docs/${encodeURIComponent(pageId)}/public-share`
			)
			return res.share
		},
		async upsertDocPublicShare(pageId, body) {
			return apiFetch<DocPublicShareDto>(`/api/v1/docs/${encodeURIComponent(pageId)}/public-share`, {
				method: 'PUT',
				body: JSON.stringify(body)
			})
		},
		async revokeDocPublicShare(pageId) {
			await apiFetch(`/api/v1/docs/${encodeURIComponent(pageId)}/public-share`, { method: 'DELETE' })
		},
		async exportDocHtml(pageId, print = false) {
			const format = print ? 'pdf-html' : 'html'
			return apiFetch<DocExportHtmlResponse>(
				`/api/v1/docs/${encodeURIComponent(pageId)}/export?format=${format}`
			)
		},
		async exportDocDocx(pageId) {
			const url = `${API_BASE}/api/v1/docs/${encodeURIComponent(pageId)}/export?format=docx`
			const res = await fetch(url, {
				method: 'GET',
				credentials: 'include',
				headers: { 'x-workspace-id': workspaceId }
			})
			if (!res.ok) {
				throw new Error(`Export DOCX failed (${res.status})`)
			}
			return res.blob()
		},
		async exportDocZip(pageId, includeChildrenOrOpts = true) {
			const includeChildren =
				typeof includeChildrenOrOpts === 'boolean'
					? includeChildrenOrOpts
					: (includeChildrenOrOpts.includeChildren ?? true)
			const includeAssets =
				typeof includeChildrenOrOpts === 'boolean' ? false : (includeChildrenOrOpts.includeAssets ?? false)
			const params = new URLSearchParams({ format: 'zip' })
			if (includeChildren) params.set('includeChildren', 'true')
			if (includeAssets) params.set('includeAssets', 'true')
			const url = `${API_BASE}/api/v1/docs/${encodeURIComponent(pageId)}/export?${params.toString()}`
			const res = await fetch(url, {
				method: 'GET',
				credentials: 'include',
				headers: { 'x-workspace-id': workspaceId }
			})
			if (!res.ok) {
				throw new Error(`Export ZIP failed (${res.status})`)
			}
			return res.blob()
		},
		async unfurlBookmark(url) {
			return apiFetch<BookmarkMetadataDto>('/api/v1/docs/bookmarks/unfurl', {
				method: 'POST',
				body: JSON.stringify({ url })
			})
		},
		async triggerDocButton(pageId, body) {
			await apiFetch(`/api/v1/docs/${encodeURIComponent(pageId)}/button-trigger`, {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async listDocDatabases() {
			const res = await apiFetch<{ data: DocDatabaseDto[] }>('/api/v1/docs/databases')
			return res.data ?? []
		},
		async getDocDatabaseDetail(databaseId) {
			return apiFetch<DocDatabaseDetailDto>(`/api/v1/docs/databases/${encodeURIComponent(databaseId)}`)
		},
		async importDocDatabaseRows(databaseId, body) {
			return apiFetch<ImportDocDatabaseRowsResultDto>(
				`/api/v1/docs/databases/${encodeURIComponent(databaseId)}/rows/import`,
				{
					method: 'POST',
					headers: { 'idempotency-key': generateUuidV7() },
					body: JSON.stringify(body)
				}
			)
		},
		async exportDocDatabaseRows(databaseId, format, viewId) {
			const suffix = viewId ? `&viewId=${encodeURIComponent(viewId)}` : ''
			const res = await api.request<string>({
				url: `/api/v1/docs/databases/${encodeURIComponent(databaseId)}/rows/export?format=${format}${suffix}`,
				method: 'GET',
				responseType: 'text',
				transformResponse: [(data: unknown) => (typeof data === 'string' ? data : String(data ?? ''))],
				headers: { 'x-workspace-id': workspaceId }
			})
			if (res.status >= 300) {
				throw new Error(`Export failed (${res.status})`)
			}
			return typeof res.data === 'string' ? res.data : String(res.data ?? '')
		},
		async ensureDocDatabaseRowPage(databaseId, rowId) {
			return apiFetch<{ pageId: string; created: boolean }>(
				`/api/v1/docs/databases/${encodeURIComponent(databaseId)}/rows/${encodeURIComponent(rowId)}/page`,
				{
					method: 'POST',
					headers: { 'idempotency-key': generateUuidV7() }
				}
			)
		},
		async getKnowledgeGraph(teamspaceId) {
			const qs = teamspaceId ? `?teamspaceId=${encodeURIComponent(teamspaceId)}` : ''
			return apiFetch<KnowledgeGraphResponse>(`/api/v1/graph/knowledge${qs}`)
		},
		async getMeetingsQuota() {
			return apiFetch<MeetingQuotaDto>('/api/v1/meetings/quota')
		},
		async getMeetingProviderConfig() {
			return apiFetch<MeetingProviderConfigDto>('/api/v1/meetings/provider')
		},
		async upsertMeetingProviderConfig(body) {
			return apiFetch<MeetingProviderConfigDto>('/api/v1/meetings/provider', {
				method: 'PUT',
				body: JSON.stringify(body)
			})
		},
		async listMeetings(filters) {
			const params = new URLSearchParams()
			if (filters?.status) params.set('status', filters.status)
			if (filters?.kind) params.set('kind', filters.kind)
			if (filters?.limit) params.set('limit', String(filters.limit))
			const qs = params.toString()
			const res = await apiFetch<{ meetings: MeetingDto[] }>(`/api/v1/meetings${qs ? `?${qs}` : ''}`)
			return res.meetings
		},
		async createMeeting(body) {
			return apiFetch<MeetingDto>('/api/v1/meetings', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async listMeetingBoards(id) {
			const res = await apiFetch<{ data: MeetingBoardDto[] }>(
				`/api/v1/meetings/${encodeURIComponent(id)}/boards`
			)
			return res.data
		},
		async createMeetingBoard(id, body: CreateMeetingBoardBody) {
			const res = await apiFetch<{ data: MeetingBoardDto }>(
				`/api/v1/meetings/${encodeURIComponent(id)}/boards`,
				{ method: 'POST', body: JSON.stringify(body) }
			)
			return res.data
		},
		async attachMeetingBoard(id, pageId) {
			const res = await apiFetch<{ data: MeetingBoardDto }>(
				`/api/v1/meetings/${encodeURIComponent(id)}/boards/attach`,
				{ method: 'POST', body: JSON.stringify({ pageId }) }
			)
			return res.data
		},
		async detachMeetingBoard(id, pageId) {
			await apiFetch<{ detached: boolean }>(
				`/api/v1/meetings/${encodeURIComponent(id)}/boards/${encodeURIComponent(pageId)}`,
				{ method: 'DELETE' }
			)
		},
		async getMeeting(id) {
			return apiFetch<MeetingDto>(`/api/v1/meetings/${encodeURIComponent(id)}`)
		},
		async updateMeeting(id, body) {
			return apiFetch<MeetingDto>(`/api/v1/meetings/${encodeURIComponent(id)}`, {
				method: 'PATCH',
				body: JSON.stringify(body)
			})
		},
		async cancelMeeting(id) {
			return apiFetch<{ readonly id: string; readonly status: string }>(
				`/api/v1/meetings/${encodeURIComponent(id)}`,
				{ method: 'DELETE' }
			)
		},
		async joinMeeting(id) {
			return apiFetch<MeetingJoinTokenDto>(`/api/v1/meetings/${encodeURIComponent(id)}/join`, {
				method: 'POST'
			})
		},
		async leaveMeeting(id) {
			return apiFetch<{ readonly left: boolean; readonly autoEnded: boolean }>(
				`/api/v1/meetings/${encodeURIComponent(id)}/leave`,
				{ method: 'POST' }
			)
		},
		async endMeeting(id) {
			return apiFetch<{ readonly id: string; readonly status: string }>(
				`/api/v1/meetings/${encodeURIComponent(id)}/end`,
				{ method: 'POST' }
			)
		},
		async applyMeetingControl(id, body) {
			return apiFetch<{ readonly applied: boolean }>(`/api/v1/meetings/${encodeURIComponent(id)}/controls`, {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async listMeetingWaitingRoom(id) {
			const res = await apiFetch<{ requests: MeetingGuestRequestDto[] }>(
				`/api/v1/meetings/${encodeURIComponent(id)}/waiting-room`
			)
			return res.requests
		},
		async admitMeetingGuest(id, requestId) {
			return apiFetch<MeetingGuestRequestDto>(
				`/api/v1/meetings/${encodeURIComponent(id)}/waiting-room/${encodeURIComponent(requestId)}/admit`,
				{ method: 'POST' }
			)
		},
		async denyMeetingGuest(id, requestId) {
			return apiFetch<MeetingGuestRequestDto>(
				`/api/v1/meetings/${encodeURIComponent(id)}/waiting-room/${encodeURIComponent(requestId)}/deny`,
				{ method: 'POST' }
			)
		},
		async listMeetingChat(id) {
			const res = await apiFetch<{ messages: MeetingChatMessageDto[] }>(
				`/api/v1/meetings/${encodeURIComponent(id)}/chat`
			)
			return res.messages
		},
		async postMeetingChat(id, bodyText, opts) {
			return apiFetch<MeetingChatMessageDto>(`/api/v1/meetings/${encodeURIComponent(id)}/chat`, {
				method: 'POST',
				body: JSON.stringify({
					bodyText,
					...(opts?.attachmentFileIds && opts.attachmentFileIds.length > 0
						? { attachmentFileIds: [...opts.attachmentFileIds] }
						: {})
				})
			})
		},
		async listCalendarConnections() {
			const res = await apiFetch<{ connections: CalendarConnectionDto[] }>(
				'/api/v1/meetings/calendar/connections'
			)
			return res.connections
		},
		async startCalendarConnect(provider, redirectUri) {
			return apiFetch<CalendarConnectStartResponseDto>(
				`/api/v1/meetings/calendar/connect/${encodeURIComponent(provider)}`,
				{ method: 'POST', body: JSON.stringify({ redirectUri }) }
			)
		},
		async completeCalendarConnect(provider, code, state) {
			const qs = new URLSearchParams({ code, state }).toString()
			return apiFetch<CalendarConnectionDto>(
				`/api/v1/meetings/calendar/callback/${encodeURIComponent(provider)}?${qs}`
			)
		},
		async disconnectCalendarConnection(id) {
			await apiFetch(`/api/v1/meetings/calendar/connections/${encodeURIComponent(id)}`, {
				method: 'DELETE'
			})
		},
		async syncCalendarConnection(id) {
			return apiFetch<{ readonly syncedEvents: number }>(
				`/api/v1/meetings/calendar/connections/${encodeURIComponent(id)}/sync`,
				{ method: 'POST' }
			)
		},
		async getMyProfile() {
			return apiFetch<UserProfileDto>('/api/v1/me/profile')
		},
		async updateMyProfile(body) {
			return apiFetch<UserProfileDto>('/api/v1/me/profile', {
				method: 'PATCH',
				body: JSON.stringify(body)
			})
		},
		async uploadMyAvatar(file, contentType) {
			const bytes =
				file instanceof Uint8Array
					? file
					: file instanceof ArrayBuffer
						? new Uint8Array(file)
						: new Uint8Array(await file.arrayBuffer())
			const res = await api.request({
				url: '/api/v1/me/avatar',
				method: 'PUT',
				headers: {
					'content-type':
						contentType ?? (file instanceof Blob && file.type ? file.type : 'application/octet-stream')
				},
				data: bytes
			})
			if (res.status < 200 || res.status >= 300) {
				const parsed =
					res.data && typeof res.data === 'object'
						? (res.data as { detail?: string; title?: string; code?: string })
						: undefined
				const msg = parsed?.detail ?? parsed?.title ?? `Avatar upload failed (${res.status})`
				const err = new Error(msg) as Error & { status?: number; code?: string }
				err.status = res.status
				if (parsed?.code) err.code = parsed.code
				throw err
			}
			return res.data as UserProfileDto
		},
		async deleteMyAvatar() {
			return apiFetch<UserProfileDto>('/api/v1/me/avatar', { method: 'DELETE' })
		}
	}
}

/**
 * Lazy-load offline preview seeding + TipTap/Yjs converters only when offline
 * preview mode is activated (§9.5), keeping the entry shell under budget (§21.4).
 */
export async function createPreviewWorkspace(
	storage?: ReplicaStorage,
	opts?: { readonly mode?: 'selfhost' | 'cloud' }
): Promise<BootstrappedWorkspace> {
	const mod = await import('./preview-workspace')
	return mod.createPreviewWorkspace(storage, opts)
}

interface SetupState {
	readonly needsSetup: boolean
	readonly mode: 'selfhost' | 'cloud'
}

async function fetchSetupState(): Promise<SetupState> {
	try {
		const statusRes = await api.get('/api/v1/setup/status')
		if (statusRes.status < 300) {
			const status = statusRes.data as { configured?: boolean; mode?: 'selfhost' | 'cloud' }
			return {
				needsSetup: status.configured === false,
				mode: status.mode === 'cloud' ? 'cloud' : 'selfhost'
			}
		}
	} catch {
		// Status probe failed — sign-in remains the safer fallback.
	}
	return { needsSetup: false, mode: 'selfhost' }
}

async function fetchSocialProviders(): Promise<readonly SocialProviderId[]> {
	try {
		const res = await api.get('/api/v1/auth/providers')
		if (res.status < 300) {
			const json = res.data as { providers?: readonly SocialProviderId[] }
			return Array.isArray(json.providers) ? json.providers : []
		}
	} catch {
		// Discovery failure falls back cleanly to email/password only.
	}
	return []
}

/**
 * Connect to live `/api/v1/workspaces/current` if authenticated. A 401 means
 * the api is reachable but has no session for us → hand the shell an auth
 * gate (first-run setup vs sign-in decided by setup/status + enabled OAuth
 * providers). A 200 with zero workspaces lands on onboarding instead of falling
 * into offline preview. Any network failure falls back to the offline-first
 * preview workspace without blocking.
 */
export async function bootstrapWorkspace(opts?: {
	readonly preferPreview?: boolean
	readonly onResume?: (() => void) | undefined
	readonly onChatSignal?: ((ev: { channelId: string; rev: number; lastMsgSeq: number }) => void) | undefined
	readonly onPresence?:
		| ((users: readonly { userId: string; status: 'online' | 'away'; lastSeenAt: number }[]) => void)
		| undefined
	readonly onTyping?: ((ev: { channelId: string; userId: string; until: number }) => void) | undefined
	readonly onDocPresence?: ((pages: readonly WsDocPresencePage[]) => void) | undefined
	readonly onDegradedPoll?: (() => void) | undefined
	readonly onLocalMessage?: ((message: Record<string, unknown>) => void) | undefined
}): Promise<BootResult> {
	if (opts?.preferPreview) return createPreviewWorkspace()
	try {
		const res = await api.get('/api/v1/workspaces/current')
		if (res.status === 401) {
			const [setupState, socialProviders] = await Promise.all([fetchSetupState(), fetchSocialProviders()])
			return { kind: 'auth', needsSetup: setupState.needsSetup, socialProviders }
		}
		if (res.status === 403 && (res.data as { code?: string } | null)?.code === 'account_suspended') {
			const body = res.data as { detail?: string; title?: string } | null
			return {
				kind: 'auth',
				needsSetup: false,
				socialProviders: [],
				authError: body?.detail ?? body?.title ?? 'Account has been suspended'
			}
		}
		if (res.status < 300) {
			const payload = res.data as {
				data: { id: string; slug: string; name: string; roleKey: string }[]
				// Older servers omit capabilities — default to allowing creation.
				capabilities?: { canCreateWorkspace?: boolean }
			}
			let userId = PREVIEW_USER_ID
			let userEmail = ''
			let userDisplayName = 'User'
			let userAvatarUrl: string | null = null
			const [sessionRes, profileRes, setupState] = await Promise.all([
				api.get('/api/auth/get-session').catch(() => null),
				api.get('/api/v1/me/profile').catch(() => null),
				fetchSetupState()
			])
			if (sessionRes && sessionRes.status < 300) {
				const sessionJson = sessionRes.data as {
					user?: { id?: string; email?: string; name?: string; image?: string | null }
				}
				if (sessionJson.user?.id) userId = sessionJson.user.id
				if (sessionJson.user?.email) userEmail = sessionJson.user.email
				if (sessionJson.user?.name) userDisplayName = sessionJson.user.name
				if (sessionJson.user?.image !== undefined) userAvatarUrl = sessionJson.user.image ?? null
			}
			// Prefer the live DB profile over Better Auth's 5-minute cookie cache so
			// newly uploaded or cleared avatars show up immediately on refresh.
			if (profileRes && profileRes.status >= 200 && profileRes.status < 300 && profileRes.data) {
				const profileJson = profileRes.data as Partial<UserProfileDto>
				if (profileJson.id) userId = profileJson.id
				if (profileJson.email) userEmail = profileJson.email
				if (profileJson.displayName) userDisplayName = profileJson.displayName
				if (profileJson.avatarUrl !== undefined) userAvatarUrl = profileJson.avatarUrl ?? null
			}

			// Multi-workspace: boot the stored selection when still a valid
			// membership, otherwise fall back to the first (server sorts by name).
			const activeId = resolveActiveWorkspaceId(payload.data)
			const workspace = payload.data.find((w) => w.id === activeId)
			if (!workspace) {
				return {
					kind: 'onboarding',
					needsSetup: setupState.needsSetup,
					canCreateWorkspace: payload.capabilities?.canCreateWorkspace ?? true,
					user: { id: userId, email: userEmail, name: userDisplayName }
				}
			}

			const baseBridge = createLiveApiBridge(workspace.id)
			const { attachAdvancedLiveApi } = await import('./tasks-advanced-bridge')
			const bridge = attachAdvancedLiveApi(baseBridge, workspace.id)
			if (userId === PREVIEW_USER_ID) {
				const members = await bridge.listMembers().catch(() => [])
				if (members[0]?.userId) userId = members[0].userId
				if (members[0]?.displayName) userDisplayName = members[0].displayName
			}

			const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
			const wsUrl = env.VITE_WS_URL ?? `${proto}//${window.location.host}/ws`
			const transport = new HttpSyncTransport({ baseUrl: API_BASE, workspaceId: workspace.id })
			const engine = new HuriroSyncEngine({
				workspaceId: workspace.id,
				currentUserId: userId,
				transport,
				wsUrl,
				// Browser signal sockets authenticate with the first-party session
				// cookie during upgrade; single-use realtime tickets are for native/API clients.
				useRealtimeTicket: false,
				onMutationRejected: (error) => {
					useUiStore.getState().pushToast({
						tone: 'danger',
						title: t('sync.mutation-rejected'),
						description: error
					})
				},
				onResume: opts?.onResume,
				onChatSignal: opts?.onChatSignal,
				onPresence: opts?.onPresence,
				onTyping: opts?.onTyping,
				onDocPresence: opts?.onDocPresence,
				onDegradedPoll: opts?.onDegradedPoll,
				onLocalMessage: opts?.onLocalMessage
			})
			await engine.bootstrap()
			return {
				engine,
				api: bridge,
				workspaceId: workspace.id,
				workspaceName: workspace.name,
				currentUserId: userId,
				userDisplayName,
				userAvatarUrl,
				isPreview: false,
				mode: setupState.mode,
				workspaces: payload.data,
				canCreateWorkspace: payload.capabilities?.canCreateWorkspace ?? true
			}
		}
	} catch {
		// Fall through to offline preview mode when backend is not running.
	}

	return createPreviewWorkspace()
}

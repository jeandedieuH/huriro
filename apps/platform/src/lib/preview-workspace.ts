/**
 * Offline-first preview replica & local API bridge (§9.5).
 * Lazy-loaded via dynamic `import('./preview-workspace')` so TipTap/Yjs/editor
 * stay out of the initial web shell bundle budget (<= 200 KB gzip).
 */
import type {
	AgentApprovalDto,
	AgentAuditExportResponse,
	AgentPrincipalDto,
	AiAssistantCitationDto,
	AiAssistantThreadDto,
	AiMailAssistResponse,
	AiProviderDto,
	AiScopedChatDigestResultDto,
	AiScopedCoverageDto,
	AiScopedDocEditResultDto,
	AiScopedDraftResultDto,
	AiScopedRequest,
	AiScopedResponse,
	AiScopedResultDto,
	AiScopedSubtasksResultDto,
	AiScopedTextResultDto,
	AutomationRuleDto,
	AutomationRunDto,
	AvailabilityWindowDto,
	BoardAiProposalResponse,
	BoardAiSummarizeResponse,
	CalendarConnectionDto,
	CapacityAllocationDto,
	ChatCanvasDto,
	ChatChannelBookmarkDto,
	ChatChannelCanvasResponse,
	ChatChannelDto,
	ChatChannelMemberDto,
	ChatDraftDto,
	ChatHuddleSessionDto,
	ChatMessageDto,
	ChatPinnedMessageDto,
	ChatPollDto,
	ChatSavedItemDto,
	ChatScheduledMessageDto,
	ChatSidebarSectionDto,
	ContactDto,
	ContactOrganizationDto,
	CreateAvailabilityWindowBody,
	CycleCompletionPreviewDto,
	CycleCompletionResultDto,
	CycleDailySnapshotDto,
	CycleDto,
	DocCommentDto,
	DocCoverGradient,
	DocHeadingDto,
	DocPageDetailDto,
	DocPageDto,
	DocPublicShareDto,
	DocSuggestionDto,
	DocSyncedBlockDto,
	DocVerificationDto,
	DocVersionDto,
	EmailPipelineStatusDto,
	EnsureChannelCanvasBody,
	EntityLinkDto,
	FileDto,
	GithubInstallationDto,
	ImportDocDatabaseRowsResultDto,
	ImportJobDto,
	InitiativeDto,
	IntakeConfigDto,
	IntakeFormDto,
	IntakeRequestDto,
	IntakeSlaPolicyDto,
	IntakeSlaStatusDto,
	KnowledgeGraphResponse,
	LabelDto,
	MailAccountDto,
	MailConversationDto,
	MailConversationEventDto,
	MailDraftDto,
	MailIdentityDto,
	MailInboxDto,
	MailMacroDto,
	MailMessageDto,
	MailNoteDto,
	MailRoutingConfigDto,
	MailSlaPolicyDto,
	MailTagDto,
	MailTemplateDto,
	MeetingChatMessageDto,
	MeetingDto,
	MeetingGuestRequestDto,
	MeetingProviderConfigDto,
	MoveTaskPreviewDto,
	NotificationDto,
	NotificationPreferencesDto,
	PlaneImportPayload,
	ProjectAnalyticsDto,
	ProjectDto,
	ProjectLabelLinkDto,
	ProjectMilestoneDto,
	ProjectModuleDetailDto,
	ProjectModuleDto,
	ProjectOverviewDto,
	ProjectPageLinkDto,
	ProjectPageSummaryDto,
	ProjectPropertyDto,
	ProjectReleaseDto,
	ProjectStatusDto,
	ProjectTaskTypeDto,
	ProjectTemplateDto,
	ProjectTemplateInstantiateResultDto,
	ProjectUpdateDto,
	RetentionHoldDto,
	RetireStatusResponse,
	RoadmapPublicationDto,
	SavedReportDto,
	SavedReportRunDto,
	SavedViewDto,
	ScimTokenDto,
	SearchHitDto,
	SendTestEmailResponse,
	SsoProviderDto,
	TaskActivityDto,
	TaskAttachmentDto,
	TaskCommentDto,
	TaskDto,
	TaskGithubLinkDto,
	TaskLinkDto,
	TaskPageSummaryDto,
	TaskRecurrenceDto,
	TaskRecurrenceExceptionDto,
	TaskRecurrenceOccurrenceDto,
	TaskRelationDto,
	TaskSubscriptionDto,
	TaskTemplateDto,
	TaskTemplateInstantiateResultDto,
	TaskWorklogDto,
	TeamspaceDto,
	TeamspaceMemberDto,
	UpdateAvailabilityWindowBody,
	UpdateMyAvailabilityBody,
	UserAvailabilityDto,
	UserGroupDto,
	UserWorkspaceProfileDto,
	WebhookDeliveryDto,
	WebhookEndpointDto,
	WebPushSubscriptionDto,
	WorkspaceEmojiDto,
	WorkspaceExportDto
} from '@huriro/contracts'
import { taskWebHref } from '@huriro/contracts/task-links'
import {
	buildReleaseChangelog,
	computeAnalyticsAggregate,
	computeBlockedTaskIds,
	computeCapacityReport,
	computeDmKey,
	computeModuleDrilldowns,
	computeModuleProgress,
	computeMoveClearPlan,
	computeProgress,
	computeWorklogDurationSeconds,
	DEFAULT_INTAKE_CONFIG,
	databaseRowsToCsv,
	databaseRowsToJson,
	evaluateIntakeSla,
	extractRichLinks,
	generateKeyBetween,
	getBuiltinDatabaseTemplate,
	getStarterKit,
	isTaskOverdue,
	isValidIanaTimezone,
	isValidIsoCalendarDate,
	nextRecurrenceOccurrence,
	normalizeIntakeConfig,
	normalizeRecurrenceRule,
	normalizeRoadmapFieldAllowlist,
	normalizeWorkingHours,
	parseSearchQuery,
	planRecurrenceSweep,
	previewTypeConversion,
	projectPublicRoadmap,
	resolveEffectiveAvailability,
	resolveMediaTierEntitlement,
	validatePropertyValues,
	validateWorkingHours
} from '@huriro/domain'
import {
	applyAllSuggestionsDecisionToYDoc,
	applySuggestionDecisionToYDoc,
	diffVersionText,
	extractDocumentContent,
	extractSuggestionsFromYDoc,
	getBuiltinDocTemplate,
	getChannelCanvasTemplate,
	markdownToProseMirrorJson,
	proposeSuggestionOnYDoc,
	proseMirrorJsonToSafeHtml,
	prosemirrorJsonToYDoc,
	renderStandaloneHtmlDocument,
	ydocToMarkdown,
	ydocToProseMirrorJson
} from '@huriro/editor'
import {
	generateUuidV7,
	HuriroSyncEngine,
	MemoryReplicaStorage,
	type ReplicaStorage
} from '@huriro/sync-client'
import {
	applyBoardTemplate,
	boardToSvg,
	createElement,
	createEmptyBoardState,
	createEmptyBoardYDoc,
	extractBoardText,
	getBuiltinBoardTemplate,
	listBoardElements,
	replaceBoardContent
} from '@huriro/whiteboard'
import * as Y from 'yjs'
import {
	type AgentApiKeyDto,
	type BootstrappedWorkspace,
	type CreatedApiKeyDto,
	PREVIEW_PROJECT_ENG_ID,
	PREVIEW_PROJECT_SEC_ID,
	PREVIEW_USER_ID,
	PREVIEW_WORKSPACE_ID,
	type ResourceAclItemDto,
	type TaskApiBridge,
	type WorkspaceMemberSummary
} from './api-bridge'

function toMutableWorkingHours(raw: unknown, timezone: string): UserAvailabilityDto['workingHours'] {
	const normalized = normalizeWorkingHours(raw, timezone)
	return {
		enabled: normalized.enabled,
		timezone: normalized.timezone,
		days: {
			mon: [...normalized.days.mon],
			tue: [...normalized.days.tue],
			wed: [...normalized.days.wed],
			thu: [...normalized.days.thu],
			fri: [...normalized.days.fri],
			sat: [...normalized.days.sat],
			sun: [...normalized.days.sun]
		}
	}
}

function syncPreviewOwnerAvailability(
	engine: HuriroSyncEngine,
	windows: readonly AvailabilityWindowDto[],
	now: string,
	chatStatus?: Pick<UserWorkspaceProfileDto, 'statusEmoji' | 'statusText' | 'statusExpiresAt' | 'dndUntil'>
): void {
	const existing = engine.collections.userAvailability.get(PREVIEW_USER_ID)
	if (!existing) return
	const nextProfile = {
		...existing,
		...(chatStatus
			? {
					statusEmoji: chatStatus.statusEmoji,
					statusText: chatStatus.statusText,
					statusExpiresAt: chatStatus.statusExpiresAt,
					dndUntil: chatStatus.dndUntil
				}
			: {}),
		version: existing.version + 1,
		updatedAt: now
	}
	const resolved = resolveEffectiveAvailability({
		profile: nextProfile,
		windows,
		livePresence: 'online',
		nowUtcIso: now
	})
	engine.collections.userAvailabilityManaged.upsertMany(
		[
			{
				...nextProfile,
				effectiveState: resolved.state,
				isRoutable: resolved.isRoutable,
				isAcceptingNotifications: resolved.isAcceptingNotifications,
				nextAvailableAt: resolved.nextAvailableAt,
				delegateUserId: resolved.delegateUserId,
				windows: windows.filter((w) => Date.parse(w.endsAt) > Date.parse(now))
			}
		],
		{ force: true }
	)
}

export function createPreviewSeedSnapshot() {
	const now = '2026-11-22T12:00:00Z'
	const statusBacklogId = '0190a0b1-0000-7000-8000-000000000101'
	const statusTodoId = '0190a0b1-0000-7000-8000-000000000102'
	const statusProgressId = '0190a0b1-0000-7000-8000-000000000103'
	const statusDoneId = '0190a0b1-0000-7000-8000-000000000104'
	const secTodoId = '0190a0b1-0000-7000-8000-000000000105'
	const secDoneId = '0190a0b1-0000-7000-8000-000000000106'
	const engDefaultTypeId = '0190a0b1-0000-7000-8000-000000000901'
	const engBugTypeId = '0190a0b1-0000-7000-8000-000000000902'
	const secDefaultTypeId = '0190a0b1-0000-7000-8000-000000000903'
	const severityPropertyId = '0190a0b1-0000-7000-8000-000000000911'
	const stepsPropertyId = '0190a0b1-0000-7000-8000-000000000912'
	const summaryPropertyId = '0190a0b1-0000-7000-8000-000000000913'

	const projects: ProjectDto[] = [
		{
			id: PREVIEW_PROJECT_ENG_ID,
			workspaceId: PREVIEW_WORKSPACE_ID,
			key: 'ENG',
			name: 'Engineering',
			description: 'Core platform & offline-first sync architecture',
			visibility: 'workspace',
			position: 'F',
			archivedAt: null,
			triageEnabled: false,
			cycleEnabled: false,
			cycleDurationDays: 14,
			cycleCooldownDays: 0,
			cycleAutoRolloverMode: 'next_cycle',
			cycleStartWeekday: 1,
			leadUserId: null,
			icon: null,
			cover: null,
			timezone: null,
			goal: '',
			estimatePreset: 'numeric',
			labelsRestricted: false,
			features: {
				overview: true,
				tasks: true,
				views: true,
				pages: true,
				cycles: false,
				modules: true,
				milestones: false,
				intake: false,
				updates: false
			},
			featuresVersion: 1,
			createdBy: PREVIEW_USER_ID,
			createdAt: now,
			updatedAt: now,
			version: 1
		},
		{
			id: PREVIEW_PROJECT_SEC_ID,
			workspaceId: PREVIEW_WORKSPACE_ID,
			key: 'SEC',
			name: 'Security',
			description: 'Tenant isolation, RLS enforcement, and key rotation',
			visibility: 'private',
			position: 'V',
			archivedAt: null,
			triageEnabled: false,
			cycleEnabled: false,
			cycleDurationDays: 14,
			cycleCooldownDays: 0,
			cycleAutoRolloverMode: 'next_cycle',
			cycleStartWeekday: 1,
			leadUserId: null,
			icon: null,
			cover: null,
			timezone: null,
			goal: '',
			estimatePreset: 'numeric',
			labelsRestricted: false,
			features: {
				overview: true,
				tasks: true,
				views: true,
				pages: true,
				cycles: false,
				modules: true,
				milestones: false,
				intake: false,
				updates: false
			},
			featuresVersion: 1,
			createdBy: PREVIEW_USER_ID,
			createdAt: now,
			updatedAt: now,
			version: 1
		}
	]

	const projectStatuses: ProjectStatusDto[] = [
		{
			id: statusBacklogId,
			workspaceId: PREVIEW_WORKSPACE_ID,
			projectId: PREVIEW_PROJECT_ENG_ID,
			name: 'Backlog',
			category: 'backlog',
			color: 'neutral',
			position: 'D',
			isDefault: false,
			createdAt: now,
			updatedAt: now,
			version: 1
		},
		{
			id: statusTodoId,
			workspaceId: PREVIEW_WORKSPACE_ID,
			projectId: PREVIEW_PROJECT_ENG_ID,
			name: 'Todo',
			category: 'unstarted',
			color: 'info',
			position: 'F',
			isDefault: true,
			createdAt: now,
			updatedAt: now,
			version: 1
		},
		{
			id: statusProgressId,
			workspaceId: PREVIEW_WORKSPACE_ID,
			projectId: PREVIEW_PROJECT_ENG_ID,
			name: 'In Progress',
			category: 'started',
			color: 'warning',
			position: 'V',
			isDefault: false,
			createdAt: now,
			updatedAt: now,
			version: 1
		},
		{
			id: statusDoneId,
			workspaceId: PREVIEW_WORKSPACE_ID,
			projectId: PREVIEW_PROJECT_ENG_ID,
			name: 'Done',
			category: 'completed',
			color: 'success',
			position: 'l',
			isDefault: false,
			createdAt: now,
			updatedAt: now,
			version: 1
		},
		{
			id: secTodoId,
			workspaceId: PREVIEW_WORKSPACE_ID,
			projectId: PREVIEW_PROJECT_SEC_ID,
			name: 'Todo',
			category: 'unstarted',
			color: 'info',
			position: 'F',
			isDefault: true,
			createdAt: now,
			updatedAt: now,
			version: 1
		},
		{
			id: secDoneId,
			workspaceId: PREVIEW_WORKSPACE_ID,
			projectId: PREVIEW_PROJECT_SEC_ID,
			name: 'Done',
			category: 'completed',
			color: 'success',
			position: 'V',
			isDefault: false,
			createdAt: now,
			updatedAt: now,
			version: 1
		}
	]

	const tasks = [
		{
			id: '0190a0b1-0000-7000-8000-000000000201',
			workspaceId: PREVIEW_WORKSPACE_ID,
			projectId: PREVIEW_PROJECT_ENG_ID,
			projectKey: 'ENG',
			number: 1,
			identifier: 'ENG-1',
			parentId: null,
			cycleId: null,
			milestoneId: null,
			title: 'Enforce contiguous cursor allocation on write commit',
			description: null,
			descriptionText: 'Allocate change_log cursors after domain and audit writes finish.',
			statusId: statusProgressId,
			priority: 4,
			assigneeType: 'user' as const,
			assigneeId: PREVIEW_USER_ID,
			creatorId: PREVIEW_USER_ID,
			position: 'F',
			startDate: '2026-11-20',
			dueDate: '2026-11-23',
			estimate: 3,
			triageStatus: 'none' as const,
			triageSnoozedUntil: null,
			triageDeclinedReason: null,
			sourceKind: 'manual' as const,
			closedAt: null,
			labelIds: ['0190a0b1-0000-7000-8000-000000000301'],
			moduleIds: ['0190a0b1-0000-7000-8000-000000000801'],
			createdAt: now,
			updatedAt: now,
			deletedAt: null,
			version: 1
		},
		{
			id: '0190a0b1-0000-7000-8000-000000000202',
			workspaceId: PREVIEW_WORKSPACE_ID,
			projectId: PREVIEW_PROJECT_ENG_ID,
			projectKey: 'ENG',
			number: 2,
			identifier: 'ENG-2',
			parentId: null,
			cycleId: null,
			milestoneId: null,
			title: 'Wire fractional index rebalancing at 64-character depth',
			description: null,
			descriptionText: 'Preserve sorted order cleanly across concurrent board moves.',
			statusId: statusTodoId,
			priority: 3,
			assigneeType: 'user' as const,
			assigneeId: PREVIEW_USER_ID,
			creatorId: PREVIEW_USER_ID,
			position: 'V',
			startDate: '2026-11-24',
			dueDate: '2026-11-27',
			estimate: 2,
			triageStatus: 'none' as const,
			triageSnoozedUntil: null,
			triageDeclinedReason: null,
			sourceKind: 'manual' as const,
			closedAt: null,
			labelIds: [],
			moduleIds: ['0190a0b1-0000-7000-8000-000000000801'],
			createdAt: now,
			updatedAt: now,
			deletedAt: null,
			version: 1
		},
		{
			id: '0190a0b1-0000-7000-8000-000000000203',
			workspaceId: PREVIEW_WORKSPACE_ID,
			projectId: PREVIEW_PROJECT_ENG_ID,
			projectKey: 'ENG',
			number: 3,
			identifier: 'ENG-3',
			parentId: null,
			cycleId: null,
			milestoneId: null,
			title: 'Implement OPFS replica storage with IndexedDB fallback',
			description: null,
			descriptionText: 'Keep 5,000 offline mutations durable across tab reloads.',
			statusId: statusDoneId,
			priority: 2,
			assigneeType: null,
			assigneeId: null,
			creatorId: PREVIEW_USER_ID,
			position: 'F',
			startDate: null,
			dueDate: null,
			estimate: 5,
			triageStatus: 'none' as const,
			triageSnoozedUntil: null,
			triageDeclinedReason: null,
			sourceKind: 'manual' as const,
			closedAt: now,
			labelIds: [],
			createdAt: now,
			updatedAt: now,
			deletedAt: null,
			version: 1
		},
		{
			id: '0190a0b1-0000-7000-8000-000000000204',
			workspaceId: PREVIEW_WORKSPACE_ID,
			projectId: PREVIEW_PROJECT_SEC_ID,
			projectKey: 'SEC',
			number: 1,
			identifier: 'SEC-1',
			parentId: null,
			cycleId: null,
			milestoneId: null,
			title: 'Audit FORCE ROW LEVEL SECURITY across M1 tables',
			description: null,
			descriptionText: 'Verify private project ACL isolation and cross-tenant deny paths.',
			statusId: secTodoId,
			priority: 4,
			assigneeType: 'user' as const,
			assigneeId: PREVIEW_USER_ID,
			creatorId: PREVIEW_USER_ID,
			position: 'F',
			startDate: '2026-11-22',
			dueDate: '2026-11-25',
			estimate: 3,
			triageStatus: 'none' as const,
			triageSnoozedUntil: null,
			triageDeclinedReason: null,
			sourceKind: 'manual' as const,
			closedAt: null,
			labelIds: [],
			createdAt: now,
			updatedAt: now,
			deletedAt: null,
			version: 1
		}
	]

	const projectModules: ProjectModuleDto[] = [
		{
			id: '0190a0b1-0000-7000-8000-000000000801',
			workspaceId: PREVIEW_WORKSPACE_ID,
			projectId: PREVIEW_PROJECT_ENG_ID,
			name: 'Offline onboarding',
			description: 'Make the first offline session effortless.',
			status: 'in_progress',
			leadUserId: PREVIEW_USER_ID,
			memberIds: [PREVIEW_USER_ID],
			startDate: '2026-11-18',
			endDate: '2026-12-10',
			archivedAt: null,
			links: [{ title: 'Spec', url: 'https://example.com/offline-onboarding' }],
			position: 'F',
			createdBy: PREVIEW_USER_ID,
			createdAt: now,
			updatedAt: now,
			version: 1
		},
		{
			id: '0190a0b1-0000-7000-8000-000000000802',
			workspaceId: PREVIEW_WORKSPACE_ID,
			projectId: PREVIEW_PROJECT_ENG_ID,
			name: 'Beta polish',
			description: 'Stabilize preview and shipped workflows.',
			status: 'planned',
			leadUserId: null,
			memberIds: [],
			startDate: null,
			endDate: null,
			archivedAt: null,
			links: [],
			position: 'V',
			createdBy: PREVIEW_USER_ID,
			createdAt: now,
			updatedAt: now,
			version: 1
		}
	]

	const initiatives: InitiativeDto[] = [
		{
			id: '0190a0b1-0000-7000-8000-000000000701',
			workspaceId: PREVIEW_WORKSPACE_ID,
			name: 'Offline-first launch',
			description: null,
			descriptionText: 'Ship the local-first workspace foundation.',
			health: 'on_track',
			ownerId: PREVIEW_USER_ID,
			targetDate: '2026-12-04',
			position: 'F',
			projectIds: [PREVIEW_PROJECT_ENG_ID],
			createdAt: now,
			updatedAt: now,
			version: 1
		}
	]

	const projectMilestones: ProjectMilestoneDto[] = [
		{
			id: '0190a0b1-0000-7000-8000-000000000702',
			workspaceId: PREVIEW_WORKSPACE_ID,
			projectId: PREVIEW_PROJECT_ENG_ID,
			name: 'Sync preview complete',
			description: 'Timeline and offline mutation demo checkpoint',
			targetDate: '2026-11-26',
			status: 'planned',
			position: 'F',
			createdAt: now,
			updatedAt: now,
			version: 1
		}
	]

	const taskRelations: TaskRelationDto[] = [
		{
			id: '0190a0b1-0000-7000-8000-000000000703',
			workspaceId: PREVIEW_WORKSPACE_ID,
			sourceTaskId: tasks[0]?.id ?? '',
			targetTaskId: tasks[1]?.id ?? '',
			kind: 'blocks',
			createdBy: PREVIEW_USER_ID,
			createdAt: now
		}
	]

	const projectUpdates: ProjectUpdateDto[] = [
		{
			id: '0190a0b1-0000-7000-8000-000000000704',
			workspaceId: PREVIEW_WORKSPACE_ID,
			projectId: PREVIEW_PROJECT_ENG_ID,
			health: 'on_track',
			body: null,
			bodyText: 'Offline replication is green in preview.',
			completedTasks: 1,
			totalTasks: 3,
			scopeChange: 0,
			createdBy: PREVIEW_USER_ID,
			createdAt: now,
			updatedAt: now,
			version: 1
		}
	]

	const notifications: NotificationDto[] = [
		{
			id: '0190a0b1-0000-7000-8000-000000000401',
			workspaceId: PREVIEW_WORKSPACE_ID,
			recipientUserId: PREVIEW_USER_ID,
			actorType: 'user',
			actorId: PREVIEW_USER_ID,
			kind: 'task.assigned',
			entityType: 'task',
			entityId: tasks[0]?.id ?? '',
			title: 'Assigned ENG-1: Enforce contiguous cursor allocation on write commit',
			body: 'Priority set to Urgent',
			metadata: {},
			readAt: null,
			archivedAt: null,
			createdAt: now
		}
	]

	const PREVIEW_TEAMSPACE_ENG_ID = '0190a0b1-0000-7000-8000-000000000680'
	const teamspaces: TeamspaceDto[] = [
		{
			id: PREVIEW_TEAMSPACE_ENG_ID,
			workspaceId: PREVIEW_WORKSPACE_ID,
			name: 'Engineering',
			slug: 'engineering',
			icon: '⚙️',
			description: 'Core architecture, specs, and operational runbooks.',
			visibility: 'open',
			// Open teamspaces are readable workspace-wide by default; editing comes
			// from membership. A workspace-write default ACL would intentionally
			// override that, so the demo seed keeps the default empty.
			defaultAcl: [],
			position: 'F',
			archivedAt: null,
			createdBy: PREVIEW_USER_ID,
			createdAt: now,
			updatedAt: now,
			version: 1
		}
	]

	const docRootId = '0190a0b1-0000-7000-8000-000000000601'
	const docRfcId = '0190a0b1-0000-7000-8000-000000000602'
	const docSecId = '0190a0b1-0000-7000-8000-000000000603'
	const docBoardId = '0190a0b1-0000-7000-8000-000000000604'
	const docPages: DocPageDto[] = [
		{
			id: docRootId,
			workspaceId: PREVIEW_WORKSPACE_ID,
			parentId: null,
			teamspaceId: PREVIEW_TEAMSPACE_ENG_ID,
			path: docRootId,
			depth: 0,
			slug: 'engineering-handbook',
			title: 'Engineering Handbook',
			icon: '📘',
			coverGradient: 'ocean',
			coverPositionY: 50,
			fontStyle: 'sans',
			fullWidth: false,
			smallText: false,
			isLocked: false,
			verificationStatus: 'verified',
			visibility: 'workspace',
			isTemplate: false,
			isFavorite: true,
			position: 'F',
			createdBy: PREVIEW_USER_ID,
			archivedAt: null,
			createdAt: now,
			updatedAt: now,
			version: 1,
			byteSize: 512
		},
		{
			id: docRfcId,
			workspaceId: PREVIEW_WORKSPACE_ID,
			parentId: docRootId,
			teamspaceId: PREVIEW_TEAMSPACE_ENG_ID,
			path: `${docRootId}/${docRfcId}`,
			depth: 1,
			slug: 'rfc-crdt-collab',
			title: 'RFC-008: CRDT Collaboration Architecture',
			icon: '⚡',
			visibility: 'workspace',
			isTemplate: false,
			isFavorite: false,
			position: 'F',
			createdBy: PREVIEW_USER_ID,
			archivedAt: null,
			createdAt: now,
			updatedAt: now,
			version: 1,
			byteSize: 768
		},
		{
			id: docSecId,
			workspaceId: PREVIEW_WORKSPACE_ID,
			parentId: null,
			teamspaceId: null,
			path: docSecId,
			depth: 0,
			slug: 'incident-runbook',
			title: 'Incident Response Runbook',
			icon: '🛡️',
			visibility: 'private',
			isTemplate: false,
			isFavorite: false,
			position: 'V',
			createdBy: PREVIEW_USER_ID,
			archivedAt: null,
			createdAt: now,
			updatedAt: now,
			version: 1,
			byteSize: 384
		},
		{
			id: docBoardId,
			workspaceId: PREVIEW_WORKSPACE_ID,
			parentId: docRootId,
			teamspaceId: PREVIEW_TEAMSPACE_ENG_ID,
			path: `${docRootId}/${docBoardId}`,
			depth: 1,
			slug: 'offline-onboarding-board',
			title: 'Offline onboarding whiteboard',
			icon: '🧭',
			visibility: 'workspace',
			pageKind: 'whiteboard',
			isTemplate: false,
			isFavorite: false,
			position: 'G',
			createdBy: PREVIEW_USER_ID,
			archivedAt: null,
			createdAt: now,
			updatedAt: now,
			version: 1,
			byteSize: 512
		}
	]

	const projectProperties: ProjectPropertyDto[] = [
		{
			id: severityPropertyId,
			workspaceId: PREVIEW_WORKSPACE_ID,
			projectId: PREVIEW_PROJECT_ENG_ID,
			name: 'Severity',
			description: 'Triage impact level',
			type: 'single_select',
			options: [
				{ id: 'low', name: 'Low', color: 'info' },
				{ id: 'high', name: 'High', color: 'danger' }
			],
			required: false,
			position: 'F',
			archivedAt: null,
			createdBy: PREVIEW_USER_ID,
			createdAt: now,
			updatedAt: now,
			version: 1
		},
		{
			id: stepsPropertyId,
			workspaceId: PREVIEW_WORKSPACE_ID,
			projectId: PREVIEW_PROJECT_ENG_ID,
			name: 'Steps',
			description: 'Reproduction steps count',
			type: 'number',
			options: [],
			required: false,
			position: 'V',
			archivedAt: null,
			createdBy: PREVIEW_USER_ID,
			createdAt: now,
			updatedAt: now,
			version: 1
		},
		{
			id: summaryPropertyId,
			workspaceId: PREVIEW_WORKSPACE_ID,
			projectId: PREVIEW_PROJECT_ENG_ID,
			name: 'Summary',
			description: 'Feature summary line',
			type: 'text',
			options: [],
			required: false,
			position: 'l',
			archivedAt: null,
			createdBy: PREVIEW_USER_ID,
			createdAt: now,
			updatedAt: now,
			version: 1
		}
	]

	const projectTaskTypes: ProjectTaskTypeDto[] = [
		{
			id: engDefaultTypeId,
			workspaceId: PREVIEW_WORKSPACE_ID,
			projectId: PREVIEW_PROJECT_ENG_ID,
			name: 'Task',
			description: 'Default work item',
			icon: null,
			color: 'neutral',
			isDefault: true,
			propertyIds: [summaryPropertyId],
			requiredPropertyIds: [],
			position: 'F',
			archivedAt: null,
			createdBy: PREVIEW_USER_ID,
			createdAt: now,
			updatedAt: now,
			version: 1
		},
		{
			id: engBugTypeId,
			workspaceId: PREVIEW_WORKSPACE_ID,
			projectId: PREVIEW_PROJECT_ENG_ID,
			name: 'Bug',
			description: 'Defect with severity and reproduction steps',
			icon: '??',
			color: 'danger',
			isDefault: false,
			propertyIds: [severityPropertyId, stepsPropertyId],
			requiredPropertyIds: [severityPropertyId],
			position: 'V',
			archivedAt: null,
			createdBy: PREVIEW_USER_ID,
			createdAt: now,
			updatedAt: now,
			version: 1
		},
		{
			id: secDefaultTypeId,
			workspaceId: PREVIEW_WORKSPACE_ID,
			projectId: PREVIEW_PROJECT_SEC_ID,
			name: 'Task',
			description: 'Default work item',
			icon: null,
			color: 'neutral',
			isDefault: true,
			propertyIds: [],
			requiredPropertyIds: [],
			position: 'F',
			archivedAt: null,
			createdBy: PREVIEW_USER_ID,
			createdAt: now,
			updatedAt: now,
			version: 1
		}
	]

	const taskTemplates: TaskTemplateDto[] = [
		{
			id: '0190a0b1-0000-7000-8000-000000000921',
			workspaceId: PREVIEW_WORKSPACE_ID,
			projectId: PREVIEW_PROJECT_ENG_ID,
			name: 'Bug template',
			description: 'Capture a bug with reproduction and expected outcome',
			definition: {
				title: 'Investigate bug',
				descriptionText: 'Describe the unexpected behavior.',
				priority: 2,
				typeId: engBugTypeId,
				propertyValues: { [severityPropertyId]: 'low', [stepsPropertyId]: 1 },
				subtasks: [
					{
						title: 'Write failing regression test',
						descriptionText: '',
						priority: 1,
						typeId: engDefaultTypeId,
						propertyValues: {},
						subtasks: []
					}
				]
			},
			archivedAt: null,
			createdBy: PREVIEW_USER_ID,
			createdAt: now,
			updatedAt: now,
			version: 1
		}
	]

	const taskRecurrences: TaskRecurrenceDto[] = [
		{
			id: '0190a0b1-0000-7000-8000-000000000951',
			workspaceId: PREVIEW_WORKSPACE_ID,
			projectId: PREVIEW_PROJECT_ENG_ID,
			name: 'Weekly standup notes',
			templateId: null,
			definition: {
				title: 'Publish weekly standup notes',
				descriptionText: 'Summarize shipped work and blockers.',
				priority: 1,
				typeId: engDefaultTypeId,
				propertyValues: {},
				subtasks: []
			},
			rule: { frequency: 'weekly', interval: 1, time: '09:00', weekdays: [1] },
			timezone: 'UTC',
			anchorDate: '2026-11-23',
			startsAt: '2026-11-23T09:00:00.000Z',
			endsAt: null,
			enabled: true,
			catchUp: 'latest',
			nextOccurrenceAt: '2026-11-23T09:00:00.000Z',
			lastGeneratedAt: null,
			createdBy: PREVIEW_USER_ID,
			createdAt: now,
			updatedAt: now,
			version: 1
		}
	]

	const projectReleases: ProjectReleaseDto[] = [
		{
			id: '0190a0b1-0000-7000-8000-000000000931',
			workspaceId: PREVIEW_WORKSPACE_ID,
			projectId: PREVIEW_PROJECT_ENG_ID,
			name: 'v1.0 Offline launch',
			description: 'First offline-capable release',
			status: 'in_progress',
			ownerUserId: PREVIEW_USER_ID,
			startDate: '2026-11-18',
			releaseDate: '2026-12-15',
			frozenAt: null,
			releasedAt: null,
			changelog: '',
			taskIds: ['0190a0b1-0000-7000-8000-000000000201', '0190a0b1-0000-7000-8000-000000000203'],
			createdBy: PREVIEW_USER_ID,
			createdAt: now,
			updatedAt: now,
			version: 1
		}
	]

	const intakeForms: IntakeFormDto[] = [
		{
			id: '0190a0b1-0000-7000-8000-000000000941',
			workspaceId: PREVIEW_WORKSPACE_ID,
			projectId: PREVIEW_PROJECT_ENG_ID,
			name: 'Support request',
			description: 'Report an issue to the engineering team',
			fields: [
				{ id: 'title', label: 'Summary', type: 'text', required: true, maxLength: 200 },
				{ id: 'email', label: 'Email', type: 'email', required: true },
				{ id: 'details', label: 'Details', type: 'textarea' }
			],
			enabled: true,
			expiresAt: null,
			revokedAt: null,
			submissionLimit: null,
			submissionsCount: 0,
			token: 'frm_preview_support_request',
			defaultStatusId: null,
			defaultAssigneeId: null,
			defaultLabelIds: [],
			reviewerUserIds: [],
			slaPolicyId: null,
			mailboxInboxId: null,
			createdBy: PREVIEW_USER_ID,
			createdAt: now,
			updatedAt: now,
			version: 1
		}
	]

	const userAvailability: UserAvailabilityDto[] = [
		{
			id: PREVIEW_USER_ID,
			userId: PREVIEW_USER_ID,
			displayName: 'Hagen (Owner)',
			handle: null,
			avatarUrl: null,
			manualState: 'auto',
			manualStateExpiresAt: null,
			effectiveState: 'available',
			statusEmoji: '💻',
			statusText: 'Shipping Chat v2',
			statusExpiresAt: null,
			dndUntil: null,
			workingHours: {
				enabled: false,
				timezone: 'UTC',
				days: { mon: [], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [] }
			},
			timezone: 'UTC',
			suppressNotificationsOffHours: false,
			allowUrgentOverride: true,
			withinWorkingHours: true,
			isRoutable: true,
			isAcceptingNotifications: true,
			nextAvailableAt: null,
			localTimeLabel: '12:15',
			delegateUserId: null,
			lastSeenAt: now,
			version: 1,
			windows: [],
			updatedAt: now
		},
		{
			id: '0190a0b1-0000-7000-8000-000000000003',
			userId: '0190a0b1-0000-7000-8000-000000000003',
			displayName: 'Ada Lovelace',
			handle: null,
			avatarUrl: null,
			manualState: 'busy',
			manualStateExpiresAt: null,
			effectiveState: 'busy',
			statusEmoji: '📐',
			statusText: 'Reviewing the RFC',
			statusExpiresAt: null,
			dndUntil: null,
			workingHours: {
				enabled: false,
				timezone: 'UTC',
				days: { mon: [], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [] }
			},
			timezone: 'UTC',
			suppressNotificationsOffHours: false,
			allowUrgentOverride: true,
			withinWorkingHours: true,
			isRoutable: true,
			isAcceptingNotifications: true,
			nextAvailableAt: null,
			localTimeLabel: '12:15',
			delegateUserId: null,
			lastSeenAt: now,
			version: 1,
			windows: [],
			updatedAt: now
		}
	]

	return {
		cursor: 1,
		serverTime: now,
		projects,
		projectStatuses,
		labels: [
			{
				id: '0190a0b1-0000-7000-8000-000000000301',
				workspaceId: PREVIEW_WORKSPACE_ID,
				name: 'sync-engine',
				color: 'info',
				createdAt: now,
				updatedAt: now,
				version: 1
			}
		],
		cycles: [],
		tasks,
		taskRelations,
		initiatives,
		projectMilestones,
		projectUpdates,
		savedViews: [
			{
				id: '0190a0b1-0000-7000-8000-000000000501',
				workspaceId: PREVIEW_WORKSPACE_ID,
				projectId: null,
				ownerUserId: PREVIEW_USER_ID,
				name: 'High Priority',
				layout: 'list' as const,
				filters: { priorities: [3] },
				sort: {},
				isShared: true,
				position: 'F',
				createdAt: now,
				updatedAt: now,
				version: 1
			}
		],
		projectModules,
		projectTaskTypes,
		projectProperties,
		taskTemplates,
		taskRecurrences,
		projectReleases,
		intakeForms,
		notifications,
		docPages,
		teamspaces,
		userAvailability
	}
}

function buildPreviewYDocState(markdown: string, seed: string) {
	const json = markdownToProseMirrorJson(markdown, seed)
	const ydoc = prosemirrorJsonToYDoc(json)
	const state = Y.encodeStateAsUpdate(ydoc)
	const stateVector = Y.encodeStateVector(ydoc)
	const extracted = extractDocumentContent(ydoc)
	return { state, stateVector, extracted }
}

/**
 * Deterministic board seed used by scoped-AI previews. The sticky ids are stable
 * because cluster fixtures intentionally refer to existing user content rather
 * than model-invented elements.
 */
function buildPreviewOfflineBoardState() {
	const ydoc = createEmptyBoardYDoc()
	try {
		const sticky = (id: string, x: number, y: number, text: string) =>
			createElement(
				ydoc,
				{
					id,
					type: 'sticky',
					x,
					y,
					w: 220,
					h: 120,
					colorToken: 'sticky-yellow',
					sizePreset: 'm',
					createdBy: PREVIEW_USER_ID,
					createdAt: Date.parse('2026-11-22T12:00:00Z'),
					text
				},
				'huriro:preview-seed'
			)
		sticky('sticky-activation-1', 80, 80, 'Make activation progress visible offline')
		sticky('sticky-activation-2', 340, 80, 'Explain the first sync checkpoint')
		sticky('sticky-reliability-1', 80, 260, 'Reconcile local writes safely after reconnecting')
		const extracted = extractBoardText(ydoc)
		return {
			state: Y.encodeStateAsUpdate(ydoc),
			stateVector: Y.encodeStateVector(ydoc),
			plainText: extracted.plainText,
			headings: extracted.headings
		}
	} finally {
		ydoc.destroy()
	}
}

const PREVIEW_DOC_MARKDOWN: Record<string, string> = {
	'engineering-handbook': [
		'# Engineering Handbook',
		'',
		'Welcome to the **Huriro** workspace knowledge base. All documents are backed by CRDTs and offline persistence.',
		'',
		'## Core Principles',
		'',
		'- Local-first writes via TanStack DB & Yjs',
		'- [x] Strict PostgreSQL FORCE RLS multi-tenancy',
		'- [ ] Continuous WebSocket soak testing',
		'',
		'## Architecture Overview',
		'',
		'Use `/` to insert structured blocks (callouts, toggles, tables, or code fences).'
	].join('\n'),
	'rfc-crdt-collab': [
		'# RFC-008: CRDT Collaboration Architecture',
		'',
		'## Summary',
		'',
		'Documents synchronize peer edits via `HocuspocusProvider` over `/collab` with single-use HKDF tickets.',
		'',
		'## Fencing & Crash Recovery',
		'',
		'Each active document room acquires a PostgreSQL lease in `doc_room_leases` to prevent split-brain writes.'
	].join('\n'),
	'incident-runbook': [
		'# Incident Response Runbook',
		'',
		'1. Page on-call responder in Chat',
		'2. Capture diagnostic logs & `/metrics` snapshot',
		'3. Coordinate mitigation in this private doc'
	].join('\n')
}

export function createPreviewApiBridge(
	engine: HuriroSyncEngine,
	opts?: { readonly mode?: 'selfhost' | 'cloud' | undefined }
): TaskApiBridge {
	const previewEntityLinks: EntityLinkDto[] = []
	const previewCycleSnapshots: CycleDailySnapshotDto[] = []
	const previewPeekTasks: {
		id: string
		title: string
		identifier: string
		statusCategory: string
		updatedAt: string
	}[] = []
	const commentsByTask = new Map<string, TaskCommentDto[]>()
	const relationsByTask = new Map<string, TaskRelationDto[]>()
	const taskActivityByTask = new Map<string, TaskActivityDto[]>()
	const taskAttachmentsByTask = new Map<string, TaskAttachmentDto[]>()
	const taskLinksByTask = new Map<string, TaskLinkDto[]>()
	const taskPagesByTask = new Map<string, TaskPageSummaryDto[]>()
	const taskSubscriptions = new Map<string, TaskSubscriptionDto>()
	const previewProjectTemplates: ProjectTemplateDto[] = []
	const previewWorklogsByTask = new Map<string, TaskWorklogDto[]>()
	const previewWorklogHistoryByTask = new Map<string, Record<string, unknown>[]>()
	let previewAllocations: CapacityAllocationDto[] = []
	const previewSlaPolicies: IntakeSlaPolicyDto[] = []
	const previewRoadmapPublications: RoadmapPublicationDto[] = []
	const previewRoadmapSnapshots = new Map<string, Record<string, unknown>>()
	const previewSavedReports: SavedReportDto[] = []
	let previewAutomationRules: AutomationRuleDto[] = []
	const previewAutomationRuns: AutomationRunDto[] = []
	const previewRecurrenceOccurrences = new Map<string, TaskRecurrenceOccurrenceDto[]>()
	const previewRecurrenceExceptions = new Map<string, TaskRecurrenceExceptionDto[]>()
	const previewIdempotency = new Map<string, unknown>()

	function pushWorklogHistory(
		taskId: string,
		worklogId: string,
		action: string,
		changes: Record<string, unknown>
	) {
		const rows = previewWorklogHistoryByTask.get(taskId) ?? []
		rows.unshift({
			id: generateUuidV7(),
			workspaceId: PREVIEW_WORKSPACE_ID,
			taskId,
			worklogId,
			action,
			changes,
			actorId: PREVIEW_USER_ID,
			createdAt: new Date().toISOString()
		})
		previewWorklogHistoryByTask.set(taskId, rows)
	}

	function normalizeTemplateNodeInput(raw: Record<string, unknown>): Record<string, unknown> {
		const subtasks = Array.isArray(raw['subtasks'])
			? (raw['subtasks'] as Record<string, unknown>[]).map((s) => normalizeTemplateNodeInput(s))
			: []
		return {
			title: typeof raw['title'] === 'string' && raw['title'].trim() ? raw['title'].trim() : 'Untitled task',
			descriptionText: typeof raw['descriptionText'] === 'string' ? raw['descriptionText'] : '',
			priority: typeof raw['priority'] === 'number' ? raw['priority'] : 0,
			typeId: typeof raw['typeId'] === 'string' ? raw['typeId'] : null,
			propertyValues:
				typeof raw['propertyValues'] === 'object' && raw['propertyValues'] !== null
					? (raw['propertyValues'] as Record<string, unknown>)
					: {},
			subtasks
		}
	}

	function ensureDefaultProjectType(projectId: string): ProjectTaskTypeDto {
		const existing = engine.collections.projectTaskTypes.toArray.filter((t) => t.projectId === projectId)
		const fallback = existing.find((t) => t.isDefault) ?? existing[0]
		if (fallback) return fallback
		const nowIso = new Date().toISOString()
		const created: ProjectTaskTypeDto = {
			id: generateUuidV7(),
			workspaceId: PREVIEW_WORKSPACE_ID,
			projectId,
			name: 'Task',
			description: 'Default work item',
			icon: null,
			color: 'neutral',
			isDefault: true,
			propertyIds: [],
			requiredPropertyIds: [],
			position: 'F',
			archivedAt: null,
			createdBy: PREVIEW_USER_ID,
			createdAt: nowIso,
			updatedAt: nowIso,
			version: 1
		}
		engine.collections.projectTaskTypesManaged.upsertMany([created])
		return created
	}

	function previewTypeConfig(projectId: string) {
		const types: ProjectTaskTypeDto[] = engine.collections.projectTaskTypes.toArray
			.filter((t) => t.projectId === projectId)
			.map((t) => ({ ...t }))
		const properties: ProjectPropertyDto[] = engine.collections.projectProperties.toArray
			.filter((p) => p.projectId === projectId)
			.map((p) => ({ ...p }))
		if (types.length === 0) types.push(ensureDefaultProjectType(projectId))
		return { types, properties }
	}

	function validateTaskValues(
		projectId: string,
		typeId: string | null | undefined,
		values: Record<string, unknown>,
		previousValues: Record<string, unknown> = {}
	) {
		const config = previewTypeConfig(projectId)
		const type =
			(typeId ? config.types.find((t) => t.id === typeId) : undefined) ??
			config.types.find((t) => t.isDefault) ??
			config.types[0]!
		const allowed = new Set(type.propertyIds)
		const merged = { ...previousValues, ...values }
		const required = type.propertyIds.filter((id) => {
			const prop = config.properties.find((p) => p.id === id && p.archivedAt === null)
			return Boolean(prop && (prop.required || type.requiredPropertyIds.includes(id)))
		})
		const validation = validatePropertyValues({
			definitions: config.properties,
			values: merged,
			requiredPropertyIds: required,
			previousValues
		})
		if (!validation.ok) throw new Error('Property validation failed')
		for (const propertyId of Object.keys(merged)) {
			if (!allowed.has(propertyId)) throw new Error('Property is not on this task type')
		}
		return validation.normalized
	}

	function pushPreviewActivity(task: TaskDto, kind: string, changes: Record<string, unknown>): void {
		const row: TaskActivityDto = {
			id: generateUuidV7(),
			workspaceId: PREVIEW_WORKSPACE_ID,
			projectId: task.projectId,
			taskId: task.id,
			actorType: 'user',
			actorId: PREVIEW_USER_ID,
			source: 'manual',
			kind,
			entityType: null,
			entityId: null,
			changes,
			createdAt: new Date().toISOString()
		}
		taskActivityByTask.set(task.id, [row, ...(taskActivityByTask.get(task.id) ?? [])])
	}
	const docStatesByPage = new Map<
		string,
		{ state: Uint8Array; stateVector: Uint8Array; plainText: string; headings: DocPageDetailDto['headings'] }
	>()
	function bytesToBase64(bytes: Uint8Array): string {
		let bin = ''
		for (let i = 0; i < bytes.length; i++) {
			bin += String.fromCharCode(bytes[i] ?? 0)
		}
		return btoa(bin)
	}
	const docCommentsByPage = new Map<string, DocCommentDto[]>()
	const docVersionsByPage = new Map<string, Array<DocVersionDto & { state: Uint8Array }>>()
	const docAclsByResource = new Map<string, ResourceAclItemDto[]>()
	const previewTeamspaceMembers = new Map<string, TeamspaceMemberDto[]>()
	const previewSyncedBlocks = new Map<string, DocSyncedBlockDto & { state: Uint8Array }>()
	const previewSuggestionsByPage = new Map<string, DocSuggestionDto[]>()
	const previewVerificationsByPage = new Map<string, DocVerificationDto>()
	const previewPublicSharesByPage = new Map<string, DocPublicShareDto>()
	// Channel canvases live outside `engine.collections.docPages` so they remain isolated from the Docs sidebar/tree.
	const previewCanvasPages = new Map<string, DocPageDto>()

	function findPreviewPage(pageId: string): DocPageDto | undefined {
		return engine.collections.docPages.get(pageId) ?? previewCanvasPages.get(pageId)
	}

	function findPreviewPageBySlug(slug: string): DocPageDto | undefined {
		const regular = engine.collections.docPages.toArray.find((p) => p.slug === slug && p.archivedAt === null)
		if (regular) return regular
		for (const canvas of previewCanvasPages.values()) {
			if (canvas.slug === slug && canvas.archivedAt === null) return canvas
		}
		return undefined
	}

	async function savePreviewPage(page: DocPageDto): Promise<void> {
		if (page.canvasChannelId || previewCanvasPages.has(page.id)) {
			previewCanvasPages.set(page.id, page)
			return
		}
		engine.collections.docPagesManaged.upsertMany([page])
		await engine.persistReplica()
	}

	// Seed preview teamspace membership, synced block, verification, and public share for M9.
	const seedNow = '2026-11-22T12:00:00Z'
	const seedSyncedId = '0190a0b1-0000-7000-8000-000000000690'
	const seedSyncedState = buildPreviewYDocState(
		'> Shared rollout checklist across engineering runbooks.',
		'synced-seed'
	)
	previewSyncedBlocks.set(seedSyncedId, {
		id: seedSyncedId,
		workspaceId: PREVIEW_WORKSPACE_ID,
		title: 'Rollout Checklist',
		sourcePageId: '0190a0b1-0000-7000-8000-000000000601',
		stateBase64: bytesToBase64(seedSyncedState.state),
		stateVectorBase64: bytesToBase64(seedSyncedState.stateVector),
		byteSize: seedSyncedState.state.byteLength,
		plainText: seedSyncedState.extracted.plainText,
		createdBy: PREVIEW_USER_ID,
		archivedAt: null,
		createdAt: seedNow,
		updatedAt: seedNow,
		version: 1,
		state: seedSyncedState.state
	})
	previewTeamspaceMembers.set('0190a0b1-0000-7000-8000-000000000680', [
		{
			workspaceId: PREVIEW_WORKSPACE_ID,
			teamspaceId: '0190a0b1-0000-7000-8000-000000000680',
			userId: PREVIEW_USER_ID,
			role: 'owner',
			createdAt: seedNow
		}
	])
	previewVerificationsByPage.set('0190a0b1-0000-7000-8000-000000000601', {
		id: '0190a0b1-0000-7000-8000-000000000695',
		workspaceId: PREVIEW_WORKSPACE_ID,
		pageId: '0190a0b1-0000-7000-8000-000000000601',
		status: 'verified',
		verifiedBy: PREVIEW_USER_ID,
		verifiedAt: seedNow,
		expiresAt: '2027-02-20T12:00:00Z',
		note: 'Verified architecture overview',
		createdAt: seedNow,
		updatedAt: seedNow,
		version: 1
	})

	function buildPreviewM9Extras(pageId: string) {
		const page = findPreviewPage(pageId)
		const isCanvas = Boolean(page?.canvasChannelId)
		const channel = isCanvas ? previewChannels.find((c) => c.id === page?.canvasChannelId) : undefined
		const channelArchived = Boolean(channel?.archivedAt)
		return {
			canVerify: !channelArchived,
			canPublish: !isCanvas,
			verification: previewVerificationsByPage.get(pageId) ?? null,
			publicShare: previewPublicSharesByPage.get(pageId) ?? null,
			suggestions: previewSuggestionsByPage.get(pageId) ?? []
		}
	}

	function buildPreviewDocDetail(
		page: DocPageDto,
		st: { state: Uint8Array; stateVector: Uint8Array; plainText: string; headings: DocHeadingDto[] }
	): DocPageDetailDto {
		const isCanvas = Boolean(page.canvasChannelId)
		const channel = isCanvas ? previewChannels.find((c) => c.id === page.canvasChannelId) : undefined
		const channelArchived = Boolean(channel?.archivedAt)
		return {
			page,
			stateBase64: bytesToBase64(st.state),
			stateVectorBase64: bytesToBase64(st.stateVector),
			byteSize: st.state.byteLength,
			plainText: st.plainText,
			headings: st.headings,
			comments: docCommentsByPage.get(page.id) ?? [],
			canWrite: !(page.isLocked ?? false) && !channelArchived,
			canShare: !isCanvas,
			...buildPreviewM9Extras(page.id)
		}
	}

	// M4 Preview State: members, channels, messages, files, prefs, webhooks & GitHub sync
	const now = '2026-11-22T12:00:00Z'
	let previewWorkspaceExports: WorkspaceExportDto[] = []
	let previewRetentionHolds: RetentionHoldDto[] = []
	let previewSsoProviders: SsoProviderDto[] = []
	let previewScimTokens: ScimTokenDto[] = []
	let previewAssistantThreads: AiAssistantThreadDto[] = []
	const PREVIEW_USER_ADA_ID = '0190a0b1-0000-7000-8000-000000000003'
	const PREVIEW_CHAN_GENERAL_ID = '0190a0b1-0000-7000-8000-000000000801'
	const PREVIEW_CHAN_ENG_ID = '0190a0b1-0000-7000-8000-000000000802'
	let previewUserDisplayName = 'Hagen (Owner)'
	let previewUserAvatarUrl: string | null = null
	const previewMembers: WorkspaceMemberSummary[] = [
		{
			userId: PREVIEW_USER_ID,
			displayName: previewUserDisplayName,
			email: 'hagen@huriro.local',
			role: 'owner',
			avatarUrl: previewUserAvatarUrl
		},
		{
			userId: PREVIEW_USER_ADA_ID,
			displayName: 'Ada Lovelace',
			email: 'ada@huriro.local',
			role: 'admin',
			avatarUrl: null
		}
	]
	const previewNow = '2026-11-22T12:15:00Z'
	let previewChannels: ChatChannelDto[] = [
		{
			id: PREVIEW_CHAN_GENERAL_ID,
			workspaceId: PREVIEW_WORKSPACE_ID,
			kind: 'public',
			name: 'general',
			topic: 'Workspace announcements and cross-team check-ins',
			lastMsgSeq: 2,
			lastRev: 2,
			createdBy: PREVIEW_USER_ID,
			archivedAt: null,
			createdAt: previewNow,
			updatedAt: previewNow,
			version: 1,
			unreadCount: 0,
			hasUnread: false,
			mentionCount: 0,
			muted: false,
			notifyLevel: 'default',
			mutedUntil: null,
			canvasPageId: null,
			lastReadSeq: 2,
			isMember: true,
			memberCount: 2,
			members: [
				{
					channelId: PREVIEW_CHAN_GENERAL_ID,
					principalType: 'user',
					principalId: PREVIEW_USER_ID,
					role: 'admin',
					displayName: 'Hagen (Owner)',
					email: 'hagen@huriro.local',
					joinedAt: previewNow
				},
				{
					channelId: PREVIEW_CHAN_GENERAL_ID,
					principalType: 'user',
					principalId: PREVIEW_USER_ADA_ID,
					role: 'member',
					displayName: 'Ada Lovelace',
					email: 'ada@huriro.local',
					joinedAt: previewNow
				}
			]
		},
		{
			id: PREVIEW_CHAN_ENG_ID,
			workspaceId: PREVIEW_WORKSPACE_ID,
			kind: 'public',
			name: 'engineering',
			topic: 'Sync engine, Postgres RLS & M4 rollout',
			lastMsgSeq: 2,
			lastRev: 2,
			createdBy: PREVIEW_USER_ADA_ID,
			archivedAt: null,
			createdAt: previewNow,
			updatedAt: previewNow,
			version: 1,
			unreadCount: 2,
			hasUnread: true,
			mentionCount: 0,
			muted: false,
			lastReadSeq: 0,
			isMember: true,
			memberCount: 2,
			members: [
				{
					channelId: PREVIEW_CHAN_ENG_ID,
					principalType: 'user',
					principalId: PREVIEW_USER_ADA_ID,
					role: 'admin',
					displayName: 'Ada Lovelace',
					email: 'ada@huriro.local',
					joinedAt: previewNow
				},
				{
					channelId: PREVIEW_CHAN_ENG_ID,
					principalType: 'user',
					principalId: PREVIEW_USER_ID,
					role: 'member',
					displayName: 'Hagen (Owner)',
					email: 'hagen@huriro.local',
					joinedAt: previewNow
				}
			]
		}
	]
	const previewMsg1Id = '0190a0b1-0000-7000-8000-000000000901'
	const previewMsg2Id = '0190a0b1-0000-7000-8000-000000000902'
	const previewMsg3Id = '0190a0b1-0000-7000-8000-000000000903'
	const previewPollMsgId = '0190a0b1-0000-7000-8000-000000000904'
	const previewPollId = '0190a0b1-0000-7000-8000-000000000905'
	const previewChannelPins = new Map<string, ChatPinnedMessageDto[]>()
	const previewChatDrafts = new Map<string, ChatDraftDto>()
	let previewScheduledMessages: ChatScheduledMessageDto[] = []
	let previewSavedItems: ChatSavedItemDto[] = [
		{
			id: '0190a0b1-0000-7000-8000-000000000910',
			messageId: previewMsg1Id,
			customText: '',
			note: 'Follow up after weekly sync',
			status: 'saved',
			remindAt: null,
			completedAt: null,
			version: 1,
			createdAt: previewNow,
			updatedAt: previewNow,
			channelId: PREVIEW_CHAN_GENERAL_ID,
			messageText: 'Welcome to Huriro M4! Review doc:engineering-handbook and task:ENG-1.'
		}
	]
	let previewSidebarSections: ChatSidebarSectionDto[] = [
		{
			id: '0190a0b1-0000-7000-8000-000000000920',
			name: 'Starred',
			position: 'F',
			collapsed: false,
			unreadOnly: false,
			version: 1,
			createdAt: previewNow,
			updatedAt: previewNow,
			items: [{ channelId: PREVIEW_CHAN_GENERAL_ID, position: 'F' }]
		}
	]
	const previewHandbookPage = engine.collections.docPages.toArray.find(
		(p) => p.slug === 'engineering-handbook'
	)
	const previewBookmarksByChannel = new Map<string, ChatChannelBookmarkDto[]>([
		[
			PREVIEW_CHAN_GENERAL_ID,
			[
				...(previewHandbookPage
					? [
							{
								id: '0190a0b1-0000-7000-8000-000000000930',
								targetType: 'doc_page' as const,
								targetId: previewHandbookPage.id,
								title: 'Engineering Handbook',
								url: 'engineering-handbook',
								icon: '📘',
								folder: null,
								position: 'F',
								createdBy: PREVIEW_USER_ID,
								version: 1,
								createdAt: previewNow,
								updatedAt: previewNow
							}
						]
					: []),
				{
					id: '0190a0b1-0000-7000-8000-000000000931',
					targetType: 'external_url',
					targetId: null,
					title: 'Release Checklist',
					url: 'https://huriro.xyz/docs/release-checklist',
					icon: null,
					folder: null,
					position: 'V',
					createdBy: PREVIEW_USER_ID,
					version: 1,
					createdAt: previewNow,
					updatedAt: previewNow
				}
			]
		]
	])
	let previewMyChatStatus: UserWorkspaceProfileDto = {
		statusEmoji: '💻',
		statusText: 'Shipping Chat v2',
		statusExpiresAt: null,
		dndUntil: null,
		workingHours: {},
		lastSeenAt: previewNow,
		updatedAt: previewNow
	}
	let previewAvailabilityWindows: AvailabilityWindowDto[] = []
	let previewUserGroups: UserGroupDto[] = [
		{
			id: '0190a0b1-0000-7000-8000-000000000940',
			handle: 'engineering',
			name: 'Engineering',
			description: 'Core platform engineers',
			autoJoinChannelIds: [PREVIEW_CHAN_ENG_ID],
			memberIds: [PREVIEW_USER_ID, PREVIEW_USER_ADA_ID],
			version: 1,
			createdAt: previewNow,
			updatedAt: previewNow
		}
	]
	let previewWorkspaceEmojis: WorkspaceEmojiDto[] = [
		{
			id: '0190a0b1-0000-7000-8000-000000000950',
			shortcode: 'huriro',
			fileId: '0190a0b1-0000-7000-8000-000000000951',
			createdBy: PREVIEW_USER_ID,
			createdAt: previewNow,
			filename: 'huriro.png',
			contentType: 'image/png'
		}
	]
	const previewPolls = new Map<string, ChatPollDto>([
		[
			previewPollId,
			{
				id: previewPollId,
				channelId: PREVIEW_CHAN_GENERAL_ID,
				messageId: previewPollMsgId,
				question: 'Which Sprint M11 polish item next?',
				options: [
					{ id: 'opt-1', label: 'Keyboard shortcuts' },
					{ id: 'opt-2', label: 'Channel Canvas' }
				],
				multiChoice: false,
				anonymous: false,
				status: 'open',
				closesAt: null,
				createdBy: PREVIEW_USER_ID,
				version: 1,
				createdAt: previewNow,
				totalVotes: 1,
				counts: { 'opt-1': 1 },
				voters: [{ userId: PREVIEW_USER_ADA_ID, optionIds: ['opt-1'] }]
			}
		]
	])
	const previewHuddlesByChannel = new Map<string, ChatHuddleSessionDto | null>()
	const previewMessages = new Map<string, ChatMessageDto>([
		[
			previewMsg1Id,
			{
				id: previewMsg1Id,
				workspaceId: PREVIEW_WORKSPACE_ID,
				channelId: PREVIEW_CHAN_GENERAL_ID,
				channelSeq: 1,
				threadSeq: null,
				rev: 1,
				authorType: 'user',
				authorId: PREVIEW_USER_ADA_ID,
				authorDisplayName: 'Ada Lovelace',
				threadParentId: null,
				broadcastToChannel: false,
				replyToMessageId: null,
				messageKind: 'text',
				metadata: {},
				replyCount: 0,
				lastReplyAt: null,
				clientId: null,
				body: {
					type: 'text',
					text: 'Welcome to Huriro M4! Review doc:engineering-handbook and task:ENG-1.'
				},
				bodyText: 'Welcome to Huriro M4! Review doc:engineering-handbook and task:ENG-1.',
				reactions: [{ emoji: '🚀', count: 1, reactedByMe: true, userIds: [PREVIEW_USER_ID] }],
				attachments: [],
				linkPreviews: [],
				richLinks: [],
				editedAt: null,
				deletedAt: null,
				createdAt: previewNow,
				updatedAt: previewNow,
				version: 1
			}
		],
		[
			previewPollMsgId,
			{
				id: previewPollMsgId,
				workspaceId: PREVIEW_WORKSPACE_ID,
				channelId: PREVIEW_CHAN_GENERAL_ID,
				channelSeq: 2,
				threadSeq: null,
				rev: 2,
				authorType: 'user',
				authorId: PREVIEW_USER_ID,
				authorDisplayName: 'Hagen (Owner)',
				threadParentId: null,
				broadcastToChannel: false,
				replyToMessageId: null,
				messageKind: 'poll',
				metadata: { pollId: previewPollId, pollQuestion: 'Which Sprint M11 polish item next?' },
				replyCount: 0,
				lastReplyAt: null,
				clientId: null,
				body: { type: 'text', text: 'Which Sprint M11 polish item next?' },
				bodyText: 'Which Sprint M11 polish item next?',
				reactions: [],
				attachments: [],
				linkPreviews: [],
				richLinks: [],
				editedAt: null,
				deletedAt: null,
				createdAt: previewNow,
				updatedAt: previewNow,
				version: 1
			}
		],
		[
			previewMsg2Id,
			{
				id: previewMsg2Id,
				workspaceId: PREVIEW_WORKSPACE_ID,
				channelId: PREVIEW_CHAN_ENG_ID,
				channelSeq: 1,
				threadSeq: null,
				rev: 1,
				authorType: 'user',
				authorId: PREVIEW_USER_ADA_ID,
				authorDisplayName: 'Ada Lovelace',
				threadParentId: null,
				broadcastToChannel: false,
				replyToMessageId: null,
				messageKind: 'text',
				metadata: {},
				replyCount: 0,
				lastReplyAt: null,
				clientId: null,
				body: { type: 'text', text: 'Partitioned channel sync feeds verified at 500 msgs/burst.' },
				bodyText: 'Partitioned channel sync feeds verified at 500 msgs/burst.',
				reactions: [],
				attachments: [],
				linkPreviews: [],
				richLinks: [],
				editedAt: null,
				deletedAt: null,
				createdAt: previewNow,
				updatedAt: previewNow,
				version: 1
			}
		],
		[
			previewMsg3Id,
			{
				id: previewMsg3Id,
				workspaceId: PREVIEW_WORKSPACE_ID,
				channelId: PREVIEW_CHAN_ENG_ID,
				channelSeq: 2,
				threadSeq: null,
				rev: 2,
				authorType: 'user',
				authorId: PREVIEW_USER_ADA_ID,
				authorDisplayName: 'Ada Lovelace',
				threadParentId: null,
				broadcastToChannel: false,
				replyToMessageId: null,
				messageKind: 'text',
				metadata: {},
				replyCount: 0,
				lastReplyAt: null,
				clientId: null,
				body: { type: 'text', text: 'Checking task:ENG-2 fractional index rebalancing next.' },
				bodyText: 'Checking task:ENG-2 fractional index rebalancing next.',
				reactions: [],
				attachments: [],
				linkPreviews: [],
				richLinks: [],
				editedAt: null,
				deletedAt: null,
				createdAt: previewNow,
				updatedAt: previewNow,
				version: 1
			}
		]
	])
	const previewFiles = new Map<string, FileDto>()
	const previewFileUrls = new Map<string, string>()
	let previewNotifPrefs: NotificationPreferencesDto = {
		workspaceId: PREVIEW_WORKSPACE_ID,
		userId: PREVIEW_USER_ID,
		chatLevel: 'mentions',
		emailDigestFrequency: 'off',
		quietHoursStart: '22:00',
		quietHoursEnd: '07:00',
		timezone: 'UTC',
		webPushEnabled: false,
		mobilePushEnabled: false,
		emailInstantEnabled: true,
		alertKeywords: [],
		lastDigestSentAt: null,
		updatedAt: previewNow
	}
	let previewPushSubs: WebPushSubscriptionDto[] = []
	let previewWebhooks: WebhookEndpointDto[] = []
	const previewDeliveries = new Map<string, WebhookDeliveryDto[]>()
	let previewGithubInstallations: GithubInstallationDto[] = [
		{
			id: '0190a0b1-0000-7000-8000-000000000850',
			workspaceId: PREVIEW_WORKSPACE_ID,
			installationId: 4242,
			accountLogin: 'huriro-org',
			repoFullName: 'huriro-org/huriro',
			projectId: PREVIEW_PROJECT_ENG_ID,
			syncEnabled: true,
			lastSyncedAt: previewNow,
			createdAt: previewNow,
			updatedAt: previewNow,
			version: 1
		}
	]
	let previewGithubLinks: TaskGithubLinkDto[] = [
		{
			id: '0190a0b1-0000-7000-8000-000000000851',
			workspaceId: PREVIEW_WORKSPACE_ID,
			taskId: '0190a0b1-0000-7000-8000-000000000201',
			installationId: '0190a0b1-0000-7000-8000-000000000850',
			repoFullName: 'huriro-org/huriro',
			githubIssueNumber: 12,
			githubIssueId: 90012,
			githubUrl: 'https://github.com/huriro-org/huriro/issues/12',
			sourceOfTruth: 'bidirectional',
			lastSyncedAt: previewNow,
			lastSyncHash: null,
			syncState: 'synced',
			lastSyncError: null,
			createdAt: previewNow,
			updatedAt: previewNow
		},
		{
			id: '0190a0b1-0000-7000-8000-000000000852',
			workspaceId: PREVIEW_WORKSPACE_ID,
			taskId: '0190a0b1-0000-7000-8000-000000000202',
			installationId: '0190a0b1-0000-7000-8000-000000000850',
			repoFullName: 'huriro-org/huriro',
			githubIssueNumber: 15,
			githubIssueId: 90015,
			githubUrl: 'https://github.com/huriro-org/huriro/issues/15',
			sourceOfTruth: 'bidirectional',
			lastSyncedAt: previewNow,
			lastSyncHash: null,
			syncState: 'push_failed',
			lastSyncError: 'GitHub API rate limit reached (HTTP 429)',
			createdAt: previewNow,
			updatedAt: previewNow
		}
	]

	// ── M3 preview state: agent principals, API keys, approvals, AI ──────
	let previewAgents: AgentPrincipalDto[] = [
		{
			id: '0190a0b1-0000-7000-8000-000000000860',
			workspaceId: PREVIEW_WORKSPACE_ID,
			kind: 'external_mcp',
			name: 'Claude Code',
			ownerUserId: PREVIEW_USER_ID,
			oauthClientId: 'claude-code',
			scopeCeiling: ['tasks.read', 'tasks.write', 'docs.read', 'search.read'],
			tierOverrides: {},
			requireApprovalAllWrites: false,
			status: 'active',
			lastActiveAt: previewNow,
			createdAt: previewNow
		},
		{
			id: '0190a0b1-0000-7000-8000-000000000861',
			workspaceId: PREVIEW_WORKSPACE_ID,
			kind: 'automation',
			name: 'API key: CI deploy bot',
			ownerUserId: PREVIEW_USER_ID,
			oauthClientId: null,
			scopeCeiling: ['tasks.read', 'tasks.write'],
			tierOverrides: {},
			requireApprovalAllWrites: true,
			status: 'active',
			lastActiveAt: null,
			createdAt: previewNow
		}
	]
	let previewApiKeys: AgentApiKeyDto[] = [
		{
			id: '0190a0b1-0000-7000-8000-000000000870',
			name: 'CI deploy bot',
			prefix: 'a1b2c3d4',
			agentId: '0190a0b1-0000-7000-8000-000000000861',
			scopes: ['tasks.read', 'tasks.write'],
			status: 'active',
			expiresAt: null,
			lastUsedAt: previewNow,
			createdAt: previewNow
		}
	]
	let previewApprovals: AgentApprovalDto[] = [
		{
			id: '0190a0b1-0000-7000-8000-000000000880',
			workspaceId: PREVIEW_WORKSPACE_ID,
			agentId: '0190a0b1-0000-7000-8000-000000000860',
			agentName: 'Claude Code',
			ownerUserId: PREVIEW_USER_ID,
			tool: 'tasks.bulk_update',
			argsHash: '9f2c1a',
			tokenScopes: ['tasks.read', 'tasks.write'],
			previewMd: '## Update 21 tasks\n\nSet status to **Done** for all tasks tagged `sprint-4`.',
			tier: 'R2',
			status: 'pending',
			decidedBy: null,
			decidedAt: null,
			decisionReason: null,
			expiresAt: '2026-12-31T12:00:00Z',
			errorCode: null,
			createdAt: previewNow
		}
	]
	let previewAiEnabled = false
	let previewAiTracePrompts = false
	let previewAiDefaultTier: 'fast' | 'balanced' | 'deep' = 'balanced'
	const previewAiModels = [
		{
			tier: 'fast' as const,
			label: 'Fast',
			description: 'Low-latency everyday summaries, triage, and quick edits.'
		},
		{
			tier: 'balanced' as const,
			label: 'Balanced',
			description: 'Best mix of reasoning quality and credit efficiency.'
		},
		{
			tier: 'deep' as const,
			label: 'Deep',
			description: 'Complex multi-step synthesis, specs, and deep analysis.'
		}
	]
	let previewAiProviders: AiProviderDto[] = []
	let previewAiMemberCaps: { userId: string; monthlyCreditCap: number; periodCreditsUsed: number }[] = []
	let previewInvitations: {
		id: string
		email: string
		roleKey: string
		roleName: string
		expiresAt: string
		createdAt: string
	}[] = []

	// M5: preview-mode mail seed — enough shape for the shared inbox UI to render
	// a believable demo without a server.
	const PREVIEW_MAIL_ACCOUNT_ID = '0190a0b1-0000-7000-8000-000000000a01'
	const PREVIEW_MAIL_INBOX_ID = '0190a0b1-0000-7000-8000-000000000a02'
	const PREVIEW_MAIL_IDENTITY_ID = '0190a0b1-0000-7000-8000-000000000a03'
	const PREVIEW_MAIL_CONV_ID = '0190a0b1-0000-7000-8000-000000000a04'
	let previewMailAccounts: MailAccountDto[] = [
		{
			id: PREVIEW_MAIL_ACCOUNT_ID,
			workspaceId: PREVIEW_WORKSPACE_ID,
			provider: 'inbound_parse',
			address: 'support@preview.huriro.xyz',
			displayName: 'Support',
			defaultInboxId: PREVIEW_MAIL_INBOX_ID,
			status: 'active',
			statusDetail: null,
			lastSyncedAt: '2026-11-22T11:00:00Z',
			createdBy: PREVIEW_USER_ID,
			needsReconnect: false,
			createdAt: '2026-11-22T09:00:00Z',
			updatedAt: '2026-11-22T09:00:00Z',
			version: 1,
			inboundUrl: null
		}
	]
	let previewMailIdentities: MailIdentityDto[] = [
		{
			id: PREVIEW_MAIL_IDENTITY_ID,
			accountId: PREVIEW_MAIL_ACCOUNT_ID,
			address: 'support@preview.huriro.xyz',
			displayName: 'Huriro Support',
			isDefault: true,
			createdAt: '2026-11-22T09:00:00Z'
		}
	]
	let previewMailInboxes: MailInboxDto[] = [
		{
			id: PREVIEW_MAIL_INBOX_ID,
			workspaceId: PREVIEW_WORKSPACE_ID,
			name: 'Support',
			position: 'a0',
			settings: {},
			visibility: 'shared',
			ownerUserId: null,
			createdBy: PREVIEW_USER_ID,
			openCount: 1,
			version: 1,
			createdAt: '2026-11-22T09:00:00Z'
		}
	]
	const PREVIEW_MAIL_CONV_2_ID = '0190a0b1-0000-7000-8000-000000000a02'
	const PREVIEW_MAIL_TAG_BILLING_ID = '0190a0b1-0000-7000-8000-000000000a31'
	const PREVIEW_MAIL_TAG_VIP_ID = '0190a0b1-0000-7000-8000-000000000a32'
	const PREVIEW_MAIL_ORG_ID = '0190a0b1-0000-7000-8000-000000000a41'
	const PREVIEW_MAIL_CONTACT_ID = '0190a0b1-0000-7000-8000-000000000a42'
	let previewMailConversations: MailConversationDto[] = [
		{
			id: PREVIEW_MAIL_CONV_ID,
			workspaceId: PREVIEW_WORKSPACE_ID,
			inboxId: PREVIEW_MAIL_INBOX_ID,
			accountId: PREVIEW_MAIL_ACCOUNT_ID,
			subject: 'Cannot export my workspace data',
			status: 'open',
			assigneeId: PREVIEW_USER_ID,
			assigneeName: 'Hagen (Owner)',
			snoozedUntil: null,
			mergedIntoId: null,
			lastMessageAt: '2026-11-22T11:30:00Z',
			firstReplyAt: '2026-11-22T10:15:00Z',
			customerEmail: 'customer@acme.example',
			contactId: PREVIEW_MAIL_CONTACT_ID,
			followUpAt: null,
			followUpCondition: null,
			slaNextDueAt: null,
			slaBreachedAt: null,
			priority: 'normal',
			snippet: 'When I click Export in settings nothing happens…',
			messageCount: 2,
			createdAt: '2026-11-22T10:00:00Z',
			updatedAt: '2026-11-22T11:30:00Z',
			version: 1
		},
		{
			id: PREVIEW_MAIL_CONV_2_ID,
			workspaceId: PREVIEW_WORKSPACE_ID,
			inboxId: PREVIEW_MAIL_INBOX_ID,
			accountId: PREVIEW_MAIL_ACCOUNT_ID,
			subject: 'Annual seat renewal question',
			status: 'closed',
			assigneeId: PREVIEW_USER_ID,
			assigneeName: 'Hagen (Owner)',
			snoozedUntil: null,
			mergedIntoId: null,
			lastMessageAt: '2026-11-20T09:00:00Z',
			firstReplyAt: '2026-11-20T09:20:00Z',
			customerEmail: 'customer@acme.example',
			contactId: PREVIEW_MAIL_CONTACT_ID,
			followUpAt: null,
			followUpCondition: null,
			slaNextDueAt: null,
			slaBreachedAt: null,
			priority: 'normal',
			snippet: 'Can we add 15 seats ahead of Q1 onboarding?',
			messageCount: 1,
			createdAt: '2026-11-20T08:45:00Z',
			updatedAt: '2026-11-20T09:20:00Z',
			version: 1
		}
	]
	const previewMailMessages: MailMessageDto[] = [
		{
			id: '0190a0b1-0000-7000-8000-000000000a11',
			conversationId: PREVIEW_MAIL_CONV_ID,
			direction: 'inbound',
			rfcMessageId: '<m1@acme.example>',
			fromAddr: { email: 'customer@acme.example', name: 'Acme Customer' },
			toAddrs: [{ email: 'support@preview.huriro.xyz', name: null }],
			ccAddrs: [],
			subject: 'Cannot export my workspace data',
			snippet: 'When I click Export in settings nothing happens…',
			sentAt: '2026-11-22T10:00:00Z',
			receivedAt: '2026-11-22T10:00:00Z',
			bodyHtml: null,
			bodyText: 'Hi, when I click Export in settings nothing happens. Can you check? Thanks.',
			attachments: [],
			authResults: { spf: 'pass', dkim: 'pass', dmarc: 'pass' },
			sendState: null,
			createdBy: null,
			createdAt: '2026-11-22T10:00:00Z'
		},
		{
			id: '0190a0b1-0000-7000-8000-000000000a12',
			conversationId: PREVIEW_MAIL_CONV_ID,
			direction: 'outbound',
			rfcMessageId: '<r1@preview.huriro.xyz>',
			fromAddr: { email: 'support@preview.huriro.xyz', name: 'Huriro Support' },
			toAddrs: [{ email: 'customer@acme.example', name: null }],
			ccAddrs: [],
			subject: 'Re: Cannot export my workspace data',
			snippet: 'Thanks for reporting — we found the task…',
			sentAt: '2026-11-22T10:15:00Z',
			receivedAt: '2026-11-22T10:15:00Z',
			bodyHtml: null,
			bodyText: 'Thanks for reporting — we found the task and a fix ships today.',
			attachments: [],
			authResults: null,
			sendState: 'sent',
			createdBy: PREVIEW_USER_ID,
			createdAt: '2026-11-22T10:15:00Z'
		},
		{
			id: '0190a0b1-0000-7000-8000-000000000a13',
			conversationId: PREVIEW_MAIL_CONV_2_ID,
			direction: 'inbound',
			rfcMessageId: '<m2@acme.example>',
			fromAddr: { email: 'customer@acme.example', name: 'Acme Customer' },
			toAddrs: [{ email: 'support@preview.huriro.xyz', name: null }],
			ccAddrs: [],
			subject: 'Annual seat renewal question',
			snippet: 'Can we add 15 seats ahead of Q1 onboarding?',
			sentAt: '2026-11-20T08:45:00Z',
			receivedAt: '2026-11-20T08:45:00Z',
			bodyHtml: null,
			bodyText: 'Hi team, can we add 15 seats ahead of our Q1 onboarding wave?',
			attachments: [],
			authResults: { spf: 'pass', dkim: 'pass', dmarc: 'pass' },
			sendState: null,
			createdBy: null,
			createdAt: '2026-11-20T08:45:00Z'
		}
	]
	const previewMailEvents: (MailConversationEventDto & { readonly conversationId: string })[] = [
		{
			id: '0190a0b1-0000-7000-8000-000000000a21',
			conversationId: PREVIEW_MAIL_CONV_ID,
			kind: 'assigned',
			actorId: PREVIEW_USER_ID,
			actorName: 'Hagen (Owner)',
			payload: { assigneeId: PREVIEW_USER_ID },
			createdAt: '2026-11-22T10:05:00Z'
		}
	]
	let previewMailNotes: MailNoteDto[] = []
	let previewMailDrafts: MailDraftDto[] = []
	const firstSeededTask = engine.collections.tasks.toArray[0]
	const firstSeededDoc = engine.collections.docPages.toArray[0]
	const previewMailLinkedTasks = new Map<
		string,
		{ readonly taskId: string; readonly identifier: string | null; readonly title: string | null }[]
	>(
		firstSeededTask
			? [
					[
						PREVIEW_MAIL_CONV_ID,
						[
							{
								taskId: firstSeededTask.id,
								identifier: firstSeededTask.identifier,
								title: firstSeededTask.title
							}
						]
					]
				]
			: []
	)
	const previewMailLinkedDocs = new Map<
		string,
		{ readonly pageId: string; readonly slug: string | null; readonly title: string | null }[]
	>(
		firstSeededDoc
			? [
					[
						PREVIEW_MAIL_CONV_ID,
						[
							{
								pageId: firstSeededDoc.id,
								slug: firstSeededDoc.slug,
								title: firstSeededDoc.title
							}
						]
					]
				]
			: []
	)
	let previewMailTags: MailTagDto[] = [
		{
			id: PREVIEW_MAIL_TAG_BILLING_ID,
			inboxId: PREVIEW_MAIL_INBOX_ID,
			name: 'billing',
			color: 'blue',
			version: 1,
			createdAt: '2026-11-22T09:00:00Z'
		},
		{
			id: PREVIEW_MAIL_TAG_VIP_ID,
			inboxId: null,
			name: 'vip',
			color: 'amber',
			version: 1,
			createdAt: '2026-11-22T09:00:00Z'
		}
	]
	const previewConversationTags = new Map<string, string[]>([
		[PREVIEW_MAIL_CONV_ID, [PREVIEW_MAIL_TAG_BILLING_ID]],
		[PREVIEW_MAIL_CONV_2_ID, [PREVIEW_MAIL_TAG_VIP_ID]]
	])
	let previewMailTemplates: MailTemplateDto[] = [
		{
			id: '0190a0b1-0000-7000-8000-000000000a51',
			inboxId: PREVIEW_MAIL_INBOX_ID,
			ownerUserId: null,
			name: 'Export fix confirmation',
			shortcut: ';export',
			bodyText: 'Hi {{customer}}, we shipped a fix for workspace exports — please retry now.',
			body: {},
			bodyHtml: null,
			attachmentFileIds: [],
			mergeVariables: ['customer'],
			version: 1,
			createdAt: '2026-11-22T09:00:00Z',
			updatedAt: '2026-11-22T09:00:00Z'
		},
		{
			id: '0190a0b1-0000-7000-8000-000000000a52',
			inboxId: null,
			ownerUserId: null,
			name: 'Refund policy notice',
			shortcut: ';refund',
			bodyText: 'Thanks for reaching out — your refund has been queued and takes 3-5 business days.',
			body: {},
			bodyHtml: null,
			attachmentFileIds: [],
			mergeVariables: [],
			version: 1,
			createdAt: '2026-11-22T09:00:00Z',
			updatedAt: '2026-11-22T09:00:00Z'
		}
	]
	let previewMailMacros: MailMacroDto[] = [
		{
			id: '0190a0b1-0000-7000-8000-000000000a61',
			inboxId: PREVIEW_MAIL_INBOX_ID,
			name: 'Resolve & tag billing',
			shortcut: 'close-billing',
			steps: [
				{ action: 'set_status', value: 'closed' },
				{ action: 'add_tag', value: PREVIEW_MAIL_TAG_BILLING_ID }
			],
			version: 1,
			createdAt: '2026-11-22T09:00:00Z',
			updatedAt: '2026-11-22T09:00:00Z'
		},
		{
			id: '0190a0b1-0000-7000-8000-000000000a62',
			inboxId: null,
			name: 'Escalate pending',
			shortcut: 'escalate',
			steps: [{ action: 'set_status', value: 'pending' }],
			version: 1,
			createdAt: '2026-11-22T09:00:00Z',
			updatedAt: '2026-11-22T09:00:00Z'
		}
	]
	let previewContactOrgs: ContactOrganizationDto[] = [
		{
			id: PREVIEW_MAIL_ORG_ID,
			name: 'Acme Corp',
			domain: 'acme.example',
			tier: 'vip',
			notes: 'Enterprise annual plan customer',
			metadata: {},
			version: 1,
			createdAt: '2026-11-20T09:00:00Z',
			updatedAt: '2026-11-22T09:00:00Z'
		}
	]
	let previewContacts: ContactDto[] = [
		{
			id: PREVIEW_MAIL_CONTACT_ID,
			email: 'customer@acme.example',
			displayName: 'Acme Customer',
			title: 'Operations Lead',
			phone: '+1-555-0140',
			vipTier: 'vip',
			notes: 'Prefers concise technical updates.',
			metadata: {},
			organizationId: PREVIEW_MAIL_ORG_ID,
			organizationName: 'Acme Corp',
			version: 1,
			createdAt: '2026-11-20T09:00:00Z',
			updatedAt: '2026-11-22T09:00:00Z'
		}
	]
	const previewMailRoutingByInbox = new Map<string, MailRoutingConfigDto>([
		[
			PREVIEW_MAIL_INBOX_ID,
			{
				enabled: true,
				maxOpenCap: 5,
				requireOnline: false,
				respectDnd: true,
				respectWorkingHours: false,
				respectOoo: true,
				useOooDelegate: true
			}
		]
	])
	let previewMailSlaPolicies: MailSlaPolicyDto[] = [
		{
			id: '0190a0b1-0000-7000-8000-000000000a71',
			inboxId: PREVIEW_MAIL_INBOX_ID,
			tagId: null,
			name: 'First reply in 1h',
			firstReplyMinutes: 60,
			nextReplyMinutes: 120,
			resolutionMinutes: 480,
			businessHours: {},
			active: true,
			version: 1,
			createdAt: '2026-11-22T09:00:00Z',
			updatedAt: '2026-11-22T09:00:00Z'
		}
	]
	let previewRoutingIndex = 0

	function resolvePreviewRichLinks(bodyText: string): ChatMessageDto['richLinks'] {
		const tokens = extractRichLinks(bodyText)
		const out: ChatMessageDto['richLinks'][number][] = []
		for (const tok of tokens) {
			if (tok.kind === 'task') {
				const hit = engine.collections.tasks.toArray.find(
					(i) => i.identifier.toUpperCase() === tok.ref.toUpperCase()
				)
				if (hit) {
					out.push({
						kind: 'task',
						ref: hit.identifier,
						entityId: hit.id,
						title: hit.title,
						subtitle: hit.priority > 0 ? `P${hit.priority}` : null,
						deepLink: taskWebHref(engine.workspaceId, hit.identifier)
					})
				}
			} else if (tok.kind === 'doc_page') {
				const hit = engine.collections.docPages.toArray.find(
					(d) => d.slug.toLowerCase() === tok.ref.toLowerCase()
				)
				if (hit) {
					out.push({
						kind: 'doc_page',
						ref: hit.slug,
						entityId: hit.id,
						title: hit.title,
						subtitle: null,
						deepLink: `/docs/${hit.slug}`
					})
				}
			}
		}
		return out
	}

	function hydratePreviewMsg(msg: ChatMessageDto): ChatMessageDto {
		return { ...msg, richLinks: resolvePreviewRichLinks(msg.bodyText) }
	}

	// Seed preview document states, comments, and versions on first access.
	for (const p of engine.collections.docPages.toArray) {
		const initialState = (() => {
			if (p.pageKind === 'whiteboard') return buildPreviewOfflineBoardState()
			const md = PREVIEW_DOC_MARKDOWN[p.slug] ?? `# ${p.title}\n\nStart writing…`
			const built = buildPreviewYDocState(md, p.id)
			return {
				state: built.state,
				stateVector: built.stateVector,
				plainText: built.extracted.plainText,
				headings: built.extracted.headings
			}
		})()
		const { state, stateVector, plainText, headings } = initialState
		docStatesByPage.set(p.id, {
			state,
			stateVector,
			plainText,
			headings
		})
		docVersionsByPage.set(p.id, [
			{
				id: `0190a0b1-0000-7000-8000-${p.id.slice(-12)}`,
				workspaceId: PREVIEW_WORKSPACE_ID,
				pageId: p.id,
				kind: 'named',
				label: 'Initial baseline',
				byteSize: state.byteLength,
				plainText,
				authors: [PREVIEW_USER_ID],
				createdBy: PREVIEW_USER_ID,
				createdAt: '2026-11-22T12:00:00Z',
				state
			}
		])
		if (p.slug === 'engineering-handbook') {
			docCommentsByPage.set(p.id, [
				{
					id: '0190a0b1-0000-7000-8000-000000000701',
					workspaceId: PREVIEW_WORKSPACE_ID,
					pageId: p.id,
					parentId: null,
					authorType: 'user',
					authorId: PREVIEW_USER_ID,
					anchorFrom: null,
					anchorTo: null,
					anchorQuote: 'Local-first writes via TanStack DB & Yjs',
					anchorBlockId: initialState.headings[0]?.blockId ?? null,
					anchorOrphaned: false,
					body: { type: 'text', text: 'Let us keep latency under 50ms p95.' },
					bodyText: 'Let us keep latency under 50ms p95.',
					resolvedAt: null,
					resolvedBy: null,
					createdAt: '2026-11-22T12:05:00Z',
					updatedAt: '2026-11-22T12:05:00Z',
					deletedAt: null,
					version: 1
				}
			])
		}
	}

	function ensurePreviewDocState(page: DocPageDto) {
		let entry = docStatesByPage.get(page.id)
		if (!entry) {
			if (page.pageKind === 'whiteboard') {
				const empty = createEmptyBoardState()
				entry = {
					state: empty.state,
					stateVector: empty.stateVector,
					plainText: '',
					headings: []
				}
			} else {
				const built = buildPreviewYDocState(`# ${page.title}\n\n`, page.id)
				entry = {
					state: built.state,
					stateVector: built.stateVector,
					plainText: built.extracted.plainText,
					headings: built.extracted.headings
				}
			}
			docStatesByPage.set(page.id, entry)
		}
		return entry
	}

	// Scoped-AI preview fixtures are deliberately stable: module stories and tests can
	// exercise every result kind offline without depending on generated UUIDs or time.
	const scopedTaskId = '0190a0b1-0000-7000-8000-000000000201'
	const scopedTaskTwoId = '0190a0b1-0000-7000-8000-000000000202'
	const scopedDocId = '0190a0b1-0000-7000-8000-000000000602'
	const scopedBoardPageId = '0190a0b1-0000-7000-8000-000000000604'

	function scopedCoverage(label: string, sourceCount: number, detail: string): AiScopedCoverageDto {
		return { label, sourceCount, includedCount: sourceCount, truncated: false, detail }
	}

	function scopedResultCommon(citations: AiAssistantCitationDto[], coverage: AiScopedCoverageDto) {
		return { model: 'preview-local', cached: false as const, citations, coverage }
	}

	function taskCitation(): AiAssistantCitationDto {
		return {
			entityType: 'task',
			entityId: scopedTaskId,
			label: 'ENG-1 — Enforce contiguous cursor allocation on write commit',
			snippet: 'Allocate change_log cursors after domain and audit writes finish.',
			deepLink: '/tasks?task=ENG-1'
		}
	}

	function docCitation(): AiAssistantCitationDto {
		return {
			entityType: 'doc_page',
			entityId: scopedDocId,
			label: 'RFC-008: CRDT Collaboration Architecture',
			snippet: 'Documents synchronize peer edits through fenced collaborative rooms.',
			deepLink: '/docs/rfc-crdt-collab'
		}
	}

	function mailCitation(): AiAssistantCitationDto {
		return {
			entityType: 'mail_conversation',
			entityId: PREVIEW_MAIL_CONV_ID,
			label: 'Cannot export my workspace data',
			snippet: 'When I click Export in settings nothing happens…',
			deepLink: '/inbox/mail?conversation=preview-export-issue'
		}
	}

	function chatCitation(): AiAssistantCitationDto {
		return {
			entityType: 'chat_message',
			entityId: previewMsg2Id,
			label: '#engineering — sync latency check',
			snippet: 'Let us keep latency under 50ms p95.',
			deepLink: '/chat/engineering?message=2'
		}
	}

	function previewTextResult(
		text: string,
		citations: AiAssistantCitationDto[],
		coverage: AiScopedCoverageDto
	): AiScopedTextResultDto {
		return { type: 'text', text, ...scopedResultCommon(citations, coverage) }
	}

	function previewDraftResult(
		text: string,
		audience: 'internal' | 'customer',
		citations: AiAssistantCitationDto[],
		coverage: AiScopedCoverageDto
	): AiScopedDraftResultDto {
		return { type: 'draft', text, audience, ...scopedResultCommon(citations, coverage) }
	}

	function previewSubtasksResult(
		citations: AiAssistantCitationDto[],
		coverage: AiScopedCoverageDto
	): AiScopedSubtasksResultDto {
		return {
			type: 'subtasks',
			items: [
				{
					id: 'preview-subtask-cursor-allocation',
					title: 'Allocate the sync cursor after domain writes',
					description:
						'Move cursor allocation to the final step of the tenant transaction and cover it with an ordering test.',
					rationale: 'The parent task calls out commit ordering as the correctness-critical invariant.'
				},
				{
					id: 'preview-subtask-rls-proof',
					title: 'Add cross-tenant deny-path coverage',
					description:
						'Exercise two preview workspaces and prove forced RLS rejects cursor reads outside the tenant.',
					rationale:
						'Security isolation is the riskiest acceptance criterion and should be merged independently.'
				},
				{
					id: 'preview-subtask-replay-drill',
					title: 'Replay a failed write transaction',
					description:
						'Use the preview harness to restart mid-commit and verify no duplicate cursor or outbox row appears.',
					rationale:
						'Crash recovery is explicitly mentioned in the task discussion and has a small test surface.'
				}
			],
			...scopedResultCommon(citations, coverage)
		}
	}

	function previewDocEditResult(
		body: Extract<AiScopedRequest, { action: 'docs.rewrite' }>,
		citations: AiAssistantCitationDto[],
		coverage: AiScopedCoverageDto
	): AiScopedDocEditResultDto {
		return {
			type: 'doc_edit',
			originalText: body.scope.targetText,
			replacementText:
				'Peer edits converge through the collaborative room while the server fences persistence with a short-lived lease.',
			blockId: body.scope.blockId,
			targetHash: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
			...scopedResultCommon(citations, coverage)
		}
	}

	function previewChatDigestResult(
		citations: AiAssistantCitationDto[],
		coverage: AiScopedCoverageDto
	): AiScopedChatDigestResultDto {
		return {
			type: 'chat_digest',
			summary:
				'The engineering channel aligned on keeping sync latency below 50ms p95 while preserving offline durability.',
			decisions: [
				{
					text: 'Keep latency under 50ms p95 as the current performance target.',
					messageId: previewMsg2Id
				}
			],
			openQuestions: [
				{
					text: 'Which slowest sync operations should be sampled in the next latency report?',
					messageId: previewMsg2Id
				}
			],
			actionItems: [
				{
					text: 'Hagen reviews the CRDT collaboration RFC before the rollout discussion.',
					messageId: previewMsg1Id
				}
			],
			...scopedResultCommon(citations, coverage)
		}
	}

	function previewBoardProposal(kind: 'brainstorm' | 'diagram' | 'cluster') {
		const sticky = (id: string, x: number, y: number, text: string) => ({
			op: 'create' as const,
			element: {
				id,
				type: 'sticky',
				x,
				y,
				w: 220,
				h: 120,
				colorToken: 'sticky-yellow',
				sizePreset: 'm',
				createdBy: 'preview-local',
				createdAt: 1_763_850_900_000
			},
			text
		})
		if (kind === 'brainstorm') {
			return {
				id: 'preview-scoped-board-brainstorm',
				kind: 'propose' as const,
				summary: 'Three private sticky notes about offline onboarding',
				ops: [
					sticky('preview-ai-sticky-1', 80, 80, 'Capture the user goal before sync starts'),
					sticky('preview-ai-sticky-2', 340, 80, 'Show durable local progress while offline'),
					sticky('preview-ai-sticky-3', 600, 80, 'Explain reconciliation after reconnecting')
				],
				createdBy: 'preview-local',
				createdAt: 1_763_850_900_000,
				prompt: 'Preview brainstorm fixture'
			}
		}
		if (kind === 'diagram') {
			return {
				id: 'preview-scoped-board-diagram',
				kind: 'generate_diagram' as const,
				summary: 'Small onboarding flow diagram with one connector',
				ops: [
					{
						op: 'create' as const,
						element: {
							id: 'preview-ai-node-start',
							type: 'shape',
							shape: 'rounded',
							x: 80,
							y: 120,
							w: 180,
							h: 88,
							createdBy: 'preview-local',
							createdAt: 1_763_850_900_000
						},
						text: 'Capture locally'
					},
					{
						op: 'create' as const,
						element: {
							id: 'preview-ai-node-sync',
							type: 'shape',
							shape: 'rounded',
							x: 360,
							y: 120,
							w: 180,
							h: 88,
							createdBy: 'preview-local',
							createdAt: 1_763_850_900_000
						},
						text: 'Sync when online'
					},
					{
						op: 'create' as const,
						element: {
							id: 'preview-ai-edge-sync',
							type: 'connector',
							x: 260,
							y: 164,
							w: 100,
							h: 0,
							start: { elementId: 'preview-ai-node-start', anchor: { x: 1, y: 0.5 } },
							end: { elementId: 'preview-ai-node-sync', anchor: { x: 0, y: 0.5 } },
							route: 'elbow',
							startArrow: 'none',
							endArrow: 'arrow',
							createdBy: 'preview-local',
							createdAt: 1_763_850_900_000
						}
					}
				],
				createdBy: 'preview-local',
				createdAt: 1_763_850_900_000,
				prompt: 'Preview diagram fixture'
			}
		}
		return {
			id: 'preview-scoped-board-cluster',
			kind: 'cluster_stickies' as const,
			summary: 'Groups selected notes into activation and reliability themes',
			ops: [
				{
					op: 'group' as const,
					ids: ['sticky-activation-1', 'sticky-activation-2'],
					groupId: 'preview-ai-group-activation'
				},
				{
					op: 'move' as const,
					moves: [
						{ id: 'sticky-activation-1', x: 120, y: 120 },
						{ id: 'sticky-activation-2', x: 120, y: 280 },
						{ id: 'sticky-reliability-1', x: 420, y: 120 }
					]
				}
			],
			createdBy: 'preview-local',
			createdAt: 1_763_850_900_000
		}
	}

	function previewScopedResult(body: AiScopedRequest): AiScopedResultDto {
		switch (body.action) {
			case 'tasks.summarize':
				return previewTextResult(
					'ENG-1 is in progress and focused on allocating the sync cursor only after domain and audit writes complete. The remaining risk is proving retry and cross-tenant behavior before rollout.',
					[taskCitation()],
					scopedCoverage(
						'Task ENG-1 plus its discussion',
						4,
						'Included the task, description, and three recent comments.'
					)
				)
			case 'tasks.break_down':
				return previewSubtasksResult(
					[taskCitation()],
					scopedCoverage(
						'Task ENG-1 plus its discussion',
						4,
						'Included the task, description, and three recent comments.'
					)
				)
			case 'tasks.nl_filter':
				return {
					type: 'filter',
					filter: {
						kind: 'and',
						args: [
							{ kind: 'pred', field: 'status_category', op: 'eq', value: 'started' },
							{ kind: 'pred', field: 'priority', op: 'gte', value: 3 },
							{ kind: 'pred', field: 'due_date', op: 'lte', value: { relative: '+1w' } }
						]
					},
					explanation: 'Show high-priority started work due within the next week.',
					...scopedResultCommon(
						[taskCitation()],
						scopedCoverage(
							'Current task list',
							4,
							'Interpreted the request against four visible preview tasks.'
						)
					)
				}
			case 'tasks.find_blockers':
				return {
					type: 'blockers',
					items: [
						{
							taskId: scopedTaskTwoId,
							identifier: 'ENG-2',
							title: 'Wire fractional index rebalancing at 64-character depth',
							kind: 'recorded',
							reason: 'ENG-2 is explicitly blocked by cursor allocation ordering in ENG-1.',
							severity: 'high',
							blockingTaskId: scopedTaskId,
							blockingIdentifier: 'ENG-1'
						},
						{
							taskId: scopedTaskId,
							identifier: 'ENG-1',
							title: 'Enforce contiguous cursor allocation on write commit',
							kind: 'inferred',
							reason: 'The task is high priority, due soon, and still lacks a crash-recovery proof.',
							severity: 'medium'
						}
					],
					...scopedResultCommon(
						[taskCitation()],
						scopedCoverage(
							'Current project task list',
							4,
							'Checked four visible tasks and their recorded relations.'
						)
					)
				}
			case 'mail.summarize':
				return previewTextResult(
					'The customer cannot export workspace data from settings. They need a workaround today; the next step is to confirm the export job error and reply with a recovery path.',
					[mailCitation()],
					scopedCoverage('Mail conversation', 2, 'Included two messages in the selected conversation.')
				)
			case 'mail.handoff':
				return previewDraftResult(
					'Internal handoff: Acme cannot start a workspace export from settings. Confirm whether the export job was created, check the latest worker error, and send the customer a workaround before end of day.',
					'internal',
					[mailCitation()],
					scopedCoverage(
						'Mail conversation',
						2,
						'Included customer and teammate messages only; no private notes were added.'
					)
				)
			case 'mail.draft_reply':
				return previewDraftResult(
					'Thanks for flagging this. I can reproduce the export action failing before a download is created. We are checking the export job now and will follow up with a workaround today.',
					body.audience ?? 'customer',
					[mailCitation()],
					scopedCoverage(
						'Mail conversation',
						2,
						'Used correspondence only; private notes and linked tasks were excluded.'
					)
				)
			case 'mail.triage':
				return {
					type: 'mail_triage',
					items: body.scope.conversationIds.slice(0, 3).map((conversationId, index) => ({
						conversationId,
						subject: index === 0 ? 'Cannot export my workspace data' : 'Annual seat renewal question',
						urgency: index === 0 ? ('urgent' as const) : ('normal' as const),
						reason:
							index === 0
								? 'The customer is blocked on a core workspace export workflow.'
								: 'The question is commercial but not time-critical today.',
						suggestedTags: index === 0 ? ['bug', 'export'] : ['billing', 'renewal'],
						summary:
							index === 0
								? 'Export does not start from workspace settings.'
								: 'Customer asks whether fifteen seats can be added before renewal.'
					})),
					...scopedResultCommon(
						[mailCitation()],
						scopedCoverage(
							'Selected mail conversations',
							body.scope.conversationIds.length,
							'Ranked the selected conversations without reading unrelated inbox rows.'
						)
					)
				}
			case 'docs.draft':
				return previewTextResult(
					'## Collaboration rollout checklist\n\n- Verify fenced room persistence before enabling the rollout.\n- Measure sync latency with two active editors.\n- Document the recovery path for a failed write transaction.',
					[docCitation()],
					scopedCoverage('Document page', 1, 'Used the current page and explicitly linked references.')
				)
			case 'docs.answer':
				return previewTextResult(
					'The page says peer edits converge in the collaborative room, while fenced persistence prevents split-brain writes. The immediate rollout concern is measuring latency with two active editors.',
					[docCitation()],
					scopedCoverage('Document page', 1, 'Answered from the scoped page only.')
				)
			case 'docs.rewrite':
				return previewDocEditResult(
					body,
					[docCitation()],
					scopedCoverage(
						'Selected document text',
						1,
						'The proposal is pinned to the exact selected block and text.'
					)
				)
			case 'whiteboard.brainstorm':
				return {
					type: 'board_proposal',
					proposal: previewBoardProposal('brainstorm'),
					...scopedResultCommon(
						[docCitation()],
						scopedCoverage(
							'Whiteboard selection',
							3,
							'Prepared a private local preview; nothing is written to the board.'
						)
					)
				}
			case 'whiteboard.generate_diagram':
				return {
					type: 'board_proposal',
					proposal: previewBoardProposal('diagram'),
					...scopedResultCommon(
						[docCitation()],
						scopedCoverage(
							'Whiteboard context',
							2,
							'Generated a private diagram preview near the requested offset.'
						)
					)
				}
			case 'whiteboard.cluster':
				return {
					type: 'board_proposal',
					proposal: previewBoardProposal('cluster'),
					...scopedResultCommon(
						[docCitation()],
						scopedCoverage('Selected whiteboard stickies', 3, 'Clustered only the selected sticky notes.')
					)
				}
			case 'whiteboard.summarize':
				return previewTextResult(
					'The board clusters around offline onboarding: capture the user goal locally, make progress durable, and explain reconciliation after reconnecting.',
					[
						{
							...docCitation(),
							entityId: scopedBoardPageId,
							label: 'Offline onboarding whiteboard',
							deepLink: '/docs/offline-onboarding-board'
						}
					],
					scopedCoverage('Whiteboard selection', 3, 'Summarized the selected sticky notes and frame context.')
				)
			case 'chat.catch_up':
				return previewChatDigestResult(
					[chatCitation()],
					scopedCoverage(
						'#engineering messages 1–2',
						2,
						'Included the bounded unread range captured before generation.'
					)
				)
			case 'chat.draft_reply':
				return previewDraftResult(
					'I can take the latency pass today. I will compare the two slowest sync operations and post a short summary here before the rollout review.',
					'internal',
					[chatCitation()],
					scopedCoverage(
						'#engineering messages 1–2',
						2,
						'Drafted from the bounded channel range; nothing was posted.'
					)
				)
		}
	}

	function previewScopedResponse(body: AiScopedRequest): AiScopedResponse {
		// The id is deterministic for one exact request payload, including refinements;
		// it is not a cache key because preview scoped results must always look ephemeral.
		const payloadFingerprint = JSON.stringify(body)
		let hash = 0
		for (let index = 0; index < payloadFingerprint.length; index += 1) {
			hash = (hash * 31 + payloadFingerprint.charCodeAt(index)) >>> 0
		}
		return {
			requestId: `preview-scoped-${body.action.replaceAll('.', '-')}-${hash.toString(16)}`,
			action: body.action,
			result: previewScopedResult(body)
		}
	}

	function previewScopedStreamText(result: AiScopedResultDto): string {
		// Mirror the real server: structured proposals are emitted only after validation.
		if (result.type === 'text' || result.type === 'draft') return result.text
		return ''
	}

	return {
		async listMembers() {
			return previewMembers
		},
		async listComments(taskId) {
			return commentsByTask.get(taskId) ?? []
		},
		async createComment(taskId, bodyText, parentCommentId) {
			const nowIso = new Date().toISOString()
			const next: TaskCommentDto = {
				id: generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				taskId,
				authorType: 'user',
				authorId: PREVIEW_USER_ID,
				body: bodyText,
				bodyText,
				parentCommentId: parentCommentId ?? null,
				reactions: [],
				createdAt: nowIso,
				updatedAt: nowIso,
				deletedAt: null,
				version: 1
			}
			commentsByTask.set(taskId, [...(commentsByTask.get(taskId) ?? []), next])
			return next
		},
		async updateComment(taskId, commentId, body) {
			const list = commentsByTask.get(taskId) ?? []
			const current = list.find((c) => c.id === commentId)
			if (!current) throw new Error('Comment not found')
			if (current.version !== body.version) throw new Error('stale_version')
			const updated: TaskCommentDto = {
				...current,
				body: body.body ?? current.body,
				bodyText: body.bodyText,
				updatedAt: new Date().toISOString(),
				version: current.version + 1
			}
			commentsByTask.set(
				taskId,
				list.map((c) => (c.id === commentId ? updated : c))
			)
			return updated
		},
		async deleteComment(taskId, commentId) {
			const list = commentsByTask.get(taskId) ?? []
			commentsByTask.set(
				taskId,
				list.filter((c) => c.id !== commentId)
			)
		},
		async addCommentReaction(taskId, commentId, emoji) {
			const list = commentsByTask.get(taskId) ?? []
			const current = list.find((c) => c.id === commentId)
			if (!current) throw new Error('Comment not found')
			const existing = current.reactions ?? []
			const reaction = existing.find((r) => r.emoji === emoji)
			const nextReactions = reaction
				? existing.map((r) =>
						r.emoji === emoji ? { emoji, userIds: [...new Set([...r.userIds, PREVIEW_USER_ID])] } : r
					)
				: [...existing, { emoji, userIds: [PREVIEW_USER_ID] }]
			const updated: TaskCommentDto = { ...current, reactions: nextReactions }
			commentsByTask.set(
				taskId,
				list.map((c) => (c.id === commentId ? updated : c))
			)
			return updated
		},
		async removeCommentReaction(taskId, commentId, emoji) {
			const list = commentsByTask.get(taskId) ?? []
			const current = list.find((c) => c.id === commentId)
			if (!current) throw new Error('Comment not found')
			const nextReactions = (current.reactions ?? [])
				.map((r) =>
					r.emoji === emoji ? { emoji, userIds: r.userIds.filter((id) => id !== PREVIEW_USER_ID) } : r
				)
				.filter((r) => r.userIds.length > 0)
			const updated: TaskCommentDto = { ...current, reactions: nextReactions }
			commentsByTask.set(
				taskId,
				list.map((c) => (c.id === commentId ? updated : c))
			)
			return updated
		},
		async listRelations(taskId) {
			return relationsByTask.get(taskId) ?? []
		},
		async createRelation(taskId, targetTaskId, kind) {
			const next: TaskRelationDto = {
				id: generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				sourceTaskId: taskId,
				targetTaskId,
				kind,
				createdBy: PREVIEW_USER_ID,
				createdAt: new Date().toISOString()
			}
			relationsByTask.set(taskId, [...(relationsByTask.get(taskId) ?? []), next])
			return next
		},
		async listModules(projectId, archived = 'active') {
			return engine.collections.projectModules.toArray
				.filter(
					(m) =>
						m.projectId === projectId &&
						(archived === 'all' || (archived === 'active' ? m.archivedAt === null : m.archivedAt !== null))
				)
				.sort((a, b) => a.position.localeCompare(b.position))
		},
		async createModule(projectId, body) {
			const existing = engine.collections.projectModules.toArray
				.filter((m) => m.projectId === projectId)
				.sort((a, b) => a.position.localeCompare(b.position))
			const nowIso = new Date().toISOString()
			const created: ProjectModuleDto = {
				id: body.id ?? generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				projectId,
				name: body.name.trim(),
				description: body.description ?? '',
				status: body.status ?? 'backlog',
				leadUserId: body.leadUserId ?? null,
				memberIds: [...(body.memberIds ?? [])],
				startDate: body.startDate ?? null,
				endDate: body.endDate ?? null,
				archivedAt: null,
				links: [...(body.links ?? [])],
				position: body.position ?? generateKeyBetween(existing.at(-1)?.position ?? null, null),
				createdBy: PREVIEW_USER_ID,
				createdAt: nowIso,
				updatedAt: nowIso,
				version: 1
			}
			engine.collections.projectModulesManaged.upsertMany([created])
			void engine.persistReplica()
			return created
		},
		async getModuleDetail(projectId, moduleId) {
			const module = engine.collections.projectModules.get(moduleId)
			if (!module || module.projectId !== projectId) throw new Error('Module not found')
			const statuses = engine.collections.projectStatuses.toArray
			const statusById = new Map(statuses.map((s) => [s.id, s]))
			const tasks = engine.collections.tasks.toArray.filter(
				(t) =>
					t.deletedAt === null &&
					(t.triageStatus === 'none' || t.triageStatus === 'accepted') &&
					(t.moduleIds ?? []).includes(moduleId)
			)
			const progress = computeModuleProgress(tasks, (id) => statusById.get(id)?.category)
			const drill = computeModuleDrilldowns(tasks)
			const pages = engine.collections.projectPageLinks.toArray
				.filter((l) => l.projectId === projectId)
				.sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.position.localeCompare(b.position))
				.flatMap((l) => {
					const doc = engine.collections.docPages.get(l.pageId)
					return doc && doc.archivedAt === null
						? [
								{
									pageId: doc.id,
									title: doc.title,
									slug: doc.slug,
									icon: doc.icon,
									pinned: l.pinned,
									position: l.position
								}
							]
						: []
				})
			const recentActivity = tasks
				.flatMap((t) => taskActivityByTask.get(t.id) ?? [])
				.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
				.slice(0, 20)
			const detail: ProjectModuleDetailDto = {
				module,
				progress: {
					total: progress.total,
					open: progress.open,
					completed: progress.completed,
					cancelled: progress.cancelled,
					denominator: progress.denominator,
					percentCompleted: progress.percentCompleted,
					estimatePercent: progress.estimatePercent,
					totalEstimate: progress.totalEstimate,
					completedEstimate: progress.completedEstimate,
					unestimated: progress.unestimated,
					hasEstimate: progress.hasEstimate
				},
				drilldowns: {
					byStatus: drill.byStatus.map((row) => ({
						statusId: row.statusId,
						statusName: statusById.get(row.statusId)?.name ?? 'Unknown',
						category: statusById.get(row.statusId)?.category ?? 'unstarted',
						count: row.count
					})),
					byAssignee: drill.byAssignee.map((r) => ({ ...r })),
					byLabel: drill.byLabel.map((r) => ({ ...r })),
					byPriority: drill.byPriority.map((r) => ({ ...r }))
				},
				tasks,
				pages,
				recentActivity: recentActivity as unknown as Record<string, unknown>[]
			}
			return detail
		},
		async updateModule(projectId, moduleId, body) {
			const current = engine.collections.projectModules.get(moduleId)
			if (!current || current.projectId !== projectId) throw new Error('Module not found')
			if (current.version !== body.version) throw new Error('stale_version')
			const updated: ProjectModuleDto = {
				...current,
				name: body.name?.trim() ?? current.name,
				description: body.description ?? current.description,
				status: body.status ?? current.status,
				leadUserId: body.leadUserId === undefined ? current.leadUserId : body.leadUserId,
				memberIds: body.memberIds ? [...new Set(body.memberIds)] : current.memberIds,
				startDate: body.startDate === undefined ? current.startDate : body.startDate,
				endDate: body.endDate === undefined ? current.endDate : body.endDate,
				links: body.links ?? current.links,
				archivedAt:
					body.archived === undefined
						? current.archivedAt
						: body.archived
							? (current.archivedAt ?? new Date().toISOString())
							: null,
				position: body.position ?? current.position,
				updatedAt: new Date().toISOString(),
				version: current.version + 1
			}
			engine.collections.projectModulesManaged.upsertMany([updated])
			void engine.persistReplica()
			return updated
		},
		async setTaskModules(taskId, body) {
			const current = engine.collections.tasks.get(taskId)
			if (!current) throw new Error('Task not found')
			if (current.version !== body.version) throw new Error('stale_version')
			const moduleIds = [...new Set(body.moduleIds)]
			const before = current.moduleIds ?? []
			for (const moduleId of moduleIds) {
				const mod = engine.collections.projectModules.get(moduleId)
				if (!mod || mod.projectId !== current.projectId) {
					throw new Error('Module must belong to the same project')
				}
				if (mod.archivedAt !== null && !before.includes(moduleId)) {
					throw new Error('Archived modules cannot accept new task links')
				}
			}
			const updated: TaskDto = {
				...current,
				moduleIds,
				updatedAt: new Date().toISOString(),
				version: current.version + 1
			}
			engine.collections.tasksManaged.upsertMany([updated])
			pushPreviewActivity(updated, 'modules_changed', { moduleIds: { from: before, to: moduleIds } })
			void engine.persistReplica()
			return { task: updated, moduleIds }
		},
		async listTaskActivity(taskId, cursor, limit = 50) {
			const rows = taskActivityByTask.get(taskId) ?? []
			const start = cursor ? Number(cursor) || 0 : 0
			const page = rows.slice(start, start + limit)
			return {
				data: page,
				nextCursor: start + page.length < rows.length ? String(start + page.length) : null,
				hasMore: start + page.length < rows.length
			}
		},
		async listTaskAttachments(taskId) {
			return taskAttachmentsByTask.get(taskId) ?? []
		},
		async linkTaskAttachment(taskId, fileId) {
			const file = previewFiles.get(fileId)
			if (!file) throw new Error('File not found')
			const existing = (taskAttachmentsByTask.get(taskId) ?? []).find((a) => a.fileId === fileId)
			if (existing) return existing
			const link: TaskAttachmentDto = {
				id: generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				taskId,
				fileId,
				createdBy: PREVIEW_USER_ID,
				createdAt: new Date().toISOString(),
				file
			}
			taskAttachmentsByTask.set(taskId, [...(taskAttachmentsByTask.get(taskId) ?? []), link])
			const task = engine.collections.tasks.get(taskId)
			if (task) pushPreviewActivity(task, 'attachment_linked', { fileId, filename: file.filename })
			return link
		},
		async unlinkTaskAttachment(taskId, fileId) {
			taskAttachmentsByTask.set(
				taskId,
				(taskAttachmentsByTask.get(taskId) ?? []).filter((a) => a.fileId !== fileId)
			)
		},
		async listTaskLinks(taskId) {
			return taskLinksByTask.get(taskId) ?? []
		},
		async createTaskLink(taskId, body) {
			let url: URL
			try {
				url = new URL(body.url)
			} catch {
				throw new Error('Invalid URL')
			}
			if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('Invalid URL protocol')
			const link: TaskLinkDto = {
				id: generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				taskId,
				url: url.toString(),
				title: body.title?.trim() || url.hostname,
				createdBy: PREVIEW_USER_ID,
				createdAt: new Date().toISOString()
			}
			taskLinksByTask.set(taskId, [...(taskLinksByTask.get(taskId) ?? []), link])
			const task = engine.collections.tasks.get(taskId)
			if (task) pushPreviewActivity(task, 'link_added', { url: link.url, title: link.title })
			return link
		},
		async deleteTaskLink(taskId, linkId) {
			taskLinksByTask.set(
				taskId,
				(taskLinksByTask.get(taskId) ?? []).filter((l) => l.id !== linkId)
			)
		},
		async listTaskPages(taskId) {
			return taskPagesByTask.get(taskId) ?? []
		},
		async linkTaskPage(taskId, pageId) {
			const doc = engine.collections.docPages.get(pageId)
			if (!doc || doc.archivedAt !== null) throw new Error('Document page not found')
			const summary: TaskPageSummaryDto = {
				pageId: doc.id,
				title: doc.title,
				slug: doc.slug,
				icon: doc.icon
			}
			const existing = taskPagesByTask.get(taskId) ?? []
			if (!existing.some((p) => p.pageId === pageId)) {
				taskPagesByTask.set(taskId, [...existing, summary])
			}
			return summary
		},
		async unlinkTaskPage(taskId, pageId) {
			taskPagesByTask.set(
				taskId,
				(taskPagesByTask.get(taskId) ?? []).filter((p) => p.pageId !== pageId)
			)
		},
		async getTaskSubscription(taskId) {
			const existing = taskSubscriptions.get(taskId)
			if (existing) return existing
			const task = engine.collections.tasks.get(taskId)
			return {
				taskId,
				userId: PREVIEW_USER_ID,
				subscribed: task ? task.creatorId === PREVIEW_USER_ID || task.assigneeId === PREVIEW_USER_ID : false,
				muted: false
			}
		},
		async updateTaskSubscription(taskId, body) {
			const next: TaskSubscriptionDto = {
				taskId,
				userId: PREVIEW_USER_ID,
				subscribed: body.subscribed,
				muted: body.subscribed ? (body.muted ?? false) : false
			}
			taskSubscriptions.set(taskId, next)
			return next
		},
		async duplicateTask(taskId, body) {
			const source = engine.collections.tasks.get(taskId)
			if (!source) throw new Error('Task not found')
			const include = body.include ?? {}
			const project = engine.collections.projects.get(source.projectId)
			const siblings = engine.collections.tasks.toArray.filter((t) => t.projectId === source.projectId)
			const number = Math.max(0, ...siblings.map((t) => t.number)) + 1
			const nowIso = new Date().toISOString()
			const duplicate: TaskDto = {
				...source,
				id: generateUuidV7(),
				number,
				identifier: `${project?.key ?? source.projectKey}-${number}`,
				title: body.title?.trim() ?? `${source.title} (copy)`.slice(0, 500),
				description: include.description === false ? null : source.description,
				descriptionText: include.description === false ? '' : source.descriptionText,
				priority: include.priority === false ? 0 : source.priority,
				assigneeId: include.assignee === false ? null : source.assigneeId,
				assigneeType: include.assignee === false ? null : source.assigneeType,
				startDate: include.dates ? source.startDate : null,
				dueDate: include.dates ? source.dueDate : null,
				estimate: include.estimate === false ? null : source.estimate,
				labelIds: include.labels === false ? [] : [...source.labelIds],
				parentId: include.parent ? source.parentId : null,
				cycleId: include.cycle === false ? null : source.cycleId,
				milestoneId: include.milestone === false ? null : (source.milestoneId ?? null),
				moduleIds: include.modules === false ? [] : [...(source.moduleIds ?? [])],
				triageStatus: 'none',
				triageSnoozedUntil: null,
				triageDeclinedReason: null,
				closedAt: null,
				createdAt: nowIso,
				updatedAt: nowIso,
				deletedAt: null,
				version: 1
			}
			engine.collections.tasksManaged.upsertMany([duplicate])
			pushPreviewActivity(duplicate, 'duplicated', {
				sourceTaskId: source.id,
				sourceIdentifier: source.identifier
			})
			void engine.persistReplica()
			return duplicate
		},
		async previewTaskMove(taskId, body) {
			const task = engine.collections.tasks.get(taskId)
			if (!task) throw new Error('Task not found')
			const target = engine.collections.projects.get(body.projectId)
			if (!target) throw new Error('Target project not found')
			const statuses = engine.collections.projectStatuses.toArray.filter((s) => s.projectId === target.id)
			const plan = computeMoveClearPlan(
				{ ...task, milestoneId: task.milestoneId ?? null, moduleIds: task.moduleIds ?? [] },
				{
					projectId: target.id,
					statuses: statuses.map((s) => ({
						id: s.id,
						name: s.name,
						category: s.category,
						isDefault: s.isDefault
					})),
					cycleIds: engine.collections.cycles.toArray
						.filter((c) => c.projectId === target.id)
						.map((c) => c.id),
					milestoneIds: engine.collections.projectMilestones.toArray
						.filter((m) => m.projectId === target.id)
						.map((m) => m.id),
					moduleIds: engine.collections.projectModules.toArray
						.filter((m) => m.projectId === target.id)
						.map((m) => m.id),
					labelsRestricted: target.labelsRestricted,
					linkedLabelIds: engine.collections.projectLabelLinks.toArray
						.filter((l) => l.projectId === target.id)
						.map((l) => l.labelId)
				},
				body.statusId
			)
			const preview: MoveTaskPreviewDto = {
				taskId,
				fromProjectId: task.projectId,
				targetProjectId: target.id,
				targetProjectKey: target.key,
				targetProjectName: target.name,
				targetStatusId: plan.targetStatusId,
				targetStatusName: plan.targetStatusName,
				clears: {
					cycleId: plan.clears.cycleId,
					milestoneId: plan.clears.milestoneId,
					parentId: plan.clears.parentId,
					moduleIds: [...plan.clears.moduleIds],
					labelIds: [...plan.clears.labelIds],
					statusRemapped: plan.clears.statusRemapped
				},
				warnings: [...plan.warnings]
			}
			return preview
		},
		async batchUpdateTasks(body) {
			const loaded = body.updates.map((item) => {
				const current = engine.collections.tasks.get(item.taskId)
				if (!current) throw new Error(`Task ${item.taskId} not found`)
				if (current.version !== item.version) throw new Error('stale_version')
				return { current, patch: item.patch }
			})
			const nowIso = new Date().toISOString()
			const data = loaded.map(({ current, patch }) => {
				const nextStatusId = patch.statusId ?? current.statusId
				const status = engine.collections.projectStatuses.get(nextStatusId)
				const closed = status?.category === 'completed' || status?.category === 'cancelled'
				const updated: TaskDto = {
					...current,
					title: patch.title?.trim() ?? current.title,
					statusId: nextStatusId,
					priority: patch.priority ?? current.priority,
					assigneeId: patch.assigneeId === undefined ? current.assigneeId : patch.assigneeId,
					assigneeType:
						patch.assigneeId === undefined
							? current.assigneeType
							: patch.assigneeId === null
								? null
								: (patch.assigneeType ?? 'user'),
					startDate: patch.startDate === undefined ? current.startDate : patch.startDate,
					dueDate: patch.dueDate === undefined ? current.dueDate : patch.dueDate,
					estimate: patch.estimate === undefined ? current.estimate : patch.estimate,
					labelIds: patch.labelIds ?? current.labelIds,
					closedAt: closed ? (current.closedAt ?? nowIso) : null,
					updatedAt: nowIso,
					version: current.version + 1
				}
				return updated
			})
			engine.collections.tasksManaged.upsertMany(data)
			for (const task of data) pushPreviewActivity(task, 'updated', { fields: ['table'] })
			void engine.persistReplica()
			return { data, cursor: 0 }
		},
		async getProjectIntakeConfig(projectId) {
			const project = engine.collections.projects.get(projectId)
			if (!project) throw new Error('Project not found')
			return normalizeIntakeConfig(project.intakeConfig ?? DEFAULT_INTAKE_CONFIG) as IntakeConfigDto
		},
		async updateProjectIntakeConfig(projectId, body) {
			const project = engine.collections.projects.get(projectId)
			if (!project) throw new Error('Project not found')
			const next = normalizeIntakeConfig({
				...normalizeIntakeConfig(project.intakeConfig ?? DEFAULT_INTAKE_CONFIG),
				...body
			}) as IntakeConfigDto
			engine.collections.projectsManaged.upsertMany([
				{
					...project,
					intakeConfig: next,
					updatedAt: new Date().toISOString(),
					version: project.version + 1
				}
			])
			void engine.persistReplica()
			return next
		},
		async listIntakeRequests(projectId, state = 'pending') {
			const tasks = engine.collections.tasks.toArray.filter((task) => {
				if (projectId && task.projectId !== projectId) return false
				if (task.deletedAt !== null) return false
				if (state === 'pending') return task.triageStatus === 'pending'
				if (state === 'snoozed') return task.triageStatus === 'snoozed'
				return (
					task.triageStatus === 'accepted' ||
					task.triageStatus === 'declined' ||
					task.triageStatus === 'merged'
				)
			})
			return tasks.map((task) => {
				const comments = commentsByTask.get(task.id) ?? []
				const duplicate =
					task.triageStatus === 'merged'
						? (relationsByTask.get(task.id) ?? []).find((r) => r.kind === 'duplicates')
						: undefined
				const duplicateTask = duplicate ? engine.collections.tasks.get(duplicate.targetTaskId) : undefined
				const info = (taskActivityByTask.get(task.id) ?? []).find((a) => a.kind === 'intake.info_requested')
				const outcomeState =
					task.triageStatus === 'snoozed'
						? ('snoozed' as const)
						: task.triageStatus === 'declined'
							? ('declined' as const)
							: task.triageStatus === 'merged'
								? ('merged' as const)
								: task.triageStatus === 'accepted'
									? ('accepted' as const)
									: ('pending' as const)
				const resolved =
					outcomeState === 'accepted' || outcomeState === 'declined' || outcomeState === 'merged'
				return {
					task,
					requestOwnerId: task.creatorId,
					context: task.descriptionText,
					comments,
					outcome: {
						state: outcomeState,
						reason: task.triageDeclinedReason,
						mergedIntoTaskId: duplicate?.targetTaskId ?? null,
						mergedIntoIdentifier: duplicateTask?.identifier ?? null,
						infoRequestedAt: info?.createdAt ?? null,
						infoRequestNote:
							typeof info?.changes['note'] === 'string' ? (info.changes['note'] as string) : null,
						resolvedAt: resolved ? (task.closedAt ?? task.updatedAt) : null
					}
				} satisfies IntakeRequestDto
			})
		},
		async submitIntakeRequest(projectId, body) {
			const project = engine.collections.projects.get(projectId)
			if (!project) throw new Error('Project not found')
			if (project.archivedAt !== null) throw new Error('Project is archived')
			const config = normalizeIntakeConfig(project.intakeConfig ?? DEFAULT_INTAKE_CONFIG)
			const statuses = engine.collections.projectStatuses.toArray
				.filter((s) => s.projectId === projectId)
				.sort((a, b) => a.position.localeCompare(b.position))
			const status =
				(config.defaultStatusId ? statuses.find((s) => s.id === config.defaultStatusId) : undefined) ??
				statuses.find((s) => s.isDefault) ??
				statuses[0]
			if (!status) throw new Error('Project has no workflow state')
			const siblings = engine.collections.tasks.toArray.filter((t) => t.projectId === projectId)
			const number = Math.max(0, ...siblings.map((t) => t.number)) + 1
			const nowIso = new Date().toISOString()
			const created: TaskDto = {
				id: generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				projectId,
				projectKey: project.key,
				number,
				identifier: `${project.key}-${number}`,
				parentId: null,
				cycleId: null,
				milestoneId: null,
				title: body.title.trim(),
				description: null,
				descriptionText: body.descriptionText ?? '',
				statusId: status.id,
				priority: 0,
				assigneeType: config.defaultAssigneeId ? 'user' : null,
				assigneeId: config.defaultAssigneeId,
				creatorId: PREVIEW_USER_ID,
				position: generateKeyBetween(siblings.at(-1)?.position ?? null, null),
				startDate: null,
				dueDate: null,
				estimate: null,
				triageStatus: 'pending',
				triageSnoozedUntil: null,
				triageDeclinedReason: null,
				sourceKind: body.sourceKind ?? 'form',
				closedAt: null,
				labelIds: [...config.defaultLabelIds],
				moduleIds: [],
				createdAt: nowIso,
				updatedAt: nowIso,
				deletedAt: null,
				version: 1
			}
			engine.collections.tasksManaged.upsertMany([created])
			pushPreviewActivity(created, 'intake.submitted', {
				sourceKind: created.sourceKind,
				title: created.title
			})
			void engine.persistReplica()
			return { id: created.id, state: 'pending' as const }
		},
		async getProjectAnalytics(projectId, query) {
			const project = engine.collections.projects.get(projectId)
			if (!project) throw new Error('Project not found')
			const today = new Date().toLocaleDateString('en-CA')
			const to = query?.to ?? today
			const fromDate = new Date(`${to}T00:00:00Z`)
			fromDate.setUTCDate(fromDate.getUTCDate() - 29)
			const from = query?.from ?? fromDate.toISOString().slice(0, 10)
			if (!isValidIsoCalendarDate(from) || !isValidIsoCalendarDate(to)) {
				throw new Error('Analytics dates must be YYYY-MM-DD')
			}
			const statuses = engine.collections.projectStatuses.toArray
			const categoryByStatus = new Map(statuses.map((s) => [s.id, s.category]))
			const allTasks = engine.collections.tasks.toArray.filter((t) => t.projectId === projectId)
			const tasksForAnalytics = query?.cycleId
				? allTasks.map((t) => ({ ...t, cycleId: t.cycleId }))
				: allTasks
			const aggregate = computeAnalyticsAggregate({
				tasks: tasksForAnalytics,
				categoryOfStatus: (id) => categoryByStatus.get(id),
				relations: engine.collections.taskRelations.toArray,
				today,
				from,
				to,
				cycleId: query?.cycleId ?? null,
				cycleScopeEvents: []
			})
			const result: ProjectAnalyticsDto = {
				projectId,
				asOf: new Date().toISOString(),
				from,
				to,
				timezone: project.timezone ?? 'UTC',
				today,
				empty: aggregate.empty,
				scope: {
					total: aggregate.scope.total,
					open: aggregate.scope.open,
					completed: aggregate.scope.completed,
					cancelled: aggregate.scope.cancelled,
					denominator: aggregate.scope.denominator,
					percentCompleted: aggregate.scope.percentCompleted,
					overdue: aggregate.scope.overdue,
					blocked: aggregate.scope.blocked,
					unestimated: aggregate.scope.unestimated,
					totalEstimate: aggregate.scope.totalEstimate,
					completedEstimate: aggregate.scope.completedEstimate,
					estimatePercent: aggregate.scope.estimatePercent,
					hasEstimate: aggregate.scope.hasEstimate
				},
				workload: aggregate.workload.map((r) => ({ ...r })),
				deliveryTrend: aggregate.deliveryTrend.map((r) => ({ ...r })),
				cycleScope: aggregate.cycleScope.map((r) => ({
					...r,
					cycleName: engine.collections.cycles.get(r.cycleId)?.name ?? r.cycleId.slice(0, 8)
				})),
				historyBoundary: null,
				cached: false
			}
			return result
		},
		async listProjectTaskTypes(projectId) {
			if (!engine.collections.projects.get(projectId)) throw new Error('Project not found')
			ensureDefaultProjectType(projectId)
			return previewTypeConfig(projectId).types.sort((a, b) => a.position.localeCompare(b.position))
		},
		async createProjectTaskType(projectId, body) {
			if (!engine.collections.projects.get(projectId)) throw new Error('Project not found')
			const nowIso = new Date().toISOString()
			const types = previewTypeConfig(projectId).types
			if (body.isDefault) {
				engine.collections.projectTaskTypesManaged.upsertMany(
					types.map((t) => ({ ...t, isDefault: false, updatedAt: nowIso, version: t.version + 1 }))
				)
			}
			const created: ProjectTaskTypeDto = {
				id: body.id ?? generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				projectId,
				name: body.name.trim(),
				description: body.description ?? '',
				icon: body.icon ?? null,
				color: body.color ?? 'neutral',
				isDefault: body.isDefault === true || types.length === 0,
				propertyIds: (body.properties ?? []).map((p) => p.propertyId),
				requiredPropertyIds: (body.properties ?? []).filter((p) => p.required).map((p) => p.propertyId),
				position: body.position ?? generateKeyBetween(types.at(-1)?.position ?? null, null),
				archivedAt: null,
				createdBy: PREVIEW_USER_ID,
				createdAt: nowIso,
				updatedAt: nowIso,
				version: 1
			}
			engine.collections.projectTaskTypesManaged.upsertMany([created])
			void engine.persistReplica()
			return created
		},
		async updateProjectTaskType(projectId, typeId, body) {
			const current = engine.collections.projectTaskTypes.get(typeId)
			if (!current || current.projectId !== projectId) throw new Error('Task type not found')
			if (current.version !== body.version) throw new Error('stale_version')
			const nowIso = new Date().toISOString()
			if (body.isDefault) {
				engine.collections.projectTaskTypesManaged.upsertMany(
					engine.collections.projectTaskTypes.toArray
						.filter((t) => t.projectId === projectId && t.id !== typeId)
						.map((t) => ({ ...t, isDefault: false, updatedAt: nowIso, version: t.version + 1 }))
				)
			}
			const updated: ProjectTaskTypeDto = {
				...current,
				name: body.name?.trim() ?? current.name,
				description: body.description ?? current.description,
				icon: body.icon === undefined ? current.icon : body.icon,
				color: body.color ?? current.color,
				isDefault: body.isDefault ?? current.isDefault,
				propertyIds: body.properties ? body.properties.map((p) => p.propertyId) : current.propertyIds,
				requiredPropertyIds: body.properties
					? body.properties.filter((p) => p.required).map((p) => p.propertyId)
					: current.requiredPropertyIds,
				position: body.position ?? current.position,
				archivedAt:
					body.archived === undefined
						? current.archivedAt
						: body.archived
							? (current.archivedAt ?? nowIso)
							: null,
				updatedAt: nowIso,
				version: current.version + 1
			}
			engine.collections.projectTaskTypesManaged.upsertMany([updated])
			void engine.persistReplica()
			return updated
		},
		async listProjectProperties(projectId) {
			if (!engine.collections.projects.get(projectId)) throw new Error('Project not found')
			ensureDefaultProjectType(projectId)
			return engine.collections.projectProperties.toArray
				.filter((p) => p.projectId === projectId)
				.sort((a, b) => a.position.localeCompare(b.position))
		},
		async createProjectProperty(projectId, body) {
			if (!engine.collections.projects.get(projectId)) throw new Error('Project not found')
			const nowIso = new Date().toISOString()
			const existing = engine.collections.projectProperties.toArray.filter((p) => p.projectId === projectId)
			const created: ProjectPropertyDto = {
				id: body.id ?? generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				projectId,
				name: body.name.trim(),
				description: body.description ?? '',
				type: body.type,
				options:
					body.type === 'single_select' || body.type === 'multi_select'
						? (body.options ?? []).map((o) => ({
								id: o.id,
								name: o.name,
								...(o.color ? { color: o.color } : {}),
								...(o.retired ? { retired: true } : {})
							}))
						: [],
				required: body.required === true,
				position: body.position ?? generateKeyBetween(existing.at(-1)?.position ?? null, null),
				archivedAt: null,
				createdBy: PREVIEW_USER_ID,
				createdAt: nowIso,
				updatedAt: nowIso,
				version: 1
			}
			engine.collections.projectPropertiesManaged.upsertMany([created])
			void engine.persistReplica()
			return created
		},
		async updateProjectProperty(projectId, propertyId, body) {
			const current = engine.collections.projectProperties.get(propertyId)
			if (!current || current.projectId !== projectId) throw new Error('Property not found')
			if (current.version !== body.version) throw new Error('stale_version')
			let options = current.options
			if (body.options !== undefined) {
				const incoming = body.options.map((o) => ({
					id: o.id,
					name: o.name,
					...(o.color ? { color: o.color } : {}),
					...(o.retired ? { retired: true } : {})
				}))
				const existingById = new Map(current.options.map((o) => [o.id, o]))
				const seen = new Set(incoming.map((o) => o.id))
				options = incoming.map((o) => {
					const prev = existingById.get(o.id)
					return prev?.retired ? { ...o, retired: true } : o
				})
				for (const prev of current.options) {
					if (!seen.has(prev.id)) options.push({ ...prev, retired: true })
				}
			}
			const updated: ProjectPropertyDto = {
				...current,
				name: body.name?.trim() ?? current.name,
				description: body.description ?? current.description,
				options,
				required: body.required ?? current.required,
				position: body.position ?? current.position,
				archivedAt:
					body.archived === undefined
						? current.archivedAt
						: body.archived
							? (current.archivedAt ?? new Date().toISOString())
							: null,
				updatedAt: new Date().toISOString(),
				version: current.version + 1
			}
			engine.collections.projectPropertiesManaged.upsertMany([updated])
			void engine.persistReplica()
			return updated
		},
		async previewTaskTypeConversion(taskId, body) {
			const task = engine.collections.tasks.get(taskId)
			if (!task) throw new Error('Task not found')
			const config = previewTypeConfig(task.projectId)
			const fromType = config.types.find((t) => t.id === task.typeId) ?? null
			const toType = config.types.find((t) => t.id === body.typeId)
			if (!toType) throw new Error('Task type not found')
			const preview = previewTypeConversion({
				fromType,
				toType,
				properties: config.properties,
				values: task.propertyValues ?? {},
				incomingValues: body.propertyValues ?? {}
			})
			return {
				taskId,
				fromTypeId: preview.fromTypeId,
				toTypeId: preview.toTypeId,
				keepPropertyIds: [...preview.keepPropertyIds],
				incompatibleFields: preview.incompatibleFields.map((f) => ({ ...f })),
				missingRequiredFields: preview.missingRequiredFields.map((f) => ({ ...f })),
				canConvertWithClear: preview.canConvertWithClear,
				canConvertAsIs: preview.canConvertAsIs
			}
		},
		async setTaskType(taskId, body) {
			const current = engine.collections.tasks.get(taskId)
			if (!current) throw new Error('Task not found')
			if (current.version !== body.version) throw new Error('stale_version')
			const config = previewTypeConfig(current.projectId)
			const fromType = config.types.find((t) => t.id === current.typeId) ?? null
			const toType = config.types.find((t) => t.id === body.typeId)
			if (!toType || toType.archivedAt !== null) throw new Error('Task type not found')
			const existingValues = current.propertyValues ?? {}
			const preview = previewTypeConversion({
				fromType,
				toType,
				properties: config.properties,
				values: existingValues,
				incomingValues: body.propertyValues ?? {}
			})
			if (preview.incompatibleFields.length > 0 && !body.clearIncompatible) {
				throw new Error('Incompatible properties must be cleared')
			}
			const combined: Record<string, unknown> = { ...existingValues, ...(body.propertyValues ?? {}) }
			const values: Record<string, unknown> = {}
			for (const [key, value] of Object.entries(combined)) {
				if (preview.incompatibleFields.some((f) => f.propertyId === key)) continue
				values[key] = value
			}
			const normalized = validateTaskValues(current.projectId, toType.id, values, existingValues)
			const updated: TaskDto = {
				...current,
				typeId: toType.id,
				propertyValues: normalized,
				updatedAt: new Date().toISOString(),
				version: current.version + 1
			}
			engine.collections.tasksManaged.upsertMany([updated])
			pushPreviewActivity(updated, 'type_changed', {
				fromTypeId: current.typeId ?? null,
				toTypeId: toType.id
			})
			void engine.persistReplica()
			return updated
		},
		async setTaskProperties(taskId, body) {
			const current = engine.collections.tasks.get(taskId)
			if (!current) throw new Error('Task not found')
			if (current.version !== body.version) throw new Error('stale_version')
			const config = previewTypeConfig(current.projectId)
			const type =
				config.types.find((t) => t.id === current.typeId) ??
				config.types.find((t) => t.isDefault) ??
				config.types[0]!
			const merged: Record<string, unknown> = { ...(current.propertyValues ?? {}), ...body.values }
			for (const [key, value] of Object.entries(body.values)) {
				if (value === null) delete merged[key]
			}
			const normalized = validateTaskValues(current.projectId, type.id, merged, current.propertyValues ?? {})
			const updated: TaskDto = {
				...current,
				typeId: current.typeId ?? type.id,
				propertyValues: normalized,
				updatedAt: new Date().toISOString(),
				version: current.version + 1
			}
			engine.collections.tasksManaged.upsertMany([updated])
			pushPreviewActivity(updated, 'properties_changed', { values: body.values })
			void engine.persistReplica()
			return updated
		},
		async listProjectTemplates() {
			return [...previewProjectTemplates].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
		},
		async createProjectTemplate(body) {
			const nowIso = new Date().toISOString()
			let definition = body.definition ?? {}
			if (body.sourceProjectId && !body.definition) {
				const source = engine.collections.projects.get(body.sourceProjectId)
				if (!source) throw new Error('Source project not found')
				const include = body.include ?? {}
				definition = {
					version: 1,
					features: source.features,
					states:
						include.states === false
							? []
							: engine.collections.projectStatuses.toArray
									.filter((s) => s.projectId === source.id)
									.map((s, i) => ({
										key: `state-${i + 1}`,
										name: s.name,
										category: s.category,
										color: s.color,
										isDefault: s.isDefault
									})),
					views:
						include.views === false
							? []
							: engine.collections.savedViews.toArray
									.filter((v) => v.projectId === source.id)
									.map((v, i) => ({ key: `view-${i + 1}`, name: v.name, layout: v.layout })),
					pages: [],
					modules:
						include.modules === false
							? []
							: engine.collections.projectModules.toArray
									.filter((m) => m.projectId === source.id && m.archivedAt === null)
									.map((m, i) => ({ key: `module-${i + 1}`, name: m.name, status: m.status })),
					labels:
						include.labels === false
							? []
							: engine.collections.labels.toArray.map((l, i) => ({
									key: `label-${i + 1}`,
									name: l.name,
									color: l.color
								}))
				}
			}
			const created: ProjectTemplateDto = {
				id: body.id ?? generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				name: body.name.trim(),
				description: body.description ?? '',
				definition,
				createdBy: PREVIEW_USER_ID,
				createdAt: nowIso,
				updatedAt: nowIso,
				version: 1
			}
			previewProjectTemplates.unshift(created)
			return created
		},
		async updateProjectTemplate(id, body) {
			const index = previewProjectTemplates.findIndex((t) => t.id === id)
			if (index < 0) throw new Error('Template not found')
			const current = previewProjectTemplates[index]!
			if (current.version !== body.version) throw new Error('stale_version')
			const updated: ProjectTemplateDto = {
				...current,
				name: body.name?.trim() ?? current.name,
				description: body.description ?? current.description,
				definition: body.definition ?? current.definition,
				updatedAt: new Date().toISOString(),
				version: current.version + 1
			}
			previewProjectTemplates[index] = updated
			return updated
		},
		async deleteProjectTemplate(id) {
			const index = previewProjectTemplates.findIndex((t) => t.id === id)
			if (index >= 0) previewProjectTemplates.splice(index, 1)
		},
		async previewProjectTemplate(id, body) {
			const template = previewProjectTemplates.find((t) => t.id === id)
			if (!template) throw new Error('Template not found')
			const def = template.definition as Record<string, unknown>
			const arr = (key: string) => (Array.isArray(def[key]) ? (def[key] as Record<string, unknown>[]) : [])
			return {
				templateId: template.id,
				name: template.name,
				projectName: body.name,
				key: body.key,
				features: engine.collections.projects.get(PREVIEW_PROJECT_ENG_ID)?.features ?? {
					overview: true,
					tasks: true,
					views: true,
					pages: true,
					cycles: false,
					modules: true,
					milestones: false,
					intake: false,
					updates: false
				},
				states: arr('states').map((s) => ({
					key: String(s['key'] ?? 'state'),
					name: String(s['name'] ?? 'Todo'),
					category:
						(s['category'] as 'backlog' | 'unstarted' | 'started' | 'completed' | 'cancelled') ?? 'unstarted',
					color: String(s['color'] ?? 'neutral'),
					isDefault: s['isDefault'] === true
				})),
				views: arr('views').map((v) => ({
					key: String(v['key'] ?? 'view'),
					name: String(v['name'] ?? 'View'),
					layout: (v['layout'] as 'list' | 'board' | 'timeline' | 'calendar' | 'table') ?? 'list'
				})),
				pages: arr('pages').map((p) => ({
					key: String(p['key'] ?? 'page'),
					title: String(p['title'] ?? 'Page')
				})),
				modules: arr('modules').map((m) => ({
					key: String(m['key'] ?? 'module'),
					name: String(m['name'] ?? 'Module'),
					status: String(m['status'] ?? 'planned')
				})),
				labels: arr('labels').map((l) => ({
					key: String(l['key'] ?? 'label'),
					name: String(l['name'] ?? 'Label'),
					color: String(l['color'] ?? 'neutral')
				})),
				excluded: [
					'access grants',
					'members and leads',
					'credentials',
					'cycles and milestones',
					'issue history and comments'
				]
			}
		},
		async instantiateProjectTemplate(id, body, idempotencyKey) {
			const cacheKey = idempotencyKey ? `project-template:${id}:${idempotencyKey}` : null
			if (cacheKey && previewIdempotency.has(cacheKey)) {
				return previewIdempotency.get(cacheKey) as ProjectTemplateInstantiateResultDto
			}
			const template = previewProjectTemplates.find((t) => t.id === id)
			if (!template) throw new Error('Template not found')
			const project = await engine.createProject({
				key: body.key,
				name: body.name,
				...(body.description !== undefined ? { description: body.description } : {}),
				visibility: 'workspace'
			})
			const def = template.definition as Record<string, unknown>
			const arr = (key: string) => (Array.isArray(def[key]) ? (def[key] as Record<string, unknown>[]) : [])
			const nowIso = new Date().toISOString()
			const statuses: ProjectStatusDto[] = []
			for (const raw of arr('states')) {
				const status: ProjectStatusDto = {
					id: generateUuidV7(),
					workspaceId: PREVIEW_WORKSPACE_ID,
					projectId: project.id,
					name: String(raw['name'] ?? 'Todo'),
					category: (raw['category'] as ProjectStatusDto['category']) ?? 'unstarted',
					color: String(raw['color'] ?? 'neutral'),
					position: generateKeyBetween(statuses.at(-1)?.position ?? null, null),
					isDefault: raw['isDefault'] === true || statuses.length === 0,
					createdAt: nowIso,
					updatedAt: nowIso,
					version: 1
				}
				statuses.push(status)
			}
			if (statuses.length > 0) engine.collections.statusesManaged.upsertMany(statuses)
			const modules: ProjectModuleDto[] = []
			for (const raw of arr('modules')) {
				modules.push({
					id: generateUuidV7(),
					workspaceId: PREVIEW_WORKSPACE_ID,
					projectId: project.id,
					name: String(raw['name'] ?? 'Module'),
					description: '',
					status: (raw['status'] as ProjectModuleDto['status']) ?? 'planned',
					leadUserId: null,
					memberIds: [],
					startDate: null,
					endDate: null,
					archivedAt: null,
					links: [],
					position: generateKeyBetween(modules.at(-1)?.position ?? null, null),
					createdBy: PREVIEW_USER_ID,
					createdAt: nowIso,
					updatedAt: nowIso,
					version: 1
				})
			}
			if (modules.length > 0) engine.collections.projectModulesManaged.upsertMany(modules)
			const views: SavedViewDto[] = []
			for (const raw of arr('views')) {
				views.push({
					id: generateUuidV7(),
					workspaceId: PREVIEW_WORKSPACE_ID,
					projectId: project.id,
					ownerUserId: PREVIEW_USER_ID,
					name: String(raw['name'] ?? 'View'),
					layout: (raw['layout'] as SavedViewDto['layout']) ?? 'list',
					filters: {},
					filterExpr: null,
					displayOptions: {},
					sort: {},
					isShared: true,
					position: generateKeyBetween(views.at(-1)?.position ?? null, null),
					createdAt: nowIso,
					updatedAt: nowIso,
					version: 1
				})
			}
			if (views.length > 0) engine.collections.viewsManaged.upsertMany(views)
			for (const mutationId of engine.getPendingMutationIds()) {
				await engine.discardPendingMutation(mutationId)
			}
			const result: ProjectTemplateInstantiateResultDto = {
				project: engine.collections.projects.get(project.id) ?? project,
				projectStatuses: statuses,
				modules,
				views,
				pageIds: [],
				labels: []
			}
			if (cacheKey) previewIdempotency.set(cacheKey, result)
			return result
		},
		async listTaskTemplates(projectId) {
			return engine.collections.taskTemplates.toArray
				.filter((t) => t.projectId === projectId)
				.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
		},
		async createTaskTemplate(projectId, body) {
			if (!engine.collections.projects.get(projectId)) throw new Error('Project not found')
			const nowIso = new Date().toISOString()
			let definition: Record<string, unknown>
			if (body.sourceTaskId) {
				const source = engine.collections.tasks.get(body.sourceTaskId)
				if (!source || source.projectId !== projectId) throw new Error('Source task not found')
				const nodeOf = (task: TaskDto): Record<string, unknown> => ({
					title: task.title,
					descriptionText: task.descriptionText,
					priority: task.priority,
					typeId: task.typeId ?? null,
					propertyValues: task.propertyValues ?? {},
					subtasks: engine.collections.tasks.toArray
						.filter((t) => t.parentId === task.id && t.deletedAt === null)
						.map(nodeOf)
				})
				definition = nodeOf(source)
			} else {
				const raw = body.definition ?? {}
				const subtasks = Array.isArray(raw['subtasks']) ? (raw['subtasks'] as Record<string, unknown>[]) : []
				definition = {
					title: typeof raw['title'] === 'string' && raw['title'] ? raw['title'] : body.name,
					descriptionText: typeof raw['descriptionText'] === 'string' ? raw['descriptionText'] : '',
					priority: typeof raw['priority'] === 'number' ? raw['priority'] : 0,
					typeId: typeof raw['typeId'] === 'string' ? raw['typeId'] : null,
					propertyValues:
						typeof raw['propertyValues'] === 'object' && raw['propertyValues'] !== null
							? (raw['propertyValues'] as Record<string, unknown>)
							: {},
					subtasks: subtasks.map((s) => ({
						title: String(s['title'] ?? 'Subtask'),
						descriptionText: String(s['descriptionText'] ?? ''),
						priority: Number(s['priority'] ?? 0),
						typeId: typeof s['typeId'] === 'string' ? s['typeId'] : null,
						propertyValues:
							typeof s['propertyValues'] === 'object' && s['propertyValues'] !== null
								? (s['propertyValues'] as Record<string, unknown>)
								: {},
						subtasks: Array.isArray(s['subtasks']) ? s['subtasks'] : []
					}))
				}
			}
			const created: TaskTemplateDto = {
				id: body.id ?? generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				projectId,
				name: body.name.trim(),
				description: body.description ?? '',
				definition,
				archivedAt: null,
				createdBy: PREVIEW_USER_ID,
				createdAt: nowIso,
				updatedAt: nowIso,
				version: 1
			}
			engine.collections.taskTemplatesManaged.upsertMany([created])
			void engine.persistReplica()
			return created
		},
		async updateTaskTemplate(id, body) {
			const current = engine.collections.taskTemplates.get(id)
			if (!current) throw new Error('Template not found')
			if (current.version !== body.version) throw new Error('stale_version')
			const updated: TaskTemplateDto = {
				...current,
				name: body.name?.trim() ?? current.name,
				description: body.description ?? current.description,
				definition: body.definition ?? current.definition,
				archivedAt:
					body.archived === undefined
						? current.archivedAt
						: body.archived
							? (current.archivedAt ?? new Date().toISOString())
							: null,
				updatedAt: new Date().toISOString(),
				version: current.version + 1
			}
			engine.collections.taskTemplatesManaged.upsertMany([updated])
			void engine.persistReplica()
			return updated
		},
		async previewTaskTemplate(id, body = {}) {
			const template = engine.collections.taskTemplates.get(id)
			if (!template) throw new Error('Template not found')
			const def = template.definition as Record<string, unknown>
			const subtasks = Array.isArray(def['subtasks']) ? (def['subtasks'] as Record<string, unknown>[]) : []
			return {
				templateId: template.id,
				projectId: body.projectId ?? template.projectId,
				tasks: [
					{
						title: body.title ?? String(def['title'] ?? template.name),
						descriptionText: String(def['descriptionText'] ?? ''),
						priority: Number(def['priority'] ?? 0),
						typeId: typeof def['typeId'] === 'string' ? def['typeId'] : null,
						propertyValues:
							typeof def['propertyValues'] === 'object' && def['propertyValues'] !== null
								? (def['propertyValues'] as Record<string, unknown>)
								: {},
						subtasks
					}
				]
			}
		},
		async instantiateTaskTemplate(id, body = {}, idempotencyKey) {
			const cacheKey = idempotencyKey ? `task-template:${id}:${idempotencyKey}` : null
			if (cacheKey && previewIdempotency.has(cacheKey)) {
				return previewIdempotency.get(cacheKey) as TaskTemplateInstantiateResultDto
			}
			const template = engine.collections.taskTemplates.get(id)
			if (!template) throw new Error('Template not found')
			if (template.archivedAt !== null) throw new Error('Template is archived')
			const projectId = body.projectId ?? template.projectId
			const createdTasks: TaskDto[] = []
			const instantiate = async (
				node: Record<string, unknown>,
				parentId: string | null,
				overrideTitle?: string
			) => {
				const task = await engine.createTask({
					projectId,
					title: overrideTitle ?? String(node['title'] ?? template.name),
					descriptionText: String(node['descriptionText'] ?? ''),
					priority: Number(node['priority'] ?? 0),
					...(typeof node['typeId'] === 'string' ? { typeId: node['typeId'] } : {}),
					...(typeof node['propertyValues'] === 'object' && node['propertyValues'] !== null
						? { propertyValues: node['propertyValues'] as Record<string, unknown> }
						: {}),
					...(parentId ? { parentId } : {})
				})
				createdTasks.push(task)
				const subtasks = Array.isArray(node['subtasks'])
					? (node['subtasks'] as Record<string, unknown>[])
					: []
				for (const sub of subtasks) await instantiate(sub, task.id)
			}
			const def = template.definition as Record<string, unknown>
			await instantiate(def, body.parentId ?? null, body.title)
			for (const mutationId of engine.getPendingMutationIds()) {
				await engine.discardPendingMutation(mutationId)
			}
			const result: TaskTemplateInstantiateResultDto = { tasks: createdTasks }
			if (cacheKey) previewIdempotency.set(cacheKey, result)
			return result
		},
		async listTaskRecurrences(projectId) {
			return engine.collections.taskRecurrences.toArray
				.filter((r) => r.projectId === projectId)
				.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
		},
		async createTaskRecurrence(projectId, body) {
			if (!engine.collections.projects.get(projectId)) throw new Error('Project not found')
			const nowIso = new Date().toISOString()
			const rule = normalizeRecurrenceRule({
				frequency: body.rule.frequency,
				interval: body.rule.interval,
				time: body.rule.time,
				...(body.rule.weekdays ? { weekdays: [...body.rule.weekdays] } : {}),
				...(body.rule.dayOfMonth !== undefined ? { dayOfMonth: body.rule.dayOfMonth } : {})
			})
			const endsAtMs = body.endsAt ? Date.parse(body.endsAt) : null
			const firstMs = nextRecurrenceOccurrence({
				rule,
				timeZone: body.timezone,
				anchorYmd: body.anchorDate,
				afterMs: Date.parse(`${body.anchorDate}T00:00:00.000Z`) - 2 * 86_400_000,
				endsAtMs
			})
			const firstIso = firstMs !== null ? new Date(firstMs).toISOString() : null
			const definition = body.templateId
				? {}
				: normalizeTemplateNodeInput(body.definition ?? { title: body.name })
			const created: TaskRecurrenceDto = {
				id: body.id ?? generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				projectId,
				name: body.name.trim(),
				templateId: body.templateId ?? null,
				definition,
				rule: {
					frequency: rule.frequency,
					interval: rule.interval,
					time: rule.time,
					...(rule.weekdays ? { weekdays: [...rule.weekdays] } : {}),
					...(rule.dayOfMonth !== undefined ? { dayOfMonth: rule.dayOfMonth } : {})
				},
				timezone: body.timezone,
				anchorDate: body.anchorDate,
				startsAt: firstIso ?? new Date(`${body.anchorDate}T00:00:00.000Z`).toISOString(),
				endsAt: body.endsAt ? new Date(body.endsAt).toISOString() : null,
				enabled: body.enabled ?? true,
				catchUp: body.catchUp ?? 'latest',
				nextOccurrenceAt: firstIso,
				lastGeneratedAt: null,
				createdBy: PREVIEW_USER_ID,
				createdAt: nowIso,
				updatedAt: nowIso,
				version: 1
			}
			engine.collections.taskRecurrencesManaged.upsertMany([created])
			void engine.persistReplica()
			return created
		},
		async updateTaskRecurrence(id, body) {
			const current = engine.collections.taskRecurrences.get(id)
			if (!current) throw new Error('Recurrence not found')
			if (current.version !== body.version) throw new Error('stale_version')
			const updated: TaskRecurrenceDto = {
				...current,
				name: body.name?.trim() ?? current.name,
				templateId: body.templateId === undefined ? current.templateId : body.templateId,
				definition: body.definition ?? current.definition,
				rule: body.rule ? { ...current.rule, ...body.rule } : current.rule,
				timezone: body.timezone ?? current.timezone,
				anchorDate: body.anchorDate ?? current.anchorDate,
				endsAt: body.endsAt === undefined ? current.endsAt : body.endsAt,
				catchUp: body.catchUp ?? current.catchUp,
				enabled: body.enabled ?? current.enabled,
				updatedAt: new Date().toISOString(),
				version: current.version + 1
			}
			engine.collections.taskRecurrencesManaged.upsertMany([updated])
			void engine.persistReplica()
			return updated
		},
		async listTaskRecurrenceOccurrences(id) {
			return [...(previewRecurrenceOccurrences.get(id) ?? [])]
		},
		async listTaskRecurrenceExceptions(id) {
			return [...(previewRecurrenceExceptions.get(id) ?? [])]
		},
		async createTaskRecurrenceException(id, body) {
			const recurrence = engine.collections.taskRecurrences.get(id)
			if (!recurrence) throw new Error('Recurrence not found')
			const created: TaskRecurrenceExceptionDto = {
				id: generateUuidV7(),
				recurrenceId: id,
				occurrenceAt: body.occurrenceAt,
				action: body.action,
				rescheduleTo: body.rescheduleTo ?? null,
				createdAt: new Date().toISOString()
			}
			const list = (previewRecurrenceExceptions.get(id) ?? []).filter(
				(e) => e.occurrenceAt !== created.occurrenceAt
			)
			list.push(created)
			previewRecurrenceExceptions.set(id, list)
			const updated = engine.collections.taskRecurrences.get(id)!
			engine.collections.taskRecurrencesManaged.upsertMany([
				{ ...updated, updatedAt: new Date().toISOString(), version: updated.version + 1 }
			])
			void engine.persistReplica()
			return created
		},
		async deleteTaskRecurrenceException(id, occurrenceAt) {
			previewRecurrenceExceptions.set(
				id,
				(previewRecurrenceExceptions.get(id) ?? []).filter((e) => e.occurrenceAt !== occurrenceAt)
			)
		},
		async runTaskRecurrence(id) {
			const recurrence = engine.collections.taskRecurrences.get(id)
			if (!recurrence) throw new Error('Recurrence not found')
			const nowMs = Date.now()
			const rule = normalizeRecurrenceRule(recurrence.rule)
			const plan = planRecurrenceSweep({
				rule,
				timeZone: recurrence.timezone,
				anchorYmd: recurrence.anchorDate,
				nextOccurrenceAt: recurrence.nextOccurrenceAt,
				nowMs,
				enabled: recurrence.enabled,
				catchUp: recurrence.catchUp,
				...(recurrence.endsAt ? { endsAtMs: Date.parse(recurrence.endsAt) } : {}),
				exceptions: previewRecurrenceExceptions.get(id) ?? []
			})
			const occurrences = previewRecurrenceOccurrences.get(id) ?? []
			let generated = 0
			let skipped = 0
			const node = recurrence.templateId
				? (engine.collections.taskTemplates.get(recurrence.templateId)?.definition ??
					normalizeTemplateNodeInput(recurrence.definition))
				: normalizeTemplateNodeInput(recurrence.definition)
			for (const skippedMs of plan.skippedAt) {
				const occurrenceAt = new Date(skippedMs).toISOString()
				if (occurrences.some((o) => o.occurrenceAt === occurrenceAt)) continue
				occurrences.push({
					id: generateUuidV7(),
					recurrenceId: id,
					occurrenceAt,
					status: 'skipped',
					taskId: null,
					createdAt: new Date().toISOString()
				})
				skipped += 1
			}
			for (const dueMs of plan.generateAt) {
				const occurrenceAt = new Date(dueMs).toISOString()
				if (occurrences.some((o) => o.occurrenceAt === occurrenceAt)) continue
				const task = await engine.createTask({
					projectId: recurrence.projectId,
					title: String(node['title'] ?? recurrence.name),
					descriptionText: String(node['descriptionText'] ?? ''),
					priority: Number(node['priority'] ?? 0),
					...(typeof node['typeId'] === 'string' ? { typeId: node['typeId'] } : {}),
					...(typeof node['propertyValues'] === 'object' && node['propertyValues'] !== null
						? { propertyValues: node['propertyValues'] as Record<string, unknown> }
						: {})
				})
				for (const mutationId of engine.getPendingMutationIds()) {
					await engine.discardPendingMutation(mutationId)
				}
				occurrences.push({
					id: generateUuidV7(),
					recurrenceId: id,
					occurrenceAt,
					status: 'generated',
					taskId: task.id,
					createdAt: new Date().toISOString()
				})
				generated += 1
			}
			previewRecurrenceOccurrences.set(id, occurrences)
			const updated: TaskRecurrenceDto = {
				...recurrence,
				nextOccurrenceAt: plan.nextOccurrenceAt,
				lastGeneratedAt: generated > 0 ? new Date(nowMs).toISOString() : recurrence.lastGeneratedAt,
				updatedAt: new Date().toISOString(),
				version: recurrence.version + 1
			}
			engine.collections.taskRecurrencesManaged.upsertMany([updated])
			void engine.persistReplica()
			return { recurrenceId: id, generated, skipped, nextOccurrenceAt: plan.nextOccurrenceAt }
		},
		async setTaskAssignees(taskId, body) {
			const current = engine.collections.tasks.get(taskId)
			if (!current) throw new Error('Task not found')
			if (current.version !== body.version) throw new Error('stale_version')
			let assigneeId = current.assigneeId
			let assigneeType = current.assigneeType
			if (body.primaryAssigneeId !== undefined || body.primaryAssigneeType !== undefined) {
				assigneeId = body.primaryAssigneeId !== undefined ? body.primaryAssigneeId : current.assigneeId
				if (assigneeId === null) assigneeType = null
				else if (body.primaryAssigneeType !== undefined) assigneeType = body.primaryAssigneeType
				else assigneeType = current.assigneeType ?? 'user'
			}
			const secondary = [
				...new Set(
					body.secondaryUserIds !== undefined ? body.secondaryUserIds : (current.secondaryAssigneeIds ?? [])
				)
			]
			if (assigneeType === 'user' && assigneeId && secondary.includes(assigneeId)) {
				throw new Error('Primary assignee cannot also be a secondary assignee')
			}
			const updated: TaskDto = {
				...current,
				assigneeId,
				assigneeType,
				secondaryAssigneeIds: secondary,
				updatedAt: new Date().toISOString(),
				version: current.version + 1
			}
			engine.collections.tasksManaged.upsertMany([updated])
			pushPreviewActivity(updated, 'assignees_changed', {
				primary: { type: assigneeType, id: assigneeId },
				secondaryAssigneeIds: secondary
			})
			void engine.persistReplica()
			return { task: updated, secondaryAssigneeIds: secondary }
		},
		async listTaskWorklogs(taskId) {
			return [...(previewWorklogsByTask.get(taskId) ?? [])].sort((a, b) =>
				b.startedAt.localeCompare(a.startedAt)
			)
		},
		async listTaskWorklogHistory(taskId) {
			return [...(previewWorklogHistoryByTask.get(taskId) ?? [])]
		},
		async createTaskWorklog(taskId, body) {
			const task = engine.collections.tasks.get(taskId)
			if (!task) throw new Error('Task not found')
			const duration = computeWorklogDurationSeconds(body.startedAt, body.endedAt)
			if (duration === null) throw new Error('endedAt must be after startedAt')
			const nowIso = new Date().toISOString()
			const entry: TaskWorklogDto = {
				id: generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				projectId: task.projectId,
				taskId,
				userId: PREVIEW_USER_ID,
				startedAt: body.startedAt,
				endedAt: body.endedAt,
				durationSeconds: duration,
				note: body.note ?? '',
				timezone: body.timezone ?? 'UTC',
				source: 'manual',
				createdAt: nowIso,
				updatedAt: nowIso,
				version: 1
			}
			previewWorklogsByTask.set(taskId, [...(previewWorklogsByTask.get(taskId) ?? []), entry])
			pushWorklogHistory(taskId, entry.id, 'created', { durationSeconds: duration })
			return entry
		},
		async startTaskTimer(taskId, body = {}) {
			const task = engine.collections.tasks.get(taskId)
			if (!task) throw new Error('Task not found')
			const existing = previewWorklogsByTask.get(taskId) ?? []
			const active = existing.find((w) => w.userId === PREVIEW_USER_ID && w.endedAt === null)
			if (active) {
				const err = new Error('An active timer already exists') as Error & { status?: number }
				err.status = 409
				throw err
			}
			const nowIso = new Date().toISOString()
			const entry: TaskWorklogDto = {
				id: generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				projectId: task.projectId,
				taskId,
				userId: PREVIEW_USER_ID,
				startedAt: nowIso,
				endedAt: null,
				durationSeconds: null,
				note: body.note ?? '',
				timezone: body.timezone ?? 'UTC',
				source: 'timer',
				createdAt: nowIso,
				updatedAt: nowIso,
				version: 1
			}
			previewWorklogsByTask.set(taskId, [...existing, entry])
			pushWorklogHistory(taskId, entry.id, 'started', {})
			return entry
		},
		async stopTaskTimer(taskId, body = {}) {
			const task = engine.collections.tasks.get(taskId)
			if (!task) throw new Error('Task not found')
			const existing = previewWorklogsByTask.get(taskId) ?? []
			const active = existing.find((w) => w.userId === PREVIEW_USER_ID && w.endedAt === null)
			if (!active) {
				const latest = existing
					.filter((w) => w.source === 'timer' && w.userId === PREVIEW_USER_ID)
					.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]
				if (!latest) throw new Error('No active timer')
				return latest
			}
			const endedAt = new Date().toISOString()
			const updated: TaskWorklogDto = {
				...active,
				endedAt,
				durationSeconds: Math.max(1, computeWorklogDurationSeconds(active.startedAt, endedAt) ?? 1),
				note: body.note ?? active.note,
				updatedAt: endedAt,
				version: active.version + 1
			}
			previewWorklogsByTask.set(
				taskId,
				existing.map((w) => (w.id === active.id ? updated : w))
			)
			pushWorklogHistory(taskId, updated.id, 'stopped', { durationSeconds: updated.durationSeconds })
			return updated
		},
		async updateTaskWorklog(id, body) {
			for (const [taskId, entries] of previewWorklogsByTask) {
				const current = entries.find((e) => e.id === id)
				if (!current) continue
				if (current.version !== body.version) throw new Error('stale_version')
				const startedAt = body.startedAt ?? current.startedAt
				const endedAt = body.endedAt === undefined ? current.endedAt : body.endedAt
				const durationSeconds =
					body.durationSeconds !== undefined
						? body.durationSeconds
						: endedAt
							? computeWorklogDurationSeconds(startedAt, endedAt)
							: current.durationSeconds
				const updated: TaskWorklogDto = {
					...current,
					startedAt,
					endedAt,
					durationSeconds,
					note: body.note ?? current.note,
					timezone: body.timezone ?? current.timezone,
					updatedAt: new Date().toISOString(),
					version: current.version + 1
				}
				previewWorklogsByTask.set(
					taskId,
					entries.map((e) => (e.id === id ? updated : e))
				)
				pushWorklogHistory(taskId, id, 'updated', { durationSeconds })
				return updated
			}
			throw new Error('Worklog not found')
		},
		async deleteTaskWorklog(id) {
			for (const [taskId, entries] of previewWorklogsByTask) {
				const existing = entries.find((e) => e.id === id)
				if (!existing) continue
				previewWorklogsByTask.set(
					taskId,
					entries.filter((e) => e.id !== id)
				)
				pushWorklogHistory(taskId, id, 'deleted', {})
				return
			}
		},
		async getProjectCapacity(projectId, query) {
			const project = engine.collections.projects.get(projectId)
			if (!project) throw new Error('Project not found')
			const today = new Date().toLocaleDateString('en-CA')
			const to = query?.to ?? today
			const fromDate = new Date(`${to}T00:00:00Z`)
			fromDate.setUTCDate(fromDate.getUTCDate() - 6)
			const from = query?.from ?? fromDate.toISOString().slice(0, 10)
			const members = [...previewMembers]
			const memberIds = query?.userId ? members.filter((m) => m.userId === query.userId) : members
			const profiles = engine.collections.userAvailability.toArray
			const statusCategories = new Map(
				engine.collections.projectStatuses.toArray.map((s) => [s.id, s.category])
			)
			const projectTasks = engine.collections.tasks.toArray.filter(
				(t) => t.projectId === projectId && t.deletedAt === null
			)
			const capacityTasks = projectTasks.map((t) => {
				const category = statusCategories.get(t.statusId)
				const open = category !== 'completed' && category !== 'cancelled'
				const assignees = [
					...(t.assigneeType === 'user' && t.assigneeId ? [t.assigneeId] : []),
					...(t.secondaryAssigneeIds ?? [])
				]
				return { id: t.id, open, assigneeUserIds: [...new Set(assignees)], estimate: t.estimate }
			})
			const users = memberIds.map((member) => {
				const profile = profiles.find((p) => p.userId === member.userId)
				const worklogs = [...previewWorklogsByTask.values()]
					.flat()
					.filter((w) => w.userId === member.userId)
					.map((w) => ({
						id: w.id,
						taskId: w.taskId,
						userId: w.userId,
						startedAt: w.startedAt,
						endedAt: w.endedAt,
						durationSeconds: w.durationSeconds
					}))
				return {
					userId: member.userId,
					workingHours: profile?.workingHours ?? {
						enabled: true,
						timezone: profile?.timezone ?? project.timezone ?? 'UTC',
						days: {
							mon: [{ start: '09:00', end: '17:00' }],
							tue: [{ start: '09:00', end: '17:00' }],
							wed: [{ start: '09:00', end: '17:00' }],
							thu: [{ start: '09:00', end: '17:00' }],
							fri: [{ start: '09:00', end: '17:00' }],
							sat: [],
							sun: []
						}
					},
					timezone: profile?.timezone ?? project.timezone ?? 'UTC',
					worklogs
				}
			})
			const computed = computeCapacityReport({
				fromYmd: from,
				toYmd: to,
				nowMs: Date.now(),
				users,
				allocations: previewAllocations.filter((a) => a.projectId === null || a.projectId === projectId),
				tasks: capacityTasks
			})
			return {
				projectId,
				from,
				to,
				timezone: project.timezone ?? 'UTC',
				asOf: new Date().toISOString(),
				users: computed.users.map((u) => ({ ...u })),
				totals: { ...computed.totals }
			}
		},
		async listCapacityAllocations(projectId) {
			return previewAllocations.filter((a) => a.projectId === null || a.projectId === projectId)
		},
		async createCapacityAllocation(projectId, body) {
			if (!engine.collections.projects.get(projectId)) throw new Error('Project not found')
			if (body.startDate > body.endDate) throw new Error('endDate must be on or after startDate')
			const nowIso = new Date().toISOString()
			const created: CapacityAllocationDto = {
				id: body.id ?? generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				projectId: body.projectId === undefined ? projectId : body.projectId,
				userId: body.userId,
				startDate: body.startDate,
				endDate: body.endDate,
				allocationPercent: body.allocationPercent,
				note: body.note ?? '',
				createdBy: PREVIEW_USER_ID,
				createdAt: nowIso,
				updatedAt: nowIso,
				version: 1
			}
			previewAllocations = [...previewAllocations, created]
			return created
		},
		async updateCapacityAllocation(_projectId, allocationId, body) {
			const current = previewAllocations.find((a) => a.id === allocationId)
			if (!current) throw new Error('Allocation not found')
			if (current.version !== body.version) throw new Error('stale_version')
			const updated: CapacityAllocationDto = {
				...current,
				startDate: body.startDate ?? current.startDate,
				endDate: body.endDate ?? current.endDate,
				allocationPercent: body.allocationPercent ?? current.allocationPercent,
				note: body.note ?? current.note,
				updatedAt: new Date().toISOString(),
				version: current.version + 1
			}
			previewAllocations = previewAllocations.map((a) => (a.id === allocationId ? updated : a))
			return updated
		},
		async deleteCapacityAllocation(_projectId, allocationId) {
			previewAllocations = previewAllocations.filter((a) => a.id !== allocationId)
		},
		async listIntakeSlaPolicies(projectId) {
			return previewSlaPolicies.filter((p) => p.projectId === null || p.projectId === projectId)
		},
		async createIntakeSlaPolicy(projectId, body) {
			if (!engine.collections.projects.get(projectId)) throw new Error('Project not found')
			const nowIso = new Date().toISOString()
			const created: IntakeSlaPolicyDto = {
				id: body.id ?? generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				projectId: body.projectId === undefined ? projectId : body.projectId,
				name: body.name.trim(),
				businessHours: body.businessHours,
				firstResponseMinutes: body.firstResponseMinutes,
				resolutionMinutes: body.resolutionMinutes,
				pauseOnSnooze: body.pauseOnSnooze !== false,
				escalationUserId: body.escalationUserId ?? null,
				enabled: body.enabled !== false,
				createdBy: PREVIEW_USER_ID,
				createdAt: nowIso,
				updatedAt: nowIso,
				version: 1
			}
			previewSlaPolicies.push(created)
			return created
		},
		async updateIntakeSlaPolicy(id, body) {
			const index = previewSlaPolicies.findIndex((p) => p.id === id)
			if (index < 0) throw new Error('SLA policy not found')
			const current = previewSlaPolicies[index]!
			if (current.version !== body.version) throw new Error('stale_version')
			const updated: IntakeSlaPolicyDto = {
				...current,
				name: body.name?.trim() ?? current.name,
				businessHours: body.businessHours ?? current.businessHours,
				firstResponseMinutes: body.firstResponseMinutes ?? current.firstResponseMinutes,
				resolutionMinutes: body.resolutionMinutes ?? current.resolutionMinutes,
				pauseOnSnooze: body.pauseOnSnooze ?? current.pauseOnSnooze,
				escalationUserId:
					body.escalationUserId === undefined ? current.escalationUserId : body.escalationUserId,
				enabled: body.enabled ?? current.enabled,
				updatedAt: new Date().toISOString(),
				version: current.version + 1
			}
			previewSlaPolicies[index] = updated
			return updated
		},
		async listIntakeForms(projectId) {
			return engine.collections.intakeForms.toArray.filter((f) => f.projectId === projectId)
		},
		async createIntakeForm(projectId, body) {
			if (!engine.collections.projects.get(projectId)) throw new Error('Project not found')
			if (body.fields.length === 0) throw new Error('Intake form requires at least one field')
			const nowIso = new Date().toISOString()
			const created: IntakeFormDto = {
				id: body.id ?? generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				projectId,
				name: body.name.trim(),
				description: body.description ?? '',
				fields: body.fields.map((f) => ({
					id: f.id,
					label: f.label,
					type: f.type,
					...(f.required ? { required: true } : {}),
					...(f.options ? { options: [...f.options] } : {}),
					...(f.maxLength !== undefined ? { maxLength: f.maxLength } : {})
				})),
				enabled: body.enabled ?? true,
				expiresAt: body.expiresAt ?? null,
				revokedAt: null,
				submissionLimit: body.submissionLimit ?? null,
				submissionsCount: 0,
				token: `frm_preview_${generateUuidV7().slice(-12)}`,
				defaultStatusId: body.defaultStatusId ?? null,
				defaultAssigneeId: body.defaultAssigneeId ?? null,
				defaultLabelIds: body.defaultLabelIds ? [...body.defaultLabelIds] : [],
				reviewerUserIds: body.reviewerUserIds ? [...body.reviewerUserIds] : [],
				slaPolicyId: body.slaPolicyId ?? null,
				mailboxInboxId: body.mailboxInboxId ?? null,
				createdBy: PREVIEW_USER_ID,
				createdAt: nowIso,
				updatedAt: nowIso,
				version: 1
			}
			engine.collections.intakeFormsManaged.upsertMany([created])
			void engine.persistReplica()
			return created
		},
		async updateIntakeForm(id, body) {
			const current = engine.collections.intakeForms.get(id)
			if (!current) throw new Error('Intake form not found')
			if (current.version !== body.version) throw new Error('stale_version')
			const nowIso = new Date().toISOString()
			const updated: IntakeFormDto = {
				...current,
				name: body.name?.trim() ?? current.name,
				description: body.description ?? current.description,
				fields: body.fields ? [...body.fields] : current.fields,
				enabled: body.enabled ?? current.enabled,
				expiresAt: body.expiresAt === undefined ? current.expiresAt : body.expiresAt,
				revokedAt: body.revoked ? (current.revokedAt ?? nowIso) : current.revokedAt,
				submissionLimit: body.submissionLimit === undefined ? current.submissionLimit : body.submissionLimit,
				defaultStatusId: body.defaultStatusId === undefined ? current.defaultStatusId : body.defaultStatusId,
				defaultAssigneeId:
					body.defaultAssigneeId === undefined ? current.defaultAssigneeId : body.defaultAssigneeId,
				defaultLabelIds: body.defaultLabelIds ? [...body.defaultLabelIds] : current.defaultLabelIds,
				reviewerUserIds: body.reviewerUserIds ? [...body.reviewerUserIds] : current.reviewerUserIds,
				slaPolicyId: body.slaPolicyId === undefined ? current.slaPolicyId : body.slaPolicyId,
				mailboxInboxId: body.mailboxInboxId === undefined ? current.mailboxInboxId : body.mailboxInboxId,
				updatedAt: nowIso,
				version: current.version + 1
			}
			engine.collections.intakeFormsManaged.upsertMany([updated])
			void engine.persistReplica()
			return updated
		},
		async getProjectIntakeSlaStatuses(projectId, state) {
			const project = engine.collections.projects.get(projectId)
			if (!project) throw new Error('Project not found')
			const policies = previewSlaPolicies.filter((p) => p.projectId === null || p.projectId === projectId)
			const tasks = engine.collections.tasks.toArray.filter(
				(t) => t.projectId === projectId && t.deletedAt === null && t.triageStatus !== 'none'
			)
			const rows: IntakeSlaStatusDto[] = []
			for (const task of tasks) {
				const form = engine.collections.intakeForms.toArray.find(
					(f) => f.slaPolicyId && f.projectId === projectId
				)
				const policy =
					policies.find((p) => p.id === form?.slaPolicyId) ?? policies.find((p) => p.enabled) ?? null
				const policyId = policy?.id ?? null
				const submittedAt = task.createdAt
				const firstResponseAt = task.triageStatus === 'accepted' ? task.updatedAt : null
				const resolvedAt =
					task.triageStatus === 'accepted' ||
					task.triageStatus === 'declined' ||
					task.triageStatus === 'merged'
						? (task.closedAt ?? task.updatedAt)
						: null
				const pauses =
					task.triageStatus === 'snoozed' && policy?.pauseOnSnooze !== false
						? [{ startedAt: task.updatedAt, endedAt: task.triageSnoozedUntil ?? null }]
						: []
				const evaluation = policy
					? evaluateIntakeSla({
							submittedAt,
							firstResponseAt,
							resolvedAt,
							policy: {
								businessHours: policy.businessHours,
								fallbackTimezone: project.timezone ?? 'UTC',
								firstResponseMinutes: policy.firstResponseMinutes,
								resolutionMinutes: policy.resolutionMinutes,
								pauseOnSnooze: policy.pauseOnSnooze
							},
							pauses,
							nowMs: Date.now()
						})
					: null
				const rowState =
					task.triageStatus === 'snoozed'
						? ('paused' as const)
						: resolvedAt
							? ('resolved' as const)
							: evaluation && (evaluation.firstResponseBreached || evaluation.resolutionBreached)
								? ('breached' as const)
								: ('open' as const)
				if (state && state !== rowState) continue
				rows.push({
					taskId: task.id,
					projectId,
					identifier: task.identifier,
					title: task.title,
					triageStatus: task.triageStatus,
					policyId,
					policyName: policy?.name ?? null,
					submittedAt,
					firstResponseAt,
					resolvedAt,
					firstResponseDueAt: evaluation?.firstResponseDueAt ?? null,
					resolutionDueAt: evaluation?.resolutionDueAt ?? null,
					pausedSeconds: evaluation?.pausedSeconds ?? 0,
					consumedFirstResponseMinutes: evaluation?.consumedFirstResponseMinutes ?? 0,
					consumedResolutionMinutes: evaluation?.consumedResolutionMinutes ?? 0,
					firstResponseMet: evaluation?.firstResponseMet ?? false,
					resolutionMet: evaluation?.resolutionMet ?? false,
					firstResponseBreached: evaluation?.firstResponseBreached ?? false,
					resolutionBreached: evaluation?.resolutionBreached ?? false,
					state: rowState
				})
			}
			return rows
		},
		async listProjectReleases(projectId) {
			return engine.collections.projectReleases.toArray
				.filter((r) => r.projectId === projectId)
				.sort((a, b) => (b.releaseDate ?? '').localeCompare(a.releaseDate ?? ''))
		},
		async createProjectRelease(projectId, body) {
			if (!engine.collections.projects.get(projectId)) throw new Error('Project not found')
			const nowIso = new Date().toISOString()
			const status = body.status ?? 'planned'
			const created: ProjectReleaseDto = {
				id: body.id ?? generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				projectId,
				name: body.name.trim(),
				description: body.description ?? '',
				status,
				ownerUserId: body.ownerUserId ?? null,
				startDate: body.startDate ?? null,
				releaseDate: body.releaseDate ?? null,
				frozenAt: status === 'frozen' ? nowIso : null,
				releasedAt: status === 'released' ? nowIso : null,
				changelog: '',
				taskIds: [],
				createdBy: PREVIEW_USER_ID,
				createdAt: nowIso,
				updatedAt: nowIso,
				version: 1
			}
			engine.collections.projectReleasesManaged.upsertMany([created])
			void engine.persistReplica()
			return created
		},
		async updateProjectRelease(id, body) {
			const current = engine.collections.projectReleases.get(id)
			if (!current) throw new Error('Release not found')
			if (current.version !== body.version) throw new Error('stale_version')
			const nowIso = new Date().toISOString()
			const status = body.status ?? current.status
			const updated: ProjectReleaseDto = {
				...current,
				name: body.name?.trim() ?? current.name,
				description: body.description ?? current.description,
				status,
				ownerUserId: body.ownerUserId === undefined ? current.ownerUserId : body.ownerUserId,
				startDate: body.startDate === undefined ? current.startDate : body.startDate,
				releaseDate: body.releaseDate === undefined ? current.releaseDate : body.releaseDate,
				frozenAt:
					status === 'frozen'
						? (current.frozenAt ?? nowIso)
						: status === 'released'
							? current.frozenAt
							: null,
				releasedAt: status === 'released' ? (current.releasedAt ?? nowIso) : null,
				updatedAt: nowIso,
				version: current.version + 1
			}
			engine.collections.projectReleasesManaged.upsertMany([updated])
			void engine.persistReplica()
			return updated
		},
		async setReleaseTasks(id, body) {
			const current = engine.collections.projectReleases.get(id)
			if (!current) throw new Error('Release not found')
			if (current.version !== body.version) throw new Error('stale_version')
			if (current.status === 'frozen' || current.status === 'released' || current.status === 'cancelled') {
				const err = new Error('Release is locked') as Error & { status?: number }
				err.status = 409
				throw err
			}
			const unique = [...new Set(body.taskIds)]
			for (const taskId of unique) {
				const task = engine.collections.tasks.get(taskId)
				if (!task || task.projectId !== current.projectId) {
					throw new Error('Release tasks must belong to this project')
				}
			}
			const updated: ProjectReleaseDto = {
				...current,
				taskIds: unique,
				updatedAt: new Date().toISOString(),
				version: current.version + 1
			}
			engine.collections.projectReleasesManaged.upsertMany([updated])
			void engine.persistReplica()
			return updated
		},
		async getReleaseChangelogPreview(id) {
			const release = engine.collections.projectReleases.get(id)
			if (!release) throw new Error('Release not found')
			const statuses = new Map(engine.collections.projectStatuses.toArray.map((s) => [s.id, s.category]))
			const types = new Map(
				engine.collections.projectTaskTypes.toArray
					.filter((t) => t.projectId === release.projectId)
					.map((t) => [t.id, t.name])
			)
			const tasks = release.taskIds.flatMap((taskId) => {
				const task = engine.collections.tasks.get(taskId)
				return task && task.deletedAt === null ? [task as unknown as TaskDto] : []
			})
			const entries = tasks
				.filter((t) => statuses.get(t.statusId) === 'completed')
				.map((t) => ({
					taskId: t.id,
					identifier: t.identifier,
					title: t.title,
					typeName: t.typeId ? (types.get(t.typeId) ?? null) : null,
					completedAt: t.closedAt
				}))
			const openCount = tasks.filter((t) => {
				const cat = statuses.get(t.statusId)
				return cat !== 'completed' && cat !== 'cancelled'
			}).length
			const changelog = buildReleaseChangelog(
				entries.map((e) => ({ ...e, completedAt: e.completedAt })),
				openCount
			)
			return {
				releaseId: id,
				entries,
				excludedOpen: changelog.excludedOpen,
				markdown: changelog.markdown,
				generatedAt: new Date().toISOString()
			}
		},
		async listRoadmapPublications(projectId) {
			return previewRoadmapPublications.filter((p) => p.projectId === projectId)
		},
		async previewRoadmapPublication(projectId, body) {
			const project = engine.collections.projects.get(projectId)
			if (!project) throw new Error('Project not found')
			const allowlist = normalizeRoadmapFieldAllowlist(body.fieldAllowlist)
			const ignoredFields = body.fieldAllowlist.filter((f) => !(allowlist as readonly string[]).includes(f))
			const statuses = new Map(engine.collections.projectStatuses.toArray.map((s) => [s.id, s.name]))
			const categories = new Map(engine.collections.projectStatuses.toArray.map((s) => [s.id, s.category]))
			const types = new Map(
				engine.collections.projectTaskTypes.toArray
					.filter((t) => t.projectId === projectId)
					.map((t) => [t.id, t.name])
			)
			let scopeTasks: TaskDto[] = engine.collections.tasks.toArray
				.filter((t) => t.projectId === projectId && t.deletedAt === null)
				.map((t) => ({ ...t }))
			let releases = engine.collections.projectReleases.toArray.filter((r) => r.projectId === projectId)
			if (body.targetType === 'releases') {
				const release = body.releaseId ? engine.collections.projectReleases.get(body.releaseId) : undefined
				if (!release || release.projectId !== projectId) throw new Error('Release not found')
				releases = [release]
				scopeTasks = release.taskIds.flatMap((taskId) => {
					const task = engine.collections.tasks.get(taskId)
					return task && task.deletedAt === null ? [task as unknown as TaskDto] : []
				})
			} else if (body.targetType === 'view' && body.viewId) {
				const view = engine.collections.savedViews.get(body.viewId)
				if (!view || (view.projectId !== null && view.projectId !== projectId)) {
					throw new Error('View not found')
				}
			}
			const projection = projectPublicRoadmap({
				projectName: project.name,
				fieldAllowlist: allowlist,
				releases: releases.map((r) => ({
					id: r.id,
					name: r.name,
					status: r.status,
					startDate: r.startDate,
					releaseDate: r.releaseDate
				})),
				tasks: scopeTasks.map((t) => ({
					id: t.id,
					identifier: t.identifier,
					title: t.title,
					status: statuses.get(t.statusId) ?? null,
					category: categories.get(t.statusId) ?? null,
					type: t.typeId ? (types.get(t.typeId) ?? null) : null,
					priority: t.priority,
					estimate: t.estimate,
					startDate: t.startDate,
					dueDate: t.dueDate,
					completedAt: t.closedAt,
					releaseId: body.targetType === 'releases' && body.releaseId ? body.releaseId : null
				}))
			})
			return {
				projectId,
				projectName: project.name,
				targetType: body.targetType,
				fieldAllowlist: allowlist,
				projection,
				ignoredFields
			}
		},
		async createRoadmapPublication(projectId, body) {
			if (!engine.collections.projects.get(projectId)) throw new Error('Project not found')
			const nowIso = new Date().toISOString()
			const created: RoadmapPublicationDto = {
				id: generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				projectId,
				name: body.name.trim(),
				targetType: body.targetType,
				releaseId: body.targetType === 'releases' ? (body.releaseId ?? null) : null,
				viewId: body.targetType === 'view' ? (body.viewId ?? null) : null,
				status: 'draft',
				fieldAllowlist: normalizeRoadmapFieldAllowlist(body.fieldAllowlist),
				token: `rmp_preview_${generateUuidV7().slice(-12)}`,
				publishedAt: null,
				revokedAt: null,
				createdBy: PREVIEW_USER_ID,
				createdAt: nowIso,
				updatedAt: nowIso,
				version: 1
			}
			previewRoadmapPublications.push(created)
			return created
		},
		async publishRoadmapPublication(id) {
			const index = previewRoadmapPublications.findIndex((p) => p.id === id)
			if (index < 0) throw new Error('Publication not found')
			const current = previewRoadmapPublications[index]!
			const preview = await (async () => {
				const project = engine.collections.projects.get(current.projectId)
				if (!project) throw new Error('Project not found')
				const statuses = new Map(engine.collections.projectStatuses.toArray.map((s) => [s.id, s.name]))
				const taskScope =
					current.targetType === 'releases' && current.releaseId
						? (engine.collections.projectReleases.get(current.releaseId)?.taskIds ?? [])
						: engine.collections.tasks.toArray
								.filter((t) => t.projectId === current.projectId && t.deletedAt === null)
								.map((t) => t.id)
				const tasks = taskScope.flatMap((taskId) => {
					const task = engine.collections.tasks.get(taskId)
					return task && task.deletedAt === null ? [task as unknown as TaskDto] : []
				})
				const projection = projectPublicRoadmap({
					projectName: project.name,
					fieldAllowlist: current.fieldAllowlist,
					releases:
						current.targetType === 'releases' && current.releaseId
							? engine.collections.projectReleases.toArray
									.filter((r) => r.id === current.releaseId)
									.map((r) => ({
										id: r.id,
										name: r.name,
										status: r.status,
										startDate: r.startDate,
										releaseDate: r.releaseDate
									}))
							: [],
					tasks: tasks.map((t) => ({
						id: t.id,
						identifier: t.identifier,
						title: t.title,
						status: statuses.get(t.statusId) ?? null,
						category: null,
						type: null,
						priority: t.priority,
						estimate: t.estimate,
						startDate: t.startDate,
						dueDate: t.dueDate,
						completedAt: t.closedAt
					}))
				})
				return projection
			})()
			const nowIso = new Date().toISOString()
			const updated: RoadmapPublicationDto = {
				...current,
				status: 'published',
				publishedAt: nowIso,
				updatedAt: nowIso,
				version: current.version + 1
			}
			previewRoadmapPublications[index] = updated
			previewRoadmapSnapshots.set(updated.token, preview)
			return updated
		},
		async revokeRoadmapPublication(id) {
			const index = previewRoadmapPublications.findIndex((p) => p.id === id)
			if (index < 0) throw new Error('Publication not found')
			const current = previewRoadmapPublications[index]!
			const nowIso = new Date().toISOString()
			const updated: RoadmapPublicationDto = {
				...current,
				status: 'revoked',
				revokedAt: nowIso,
				updatedAt: nowIso,
				version: current.version + 1
			}
			previewRoadmapPublications[index] = updated
			previewRoadmapSnapshots.delete(current.token)
			return updated
		},
		async listSavedReports(projectId) {
			const list = projectId
				? previewSavedReports.filter((r) => r.projectId === null || r.projectId === projectId)
				: previewSavedReports
			return [...list].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
		},
		async createSavedReport(body) {
			const nowIso = new Date().toISOString()
			const created: SavedReportDto = {
				id: body.id ?? generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				projectId: body.projectId ?? null,
				name: body.name.trim(),
				description: body.description ?? '',
				definition: {
					metrics: [...new Set(body.definition.metrics)],
					rangeDays: body.definition.rangeDays,
					compare: body.definition.compare ?? 'none'
				},
				createdBy: PREVIEW_USER_ID,
				createdAt: nowIso,
				updatedAt: nowIso,
				version: 1
			}
			previewSavedReports.push(created)
			return created
		},
		async updateSavedReport(id, body) {
			const index = previewSavedReports.findIndex((r) => r.id === id)
			if (index < 0) throw new Error('Report not found')
			const current = previewSavedReports[index]!
			if (current.version !== body.version) throw new Error('stale_version')
			const updated: SavedReportDto = {
				...current,
				name: body.name?.trim() ?? current.name,
				description: body.description ?? current.description,
				definition: body.definition ?? current.definition,
				updatedAt: new Date().toISOString(),
				version: current.version + 1
			}
			previewSavedReports[index] = updated
			return updated
		},
		async deleteSavedReport(id) {
			const index = previewSavedReports.findIndex((r) => r.id === id)
			if (index >= 0) previewSavedReports.splice(index, 1)
		},
		async runSavedReport(id, body = {}) {
			const report = previewSavedReports.find((r) => r.id === id)
			if (!report) throw new Error('Report not found')
			const projectId = report.projectId ?? PREVIEW_PROJECT_ENG_ID
			const today = new Date().toLocaleDateString('en-CA')
			const to = body.to ?? today
			const rangeDays = report.definition.rangeDays
			const fromBase = new Date(`${to}T00:00:00Z`)
			fromBase.setUTCDate(fromBase.getUTCDate() - (rangeDays - 1))
			const from = body.from ?? fromBase.toISOString().slice(0, 10)
			const compare = body.compare ?? report.definition.compare ?? 'none'
			let previousFrom: string | null = null
			let previousTo: string | null = null
			if (compare === 'previous_period') {
				const prevEnd = new Date(`${from}T00:00:00Z`)
				prevEnd.setUTCDate(prevEnd.getUTCDate() - 1)
				previousTo = prevEnd.toISOString().slice(0, 10)
				const prevStart = new Date(`${previousTo}T00:00:00Z`)
				prevStart.setUTCDate(prevStart.getUTCDate() - (rangeDays - 1))
				previousFrom = prevStart.toISOString().slice(0, 10)
			}
			const metricDefinitions: Record<string, string> = {
				throughput: 'Tasks completed in range grouped by completion date.',
				lead_time: 'Calendar days from creation to completion for tasks completed in range.',
				cycle_time:
					'Calendar days from first started transition to completion; pre-deployment transitions are unavailable.',
				scope_trend: 'Created vs completed tasks in range.',
				workload: 'Open tasks by assignee with estimate units, never hours.'
			}
			const statuses = new Map(engine.collections.projectStatuses.toArray.map((s) => [s.id, s.category]))
			const projectTasks = engine.collections.tasks.toArray.filter(
				(t) => t.projectId === projectId && t.deletedAt === null
			)
			const completed = projectTasks.filter((t) => statuses.get(t.statusId) === 'completed')
			const metrics: Record<string, unknown> = {}
			const tables: SavedReportRunDto['tables'] = []
			const tasksById = new Map(projectTasks.map((t) => [t.id, t]))
			for (const metric of report.definition.metrics) {
				if (metric === 'throughput') {
					const completedTasks = completed.length
					metrics['throughput'] = {
						completedTasks,
						completedEstimate: completed.reduce((s, t) => s + (t.estimate ?? 0), 0)
					}
					tables.push({
						metric,
						columns: ['date', 'completedTasks', 'completedEstimate'],
						rows: [
							{
								date: to,
								completedTasks,
								completedEstimate: completed.reduce((s, t) => s + (t.estimate ?? 0), 0)
							}
						]
					})
				} else if (metric === 'lead_time' || metric === 'cycle_time') {
					const days = completed
						.map((t) => {
							if (!t.closedAt) return null
							const ms = Date.parse(t.closedAt) - Date.parse(t.createdAt)
							return Number.isFinite(ms) && ms >= 0 ? Math.round((ms / 86_400_000) * 100) / 100 : null
						})
						.filter((v): v is number => v !== null)
					const averageDays = days.length
						? Math.round((days.reduce((s, v) => s + v, 0) / days.length) * 100) / 100
						: null
					metrics[metric] = { completedCount: days.length, averageDays, medianDays: averageDays }
					tables.push({
						metric,
						columns: ['completedCount', 'averageDays', 'medianDays'],
						rows: [{ completedCount: days.length, averageDays, medianDays: averageDays }]
					})
				} else if (metric === 'scope_trend') {
					metrics['scope_trend'] = { createdTasks: projectTasks.length, completedTasks: completed.length }
					tables.push({
						metric,
						columns: ['createdTasks', 'completedTasks'],
						rows: [{ createdTasks: projectTasks.length, completedTasks: completed.length }]
					})
				} else if (metric === 'workload') {
					const byUser = new Map<string, { openTaskCount: number; openEstimate: number }>()
					for (const task of projectTasks) {
						const cat = statuses.get(task.statusId)
						if (cat === 'completed' || cat === 'cancelled') continue
						const users = [
							...(task.assigneeType === 'user' && task.assigneeId ? [task.assigneeId] : []),
							...(task.secondaryAssigneeIds ?? [])
						]
						for (const userId of new Set(users)) {
							const entry = byUser.get(userId) ?? { openTaskCount: 0, openEstimate: 0 }
							entry.openTaskCount += 1
							entry.openEstimate += task.estimate ?? 0
							byUser.set(userId, entry)
						}
					}
					const rows = [...byUser.entries()].map(([userId, entry]) => ({ userId, ...entry }))
					metrics['workload'] = { rows }
					tables.push({ metric, columns: ['userId', 'openTaskCount', 'openEstimate'], rows })
				}
			}
			const previousMetrics =
				compare === 'previous_period'
					? Object.fromEntries(
							report.definition.metrics.map((metric) => [
								metric,
								metric === 'throughput'
									? { completedTasks: 0, completedEstimate: 0 }
									: metric === 'lead_time' || metric === 'cycle_time'
										? { completedCount: 0, averageDays: null, medianDays: null }
										: metric === 'scope_trend'
											? { createdTasks: 0, completedTasks: 0 }
											: { rows: [] }
							])
						)
					: null
			void tasksById
			return {
				reportId: report.id,
				name: report.name,
				projectId: report.projectId,
				definition: report.definition,
				asOf: new Date().toISOString(),
				from,
				to,
				previousFrom,
				previousTo,
				historyBoundary: null,
				missingHistoryData: true,
				metricDefinitions,
				metrics,
				previousMetrics,
				tables
			}
		},
		async exportSavedReportCsv(id) {
			const run = await this.runSavedReport(id, {})
			const lines: string[] = []
			for (const table of run.tables) {
				lines.push(`metric:${table.metric},${table.columns.join(',')}`)
				for (const row of table.rows) {
					lines.push([table.metric, ...table.columns.map((c) => String(row[c] ?? ''))].join(','))
				}
			}
			return lines.join('\n')
		},
		async listAutomationRules() {
			return [...previewAutomationRules]
		},
		async createAutomationRule(body) {
			if (!body.name.trim()) throw new Error('Rule name is required')
			if (body.actions.length === 0) throw new Error('At least one action is required')
			const nowIso = new Date().toISOString()
			const created: AutomationRuleDto = {
				id: generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				name: body.name.trim(),
				description: body.description ?? '',
				enabled: body.enabled !== false,
				principalId: body.principalId ?? PREVIEW_USER_ID,
				triggerKind: body.triggerKind,
				triggerConfig: body.triggerConfig as Record<string, unknown>,
				condition: body.condition ?? null,
				actions: body.actions,
				maxRetries: body.maxRetries ?? 0,
				retryDelaySeconds: body.retryDelaySeconds ?? 60,
				nextRunAt: null,
				lastRunAt: null,
				createdBy: PREVIEW_USER_ID,
				createdAt: nowIso,
				updatedAt: nowIso,
				version: 1
			}
			previewAutomationRules = [created, ...previewAutomationRules]
			return created
		},
		async listAutomationRuns(query) {
			const limit = query?.limit ?? 50
			return previewAutomationRuns
				.filter((run) => !query?.ruleId || run.ruleId === query.ruleId)
				.slice(0, limit)
		},
		async searchTasks(raw) {
			const parsed = parseSearchQuery(raw)
			const q = parsed.freeText.toLowerCase()
			const targetIdentifier = parsed.taskIdentifier
				? `${parsed.taskIdentifier.projectKey}-${parsed.taskIdentifier.number}`
				: null

			const taskHits: SearchHitDto[] =
				parsed.entityType && parsed.entityType !== 'task'
					? []
					: engine.collections.tasks.toArray
							.filter((task) => {
								if (targetIdentifier && task.identifier !== targetIdentifier) return false
								if (parsed.projectKey && task.projectKey !== parsed.projectKey) return false
								if (parsed.priority !== null && task.priority !== parsed.priority) return false
								if (q.length > 0) {
									const matchesText =
										task.title.toLowerCase().includes(q) ||
										task.identifier.toLowerCase().includes(q) ||
										task.descriptionText.toLowerCase().includes(q)
									if (!matchesText) return false
								}
								return true
							})
							.slice(0, 12)
							.map((task) => ({
								entityType: 'task' as const,
								entityId: task.id,
								projectId: task.projectId,
								identifier: task.identifier,
								title: task.title,
								snippet: task.descriptionText.slice(0, 120),
								score: targetIdentifier === task.identifier ? 1 : 0.8,
								deepLink: taskWebHref(engine.workspaceId, task.identifier),
								updatedAt: task.updatedAt
							}))

			const docHits: SearchHitDto[] =
				parsed.entityType && parsed.entityType !== 'doc_page'
					? []
					: engine.collections.docPages.toArray
							.filter((doc) => {
								if (doc.archivedAt !== null) return false
								if (q.length === 0) return true
								const st = docStatesByPage.get(doc.id)
								return (
									doc.title.toLowerCase().includes(q) ||
									doc.slug.toLowerCase().includes(q) ||
									Boolean(st?.plainText.toLowerCase().includes(q))
								)
							})
							.slice(0, 8)
							.map((doc) => {
								const st = docStatesByPage.get(doc.id)
								return {
									entityType: 'doc_page' as const,
									entityId: doc.id,
									projectId: null,
									identifier: doc.slug,
									title: doc.title,
									snippet: (st?.plainText ?? doc.title).slice(0, 120),
									score: 0.75,
									deepLink: `/docs/${doc.slug}`,
									updatedAt: doc.updatedAt
								}
							})

			const messageHits: SearchHitDto[] =
				parsed.entityType && parsed.entityType !== 'message'
					? []
					: [...previewMessages.values()]
							.filter((m) => {
								if (m.deletedAt !== null) return false
								const chan = previewChannels.find((c) => c.id === m.channelId)
								if (parsed.channelName && chan?.name?.toLowerCase() !== parsed.channelName.toLowerCase()) {
									return false
								}
								return q.length === 0 || m.bodyText.toLowerCase().includes(q)
							})
							.slice(0, 8)
							.map((m) => {
								const chan = previewChannels.find((c) => c.id === m.channelId)
								return {
									entityType: 'message' as const,
									entityId: m.id,
									projectId: null,
									identifier: chan?.name ?? null,
									title: chan?.name ? `#${chan.name}` : 'Direct message',
									snippet: m.bodyText.slice(0, 120),
									score: 0.72,
									deepLink: `/chat?channel=${m.channelId}&message=${m.id}`,
									updatedAt: m.updatedAt
								}
							})

			return [...taskHits, ...docHits, ...messageHits]
		},
		async markAllNotificationsRead() {
			const nowIso = new Date().toISOString()
			for (const n of engine.collections.notifications.toArray) {
				if (n.readAt === null) {
					engine.collections.notificationsManaged.upsertMany([{ ...n, readAt: nowIso }])
				}
			}
			await engine.persistReplica()
		},
		async archiveNotification(notificationId) {
			const n = engine.collections.notifications.get(notificationId)
			if (!n) return
			engine.collections.notificationsManaged.upsertMany([{ ...n, archivedAt: new Date().toISOString() }])
			await engine.persistReplica()
		},
		async importDryRun(body) {
			if (body.source === 'notion' || body.source === 'markdown') {
				const pagesCount =
					body.source === 'notion' ? (body.notion?.pages.length ?? 0) : (body.markdown?.files.length ?? 0)
				return {
					jobId: generateUuidV7(),
					source: body.source,
					projectKey: 'DOCS',
					projectName: body.source === 'notion' ? 'Notion Import' : 'Markdown Import',
					counts: {
						tasks: 0,
						comments: 0,
						labels: 0,
						skippedExisting: 0,
						pages: pagesCount
					},
					userMappings: [],
					unmappedFields: []
				}
			}
			if (body.source === 'plane' || body.source === 'asana') {
				const dataset = body.source === 'plane' ? body.plane : body.asana
				if (!dataset || !Array.isArray(dataset.projects)) {
					throw new Error('Provide projects[] payload')
				}
				const jobId = generateUuidV7()
				const projects = dataset.projects
				let tasks = 0
				let comments = 0
				let states = 0
				let cycles = 0
				let modules = 0
				let pages = 0
				let relations = 0
				let parents = 0
				let labels = 0
				if (body.source === 'plane') {
					for (const project of body.plane?.projects ?? []) {
						tasks += project.issues.length
						comments += project.issues.reduce((sum, issue) => sum + (issue.comments?.length ?? 0), 0)
						states += project.states?.length ?? 0
						cycles += project.cycles?.length ?? 0
						modules += project.modules?.length ?? 0
						pages += project.pages?.length ?? 0
						relations += project.relations?.length ?? 0
						parents += project.issues.filter((issue) => issue.parentId).length
						labels += project.labels?.length ?? 0
					}
				} else {
					for (const project of body.asana?.projects ?? []) {
						tasks += project.tasks.length
						comments += project.tasks.reduce((sum, task) => sum + (task.comments?.length ?? 0), 0)
						states += project.sections?.length ?? 0
						pages += project.pages?.length ?? 0
						relations += project.dependencies?.length ?? 0
						parents += project.tasks.filter((task) => task.parentGid).length
						labels += project.tags?.length ?? 0
					}
				}
				const firstProject = projects[0]!
				const projectKey =
					body.source === 'plane' ? (firstProject as PlaneImportPayload['projects'][number]).key : 'ASN'
				const projectName = firstProject.name
				previewIdempotency.set(`import-job:${jobId}`, { source: body.source, payload: dataset })
				return {
					jobId,
					source: body.source,
					projectKey,
					projectName,
					counts: {
						tasks,
						comments,
						labels,
						skippedExisting: 0,
						projects: projects.length,
						states,
						cycles,
						modules,
						pages,
						parents,
						relations
					},
					userMappings: [],
					unmappedFields: [],
					conflicts: [],
					limits: { maxTasksPerJob: 10000, maxTotalItemsPerJob: 20000, maxFileBytes: 10_000_000 }
				}
			}
			if (body.source === 'slack') {
				const chans = body.slack?.channels ?? []
				let messages = 0
				let threads = 0
				for (const ch of chans) {
					for (const m of body.slack?.messagesByChannel[ch.id] ??
						body.slack?.messagesByChannel[ch.name] ??
						[]) {
						if (m.threadTs && m.threadTs !== m.ts) threads++
						else messages++
					}
				}
				return {
					jobId: generateUuidV7(),
					source: 'slack',
					projectKey: 'CHAT',
					projectName: 'Slack Import',
					counts: {
						tasks: 0,
						comments: 0,
						labels: 0,
						skippedExisting: 0,
						channels: chans.length,
						messages,
						threads
					},
					userMappings: [],
					unmappedFields: []
				}
			}
			const payload =
				body.source === 'linear' ? body.linear : body.source === 'jira' ? body.jira : body.github
			const tasks =
				payload && 'tasks' in payload && Array.isArray(payload.tasks)
					? payload.tasks
					: body.source === 'jira' && body.jira?.csv
						? body.jira.csv
								.split(/\r?\n/)
								.slice(1)
								.filter((l) => l.trim().length > 0)
								.map((l, idx) => ({
									key: `JIRA-${idx + 1}`,
									summary: l.split(',')[2] ?? l.split(',')[0] ?? 'Jira task',
									comments: [] as unknown[],
									labels: [] as string[]
								}))
						: []
			const comments = tasks.reduce(
				(acc, i) => acc + ('comments' in i && Array.isArray(i.comments) ? i.comments.length : 0),
				0
			)
			const labels = new Set<string>()
			for (const task of tasks) {
				if ('labels' in task && Array.isArray(task.labels)) {
					for (const l of task.labels) labels.add(String(l))
				}
			}
			return {
				jobId: generateUuidV7(),
				source: body.source,
				projectKey: payload?.projectKey ?? (body.source === 'jira' ? 'JIRA' : 'IMP'),
				projectName: payload?.projectName ?? 'Imported',
				counts: {
					tasks: tasks.length,
					comments,
					labels: labels.size,
					skippedExisting: 0
				},
				userMappings: [],
				unmappedFields: []
			}
		},
		async importExecute(body) {
			const now = new Date().toISOString()
			const src =
				body.source ??
				(body.slack
					? 'slack'
					: body.jira
						? 'jira'
						: body.notion
							? 'notion'
							: body.markdown
								? 'markdown'
								: body.linear
									? 'linear'
									: 'github')
			if (src === 'slack') {
				const chans = body.slack?.channels ?? []
				let importedMessages = 0
				for (const ch of chans) {
					const slug = ch.name.toLowerCase().replace(/[^a-z0-9-_]+/g, '-') || 'slack-channel'
					let target = previewChannels.find((c) => c.name === slug)
					if (!target) {
						target = {
							id: generateUuidV7(),
							workspaceId: PREVIEW_WORKSPACE_ID,
							kind: ch.isPrivate ? 'private' : 'public',
							name: slug,
							topic: ch.topic ?? '',
							lastMsgSeq: 0,
							lastRev: 0,
							createdBy: PREVIEW_USER_ID,
							archivedAt: null,
							createdAt: now,
							updatedAt: now,
							version: 1,
							unreadCount: 0,
							hasUnread: false,
							mentionCount: 0,
							muted: false,
							lastReadSeq: 0,
							isMember: true,
							memberCount: 1,
							members: []
						}
						previewChannels = [...previewChannels, target]
					}
					const msgs = body.slack?.messagesByChannel[ch.id] ?? body.slack?.messagesByChannel[ch.name] ?? []
					for (const m of msgs) {
						target.lastMsgSeq += 1
						target.lastRev += 1
						const msgId = generateUuidV7()
						previewMessages.set(msgId, {
							id: msgId,
							workspaceId: PREVIEW_WORKSPACE_ID,
							channelId: target.id,
							channelSeq: target.lastMsgSeq,
							threadSeq: null,
							rev: target.lastRev,
							authorType: 'user',
							authorId: PREVIEW_USER_ID,
							authorDisplayName: 'Hagen (Owner)',
							threadParentId: null,
							broadcastToChannel: false,
							replyToMessageId: null,
							messageKind: 'text',
							metadata: {},
							replyCount: 0,
							lastReplyAt: null,
							clientId: null,
							body: { type: 'text', text: m.text },
							bodyText: m.text,
							reactions: [],
							attachments: [],
							linkPreviews: [],
							richLinks: [],
							editedAt: null,
							deletedAt: null,
							createdAt: now,
							updatedAt: now,
							version: 1
						})
						importedMessages++
					}
				}
				return {
					id: generateUuidV7(),
					workspaceId: PREVIEW_WORKSPACE_ID,
					source: 'slack',
					status: 'completed',
					targetProjectId: null,
					preview: { channels: chans.length, messages: importedMessages },
					report: { importedChannels: chans.length, importedMessages },
					createdAt: now,
					updatedAt: now,
					completedAt: now,
					version: 1
				}
			}
			if (src === 'plane' || src === 'asana') {
				const jobId = body.jobId
				const cacheKey = jobId ? `import-result:${jobId}` : null
				if (cacheKey && previewIdempotency.has(cacheKey)) {
					return previewIdempotency.get(cacheKey) as ImportJobDto
				}
				const dataset = src === 'plane' ? body.plane : body.asana
				if (!dataset || !Array.isArray(dataset.projects)) {
					throw new Error('Provide projects[] payload')
				}
				const firstProject = dataset.projects[0]!
				const projectKey =
					src === 'plane' ? (firstProject as PlaneImportPayload['projects'][number]).key : 'ASN'
				const project = await engine.createProject({
					key: projectKey,
					name: firstProject.name,
					visibility: 'workspace'
				})
				const nowIso = new Date().toISOString()
				if (!engine.collections.projectStatuses.toArray.some((s) => s.projectId === project.id)) {
					engine.collections.statusesManaged.upsertMany([
						{
							id: generateUuidV7(),
							workspaceId: PREVIEW_WORKSPACE_ID,
							projectId: project.id,
							name: 'Todo',
							category: 'unstarted',
							color: 'info',
							position: 'F',
							isDefault: true,
							createdAt: nowIso,
							updatedAt: nowIso,
							version: 1
						}
					])
				}
				let importedTasks = 0
				let importedComments = 0
				let importedParents = 0
				const seenIds = previewIdempotency.get(`import:${src}:${projectKey}`) as Set<string> | undefined
				const importedIds = seenIds ?? new Set<string>()
				if (src === 'plane') {
					const planePayload = body.plane!
					for (const planeProject of planePayload.projects) {
						for (const issue of planeProject.issues) {
							if (importedIds.has(`plane:${issue.id}`)) continue
							await engine.createTask({
								projectId: project.id,
								title: issue.title,
								descriptionText: issue.description ?? ''
							})
							importedIds.add(`plane:${issue.id}`)
							importedTasks += 1
							importedComments += issue.comments?.length ?? 0
							if (issue.parentId) importedParents += 1
						}
					}
				} else {
					const asanaPayload = body.asana!
					for (const asanaProject of asanaPayload.projects) {
						for (const task of asanaProject.tasks) {
							if (importedIds.has(`asana:${task.gid}`)) continue
							await engine.createTask({
								projectId: project.id,
								title: task.name,
								descriptionText: task.notes ?? ''
							})
							importedIds.add(`asana:${task.gid}`)
							importedTasks += 1
							importedComments += task.comments?.length ?? 0
							if (task.parentGid) importedParents += 1
						}
					}
				}
				previewIdempotency.set(`import:${src}:${projectKey}`, importedIds)
				for (const mutationId of engine.getPendingMutationIds()) {
					await engine.discardPendingMutation(mutationId)
				}
				const result: ImportJobDto = {
					id: jobId ?? generateUuidV7(),
					workspaceId: PREVIEW_WORKSPACE_ID,
					source: src,
					status: 'completed',
					targetProjectId: project.id,
					preview: { projects: dataset.projects.length },
					report: {
						projectId: project.id,
						projectKey: project.key,
						projects: dataset.projects.length,
						importedTasks,
						skippedTasks:
							dataset.projects.reduce(
								(sum, p) => sum + ('issues' in p ? p.issues.length : 'tasks' in p ? p.tasks.length : 0),
								0
							) - importedTasks,
						importedComments,
						importedRelations: 0,
						importedParents,
						skippedExisting: 0
					},
					createdAt: now,
					updatedAt: now,
					completedAt: now,
					version: 1
				}
				if (cacheKey) previewIdempotency.set(cacheKey, result)
				return result
			}
			if (src === 'notion' || src === 'markdown') {
				const items =
					src === 'notion'
						? (body.notion?.pages ?? []).map((p) => ({
								title: p.title ?? p.remotePath.replace(/\.md$/i, ''),
								markdown: p.markdown
							}))
						: (body.markdown?.files ?? []).map((f) => ({
								title: f.title ?? f.path.replace(/\.md$/i, ''),
								markdown: f.markdown
							}))
				for (const item of items) {
					const created = await engine.createDocPage({
						title: item.title.slice(0, 200) || 'Imported Doc',
						markdown: item.markdown
					})
					const built = buildPreviewYDocState(item.markdown, created.id)
					docStatesByPage.set(created.id, {
						state: built.state,
						stateVector: built.stateVector,
						plainText: built.extracted.plainText,
						headings: built.extracted.headings
					})
				}
				return {
					id: generateUuidV7(),
					workspaceId: PREVIEW_WORKSPACE_ID,
					source: src,
					status: 'completed',
					targetProjectId: null,
					preview: { pages: items.length },
					report: { importedPages: items.length, skippedPages: 0 },
					createdAt: now,
					updatedAt: now,
					completedAt: now,
					version: 1
				}
			}
			const payload = src === 'linear' ? body.linear : src === 'jira' ? body.jira : body.github
			const projectKey = payload?.projectKey ?? (src === 'jira' ? 'JIRA' : 'IMP')
			const project = await engine.createProject({
				key: projectKey,
				name: payload?.projectName ?? projectKey,
				visibility: 'workspace'
			})
			const rawTasks =
				payload && 'tasks' in payload && Array.isArray(payload.tasks)
					? payload.tasks
					: src === 'jira' && body.jira?.csv
						? body.jira.csv
								.split(/\r?\n/)
								.slice(1)
								.filter((l) => l.trim().length > 0)
								.map((l) => {
									const cols = l.split(',')
									return {
										summary: cols[2] ?? cols[0] ?? 'Jira task',
										description: cols[3] ?? '',
										comments: []
									}
								})
						: []
			let importedTasks = 0
			let importedComments = 0
			for (const item of rawTasks) {
				const title = 'title' in item ? item.title : 'summary' in item ? item.summary : 'Imported task'
				const descriptionText =
					'description' in item ? (item.description ?? '') : 'body' in item ? (item.body ?? '') : ''
				await engine.createTask({
					projectId: project.id,
					title,
					descriptionText
				})
				importedTasks += 1
				importedComments += 'comments' in item && Array.isArray(item.comments) ? item.comments.length : 0
			}
			return {
				id: generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				source: src,
				status: 'completed',
				targetProjectId: project.id,
				preview: { tasks: importedTasks },
				report: {
					projectId: project.id,
					projectKey: project.key,
					importedTasks,
					skippedTasks: 0,
					importedComments
				},
				createdAt: now,
				updatedAt: now,
				completedAt: now,
				version: 1
			}
		},
		async getDocBySlug(slug) {
			const page = findPreviewPageBySlug(slug)
			if (!page) {
				const err = new Error(`Document "${slug}" not found`) as Error & { status?: number }
				err.status = 404
				throw err
			}
			const st = ensurePreviewDocState(page)
			return buildPreviewDocDetail(page, st)
		},
		async getDocDetail(pageId) {
			const page = findPreviewPage(pageId)
			if (!page || page.archivedAt !== null) {
				const err = new Error('Document not found') as Error & { status?: number }
				err.status = 404
				throw err
			}
			const st = ensurePreviewDocState(page)
			return buildPreviewDocDetail(page, st)
		},
		async createWhiteboard(body) {
			const tpl = body.templateId ? getBuiltinBoardTemplate(body.templateId) : null
			const created = await engine.createDocPage({
				...(body.id !== undefined ? { id: body.id } : {}),
				...(body.parentId !== undefined ? { parentId: body.parentId } : {}),
				...(body.teamspaceId !== undefined ? { teamspaceId: body.teamspaceId } : {}),
				title: body.title,
				...(body.slug !== undefined ? { slug: body.slug } : {}),
				...(body.icon !== undefined ? { icon: body.icon } : {}),
				...(body.visibility !== undefined ? { visibility: body.visibility } : {}),
				...(body.position !== undefined ? { position: body.position } : {}),
				pageKind: 'whiteboard'
			})
			const boardDoc = createEmptyBoardYDoc(
				body.background || tpl?.recommendedBackground
					? { background: body.background ?? tpl?.recommendedBackground }
					: undefined
			)
			try {
				if (tpl) {
					applyBoardTemplate(
						boardDoc,
						tpl.id,
						`tpl:${tpl.id}`,
						{ x: 0, y: 0 },
						{
							includeSampleContent: body.includeSampleContent ?? true
						}
					)
				}
				const state = Y.encodeStateAsUpdate(boardDoc)
				const stateVector = Y.encodeStateVector(boardDoc)
				const extracted = extractBoardText(boardDoc)
				docStatesByPage.set(created.id, {
					state,
					stateVector,
					plainText: extracted.plainText,
					headings: extracted.headings
				})
			} finally {
				boardDoc.destroy()
			}
			return created
		},
		async instantiateDatabaseTemplate(body) {
			const tpl = getBuiltinDatabaseTemplate(body.templateId)
			const nowIso = new Date().toISOString()
			if (!tpl) {
				// Workspace DB template clone in preview mode
				const srcDb = engine.collections.docDatabases.get(body.templateId)
				if (!srcDb) throw new Error(`Template "${body.templateId}" not found`)
				const created = await engine.createDocDatabase({
					title: body.title?.trim() || srcDb.title,
					icon: srcDb.icon,
					isInline: body.isInline ?? false,
					isTemplate: false
				})
				return { primaryDatabaseId: created.database.id, databases: [created] }
			}
			const dbIdByKey = new Map<string, string>()
			const propIdByTable = new Map<string, Map<string, string>>()
			for (const table of tpl.tables) {
				dbIdByKey.set(table.key, generateUuidV7())
				const m = new Map<string, string>()
				for (const p of table.properties) m.set(p.key, generateUuidV7())
				propIdByTable.set(table.key, m)
			}
			const createdDetails = tpl.tables.map((table) => {
				const dbId = dbIdByKey.get(table.key)!
				const pMap = propIdByTable.get(table.key)!
				const isPrimary = table.key === tpl.primaryTableKey
				const database = {
					id: dbId,
					workspaceId: engine.workspaceId,
					teamspaceId: body.teamspaceId ?? null,
					parentPageId: body.parentPageId ?? null,
					title: isPrimary && body.title?.trim() ? body.title.trim() : table.title,
					icon: table.icon,
					isInline: body.isInline ?? false,
					isTemplate: false,
					createdBy: engine.currentUserId,
					createdAt: nowIso,
					updatedAt: nowIso,
					version: 1
				}
				let pos: string | null = null
				const properties = table.properties.map((spec) => {
					pos = generateKeyBetween(pos, null)
					const cfg: Record<string, unknown> = { ...(spec.config ?? {}) }
					if (spec.propType === 'relation') {
						const targetKey = String(cfg['targetTableKey'] ?? '')
						delete cfg['targetTableKey']
						cfg['targetType'] = 'database'
						cfg['targetDatabaseId'] = targetKey === 'self' ? dbId : (dbIdByKey.get(targetKey) ?? dbId)
					}
					return {
						id: pMap.get(spec.key)!,
						workspaceId: engine.workspaceId,
						databaseId: dbId,
						name: spec.name,
						propType: spec.propType,
						config: cfg,
						position: pos,
						createdAt: nowIso,
						updatedAt: nowIso,
						version: 1
					}
				})
				let vPos: string | null = null
				const views = table.views.map((v) => {
					vPos = generateKeyBetween(vPos, null)
					const cfg: Record<string, unknown> = {}
					if (v.groupByPropertyKey) cfg['groupByPropertyId'] = pMap.get(v.groupByPropertyKey)
					if (v.datePropertyKey) cfg['datePropertyId'] = pMap.get(v.datePropertyKey)
					if (v.dependencyPropertyKey) cfg['dependencyPropertyId'] = pMap.get(v.dependencyPropertyKey)
					return {
						id: generateUuidV7(),
						workspaceId: engine.workspaceId,
						databaseId: dbId,
						name: v.name,
						viewType: v.viewType,
						config: cfg,
						position: vPos,
						createdAt: nowIso,
						updatedAt: nowIso,
						version: 1
					}
				})
				engine.collections.docDatabasesManaged.upsertMany([database])
				engine.collections.docDatabasePropertiesManaged.upsertMany(properties)
				engine.collections.docDatabaseViewsManaged.upsertMany(views)
				return { database, properties, views }
			})
			return {
				primaryDatabaseId: dbIdByKey.get(tpl.primaryTableKey)!,
				databases: createdDetails
			}
		},
		async instantiateStarterKit(body) {
			const kit = getStarterKit(body.kitId)
			if (!kit) throw new Error(`Starter kit "${body.kitId}" not found`)
			const includeSample = body.includeSampleContent !== false
			const dbRes = await this.instantiateDatabaseTemplate!({
				templateId: kit.databaseTemplateId,
				title: kit.databaseTitle,
				teamspaceId: body.teamspaceId ?? null,
				includeSampleContent: includeSample
			})
			const primaryDb = dbRes.databases.find((d) => d.database.id === dbRes.primaryDatabaseId)
			const docTpl = getBuiltinDocTemplate(kit.docTemplateId)
			const boardPage = await this.createWhiteboard({
				title: kit.boardTitle,
				parentId: body.parentId ?? null,
				teamspaceId: body.teamspaceId ?? null,
				visibility: body.visibility ?? 'workspace',
				templateId: kit.boardTemplateId,
				includeSampleContent: includeSample
			})
			const hubPage = await engine.createDocPage({
				title: body.title?.trim() || kit.docTitle,
				parentId: body.parentId ?? null,
				teamspaceId: body.teamspaceId ?? null,
				visibility: body.visibility ?? 'workspace',
				icon: docTpl?.emoji ?? kit.emoji,
				coverGradient: docTpl?.coverGradient ?? null,
				fontStyle: docTpl?.fontStyle ?? 'sans',
				fullWidth: docTpl?.fullWidth ?? false
			})
			if (docTpl) {
				const json = docTpl.buildDocument({
					includeSampleContent: includeSample,
					embeds: {
						whiteboardPageId: boardPage.id,
						whiteboardTitle: kit.boardTitle,
						databaseId: primaryDb?.database.id ?? dbRes.primaryDatabaseId,
						databaseViewId: primaryDb?.views[0]?.id ?? '',
						databaseTitle: primaryDb?.database.title ?? kit.databaseTitle
					}
				})
				const ydoc = prosemirrorJsonToYDoc(json as unknown as Record<string, unknown>)
				try {
					const extracted = extractDocumentContent(ydoc)
					docStatesByPage.set(hubPage.id, {
						state: Y.encodeStateAsUpdate(ydoc),
						stateVector: Y.encodeStateVector(ydoc),
						plainText: extracted.plainText,
						headings: extracted.headings
					})
				} finally {
					ydoc.destroy()
				}
			}
			const nestedBoard = {
				...boardPage,
				parentId: hubPage.id,
				path: `${hubPage.path}/${boardPage.id}`,
				depth: hubPage.depth + 1
			}
			engine.collections.docPagesManaged.upsertMany([nestedBoard])
			return {
				kitId: kit.id,
				hubPage,
				pages: [hubPage, nestedBoard],
				databases: dbRes.databases
			}
		},
		async listFeatureFlags() {
			return {
				whiteboards: true,
				whiteboards_meetings: false,
				whiteboards_ai: true,
				whiteboards_import: true
			}
		},
		async aiGenerateBoardDiagram(body): Promise<BoardAiProposalResponse> {
			const id = generateUuidV7()
			return {
				pageId: body.pageId,
				model: 'preview-local',
				cached: false,
				proposal: {
					id,
					kind: 'generate_diagram',
					summary: `Diagram: ${body.prompt.slice(0, 60)}`,
					createdBy: engine.currentUserId,
					createdAt: Date.now(),
					prompt: body.prompt,
					ops: [
						{
							op: 'create',
							element: {
								id: generateUuidV7(),
								type: 'shape',
								shape: 'rounded',
								x: body.offsetX ?? 120,
								y: body.offsetY ?? 120,
								w: 200,
								h: 80
							},
							text: body.prompt.slice(0, 80)
						}
					]
				}
			}
		},
		async aiClusterBoardStickies(body): Promise<BoardAiProposalResponse> {
			return {
				pageId: body.pageId,
				model: 'preview-local',
				cached: false,
				proposal: {
					id: generateUuidV7(),
					kind: 'cluster_stickies',
					summary: 'Group sticky notes into frame',
					createdBy: engine.currentUserId,
					createdAt: Date.now(),
					ops: [
						{
							op: 'create',
							element: {
								id: generateUuidV7(),
								type: 'frame',
								x: 80,
								y: 80,
								w: 440,
								h: 300,
								title: 'Key Themes'
							}
						}
					]
				}
			}
		},
		async aiSummarizeBoard(body): Promise<BoardAiSummarizeResponse> {
			return {
				pageId: body.pageId,
				summary:
					'## Board Summary\n\n- Key ideas captured on the whiteboard.\n- Next steps ready to convert into docs or tasks.',
				model: 'preview-local',
				cached: false,
				elementCount: body.elementIds?.length ?? 0
			}
		},
		async acceptBoardGhostProposal() {
			return { accepted: true, opsCount: 1 }
		},
		async discardBoardGhostProposal() {
			return { discarded: true }
		},
		async exportBoardSvg(pageId, opts) {
			const page = findPreviewPage(pageId)
			if (!page || page.archivedAt !== null || page.pageKind !== 'whiteboard') {
				const err = new Error('Whiteboard not found') as Error & { status?: number }
				err.status = 404
				throw err
			}
			const st = ensurePreviewDocState(page)
			const ydoc = new Y.Doc()
			try {
				Y.applyUpdate(ydoc, st.state)
				return boardToSvg(ydoc, {
					dark: opts?.dark,
					transparent: opts?.transparent,
					...(opts?.frameId ? { scope: 'frame' as const, frameId: opts.frameId } : {}),
					cardLabelResolver: (entityType, entityId) => {
						if (entityType === 'task') {
							const row = engine.collections.tasks.get(entityId)
							return row ? `${row.identifier} ${row.title}` : null
						}
						if (entityType === 'doc_page') {
							return engine.collections.docPages.get(entityId)?.title ?? null
						}
						return null
					}
				})
			} finally {
				ydoc.destroy()
			}
		},
		async exportBoardPdfHtml(_pageId, opts) {
			return `<!doctype html><html><body><h1>Whiteboard PDF (${opts?.dark ? 'Dark' : 'Light'})</h1></body></html>`
		},
		async updateDocPage(pageId, body) {
			const page = findPreviewPage(pageId)
			if (!page || page.archivedAt !== null) {
				const err = new Error('Document not found') as Error & { status?: number }
				err.status = 404
				throw err
			}
			if (page.canvasChannelId) {
				const channel = previewChannels.find((c) => c.id === page.canvasChannelId)
				if (channel?.archivedAt) {
					const err = new Error('Archived channels are read-only') as Error & { status?: number }
					err.status = 409
					throw err
				}
				if (
					(body.visibility !== undefined && body.visibility !== page.visibility) ||
					(body.teamspaceId !== undefined && body.teamspaceId !== page.teamspaceId) ||
					(body.isTemplate !== undefined && body.isTemplate !== page.isTemplate)
				) {
					const err = new Error(
						'Channel canvas visibility follows its channel and cannot be changed'
					) as Error & { status?: number }
					err.status = 422
					throw err
				}
			}
			if (page.isLocked && body.isLocked !== false) {
				const err = new Error('Document is locked and cannot be edited') as Error & { status?: number }
				err.status = 409
				throw err
			}
			const nowTs = new Date().toISOString()
			const nextIsLocked = body.isLocked === undefined ? (page.isLocked ?? false) : body.isLocked
			const nextArchivedAt = body.archived === true ? nowTs : body.archived === false ? null : page.archivedAt
			const updated: DocPageDto = {
				...page,
				...(body.title !== undefined ? { title: body.title } : {}),
				...(body.slug !== undefined ? { slug: body.slug } : {}),
				...(body.icon !== undefined ? { icon: body.icon } : {}),
				...(body.coverFileId !== undefined ? { coverFileId: body.coverFileId } : {}),
				...(body.coverGradient !== undefined ? { coverGradient: body.coverGradient } : {}),
				...(body.coverPositionY !== undefined ? { coverPositionY: body.coverPositionY } : {}),
				...(body.fontStyle !== undefined ? { fontStyle: body.fontStyle } : {}),
				...(body.fullWidth !== undefined ? { fullWidth: body.fullWidth } : {}),
				...(body.smallText !== undefined ? { smallText: body.smallText } : {}),
				isLocked: nextIsLocked,
				lockedBy:
					body.isLocked === undefined ? (page.lockedBy ?? null) : nextIsLocked ? PREVIEW_USER_ID : null,
				lockedAt: body.isLocked === undefined ? (page.lockedAt ?? null) : nextIsLocked ? nowTs : null,
				...(body.visibility !== undefined ? { visibility: body.visibility } : {}),
				...(body.isTemplate !== undefined ? { isTemplate: body.isTemplate } : {}),
				...(body.teamspaceId !== undefined ? { teamspaceId: body.teamspaceId } : {}),
				archivedAt: nextArchivedAt,
				version: page.version + 1,
				updatedAt: nowTs
			}
			if (nextArchivedAt && updated.canvasChannelId) {
				previewChannels = previewChannels.map((c) => {
					if (c.id !== updated.canvasChannelId) return c
					return {
						...c,
						...(c.canvasPageId === updated.id ? { canvasPageId: null } : {}),
						...(c.whiteboardPageId === updated.id ? { whiteboardPageId: null } : {})
					}
				})
			}
			await savePreviewPage(updated)
			return updated
		},
		async duplicateDocPage(pageId, body) {
			const page = findPreviewPage(pageId)
			if (!page || page.archivedAt !== null) {
				const err = new Error('Document not found') as Error & { status?: number }
				err.status = 404
				throw err
			}
			const created = await engine.createDocPage({
				parentId: page.parentId,
				teamspaceId: page.teamspaceId ?? null,
				title: (body?.title ?? `${page.title} (copy)`).slice(0, 200),
				visibility: page.visibility,
				icon: page.icon,
				pageKind: page.pageKind ?? 'doc',
				coverGradient: (page.coverGradient ?? null) as DocCoverGradient | null,
				fontStyle: page.fontStyle ?? 'sans',
				fullWidth: page.fullWidth ?? false,
				smallText: page.smallText ?? false,
				...(body?.position ? { position: body.position } : {})
			})
			const sourceState = ensurePreviewDocState(page)
			docStatesByPage.set(created.id, {
				state: sourceState.state,
				stateVector: sourceState.stateVector,
				plainText: sourceState.plainText,
				headings: [...sourceState.headings]
			})
			const next = { ...created, byteSize: sourceState.state.byteLength }
			await savePreviewPage(next)
			return next
		},
		savePreviewDocState(pageId, state, plainText, headings) {
			const page = findPreviewPage(pageId)
			if (!page) return
			const ydoc = new Y.Doc()
			if (state.byteLength > 0) Y.applyUpdate(ydoc, state)
			docStatesByPage.set(pageId, {
				state,
				stateVector: Y.encodeStateVector(ydoc),
				plainText,
				headings: [...headings]
			})
			void savePreviewPage({
				...page,
				byteSize: state.byteLength,
				updatedAt: new Date().toISOString()
			})
		},
		async issueCollabTicket(pageId) {
			return {
				ticket: `preview-${pageId}`,
				documentName: `${PREVIEW_WORKSPACE_ID}:${pageId}`,
				permission: 'write',
				expiresAt: new Date(Date.now() + 60_000).toISOString(),
				collabUrl: '/collab'
			}
		},
		async setDocFavorite(pageId, favorite) {
			const current = findPreviewPage(pageId)
			if (!current) throw new Error('Document not found')
			const next = { ...current, isFavorite: favorite }
			await savePreviewPage(next)
			return next
		},
		async splitDocPage(pageId, title, _headingBlockId, markdown) {
			const parent = findPreviewPage(pageId)
			if (parent?.canvasChannelId) {
				throw new Error('Channel canvases cannot have subpages')
			}
			const created = await engine.createDocPage({
				parentId: parent ? pageId : null,
				title,
				...(markdown ? { markdown } : {})
			})
			const built = buildPreviewYDocState(markdown ?? `# ${title}\n`, created.id)
			docStatesByPage.set(created.id, {
				state: built.state,
				stateVector: built.stateVector,
				plainText: built.extracted.plainText,
				headings: built.extracted.headings
			})
			return created
		},
		async appendDocPage(pageId, body) {
			const page = findPreviewPage(pageId)
			if (!page) throw new Error('Document not found')
			if (page.isLocked) {
				const err = new Error('Document is locked and cannot be edited') as Error & { status?: number }
				err.status = 409
				throw err
			}
			if (page.canvasChannelId) {
				const channel = previewChannels.find((c) => c.id === page.canvasChannelId)
				if (channel?.archivedAt) {
					const err = new Error('Archived channels are read-only') as Error & { status?: number }
					err.status = 409
					throw err
				}
			}
			const st = ensurePreviewDocState(page)
			const currentDoc = new Y.Doc()
			Y.applyUpdate(currentDoc, st.state)
			const currentJson = ydocToProseMirrorJson(currentDoc)
			const existing = Array.isArray(currentJson['content'])
				? (currentJson['content'] as Record<string, unknown>[])
				: []
			const appended = body.nodes
				? [...body.nodes]
				: body.markdown
					? ((markdownToProseMirrorJson(body.markdown, `preview-append:${pageId}`)['content'] as unknown as
							| Record<string, unknown>[]
							| undefined) ?? [])
					: []
			if (appended.length === 0) throw new Error('Append requires content')
			const nextDoc = prosemirrorJsonToYDoc({ type: 'doc', content: [...existing, ...appended] })
			const state = Y.encodeStateAsUpdate(nextDoc)
			const extracted = extractDocumentContent(nextDoc)
			const nextState = {
				state,
				stateVector: Y.encodeStateVector(nextDoc),
				plainText: extracted.plainText,
				headings: extracted.headings
			}
			docStatesByPage.set(pageId, nextState)
			const updatedPage: DocPageDto = {
				...page,
				byteSize: state.byteLength,
				updatedAt: new Date().toISOString()
			}
			await savePreviewPage(updatedPage)
			return buildPreviewDocDetail(updatedPage, nextState)
		},
		async exportDocMarkdown(pageId) {
			const page = findPreviewPage(pageId)
			if (!page) throw new Error('Document not found')
			const st = ensurePreviewDocState(page)
			const ydoc = new Y.Doc()
			Y.applyUpdate(ydoc, st.state)
			return {
				pageId: page.id,
				slug: page.slug,
				title: page.title,
				markdown: ydocToMarkdown(ydoc)
			}
		},
		async importDocMarkdown(body) {
			const created = await engine.createDocPage({
				title: body.title ?? 'Imported Document',
				markdown: body.markdown
			})
			const built = buildPreviewYDocState(body.markdown, created.id)
			docStatesByPage.set(created.id, {
				state: built.state,
				stateVector: built.stateVector,
				plainText: built.extracted.plainText,
				headings: built.extracted.headings
			})
			return created
		},
		async listDocVersions(pageId) {
			return (docVersionsByPage.get(pageId) ?? []).map(({ state: _s, ...dto }) => dto)
		},
		async createDocVersion(pageId, label) {
			const page = findPreviewPage(pageId)
			if (!page) throw new Error('Document not found')
			const st = ensurePreviewDocState(page)
			const next = {
				id: generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				pageId,
				kind: 'named' as const,
				label,
				byteSize: st.state.byteLength,
				plainText: st.plainText,
				authors: [PREVIEW_USER_ID],
				createdBy: PREVIEW_USER_ID,
				createdAt: new Date().toISOString(),
				state: st.state
			}
			docVersionsByPage.set(pageId, [next, ...(docVersionsByPage.get(pageId) ?? [])])
			const { state: _s, ...dto } = next
			return dto
		},
		async getDocVersionDetail(pageId, versionId) {
			const list = docVersionsByPage.get(pageId) ?? []
			const idx = list.findIndex((v) => v.id === versionId)
			const ver = list[idx]
			if (!ver) throw new Error('Version not found')
			const prev = list[idx + 1]
			const { state: _s, ...dto } = ver
			return {
				version: dto,
				diff: diffVersionText(prev?.plainText ?? '', dto.plainText)
			}
		},
		async restoreDocVersion(pageId, versionId, label) {
			const page = findPreviewPage(pageId)
			const list = docVersionsByPage.get(pageId) ?? []
			const target = list.find((v) => v.id === versionId)
			if (!page || !target) throw new Error('Version not found')
			const current = ensurePreviewDocState(page)
			const checkpoint = {
				id: generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				pageId,
				kind: 'pre_restore' as const,
				label: label ?? `Before restoring ${target.label ?? target.id.slice(0, 6)}`,
				byteSize: current.state.byteLength,
				plainText: current.plainText,
				authors: [PREVIEW_USER_ID],
				createdBy: PREVIEW_USER_ID,
				createdAt: new Date().toISOString(),
				state: current.state
			}
			const restoredDoc = new Y.Doc()
			if (page.pageKind === 'whiteboard') {
				replaceBoardContent(restoredDoc, target.state, 'huriro:restore')
				const boardExtracted = extractBoardText(restoredDoc)
				const nextState = {
					state: target.state,
					stateVector: Y.encodeStateVector(restoredDoc),
					plainText: boardExtracted.plainText,
					headings: boardExtracted.headings
				}
				docStatesByPage.set(pageId, nextState)
				docVersionsByPage.set(pageId, [checkpoint, ...list])
				const { state: _s, ...checkpointDto } = checkpoint
				return {
					checkpointVersion: checkpointDto,
					detail: buildPreviewDocDetail(page, nextState)
				}
			}
			Y.applyUpdate(restoredDoc, target.state)
			const extracted = extractDocumentContent(restoredDoc)
			const nextState = {
				state: target.state,
				stateVector: Y.encodeStateVector(restoredDoc),
				plainText: extracted.plainText,
				headings: extracted.headings
			}
			docStatesByPage.set(pageId, nextState)
			docVersionsByPage.set(pageId, [checkpoint, ...list])
			const { state: _s, ...checkpointDto } = checkpoint
			return {
				checkpointVersion: checkpointDto,
				detail: buildPreviewDocDetail(page, nextState)
			}
		},
		async createDocComment(pageId, body) {
			const next: DocCommentDto = {
				id: body.id ?? generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				pageId,
				parentId: body.parentId ?? null,
				authorType: 'user',
				authorId: PREVIEW_USER_ID,
				anchorFrom: body.anchorFrom ?? null,
				anchorTo: body.anchorTo ?? null,
				anchorQuote: body.anchorQuote ?? '',
				anchorBlockId: body.anchorBlockId ?? null,
				anchorOrphaned: false,
				body: body.body ?? { type: 'text', text: body.bodyText },
				bodyText: body.bodyText,
				resolvedAt: null,
				resolvedBy: null,
				createdAt: new Date().toISOString(),
				updatedAt: new Date().toISOString(),
				deletedAt: null,
				version: 1
			}
			docCommentsByPage.set(pageId, [...(docCommentsByPage.get(pageId) ?? []), next])
			return next
		},
		async updateDocComment(pageId, commentId, body) {
			const list = docCommentsByPage.get(pageId) ?? []
			const existing = list.find((c) => c.id === commentId)
			if (!existing) throw new Error('Comment not found')
			const updated: DocCommentDto = {
				...existing,
				bodyText: body.bodyText,
				body: body.body ?? existing.body,
				version: existing.version + 1,
				updatedAt: new Date().toISOString()
			}
			docCommentsByPage.set(
				pageId,
				list.map((c) => (c.id === commentId ? updated : c))
			)
			return updated
		},
		async resolveDocComment(pageId, commentId, resolved) {
			const list = docCommentsByPage.get(pageId) ?? []
			const existing = list.find((c) => c.id === commentId)
			if (!existing) throw new Error('Comment not found')
			const updated: DocCommentDto = {
				...existing,
				resolvedAt: resolved ? new Date().toISOString() : null,
				resolvedBy: resolved ? PREVIEW_USER_ID : null,
				version: existing.version + 1
			}
			docCommentsByPage.set(
				pageId,
				list.map((c) => (c.id === commentId ? updated : c))
			)
			return updated
		},
		async deleteDocComment(pageId, commentId) {
			const list = docCommentsByPage.get(pageId) ?? []
			docCommentsByPage.set(
				pageId,
				list.filter((c) => c.id !== commentId)
			)
		},
		async listResourceAcls(resourceType, resourceId) {
			return docAclsByResource.get(`${resourceType}:${resourceId}`) ?? []
		},
		async grantResourceAcl(input) {
			const key = `${input.resourceType}:${input.resourceId}`
			const item: ResourceAclItemDto = {
				id: generateUuidV7(),
				principalType: input.principalType,
				principalId: input.principalId,
				permission: input.permission
			}
			const existingIdx = (docAclsByResource.get(key) ?? []).findIndex(
				(i) => i.principalType === input.principalType && i.principalId === input.principalId
			)
			if (existingIdx >= 0) {
				const list = [...(docAclsByResource.get(key) ?? [])]
				const updated = { ...list[existingIdx]!, permission: input.permission }
				list[existingIdx] = updated
				docAclsByResource.set(key, list)
				return updated
			}
			docAclsByResource.set(key, [...(docAclsByResource.get(key) ?? []), item])
			return item
		},
		async updateResourceAcl(aclId, permission) {
			for (const [k, list] of docAclsByResource.entries()) {
				const idx = list.findIndex((i) => i.id === aclId)
				if (idx >= 0) {
					const next = [...list]
					const updated = { ...next[idx]!, permission }
					next[idx] = updated
					docAclsByResource.set(k, next)
					return updated
				}
			}
			throw new Error('ACL entry not found')
		},
		async revokeResourceAcl(aclId) {
			for (const [k, list] of docAclsByResource.entries()) {
				docAclsByResource.set(
					k,
					list.filter((i) => i.id !== aclId)
				)
			}
		},
		async listRoles() {
			return [
				{ id: '00000000-0000-7000-8000-000000000101', key: 'owner', name: 'Owner', rank: 100 },
				{ id: '00000000-0000-7000-8000-000000000102', key: 'admin', name: 'Admin', rank: 80 },
				{ id: '00000000-0000-7000-8000-000000000103', key: 'member', name: 'Member', rank: 50 },
				{ id: '00000000-0000-7000-8000-000000000104', key: 'guest', name: 'Guest', rank: 10 }
			]
		},
		async listChannels() {
			return previewChannels.filter((c) => c.archivedAt === null)
		},
		async getChannel(channelId) {
			const c = previewChannels.find((item) => item.id === channelId)
			if (!c) throw new Error('Channel not found')
			return c
		},
		async createChannel(body) {
			const ts = new Date().toISOString()
			const next: ChatChannelDto = {
				id: generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				kind: body.kind ?? 'public',
				name: body.name.trim().toLowerCase(),
				topic: body.topic ?? '',
				lastMsgSeq: 0,
				lastRev: 0,
				createdBy: PREVIEW_USER_ID,
				archivedAt: null,
				createdAt: ts,
				updatedAt: ts,
				version: 1,
				unreadCount: 0,
				hasUnread: false,
				mentionCount: 0,
				muted: false,
				lastReadSeq: 0,
				isMember: true,
				memberCount: 1 + (body.memberIds?.length ?? 0),
				members: [
					{
						channelId: '',
						principalType: 'user',
						principalId: PREVIEW_USER_ID,
						role: 'admin',
						displayName: 'Hagen (Owner)',
						email: 'hagen@huriro.local',
						joinedAt: ts
					}
				]
			}
			previewChannels = [...previewChannels, next]
			return next
		},
		async createOrGetDm(body) {
			const ts = new Date().toISOString()
			const ids = [PREVIEW_USER_ID, ...body.memberIds]
			const dmKey = computeDmKey(ids)
			const existing = previewChannels.find(
				(c) => c.kind === 'dm' && computeDmKey((c.members ?? []).map((m) => m.principalId)) === dmKey
			)
			if (existing) return existing
			const id = generateUuidV7()
			const members: ChatChannelMemberDto[] = ids.map((uid) => {
				const found = previewMembers.find((m) => m.userId === uid)
				return {
					channelId: id,
					principalType: 'user',
					principalId: uid,
					role: 'member',
					displayName: found?.displayName ?? uid.slice(0, 8),
					email: found?.email ?? '',
					joinedAt: ts
				}
			})
			const dm: ChatChannelDto = {
				id,
				workspaceId: PREVIEW_WORKSPACE_ID,
				kind: 'dm',
				name: null,
				topic: '',
				lastMsgSeq: 0,
				lastRev: 0,
				createdBy: PREVIEW_USER_ID,
				archivedAt: null,
				createdAt: ts,
				updatedAt: ts,
				version: 1,
				unreadCount: 0,
				hasUnread: false,
				mentionCount: 0,
				muted: false,
				lastReadSeq: 0,
				isMember: true,
				memberCount: members.length,
				members
			}
			previewChannels = [...previewChannels, dm]
			return dm
		},
		async updateChannel(channelId, body) {
			const c = previewChannels.find((item) => item.id === channelId)
			if (!c) throw new Error('Channel not found')
			const updated: ChatChannelDto = {
				...c,
				name: body.name ?? c.name,
				topic: body.topic ?? c.topic,
				archivedAt: body.archived ? new Date().toISOString() : null,
				version: c.version + 1
			}
			previewChannels = previewChannels.map((item) => (item.id === channelId ? updated : item))
			return updated
		},
		async addChannelMember(channelId, body) {
			const c = previewChannels.find((item) => item.id === channelId)
			if (!c) throw new Error('Channel not found')
			const found = previewMembers.find((m) => m.userId === body.principalId)
			const member: ChatChannelMemberDto = {
				channelId,
				principalType: body.principalType ?? 'user',
				principalId: body.principalId,
				role: body.role ?? 'member',
				displayName: found?.displayName ?? body.principalId.slice(0, 8),
				email: found?.email ?? '',
				joinedAt: new Date().toISOString()
			}
			const existing = (c.members ?? []).filter((m) => m.principalId !== body.principalId)
			const updated = { ...c, members: [...existing, member], memberCount: existing.length + 1 }
			previewChannels = previewChannels.map((item) => (item.id === channelId ? updated : item))
			return member
		},
		async removeChannelMember(channelId, principalId) {
			previewChannels = previewChannels.map((c) => {
				if (c.id !== channelId) return c
				const next = (c.members ?? []).filter((m) => m.principalId !== principalId)
				return { ...c, members: next, memberCount: next.length }
			})
		},
		async listMessages(channelId) {
			const c = previewChannels.find((item) => item.id === channelId)
			if (!c) throw new Error('Channel not found')
			const msgs = [...previewMessages.values()]
				.filter(
					(m) =>
						m.channelId === channelId &&
						m.deletedAt === null &&
						(m.threadParentId === null || m.broadcastToChannel === true)
				)
				.sort((a, b) => (a.channelSeq ?? 0) - (b.channelSeq ?? 0))
				.map(hydratePreviewMsg)
			return {
				data: msgs,
				nextBeforeSeq: null,
				hasMore: false,
				lastMsgSeq: c.lastMsgSeq,
				lastRev: c.lastRev
			}
		},
		async listChannelChanges(channelId, sinceRev) {
			const c = previewChannels.find((item) => item.id === channelId)
			if (!c) throw new Error('Channel not found')
			const changes = [...previewMessages.values()]
				.filter((m) => m.channelId === channelId && m.rev > sinceRev)
				.sort((a, b) => a.rev - b.rev)
				.map(hydratePreviewMsg)
			return {
				changes,
				nextRev: c.lastRev,
				lastMsgSeq: c.lastMsgSeq,
				hasMore: false
			}
		},
		async sendMessage(channelId, body) {
			const c = previewChannels.find((item) => item.id === channelId)
			if (!c) throw new Error('Channel not found')
			const ts = new Date().toISOString()
			const isTop = !body.threadParentId
			const broadcastToChannel = Boolean(!isTop && body.broadcastToChannel)
			const nextSeq = isTop || broadcastToChannel ? c.lastMsgSeq + 1 : null
			const nextRev = c.lastRev + 1
			let threadSeq: number | null = null
			if (body.threadParentId) {
				const parent = previewMessages.get(body.threadParentId)
				if (parent) {
					const existingReplies = [...previewMessages.values()].filter(
						(m) => m.threadParentId === parent.id && m.deletedAt === null
					)
					threadSeq = existingReplies.length + 1
					previewMessages.set(parent.id, {
						...parent,
						replyCount: parent.replyCount + 1,
						lastReplyAt: ts
					})
				}
			}
			const attachments = (body.attachmentFileIds ?? [])
				.map((fid) => previewFiles.get(fid))
				.filter((f): f is FileDto => Boolean(f))
				.map((f) => ({
					fileId: f.id,
					filename: f.filename,
					contentType: f.contentType,
					byteSize: f.byteSize,
					scanStatus: f.scanStatus,
					downloadUrl: previewFileUrls.get(f.id) ?? `/api/v1/files/${f.id}/download`
				}))
			const msgId = body.id ?? generateUuidV7()
			const created: ChatMessageDto = {
				id: msgId,
				workspaceId: PREVIEW_WORKSPACE_ID,
				channelId,
				channelSeq: nextSeq,
				threadSeq,
				rev: nextRev,
				authorType: 'user',
				authorId: PREVIEW_USER_ID,
				authorDisplayName: 'Hagen (Owner)',
				threadParentId: body.threadParentId ?? null,
				broadcastToChannel,
				replyToMessageId: body.replyToMessageId ?? null,
				messageKind: 'text',
				metadata: body.replyToMessageId ? { quoteOf: body.replyToMessageId } : {},
				replyCount: 0,
				lastReplyAt: null,
				clientId: body.clientId ?? null,
				body: body.body ?? { type: 'text', text: body.bodyText },
				bodyText: body.bodyText,
				reactions: [],
				attachments,
				linkPreviews: [],
				richLinks: resolvePreviewRichLinks(body.bodyText),
				editedAt: null,
				deletedAt: null,
				createdAt: ts,
				updatedAt: ts,
				version: 1
			}
			previewMessages.set(msgId, created)
			previewChannels = previewChannels.map((item) =>
				item.id === channelId
					? {
							...item,
							lastMsgSeq: nextSeq ?? item.lastMsgSeq,
							lastRev: nextRev,
							lastReadSeq: nextSeq ?? item.lastReadSeq
						}
					: item
			)
			return created
		},
		async updateMessage(messageId, body) {
			const existing = previewMessages.get(messageId)
			if (!existing) throw new Error('Message not found')
			const c = previewChannels.find((item) => item.id === existing.channelId)
			const nextRev = (c?.lastRev ?? existing.rev) + 1
			const updated: ChatMessageDto = {
				...existing,
				bodyText: body.bodyText,
				body: body.body ?? existing.body,
				rev: nextRev,
				editedAt: new Date().toISOString(),
				version: existing.version + 1,
				richLinks: resolvePreviewRichLinks(body.bodyText)
			}
			previewMessages.set(messageId, updated)
			previewChannels = previewChannels.map((item) =>
				item.id === existing.channelId ? { ...item, lastRev: nextRev } : item
			)
			return updated
		},
		async deleteMessage(messageId) {
			const existing = previewMessages.get(messageId)
			if (!existing) throw new Error('Message not found')
			const deleted: ChatMessageDto = {
				...existing,
				bodyText: '',
				deletedAt: new Date().toISOString(),
				version: existing.version + 1
			}
			previewMessages.set(messageId, deleted)
			return deleted
		},
		async listThread(parentMessageId) {
			const parent = previewMessages.get(parentMessageId)
			if (!parent) throw new Error('Parent message not found')
			const replies = [...previewMessages.values()]
				.filter((m) => m.threadParentId === parentMessageId && m.deletedAt === null)
				.sort((a, b) => (a.threadSeq ?? 0) - (b.threadSeq ?? 0))
				.map(hydratePreviewMsg)
			return { parent: hydratePreviewMsg(parent), replies }
		},
		async addReaction(messageId, emoji) {
			const existing = previewMessages.get(messageId)
			if (!existing) throw new Error('Message not found')
			const current = existing.reactions.find((r) => r.emoji === emoji)
			const nextReactions = current
				? existing.reactions.map((r) =>
						r.emoji === emoji && !r.userIds.includes(PREVIEW_USER_ID)
							? { ...r, count: r.count + 1, reactedByMe: true, userIds: [...r.userIds, PREVIEW_USER_ID] }
							: r
					)
				: [...existing.reactions, { emoji, count: 1, reactedByMe: true, userIds: [PREVIEW_USER_ID] }]
			const updated = { ...existing, reactions: nextReactions }
			previewMessages.set(messageId, updated)
			return updated
		},
		async removeReaction(messageId, emoji) {
			const existing = previewMessages.get(messageId)
			if (!existing) throw new Error('Message not found')
			const nextReactions = existing.reactions
				.map((r) =>
					r.emoji === emoji
						? {
								...r,
								userIds: r.userIds.filter((uid) => uid !== PREVIEW_USER_ID),
								count: r.userIds.filter((uid) => uid !== PREVIEW_USER_ID).length,
								reactedByMe: false
							}
						: r
				)
				.filter((r) => r.count > 0)
			const updated = { ...existing, reactions: nextReactions }
			previewMessages.set(messageId, updated)
			return updated
		},
		async markChannelRead(channelId, seq) {
			previewChannels = previewChannels.map((c) =>
				c.id === channelId
					? {
							...c,
							lastReadSeq: Math.max(c.lastReadSeq, seq),
							unreadCount: Math.max(0, c.lastMsgSeq - Math.max(c.lastReadSeq, seq)),
							hasUnread: c.lastMsgSeq > Math.max(c.lastReadSeq, seq),
							mentionCount: 0
						}
					: c
			)
			const c = previewChannels.find((item) => item.id === channelId)
			return {
				channelId,
				lastReadSeq: c?.lastReadSeq ?? seq,
				unreadCount: c?.unreadCount ?? 0
			}
		},
		async updateChannelMute(channelId, muted, opts) {
			const notifyLevel = opts?.notifyLevel ?? (muted ? 'none' : 'default')
			const mutedUntil = opts?.mutedUntil ?? null
			previewChannels = previewChannels.map((c) =>
				c.id === channelId ? { ...c, muted, notifyLevel, mutedUntil } : c
			)
			return { channelId, muted, notifyLevel, mutedUntil }
		},
		async listPinnedMessages(channelId) {
			return previewChannelPins.get(channelId) ?? []
		},
		async pinMessage(messageId) {
			const msg = previewMessages.get(messageId)
			if (!msg) return {}
			const existing = previewChannelPins.get(msg.channelId) ?? []
			if (existing.some((p) => p.messageId === messageId)) return existing[0] ?? {}
			const pin: ChatPinnedMessageDto = {
				messageId: msg.id,
				pinnedBy: PREVIEW_USER_ID,
				position: existing.length + 1,
				createdAt: new Date().toISOString(),
				bodyText: msg.bodyText,
				authorId: msg.authorId ?? PREVIEW_USER_ID,
				messageCreatedAt: msg.createdAt
			}
			previewChannelPins.set(msg.channelId, [pin, ...existing])
			return pin
		},
		async unpinMessage(messageId) {
			const msg = previewMessages.get(messageId)
			if (msg) {
				previewChannelPins.set(
					msg.channelId,
					(previewChannelPins.get(msg.channelId) ?? []).filter((p) => p.messageId !== messageId)
				)
			} else {
				for (const [chId, list] of previewChannelPins.entries()) {
					previewChannelPins.set(
						chId,
						list.filter((p) => p.messageId !== messageId)
					)
				}
			}
			return { unpinned: true }
		},
		async listChatDrafts() {
			return [...previewChatDrafts.values()]
		},
		async upsertChatDraft(channelId, body) {
			const key = `${channelId}:${body.threadParentId ?? 'root'}`
			const empty = body.bodyText.trim().length === 0 && (body.attachmentFileIds ?? []).length === 0
			if (empty) {
				previewChatDrafts.delete(key)
				return { deleted: true, channelId, threadParentId: body.threadParentId ?? null }
			}
			const existing = previewChatDrafts.get(key)
			const ts = new Date().toISOString()
			const draft: ChatDraftDto = {
				id: existing?.id ?? generateUuidV7(),
				channelId,
				threadParentId: body.threadParentId ?? null,
				body: body.body ?? {},
				bodyText: body.bodyText,
				attachmentFileIds: [...(body.attachmentFileIds ?? [])],
				createdAt: existing?.createdAt ?? ts,
				updatedAt: ts
			}
			previewChatDrafts.set(key, draft)
			return draft
		},
		async deleteChatDraft(draftId) {
			for (const [k, d] of previewChatDrafts.entries()) {
				if (d.id === draftId) previewChatDrafts.delete(k)
			}
		},
		async listScheduledChatMessages() {
			return previewScheduledMessages
		},
		async scheduleChatMessage(channelId, body) {
			const ts = new Date().toISOString()
			const item: ChatScheduledMessageDto = {
				id: generateUuidV7(),
				channelId,
				threadParentId: body.threadParentId ?? null,
				bodyText: body.bodyText,
				attachmentFileIds: [...(body.attachmentFileIds ?? [])],
				scheduledFor: body.scheduledFor,
				status: 'scheduled',
				sentMessageId: null,
				errorDetail: null,
				version: 1,
				createdAt: ts,
				updatedAt: ts
			}
			previewScheduledMessages = [...previewScheduledMessages, item]
			return item
		},
		async cancelScheduledChatMessage(id, version) {
			previewScheduledMessages = previewScheduledMessages.map((item) =>
				item.id === id ? { ...item, status: 'cancelled', version: version + 1 } : item
			)
			return { id, status: 'cancelled', version: version + 1 }
		},
		async listSavedChatItems() {
			return previewSavedItems
		},
		async createSavedChatItem(body) {
			const msg = body.messageId ? previewMessages.get(body.messageId) : undefined
			const ts = new Date().toISOString()
			const existing = body.messageId
				? previewSavedItems.find((item) => item.messageId === body.messageId)
				: undefined
			if (existing) {
				const updated: ChatSavedItemDto = {
					...existing,
					note: body.note ?? existing.note,
					remindAt: body.remindAt ?? existing.remindAt,
					updatedAt: ts
				}
				previewSavedItems = previewSavedItems.map((i) => (i.id === existing.id ? updated : i))
				return updated
			}
			const created: ChatSavedItemDto = {
				id: generateUuidV7(),
				messageId: body.messageId ?? null,
				customText: body.customText ?? '',
				note: body.note ?? '',
				status: 'saved',
				remindAt: body.remindAt ?? null,
				completedAt: null,
				version: 1,
				createdAt: ts,
				updatedAt: ts,
				channelId: msg?.channelId ?? null,
				messageText: msg?.bodyText ?? null
			}
			previewSavedItems = [created, ...previewSavedItems]
			return created
		},
		async updateSavedChatItem(id, body) {
			const ts = new Date().toISOString()
			let result: ChatSavedItemDto | null = null
			previewSavedItems = previewSavedItems.map((item) => {
				if (item.id !== id) return item
				result = {
					...item,
					status: body.status ?? item.status,
					note: body.note ?? item.note,
					remindAt: body.remindAt === undefined ? item.remindAt : body.remindAt,
					completedAt: body.status === 'completed' ? ts : item.completedAt,
					version: item.version + 1,
					updatedAt: ts
				}
				return result
			})
			if (!result) throw new Error('Saved item not found')
			return result
		},
		async deleteSavedChatItem(id) {
			previewSavedItems = previewSavedItems.filter((item) => item.id !== id)
		},
		async listChatSidebarSections() {
			return previewSidebarSections
		},
		async createChatSidebarSection(body) {
			const ts = new Date().toISOString()
			const section: ChatSidebarSectionDto = {
				id: generateUuidV7(),
				name: body.name,
				position: body.position ?? 'Z',
				collapsed: body.collapsed ?? false,
				unreadOnly: body.unreadOnly ?? false,
				version: 1,
				createdAt: ts,
				updatedAt: ts,
				items: []
			}
			previewSidebarSections = [...previewSidebarSections, section]
			return section
		},
		async updateChatSidebarSection(id, body) {
			let updated: ChatSidebarSectionDto | null = null
			previewSidebarSections = previewSidebarSections.map((sec) => {
				if (sec.id !== id) return sec
				updated = {
					...sec,
					name: body.name ?? sec.name,
					position: body.position ?? sec.position,
					collapsed: body.collapsed ?? sec.collapsed,
					unreadOnly: body.unreadOnly ?? sec.unreadOnly,
					version: sec.version + 1
				}
				return updated
			})
			if (!updated) throw new Error('Sidebar section not found')
			return updated
		},
		async deleteChatSidebarSection(id) {
			previewSidebarSections = previewSidebarSections.filter((s) => s.id !== id)
		},
		async addChatSidebarSectionItem(sectionId, body) {
			const item = { channelId: body.channelId, position: body.position ?? 'F' }
			previewSidebarSections = previewSidebarSections.map((sec) => {
				if (sec.id !== sectionId) return sec
				const rest = (sec.items ?? []).filter((i) => i.channelId !== body.channelId)
				return { ...sec, items: [...rest, item] }
			})
			return item
		},
		async removeChatSidebarSectionItem(sectionId, channelId) {
			previewSidebarSections = previewSidebarSections.map((sec) =>
				sec.id === sectionId
					? { ...sec, items: (sec.items ?? []).filter((i) => i.channelId !== channelId) }
					: sec
			)
		},
		async listChannelBookmarks(channelId) {
			return previewBookmarksByChannel.get(channelId) ?? []
		},
		async createChannelBookmark(channelId, body) {
			const ts = new Date().toISOString()
			const created: ChatChannelBookmarkDto = {
				id: generateUuidV7(),
				targetType: body.targetType,
				targetId: body.targetId ?? null,
				title: body.title,
				url: body.url ?? null,
				icon: body.icon ?? null,
				folder: body.folder ?? null,
				position: body.position ?? 'Z',
				createdBy: PREVIEW_USER_ID,
				version: 1,
				createdAt: ts,
				updatedAt: ts
			}
			previewBookmarksByChannel.set(channelId, [...(previewBookmarksByChannel.get(channelId) ?? []), created])
			return created
		},
		async deleteChannelBookmark(id) {
			for (const [chId, list] of previewBookmarksByChannel.entries()) {
				previewBookmarksByChannel.set(
					chId,
					list.filter((b) => b.id !== id)
				)
			}
		},
		async getMyChatStatus() {
			return previewMyChatStatus
		},
		async updateMyChatStatus(body) {
			const now = new Date().toISOString()
			previewMyChatStatus = {
				...previewMyChatStatus,
				statusEmoji: body.statusEmoji !== undefined ? body.statusEmoji : previewMyChatStatus.statusEmoji,
				statusText: body.statusText !== undefined ? body.statusText : previewMyChatStatus.statusText,
				statusExpiresAt:
					body.statusExpiresAt !== undefined ? body.statusExpiresAt : previewMyChatStatus.statusExpiresAt,
				dndUntil: body.dndUntil !== undefined ? body.dndUntil : previewMyChatStatus.dndUntil,
				updatedAt: now
			}
			syncPreviewOwnerAvailability(engine, previewAvailabilityWindows, now, previewMyChatStatus)
			void engine.persistReplica()
			return previewMyChatStatus
		},
		async listWorkspaceAvailability() {
			return engine.collections.userAvailability.toArray
		},
		async getMyAvailability() {
			const existing = engine.collections.userAvailability.get(PREVIEW_USER_ID)
			if (existing) return existing
			const nowIso = new Date().toISOString()
			return {
				id: PREVIEW_USER_ID,
				userId: PREVIEW_USER_ID,
				displayName: 'Hagen (Owner)',
				handle: null,
				avatarUrl: null,
				manualState: 'auto',
				manualStateExpiresAt: null,
				effectiveState: 'available',
				statusEmoji: previewMyChatStatus.statusEmoji,
				statusText: previewMyChatStatus.statusText,
				statusExpiresAt: previewMyChatStatus.statusExpiresAt,
				dndUntil: previewMyChatStatus.dndUntil,
				workingHours: toMutableWorkingHours(previewMyChatStatus.workingHours, 'UTC'),
				timezone: 'UTC',
				suppressNotificationsOffHours: false,
				allowUrgentOverride: true,
				withinWorkingHours: true,
				isRoutable: true,
				isAcceptingNotifications: true,
				nextAvailableAt: null,
				localTimeLabel: '12:15',
				delegateUserId: null,
				lastSeenAt: nowIso,
				version: 1,
				windows: previewAvailabilityWindows,
				updatedAt: nowIso
			}
		},
		async updateMyAvailability(body: UpdateMyAvailabilityBody) {
			const existing =
				engine.collections.userAvailability.get(PREVIEW_USER_ID) ??
				({
					id: PREVIEW_USER_ID,
					userId: PREVIEW_USER_ID,
					displayName: 'Hagen (Owner)',
					handle: null,
					avatarUrl: null,
					manualState: 'auto',
					manualStateExpiresAt: null,
					effectiveState: 'available',
					statusEmoji: null,
					statusText: '',
					statusExpiresAt: null,
					dndUntil: null,
					workingHours: toMutableWorkingHours({}, 'UTC'),
					timezone: 'UTC',
					suppressNotificationsOffHours: false,
					allowUrgentOverride: true,
					withinWorkingHours: true,
					isRoutable: true,
					isAcceptingNotifications: true,
					nextAvailableAt: null,
					localTimeLabel: '12:15',
					delegateUserId: null,
					lastSeenAt: new Date().toISOString(),
					version: 0,
					windows: previewAvailabilityWindows,
					updatedAt: new Date().toISOString()
				} satisfies UserAvailabilityDto)
			if (body.expectedVersion !== undefined && existing.version !== body.expectedVersion) {
				throw new Error('Availability changed since it was loaded; refresh and retry')
			}
			const nextTz = body.timezone ?? body.workingHours?.timezone ?? existing.timezone
			if (!isValidIanaTimezone(nextTz)) {
				throw new Error('timezone must be a valid IANA timezone')
			}
			let nextWorkingHours = existing.workingHours
			if (body.workingHours !== undefined) {
				const validation = validateWorkingHours({ ...body.workingHours, timezone: nextTz }, nextTz)
				if (!validation.ok) {
					throw new Error(`Invalid working hours: ${validation.errors.join('; ')}`)
				}
				nextWorkingHours = {
					enabled: validation.normalized.enabled,
					timezone: validation.normalized.timezone,
					days: {
						mon: [...validation.normalized.days.mon],
						tue: [...validation.normalized.days.tue],
						wed: [...validation.normalized.days.wed],
						thu: [...validation.normalized.days.thu],
						fri: [...validation.normalized.days.fri],
						sat: [...validation.normalized.days.sat],
						sun: [...validation.normalized.days.sun]
					}
				}
			}
			const atIso = new Date().toISOString()
			const nextManual = body.manualState ?? existing.manualState
			const nextProfile = {
				...existing,
				manualState: nextManual,
				manualStateExpiresAt:
					body.manualStateExpiresAt !== undefined
						? body.manualStateExpiresAt
						: nextManual === 'auto' && body.manualState !== undefined
							? null
							: existing.manualStateExpiresAt,
				statusEmoji: body.statusEmoji !== undefined ? body.statusEmoji : existing.statusEmoji,
				statusText: body.statusText !== undefined ? body.statusText : existing.statusText,
				statusExpiresAt: body.statusExpiresAt !== undefined ? body.statusExpiresAt : existing.statusExpiresAt,
				dndUntil: body.dndUntil !== undefined ? body.dndUntil : existing.dndUntil,
				workingHours: nextWorkingHours,
				timezone: nextTz,
				suppressNotificationsOffHours:
					body.suppressNotificationsOffHours ?? existing.suppressNotificationsOffHours,
				allowUrgentOverride: body.allowUrgentOverride ?? existing.allowUrgentOverride,
				version: existing.version + 1,
				updatedAt: atIso
			}
			const resolved = resolveEffectiveAvailability({
				profile: nextProfile,
				windows: previewAvailabilityWindows,
				livePresence: 'online',
				nowUtcIso: atIso
			})
			const saved: UserAvailabilityDto = {
				...nextProfile,
				effectiveState: resolved.state,
				statusEmoji: resolved.statusEmoji,
				statusText: resolved.statusText,
				statusExpiresAt: resolved.statusExpiresAt,
				withinWorkingHours: resolved.withinWorkingHours,
				isRoutable: resolved.isRoutable,
				isAcceptingNotifications: resolved.isAcceptingNotifications,
				nextAvailableAt: resolved.nextAvailableAt,
				localTimeLabel: resolved.localTimeLabel,
				delegateUserId: resolved.delegateUserId,
				windows: previewAvailabilityWindows.filter((w) => Date.parse(w.endsAt) > Date.parse(atIso))
			}
			previewMyChatStatus = {
				...previewMyChatStatus,
				statusEmoji: saved.statusEmoji,
				statusText: saved.statusText,
				statusExpiresAt: saved.statusExpiresAt,
				dndUntil: saved.dndUntil,
				workingHours: saved.workingHours,
				updatedAt: atIso
			}
			engine.collections.userAvailabilityManaged.upsertMany([saved], { force: true })
			await engine.persistReplica()
			return saved
		},
		async listAvailabilityWindows() {
			return previewAvailabilityWindows
		},
		async createAvailabilityWindow(body: CreateAvailabilityWindowBody) {
			const startMs = Date.parse(body.startsAt)
			const endMs = Date.parse(body.endsAt)
			if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
				throw new Error('endsAt must be after startsAt')
			}
			const kind = body.kind ?? 'ooo'
			if (
				kind === 'ooo' &&
				previewAvailabilityWindows.some(
					(w) => w.kind === 'ooo' && Date.parse(w.startsAt) < endMs && Date.parse(w.endsAt) > startMs
				)
			) {
				throw new Error('An out-of-office window already overlaps these dates')
			}
			const now = new Date().toISOString()
			const row: AvailabilityWindowDto = {
				id: crypto.randomUUID(),
				userId: PREVIEW_USER_ID,
				kind,
				title: body.title ?? '',
				message: body.message ?? '',
				startsAt: body.startsAt,
				endsAt: body.endsAt,
				delegateUserId: body.delegateUserId ?? null,
				autoDeclineRouting: body.autoDeclineRouting ?? true,
				suppressNotifications: body.suppressNotifications ?? true,
				version: 1,
				createdAt: now,
				updatedAt: now
			}
			previewAvailabilityWindows = [...previewAvailabilityWindows, row]
			syncPreviewOwnerAvailability(engine, previewAvailabilityWindows, now)
			await engine.persistReplica()
			return row
		},
		async updateAvailabilityWindow(id: string, body: UpdateAvailabilityWindowBody) {
			const current = previewAvailabilityWindows.find((window) => window.id === id)
			if (!current) throw new Error('Availability window not found')
			const startsAt = body.startsAt ?? current.startsAt
			const endsAt = body.endsAt ?? current.endsAt
			const startMs = Date.parse(startsAt)
			const endMs = Date.parse(endsAt)
			if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
				throw new Error('endsAt must be after startsAt')
			}
			const kind = body.kind ?? current.kind
			if (
				kind === 'ooo' &&
				previewAvailabilityWindows.some(
					(w) =>
						w.id !== id &&
						w.kind === 'ooo' &&
						Date.parse(w.startsAt) < endMs &&
						Date.parse(w.endsAt) > startMs
				)
			) {
				throw new Error('An out-of-office window already overlaps these dates')
			}
			const now = new Date().toISOString()
			const next: AvailabilityWindowDto = {
				...current,
				...(body.kind !== undefined ? { kind: body.kind } : {}),
				...(body.title !== undefined ? { title: body.title } : {}),
				...(body.message !== undefined ? { message: body.message } : {}),
				...(body.startsAt !== undefined ? { startsAt: body.startsAt } : {}),
				...(body.endsAt !== undefined ? { endsAt: body.endsAt } : {}),
				...(body.delegateUserId !== undefined ? { delegateUserId: body.delegateUserId } : {}),
				...(body.autoDeclineRouting !== undefined ? { autoDeclineRouting: body.autoDeclineRouting } : {}),
				...(body.suppressNotifications !== undefined
					? { suppressNotifications: body.suppressNotifications }
					: {}),
				version: current.version + 1,
				updatedAt: now
			}
			previewAvailabilityWindows = previewAvailabilityWindows.map((window) =>
				window.id === id ? next : window
			)
			syncPreviewOwnerAvailability(engine, previewAvailabilityWindows, now)
			await engine.persistReplica()
			return next
		},
		async deleteAvailabilityWindow(id: string) {
			previewAvailabilityWindows = previewAvailabilityWindows.filter((window) => window.id !== id)
			const now = new Date().toISOString()
			syncPreviewOwnerAvailability(engine, previewAvailabilityWindows, now)
			await engine.persistReplica()
			return { deleted: true as const }
		},
		async listUserGroups() {
			return previewUserGroups
		},
		async createUserGroup(body) {
			const ts = new Date().toISOString()
			const group: UserGroupDto = {
				id: generateUuidV7(),
				handle: body.handle,
				name: body.name,
				description: body.description ?? '',
				autoJoinChannelIds: [...(body.autoJoinChannelIds ?? [])],
				memberIds: [...(body.memberIds ?? [])],
				version: 1,
				createdAt: ts,
				updatedAt: ts
			}
			previewUserGroups = [...previewUserGroups, group]
			return group
		},
		async setUserGroupMembers(groupId, memberIds) {
			previewUserGroups = previewUserGroups.map((g) =>
				g.id === groupId ? { ...g, memberIds: [...memberIds], version: g.version + 1 } : g
			)
			return { memberIds }
		},
		async listWorkspaceEmojis() {
			return previewWorkspaceEmojis
		},
		async createWorkspaceEmoji(body) {
			const ts = new Date().toISOString()
			const emoji: WorkspaceEmojiDto = {
				id: generateUuidV7(),
				shortcode: body.shortcode,
				fileId: body.fileId,
				createdBy: PREVIEW_USER_ID,
				createdAt: ts,
				filename: `${body.shortcode}.png`,
				contentType: 'image/png'
			}
			previewWorkspaceEmojis = [...previewWorkspaceEmojis, emoji]
			return emoji
		},
		async deleteWorkspaceEmoji(id) {
			previewWorkspaceEmojis = previewWorkspaceEmojis.filter((e) => e.id !== id)
		},
		async listChannelPolls(channelId) {
			return [...previewPolls.values()].filter((p) => p.channelId === channelId)
		},
		async createChatPoll(channelId, body) {
			const pollId = generateUuidV7()
			const c = previewChannels.find((item) => item.id === channelId)
			if (!c) throw new Error('Channel not found')
			const ts = new Date().toISOString()
			const msgId = generateUuidV7()
			const nextSeq = c.lastMsgSeq + 1
			const nextRev = c.lastRev + 1
			const pollMsg: ChatMessageDto = {
				id: msgId,
				workspaceId: PREVIEW_WORKSPACE_ID,
				channelId,
				channelSeq: nextSeq,
				threadSeq: null,
				rev: nextRev,
				authorType: 'user',
				authorId: PREVIEW_USER_ID,
				authorDisplayName: 'Hagen (Owner)',
				threadParentId: body.threadParentId ?? null,
				broadcastToChannel: Boolean(body.threadParentId && body.broadcastToChannel),
				replyToMessageId: null,
				messageKind: 'poll',
				metadata: { pollId, pollQuestion: body.question, options: body.options },
				replyCount: 0,
				lastReplyAt: null,
				clientId: null,
				body: { type: 'text', text: body.question },
				bodyText: body.question,
				reactions: [],
				attachments: [],
				linkPreviews: [],
				richLinks: [],
				editedAt: null,
				deletedAt: null,
				createdAt: ts,
				updatedAt: ts,
				version: 1
			}
			previewMessages.set(msgId, pollMsg)
			previewChannels = previewChannels.map((item) =>
				item.id === channelId
					? { ...item, lastMsgSeq: nextSeq, lastRev: nextRev, lastReadSeq: nextSeq }
					: item
			)
			const poll: ChatPollDto = {
				id: pollId,
				channelId,
				messageId: msgId,
				question: body.question,
				options: body.options.map((o) => ({ id: o.id, label: o.label })),
				multiChoice: body.multiChoice ?? false,
				anonymous: body.anonymous ?? false,
				status: 'open',
				closesAt: body.closesAt ?? null,
				createdBy: PREVIEW_USER_ID,
				version: 1,
				createdAt: ts,
				totalVotes: 0,
				counts: {},
				voters: [],
				message: pollMsg
			}
			previewPolls.set(pollId, poll)
			return poll
		},
		async getChatPoll(pollId) {
			const poll = previewPolls.get(pollId)
			if (!poll) throw new Error('Poll not found')
			return poll
		},
		async voteChatPoll(pollId, body) {
			const poll = previewPolls.get(pollId)
			if (!poll) throw new Error('Poll not found')
			const others = (poll.voters ?? []).filter((v) => v.userId !== PREVIEW_USER_ID)
			const nextVoters = [...others, { userId: PREVIEW_USER_ID, optionIds: [...body.optionIds] }]
			const counts: Record<string, number> = {}
			for (const v of nextVoters) {
				for (const oid of v.optionIds) counts[oid] = (counts[oid] ?? 0) + 1
			}
			previewPolls.set(pollId, {
				...poll,
				totalVotes: nextVoters.length,
				counts,
				voters: poll.anonymous ? [] : nextVoters
			})
			return { pollId, userId: PREVIEW_USER_ID, optionIds: body.optionIds }
		},
		async closeChatPoll(pollId) {
			const poll = previewPolls.get(pollId)
			if (!poll) throw new Error('Poll not found')
			const updated = { ...poll, status: 'closed' as const, version: poll.version + 1 }
			previewPolls.set(pollId, updated)
			return { id: pollId, status: 'closed', version: updated.version }
		},
		async forwardChatMessage(messageId, body) {
			const source = previewMessages.get(messageId)
			const target = previewChannels.find((c) => c.id === body.targetChannelId)
			if (!source || !target) throw new Error('Message or channel not found')
			const ts = new Date().toISOString()
			const prefix = body.bodyText?.trim() ? `${body.bodyText.trim()}\n\n` : ''
			const msgId = generateUuidV7()
			const nextSeq = target.lastMsgSeq + 1
			const nextRev = target.lastRev + 1
			const created: ChatMessageDto = {
				id: msgId,
				workspaceId: PREVIEW_WORKSPACE_ID,
				channelId: target.id,
				channelSeq: nextSeq,
				threadSeq: null,
				rev: nextRev,
				authorType: 'user',
				authorId: PREVIEW_USER_ID,
				authorDisplayName: 'Hagen (Owner)',
				threadParentId: null,
				broadcastToChannel: false,
				replyToMessageId: null,
				messageKind: 'text',
				metadata: {
					forwardedFrom: { messageId: source.id, channelId: source.channelId, snapshot: true }
				},
				replyCount: 0,
				lastReplyAt: null,
				clientId: null,
				body: { type: 'text', text: `${prefix}${source.bodyText}` },
				bodyText: `${prefix}${source.bodyText}`,
				reactions: [],
				attachments: [],
				linkPreviews: [],
				richLinks: resolvePreviewRichLinks(source.bodyText),
				editedAt: null,
				deletedAt: null,
				createdAt: ts,
				updatedAt: ts,
				version: 1
			}
			previewMessages.set(msgId, created)
			previewChannels = previewChannels.map((c) =>
				c.id === target.id ? { ...c, lastMsgSeq: nextSeq, lastRev: nextRev } : c
			)
			return created
		},
		async getChannelCanvas(
			channelId,
			kind: 'doc' | 'whiteboard' = 'doc'
		): Promise<ChatChannelCanvasResponse> {
			const c = previewChannels.find((item) => item.id === channelId)
			if (!c) {
				const err = new Error('Channel not found') as Error & { status?: number }
				err.status = 404
				throw err
			}
			const linkedPageId = kind === 'whiteboard' ? c.whiteboardPageId : c.canvasPageId
			if (linkedPageId) {
				const existing = findPreviewPage(linkedPageId)
				if (existing && existing.archivedAt === null) {
					const st = ensurePreviewDocState(existing)
					const detail = buildPreviewDocDetail(existing, st)
					return {
						exists: true,
						canCreate: false,
						canvas: {
							pageId: existing.id,
							pageKind: kind,
							slug: existing.slug,
							title: existing.title,
							created: false,
							detail
						},
						detail
					}
				}
			}
			return {
				exists: false,
				canCreate: c.archivedAt === null,
				canvas: null,
				detail: null
			}
		},
		async ensureChannelCanvas(channelId, body?: EnsureChannelCanvasBody): Promise<ChatCanvasDto> {
			const c = previewChannels.find((item) => item.id === channelId)
			if (!c) {
				const err = new Error('Channel not found') as Error & { status?: number }
				err.status = 404
				throw err
			}
			const requestedKind = body?.kind ?? 'doc'
			const linkedPageId = requestedKind === 'whiteboard' ? c.whiteboardPageId : c.canvasPageId
			if (linkedPageId) {
				const existing = findPreviewPage(linkedPageId)
				if (existing && existing.archivedAt === null) {
					const st = ensurePreviewDocState(existing)
					const detail = buildPreviewDocDetail(existing, st)
					return {
						pageId: existing.id,
						pageKind: requestedKind,
						slug: existing.slug,
						title: existing.title,
						created: false,
						detail
					}
				}
			}
			if (c.archivedAt !== null) {
				const err = new Error('Archived channels are read-only') as Error & { status?: number }
				err.status = 409
				throw err
			}
			const template = body?.templateId
				? getChannelCanvasTemplate(body.templateId)
				: getChannelCanvasTemplate('channel-hub')
			if (body?.templateId && !template) {
				const err = new Error('Unknown channel canvas template') as Error & { status?: number }
				err.status = 422
				throw err
			}
			const label = c.kind === 'dm' ? 'Direct Message' : c.name ? `#${c.name}` : 'Channel'
			const title =
				body?.title?.trim() || (requestedKind === 'whiteboard' ? `${label} Board` : `${label} Canvas`)
			const icon = body?.icon !== undefined ? body.icon : (template?.icon ?? '📋')
			const markdown = body?.markdown !== undefined ? body.markdown : (template?.markdown ?? '')
			const id = generateUuidV7()
			const nowTs = new Date().toISOString()
			const built = buildPreviewYDocState(markdown, id)
			const emptyBoard = requestedKind === 'whiteboard' ? createEmptyBoardState() : null
			const st = emptyBoard
				? {
						state: emptyBoard.state,
						stateVector: emptyBoard.stateVector,
						plainText: '',
						headings: []
					}
				: {
						state: built.state,
						stateVector: built.stateVector,
						plainText: built.extracted.plainText,
						headings: built.extracted.headings
					}
			const canvasPage: DocPageDto = {
				id,
				workspaceId: PREVIEW_WORKSPACE_ID,
				parentId: null,
				teamspaceId: null,
				path: id,
				depth: 0,
				slug: requestedKind === 'whiteboard' ? `board-${channelId}` : `canvas-${channelId}`,
				title,
				icon,
				coverFileId: null,
				coverGradient: null,
				coverPositionY: 50,
				fontStyle: 'sans',
				fullWidth: false,
				smallText: false,
				isLocked: false,
				lockedBy: null,
				lockedAt: null,
				verificationStatus: 'unverified',
				verificationExpiresAt: null,
				visibility: c.kind === 'public' ? 'workspace' : 'private',
				isTemplate: false,
				isFavorite: false,
				canvasChannelId: channelId,
				pageKind: requestedKind,
				position: 'a0',
				createdBy: PREVIEW_USER_ID,
				archivedAt: null,
				createdAt: nowTs,
				updatedAt: nowTs,
				version: 1,
				byteSize: built.state.byteLength
			}
			previewCanvasPages.set(id, canvasPage)
			docStatesByPage.set(id, st)
			previewChannels = previewChannels.map((item) =>
				item.id === channelId
					? { ...item, ...(requestedKind === 'whiteboard' ? { whiteboardPageId: id } : { canvasPageId: id }) }
					: item
			)
			const detail = buildPreviewDocDetail(canvasPage, st)
			return {
				pageId: canvasPage.id,
				pageKind: requestedKind,
				slug: canvasPage.slug,
				title: canvasPage.title,
				created: true,
				detail
			}
		},
		async getActiveChannelHuddle(channelId) {
			return previewHuddlesByChannel.get(channelId) ?? null
		},
		async startChatHuddle(channelId, tier = 'voice') {
			const ts = new Date().toISOString()
			const huddle: ChatHuddleSessionDto = {
				id: generateUuidV7(),
				channelId,
				roomName: `huriro_preview_${channelId.slice(0, 8)}`,
				tier,
				status: 'active',
				hostUserId: PREVIEW_USER_ID,
				startedAt: ts
			}
			previewHuddlesByChannel.set(channelId, huddle)
			return huddle
		},
		async joinChatHuddle(huddleId) {
			const huddle = [...previewHuddlesByChannel.values()].find((candidate) => candidate?.id === huddleId)
			const tier = huddle?.tier ?? 'voice'
			const capabilities = resolveMediaTierEntitlement(tier)
			return {
				huddleId,
				roomName: huddle?.roomName ?? 'huriro_preview',
				provider: 'getstream',
				apiKey: 'preview_stream_key',
				callType: capabilities.callType,
				callId: `ws_preview_${huddleId.slice(0, 8)}`,
				callCid: `${capabilities.callType}:ws_preview_${huddleId.slice(0, 8)}`,
				token: 'preview-token',
				userId: PREVIEW_USER_ID,
				userName: 'Hagen (Owner)',
				tier,
				capabilities,
				expiresIn: 900
			}
		},
		async endChatHuddle(huddleId) {
			for (const [chId, h] of previewHuddlesByChannel.entries()) {
				if (h?.id === huddleId) previewHuddlesByChannel.set(chId, null)
			}
			return { id: huddleId, status: 'ended' }
		},
		async listThreads() {
			const parents = [...previewMessages.values()].filter((m) => m.replyCount > 0 && m.deletedAt === null)
			return parents.map((parent) => {
				const chan = previewChannels.find((c) => c.id === parent.channelId)
				const replies = [...previewMessages.values()]
					.filter((r) => r.threadParentId === parent.id && r.deletedAt === null)
					.sort((a, b) => (a.threadSeq ?? 0) - (b.threadSeq ?? 0))
				return {
					parentMessage: hydratePreviewMsg(parent),
					channelId: parent.channelId,
					channelName: chan?.name ?? null,
					channelKind: chan?.kind ?? 'public',
					lastReadThreadSeq: 0,
					unreadReplyCount: replies.length,
					latestReplies: replies.slice(-3).map(hydratePreviewMsg)
				}
			})
		},
		async uploadFile(file) {
			const ts = new Date().toISOString()
			const dto: FileDto = {
				id: generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				uploadedBy: PREVIEW_USER_ID,
				filename: file.name,
				contentType: file.type || 'application/octet-stream',
				declaredContentType: file.type || 'application/octet-stream',
				byteSize: file.size,
				checksum: 'preview-sha256',
				scanStatus: 'clean',
				scanDetail: 'Preview scan clean',
				reencoded: false,
				createdAt: ts,
				scannedAt: ts,
				promotedAt: ts
			}
			previewFiles.set(dto.id, dto)
			if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
				previewFileUrls.set(dto.id, URL.createObjectURL(file))
			}
			return dto
		},
		async getNotificationPreferences() {
			return previewNotifPrefs
		},
		async updateNotificationPreferences(body) {
			previewNotifPrefs = {
				...previewNotifPrefs,
				...(body.chatLevel !== undefined ? { chatLevel: body.chatLevel } : {}),
				...(body.emailDigestFrequency !== undefined
					? { emailDigestFrequency: body.emailDigestFrequency }
					: {}),
				...(body.emailInstantEnabled !== undefined ? { emailInstantEnabled: body.emailInstantEnabled } : {}),
				...(body.quietHoursStart !== undefined ? { quietHoursStart: body.quietHoursStart } : {}),
				...(body.quietHoursEnd !== undefined ? { quietHoursEnd: body.quietHoursEnd } : {}),
				...(body.timezone !== undefined ? { timezone: body.timezone } : {}),
				...(body.webPushEnabled !== undefined ? { webPushEnabled: body.webPushEnabled } : {}),
				...(body.mobilePushEnabled !== undefined ? { mobilePushEnabled: body.mobilePushEnabled } : {}),
				...(body.alertKeywords !== undefined ? { alertKeywords: [...body.alertKeywords] } : {}),
				updatedAt: new Date().toISOString()
			}
			return previewNotifPrefs
		},
		async getEmailStatus(): Promise<EmailPipelineStatusDto> {
			const mode = opts?.mode ?? 'selfhost'
			return {
				configured: true,
				mode,
				provider: mode === 'cloud' ? 'emailit' : 'resend',
				from: 'noreply@huriro.local',
				emailVerificationRequired: false
			}
		},
		async sendTestEmail(to): Promise<SendTestEmailResponse> {
			const mode = opts?.mode ?? 'selfhost'
			return {
				sent: true,
				provider: mode === 'cloud' ? 'emailit' : 'resend',
				messageId: `preview_msg_${generateUuidV7().slice(0, 8)}`,
				to: to?.trim() || 'hagen@huriro.local'
			}
		},
		async createInvitation(body) {
			const mode = opts?.mode ?? 'selfhost'
			return {
				id: generateUuidV7(),
				token: `preview_invite_${body.role}_${generateUuidV7().slice(0, 8)}`,
				resent: false,
				emailStatus: 'sent' as const,
				emailProvider: mode === 'cloud' ? 'emailit' : 'resend'
			}
		},
		async getVapidPublicKey() {
			return null
		},
		async listWebPushSubscriptions() {
			return previewPushSubs
		},
		async registerWebPushSubscription(body) {
			const sub: WebPushSubscriptionDto = {
				id: generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				userId: PREVIEW_USER_ID,
				endpoint: body.endpoint,
				userAgent: body.userAgent ?? 'preview-browser',
				lastUsedAt: null,
				revokedAt: null,
				createdAt: new Date().toISOString()
			}
			previewPushSubs = [sub, ...previewPushSubs]
			return sub
		},
		async deleteWebPushSubscription(id) {
			previewPushSubs = previewPushSubs.filter((s) => s.id !== id)
		},
		async sendTestWebPush() {
			return {
				attempted: previewPushSubs.length,
				sent: previewPushSubs.length,
				revoked: 0
			}
		},
		async listWebhooks() {
			return previewWebhooks
		},
		async createWebhook(body) {
			const ts = new Date().toISOString()
			const id = generateUuidV7()
			const signingSecret = `whsec_preview_${id.slice(0, 8)}`
			const endpoint: WebhookEndpointDto = {
				id,
				workspaceId: PREVIEW_WORKSPACE_ID,
				name: body.name,
				url: body.url,
				secretPrefix: signingSecret.slice(0, 12),
				events: [...body.events],
				enabled: body.enabled ?? true,
				createdBy: PREVIEW_USER_ID,
				createdAt: ts,
				updatedAt: ts,
				version: 1
			}
			previewWebhooks = [endpoint, ...previewWebhooks]
			previewDeliveries.set(id, [
				{
					id: generateUuidV7(),
					workspaceId: PREVIEW_WORKSPACE_ID,
					endpointId: id,
					eventId: generateUuidV7(),
					eventType: body.events[0] ?? 'tasks.task.created.v1',
					payload: {},
					status: 'failed',
					attempts: 1,
					maxAttempts: 8,
					nextAttemptAt: ts,
					lastStatusCode: 500,
					lastResponseBody: 'Internal error',
					lastError: 'Receiver returned HTTP 500',
					deliveredAt: null,
					createdAt: ts,
					updatedAt: ts
				}
			])
			return { endpoint, signingSecret }
		},
		async updateWebhook(id, body) {
			const existing = previewWebhooks.find((e) => e.id === id)
			if (!existing) throw new Error('Webhook not found')
			const signingSecret = body.rotateSecret ? `whsec_rot_${generateUuidV7().slice(0, 8)}` : undefined
			const updated: WebhookEndpointDto = {
				...existing,
				...(body.name !== undefined ? { name: body.name } : {}),
				...(body.url !== undefined ? { url: body.url } : {}),
				...(body.events !== undefined ? { events: [...body.events] } : {}),
				...(body.enabled !== undefined ? { enabled: body.enabled } : {}),
				...(signingSecret ? { secretPrefix: signingSecret.slice(0, 12) } : {}),
				version: existing.version + 1,
				updatedAt: new Date().toISOString()
			}
			previewWebhooks = previewWebhooks.map((e) => (e.id === id ? updated : e))
			return { endpoint: updated, ...(signingSecret ? { signingSecret } : {}) }
		},
		async deleteWebhook(id) {
			previewWebhooks = previewWebhooks.filter((e) => e.id !== id)
		},
		async listWebhookDeliveries(endpointId) {
			return previewDeliveries.get(endpointId) ?? []
		},
		async replayWebhookDelivery(deliveryId) {
			for (const [epId, list] of previewDeliveries.entries()) {
				const found = list.find((d) => d.id === deliveryId)
				if (found) {
					const replayed: WebhookDeliveryDto = {
						...found,
						status: 'delivered',
						attempts: found.attempts + 1,
						lastStatusCode: 200,
						lastError: null,
						deliveredAt: new Date().toISOString()
					}
					previewDeliveries.set(
						epId,
						list.map((d) => (d.id === deliveryId ? replayed : d))
					)
					return replayed
				}
			}
			throw new Error('Delivery not found')
		},
		async listGithubInstallations() {
			return previewGithubInstallations
		},
		async createGithubInstallation(body) {
			const ts = new Date().toISOString()
			const created: GithubInstallationDto = {
				id: generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				installationId: body.installationId,
				accountLogin: body.accountLogin,
				repoFullName: body.repoFullName,
				projectId: body.projectId,
				syncEnabled: body.syncEnabled ?? true,
				lastSyncedAt: null,
				createdAt: ts,
				updatedAt: ts,
				version: 1
			}
			previewGithubInstallations = [created, ...previewGithubInstallations]
			return created
		},
		async updateGithubInstallation(id, body) {
			const existing = previewGithubInstallations.find((i) => i.id === id)
			if (!existing) throw new Error('Installation not found')
			const updated: GithubInstallationDto = {
				...existing,
				...(body.projectId !== undefined ? { projectId: body.projectId } : {}),
				...(body.syncEnabled !== undefined ? { syncEnabled: body.syncEnabled } : {}),
				version: existing.version + 1,
				updatedAt: new Date().toISOString()
			}
			previewGithubInstallations = previewGithubInstallations.map((i) => (i.id === id ? updated : i))
			return updated
		},
		async deleteGithubInstallation(id) {
			previewGithubInstallations = previewGithubInstallations.filter((i) => i.id !== id)
		},
		async listTaskGithubLinks(taskId) {
			return previewGithubLinks.filter((l) => l.taskId === taskId)
		},
		async createTaskGithubLink(body) {
			const ts = new Date().toISOString()
			const inst = previewGithubInstallations.find((i) => i.id === body.installationId)
			const created: TaskGithubLinkDto = {
				id: generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				taskId: body.taskId,
				installationId: body.installationId,
				repoFullName: inst?.repoFullName ?? 'owner/repo',
				githubIssueNumber: body.githubIssueNumber,
				githubIssueId: body.githubIssueId ?? body.githubIssueNumber,
				githubUrl:
					body.githubUrl ??
					`https://github.com/${inst?.repoFullName ?? 'owner/repo'}/issues/${body.githubIssueNumber}`,
				sourceOfTruth: body.sourceOfTruth ?? 'bidirectional',
				lastSyncedAt: ts,
				lastSyncHash: null,
				syncState: 'synced',
				lastSyncError: null,
				createdAt: ts,
				updatedAt: ts
			}
			previewGithubLinks = [created, ...previewGithubLinks]
			return created
		},
		async deleteTaskGithubLink(id) {
			previewGithubLinks = previewGithubLinks.filter((l) => l.id !== id)
		},
		async retryTaskGithubPush(linkId) {
			const existing = previewGithubLinks.find((l) => l.id === linkId)
			if (!existing) throw new Error('Link not found')
			const updated: TaskGithubLinkDto = {
				...existing,
				syncState: 'synced',
				lastSyncError: null,
				lastSyncedAt: new Date().toISOString()
			}
			previewGithubLinks = previewGithubLinks.map((l) => (l.id === linkId ? updated : l))
			return updated
		},
		// ── M3 preview stubs: agents, API keys, approvals, AI settings ────
		async listConnectedApps() {
			return previewAgents.filter((a) => a.status !== 'revoked' && a.oauthClientId !== null)
		},
		async revokeConnectedApp(agentId) {
			previewAgents = previewAgents.map((a) => (a.id === agentId ? { ...a, status: 'revoked' as const } : a))
		},
		async listAgents() {
			return previewAgents
		},
		async updateAgent(id, body) {
			const existing = previewAgents.find((a) => a.id === id)
			if (!existing) throw new Error('Agent not found')
			const updated: AgentPrincipalDto = {
				...existing,
				...(body.name !== undefined ? { name: body.name } : {}),
				...(body.status !== undefined ? { status: body.status } : {})
			}
			previewAgents = previewAgents.map((a) => (a.id === id ? updated : a))
			return updated
		},
		async revokeAgent(id) {
			previewAgents = previewAgents.map((a) => (a.id === id ? { ...a, status: 'revoked' as const } : a))
		},
		async listApiKeys() {
			return previewApiKeys
		},
		async createApiKey(body) {
			const id = generateUuidV7()
			const prefix = id.slice(0, 8)
			const created: CreatedApiKeyDto = {
				id,
				name: body.name,
				prefix,
				agentId: generateUuidV7(),
				scopes: [...body.scopes],
				status: 'active',
				expiresAt:
					body.expiresInDays !== undefined
						? new Date(Date.now() + body.expiresInDays * 86_400_000).toISOString()
						: null,
				lastUsedAt: null,
				createdAt: new Date().toISOString(),
				key: `hrk_${prefix}_preview-secret-${id.slice(-12)}`
			}
			previewApiKeys = [created, ...previewApiKeys]
			return created
		},
		async revokeApiKey(id) {
			previewApiKeys = previewApiKeys.map((k) => (k.id === id ? { ...k, status: 'revoked' as const } : k))
		},
		async listApprovals(status) {
			const data = status ? previewApprovals.filter((a) => a.status === status) : previewApprovals
			return { data, nextCursor: null, hasMore: false }
		},
		async getApproval(id) {
			const existing = previewApprovals.find((a) => a.id === id)
			if (!existing) throw new Error('Approval not found')
			return existing
		},
		async decideApproval(id, body) {
			const existing = previewApprovals.find((a) => a.id === id)
			if (!existing) throw new Error('Approval not found')
			const approved = body.decision === 'approve'
			const updated: AgentApprovalDto = {
				...existing,
				status: approved ? 'executed' : 'denied',
				decidedBy: PREVIEW_USER_ID,
				decidedAt: new Date().toISOString(),
				decisionReason: body.reason ?? null
			}
			previewApprovals = previewApprovals.map((a) => (a.id === id ? updated : a))
			return approved
				? { status: 'executed' as const, executionResult: { preview: true } }
				: { status: 'denied' as const }
		},
		async getAiSettings() {
			const mode = opts?.mode ?? 'selfhost'
			return {
				mode,
				byokAllowed: mode !== 'cloud',
				aiEnabled: previewAiEnabled,
				aiTracePrompts: previewAiTracePrompts,
				defaultModelTier: previewAiDefaultTier,
				models: previewAiModels,
				providers: mode === 'cloud' ? [] : previewAiProviders,
				...(mode === 'cloud'
					? {
							credits: {
								tier: 'starter' as const,
								status: 'active' as const,
								monthlyIncludedCredits: 10000,
								periodCreditsUsed: 1250,
								reservedCredits: 0,
								topupCreditsBalance: 2500,
								remainingCredits: 11250,
								defaultModelTier: previewAiDefaultTier,
								availableModelTiers: ['fast', 'balanced', 'deep'] as ('fast' | 'balanced' | 'deep')[],
								warn80Pct: false,
								capped100Pct: false,
								currentPeriodStart: now,
								currentPeriodEnd: null,
								memberCaps: previewAiMemberCaps,
								recentLedger: []
							}
						}
					: {})
			}
		},
		async updateAiSettings(body) {
			if (body.aiEnabled !== undefined) previewAiEnabled = body.aiEnabled
			if (body.aiTracePrompts !== undefined) previewAiTracePrompts = body.aiTracePrompts
			if (body.defaultModelTier !== undefined) previewAiDefaultTier = body.defaultModelTier
			const mode = opts?.mode ?? 'selfhost'
			return {
				mode,
				byokAllowed: mode !== 'cloud',
				aiEnabled: previewAiEnabled,
				aiTracePrompts: previewAiTracePrompts,
				defaultModelTier: previewAiDefaultTier,
				models: previewAiModels,
				providers: mode === 'cloud' ? [] : previewAiProviders
			}
		},
		async upsertAiProvider(body) {
			const isFirst = previewAiProviders.length === 0
			const wantsChat = body.isDefaultChat ?? isFirst
			const wantsEmbed =
				body.kind === 'claude'
					? false
					: (body.isDefaultEmbedding ?? (isFirst && Boolean(body.embeddingModel)))
			const provider: AiProviderDto = {
				id: generateUuidV7(),
				kind: body.kind,
				name: body.name,
				baseUrl: body.baseUrl ?? 'https://api.openai.com/v1',
				hasApiKey: body.apiKey !== undefined && body.apiKey !== null,
				chatModel: body.chatModel ?? null,
				embeddingModel: body.kind === 'claude' ? null : (body.embeddingModel ?? null),
				isDefault: wantsChat,
				isDefaultChat: wantsChat,
				isDefaultEmbedding: wantsEmbed,
				createdAt: new Date().toISOString()
			}
			previewAiProviders = [
				...previewAiProviders
					.filter((p) => p.name !== provider.name)
					.map((p) => ({
						...p,
						isDefault: wantsChat ? false : p.isDefault,
						isDefaultChat: wantsChat ? false : p.isDefaultChat,
						isDefaultEmbedding: wantsEmbed ? false : p.isDefaultEmbedding
					})),
				provider
			]
			return provider
		},
		async testAiProvider() {
			return {
				ok: true,
				chatOk: true,
				embeddingOk: true,
				latencyMs: 42,
				message: 'Preview provider test succeeded'
			}
		},
		async deleteAiProvider(id) {
			previewAiProviders = previewAiProviders.filter((p) => p.id !== id)
		},
		async getAiCredits() {
			return {
				tier: 'starter',
				status: 'active',
				monthlyIncludedCredits: 10000,
				periodCreditsUsed: 1250,
				reservedCredits: 0,
				topupCreditsBalance: 2500,
				remainingCredits: 11250,
				defaultModelTier: previewAiDefaultTier,
				availableModelTiers: ['fast', 'balanced', 'deep'] as ('fast' | 'balanced' | 'deep')[],
				limitsExempt: false,
				warn80Pct: false,
				capped100Pct: false,
				currentPeriodStart: now,
				currentPeriodEnd: null,
				memberCaps: previewAiMemberCaps,
				recentLedger: []
			}
		},
		async upsertAiMemberCap(userId, body) {
			const cap = { userId, monthlyCreditCap: body.monthlyCreditCap, periodCreditsUsed: 0 }
			previewAiMemberCaps = [...previewAiMemberCaps.filter((c) => c.userId !== userId), cap]
			return cap
		},
		async deleteAiMemberCap(userId) {
			previewAiMemberCaps = previewAiMemberCaps.filter((c) => c.userId !== userId)
		},
		async listInvitations() {
			return previewInvitations
		},
		async revokeInvitation(invitationId) {
			previewInvitations = previewInvitations.filter((inv) => inv.id !== invitationId)
			return { revoked: true, id: invitationId }
		},
		async updateMemberStatus(userId, status) {
			const idx = previewMembers.findIndex((m) => m.userId === userId)
			if (idx >= 0 && previewMembers[idx]) {
				previewMembers[idx] = { ...previewMembers[idx], status }
			}
			return { userId, status }
		},
		async removeMember(userId) {
			const idx = previewMembers.findIndex((m) => m.userId === userId)
			if (idx >= 0) previewMembers.splice(idx, 1)
			return { removed: true, userId }
		},
		// M5: shared inbox mail — small in-memory seed so preview mode renders a real inbox
		async listMailAccounts() {
			return previewMailAccounts
		},
		async createMailAccount(body) {
			const account: MailAccountDto = {
				id: generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				provider: body.provider,
				address: body.address,
				displayName: body.displayName ?? null,
				defaultInboxId: body.defaultInboxId ?? null,
				status: 'pending_verification',
				statusDetail: null,
				lastSyncedAt: null,
				createdBy: PREVIEW_USER_ID,
				needsReconnect: false,
				createdAt: new Date().toISOString(),
				updatedAt: new Date().toISOString(),
				version: 1,
				inboundUrl: null
			}
			previewMailAccounts = [...previewMailAccounts, account]
			return account
		},
		async updateMailAccount(id, body) {
			const existing = previewMailAccounts.find((a) => a.id === id)
			if (!existing) throw new Error('mail account not found')
			const updated = { ...existing, ...body, updatedAt: new Date().toISOString() }
			previewMailAccounts = previewMailAccounts.map((a) => (a.id === id ? updated : a))
			return updated
		},
		async deleteMailAccount(id) {
			previewMailAccounts = previewMailAccounts.filter((a) => a.id !== id)
			previewMailIdentities = previewMailIdentities.filter((i) => i.accountId !== id)
			const removedConversationIds = new Set(
				previewMailConversations.filter((c) => c.accountId === id).map((c) => c.id)
			)
			previewMailConversations = previewMailConversations.filter((c) => !removedConversationIds.has(c.id))
			previewMailMessages.splice(
				0,
				previewMailMessages.length,
				...previewMailMessages.filter((m) => !removedConversationIds.has(m.conversationId))
			)
		},
		async verifyMailAccountDomain() {
			return { verified: false, missingRecords: ['MX huriro.in'] }
		},
		async syncMailAccount() {
			return { queued: true }
		},
		async getMailOAuthProviders() {
			return { gmail: false, graph: false }
		},
		async startMailOAuth() {
			throw new Error('Mail OAuth is not available in preview mode')
		},
		async completeMailOAuth() {
			throw new Error('Mail OAuth is not available in preview mode')
		},
		async listMailIdentities() {
			return previewMailIdentities
		},
		async createMailIdentity(body) {
			const identity: MailIdentityDto = {
				id: generateUuidV7(),
				accountId: body.accountId,
				address: body.address,
				displayName: body.displayName ?? null,
				isDefault: body.isDefault ?? false,
				createdAt: new Date().toISOString()
			}
			previewMailIdentities = [...previewMailIdentities, identity]
			return identity
		},
		async listMailInboxes() {
			return previewMailInboxes
		},
		async createMailInbox(body) {
			const visibility = body.visibility ?? 'shared'
			const inbox: MailInboxDto = {
				id: generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				name: body.name,
				position: 'a9',
				settings: body.settings ?? {},
				visibility,
				ownerUserId: visibility === 'private' ? (body.ownerUserId ?? PREVIEW_USER_ID) : null,
				createdBy: PREVIEW_USER_ID,
				openCount: 0,
				version: 1,
				createdAt: new Date().toISOString()
			}
			previewMailInboxes = [...previewMailInboxes, inbox]
			return inbox
		},
		async deleteMailInbox(id) {
			previewMailInboxes = previewMailInboxes.filter((i) => i.id !== id)
			const removedConversationIds = new Set(
				previewMailConversations.filter((c) => c.inboxId === id).map((c) => c.id)
			)
			previewMailConversations = previewMailConversations.filter((c) => !removedConversationIds.has(c.id))
			previewMailMessages.splice(
				0,
				previewMailMessages.length,
				...previewMailMessages.filter((m) => !removedConversationIds.has(m.conversationId))
			)
		},
		async listMailConversations(filter) {
			const assigneeTarget =
				filter.assignee === 'me' ? PREVIEW_USER_ID : filter.assignee === 'unassigned' ? null : filter.assignee
			const data = previewMailConversations.filter(
				(c) =>
					(!filter.inboxId || c.inboxId === filter.inboxId) &&
					(!filter.status ? c.status !== 'snoozed' : c.status === filter.status) &&
					(assigneeTarget === undefined || c.assigneeId === assigneeTarget) &&
					(!filter.tagId || (previewConversationTags.get(c.id) ?? []).includes(filter.tagId)) &&
					(!filter.q ||
						c.subject.toLowerCase().includes(filter.q.toLowerCase()) ||
						(c.customerEmail ?? '').toLowerCase().includes(filter.q.toLowerCase()))
			)
			return { data, nextCursor: null }
		},
		async getMailTimeline(id) {
			const conv = previewMailConversations.find((c) => c.id === id)
			if (!conv) throw new Error('conversation not found')
			return {
				conversation: conv,
				messages: previewMailMessages.filter((m) => m.conversationId === id),
				events: previewMailEvents.filter((e) => e.conversationId === id),
				notes: previewMailNotes.filter((n) => n.conversationId === id),
				drafts: previewMailDrafts.filter(
					(d) => d.conversationId === id && (d.status === 'draft' || d.status === 'sending')
				),
				linkedTasks: previewMailLinkedTasks.get(id) ?? [],
				linkedDocs: previewMailLinkedDocs.get(id) ?? []
			}
		},
		async fetchMailImage() {
			// Offline preview mode has no server-side proxy; return a 1×1 transparent
			// PNG so the opt-in flow still completes without making a network call.
			const bytes = Uint8Array.from(
				atob(
					'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
				),
				(char) => char.charCodeAt(0)
			)
			return new Blob([bytes], { type: 'image/png' })
		},
		async updateMailConversation(id, body) {
			const existing = previewMailConversations.find((c) => c.id === id)
			if (!existing) throw new Error('conversation not found')
			const updated: MailConversationDto = {
				...existing,
				...(body.status !== undefined ? { status: body.status } : {}),
				...(body.assigneeId !== undefined ? { assigneeId: body.assigneeId } : {}),
				...(body.snoozedUntil !== undefined
					? { snoozedUntil: body.snoozedUntil, ...(body.snoozedUntil ? { status: 'snoozed' as const } : {}) }
					: {}),
				...(body.priority !== undefined ? { priority: body.priority } : {}),
				...(body.followUpAt !== undefined ? { followUpAt: body.followUpAt } : {}),
				...(body.followUpCondition !== undefined ? { followUpCondition: body.followUpCondition } : {}),
				updatedAt: new Date().toISOString(),
				version: existing.version + 1
			}
			previewMailConversations = previewMailConversations.map((c) => (c.id === id ? updated : c))
			return updated
		},
		async createMailNote(conversationId, body) {
			const note: MailNoteDto = {
				id: generateUuidV7(),
				conversationId,
				authorId: PREVIEW_USER_ID,
				authorName: 'Hagen (Owner)',
				body: { type: 'doc', content: [] },
				bodyText: body.bodyText,
				mentions: [],
				createdAt: new Date().toISOString()
			}
			previewMailNotes = [...previewMailNotes, note]
			return note
		},
		async linkMailConversation(id, body) {
			if (body.taskId) {
				const task = engine.collections.tasks.get(body.taskId)
				const current = previewMailLinkedTasks.get(id) ?? []
				if (!current.some((item) => item.taskId === body.taskId)) {
					previewMailLinkedTasks.set(id, [
						...current,
						{
							taskId: body.taskId,
							identifier: task?.identifier ?? 'HR-1',
							title: task?.title ?? 'Linked task'
						}
					])
				}
			}
			if (body.pageId) {
				const doc = engine.collections.docPages.get(body.pageId)
				const current = previewMailLinkedDocs.get(id) ?? []
				if (!current.some((item) => item.pageId === body.pageId)) {
					previewMailLinkedDocs.set(id, [
						...current,
						{
							pageId: body.pageId,
							slug: doc?.slug ?? null,
							title: doc?.title ?? 'Linked doc'
						}
					])
				}
			}
		},
		async unlinkMailTask(id, taskId) {
			previewMailLinkedTasks.set(
				id,
				(previewMailLinkedTasks.get(id) ?? []).filter((item) => item.taskId !== taskId)
			)
		},
		async unlinkMailDoc(id, pageId) {
			previewMailLinkedDocs.set(
				id,
				(previewMailLinkedDocs.get(id) ?? []).filter((item) => item.pageId !== pageId)
			)
		},
		async convertMailToTask(id, body) {
			const taskId = generateUuidV7()
			const conv = previewMailConversations.find((c) => c.id === id)
			const current = previewMailLinkedTasks.get(id) ?? []
			const title = body.title ?? conv?.subject ?? 'Mail follow-up task'
			previewMailLinkedTasks.set(id, [...current, { taskId: taskId, identifier: 'HR-42', title }])
			return { taskId, identifier: 'HR-42' }
		},
		async upsertMailDraft(conversationId, body) {
			const draft: MailDraftDto = {
				id: generateUuidV7(),
				conversationId,
				identityId: body.identityId,
				createdBy: PREVIEW_USER_ID,
				body: body.body ?? { type: 'doc', content: [] },
				bodyText: body.bodyText ?? '',
				recipients: body.recipients ?? {},
				inReplyToId: body.inReplyToId ?? null,
				scheduledSendAt: body.scheduledSendAt ?? null,
				status: 'draft',
				lockedBy: null,
				lockedUntil: null,
				collabEnabled: body.collabEnabled ?? false,
				reviewStatus: 'none',
				reviewerId: null,
				reviewedAt: null,
				reviewNote: null,
				metadata: body.attachmentFileIds ? { attachmentFileIds: body.attachmentFileIds } : {},
				version: 1,
				createdAt: new Date().toISOString(),
				updatedAt: new Date().toISOString()
			}
			previewMailDrafts = [
				...previewMailDrafts.filter(
					(d) =>
						!(d.conversationId === conversationId && d.createdBy === PREVIEW_USER_ID && d.status === 'draft')
				),
				draft
			]
			return draft
		},
		async updateMailDraft(draftId, body) {
			const existing = previewMailDrafts.find((d) => d.id === draftId)
			if (!existing) throw new Error('draft not found')
			const existingMeta =
				existing.metadata && typeof existing.metadata === 'object' && !Array.isArray(existing.metadata)
					? (existing.metadata as Record<string, unknown>)
					: {}
			const updated: MailDraftDto = {
				...existing,
				identityId: body.identityId ?? existing.identityId,
				inReplyToId: body.inReplyToId !== undefined ? body.inReplyToId : existing.inReplyToId,
				bodyText: body.bodyText ?? existing.bodyText,
				recipients: body.recipients ?? existing.recipients,
				collabEnabled: body.collabEnabled ?? existing.collabEnabled,
				scheduledSendAt: body.scheduledSendAt !== undefined ? body.scheduledSendAt : existing.scheduledSendAt,
				metadata:
					body.attachmentFileIds !== undefined
						? { ...existingMeta, attachmentFileIds: body.attachmentFileIds }
						: existingMeta,
				version: existing.version + 1,
				updatedAt: new Date().toISOString()
			}
			previewMailDrafts = previewMailDrafts.map((d) => (d.id === draftId ? updated : d))
			return updated
		},
		async issueMailDraftCollabTicket(draftId) {
			return {
				ticket: `preview-mail-draft-${draftId}`,
				documentName: `mail_draft:${PREVIEW_WORKSPACE_ID}:${draftId}`,
				permission: 'write',
				expiresAt: new Date(Date.now() + 60_000).toISOString(),
				collabUrl: '/collab'
			}
		},
		async sendMailDraft(draftId, body) {
			const existing = previewMailDrafts.find((d) => d.id === draftId)
			if (!existing) throw new Error('draft not found')
			if (existing.reviewStatus === 'requested') {
				throw new Error('Draft requires review approval before sending')
			}
			const isScheduledFuture =
				typeof body?.scheduledSendAt === 'string' && Date.parse(body.scheduledSendAt) > Date.now()
			const sent: MailDraftDto = {
				...existing,
				status: isScheduledFuture ? 'sending' : 'sent',
				scheduledSendAt: isScheduledFuture
					? (body.scheduledSendAt ?? null)
					: new Date(Date.now() + 10_000).toISOString(),
				version: existing.version + 1,
				updatedAt: new Date().toISOString()
			}
			previewMailDrafts = previewMailDrafts.map((d) => (d.id === draftId ? sent : d))
			return sent
		},
		async undoMailDraft(draftId) {
			const existing = previewMailDrafts.find((d) => d.id === draftId)
			if (!existing) throw new Error('draft not found')
			const undone: MailDraftDto = {
				...existing,
				status: 'draft',
				scheduledSendAt: null,
				version: existing.version + 1,
				updatedAt: new Date().toISOString()
			}
			previewMailDrafts = previewMailDrafts.map((d) => (d.id === draftId ? undone : d))
			return undone
		},
		async discardMailDraft(draftId) {
			previewMailDrafts = previewMailDrafts.filter((d) => d.id !== draftId)
		},
		async listMailTags(inboxId) {
			if (!inboxId) return previewMailTags
			return previewMailTags.filter((tag) => tag.inboxId === null || tag.inboxId === inboxId)
		},
		async createMailTag(body) {
			const created: MailTagDto = {
				id: generateUuidV7(),
				inboxId: body.inboxId ?? null,
				name: body.name.trim(),
				color: body.color ?? 'neutral',
				version: 1,
				createdAt: new Date().toISOString()
			}
			previewMailTags = [...previewMailTags, created]
			return created
		},
		async deleteMailTag(id) {
			previewMailTags = previewMailTags.filter((tag) => tag.id !== id)
			for (const [convId, list] of previewConversationTags.entries()) {
				previewConversationTags.set(
					convId,
					list.filter((tId) => tId !== id)
				)
			}
		},
		async listConversationTags(conversationId) {
			const ids = new Set(previewConversationTags.get(conversationId) ?? [])
			return previewMailTags.filter((tag) => ids.has(tag.id))
		},
		async setConversationTags(conversationId, body) {
			const tagIds = [...new Set(body.tagIds)]
			previewConversationTags.set(conversationId, tagIds)
			previewMailConversations = previewMailConversations.map((conv) =>
				conv.id === conversationId ? { ...conv, tagIds } : conv
			)
			return { tagIds }
		},
		async listMailTemplates(filter) {
			return previewMailTemplates.filter(
				(tpl) =>
					(!filter?.inboxId || tpl.inboxId === null || tpl.inboxId === filter.inboxId) &&
					(filter?.personal === undefined ||
						(filter.personal ? tpl.ownerUserId === PREVIEW_USER_ID : tpl.ownerUserId === null))
			)
		},
		async upsertMailTemplate(body, id) {
			const now = new Date().toISOString()
			if (id) {
				const updated = previewMailTemplates.find((t) => t.id === id)
				if (!updated) throw new Error('template not found')
				const next: MailTemplateDto = {
					...updated,
					inboxId: body.inboxId ?? null,
					ownerUserId: body.ownerUserId ?? null,
					name: body.name,
					shortcut: body.shortcut,
					bodyText: body.bodyText,
					body: body.body ?? {},
					bodyHtml: body.bodyHtml ?? null,
					attachmentFileIds: body.attachmentFileIds ?? [],
					mergeVariables: body.mergeVariables ?? [],
					version: updated.version + 1,
					updatedAt: now
				}
				previewMailTemplates = previewMailTemplates.map((t) => (t.id === id ? next : t))
				return next
			}
			const created: MailTemplateDto = {
				id: generateUuidV7(),
				inboxId: body.inboxId ?? null,
				ownerUserId: body.ownerUserId ?? null,
				name: body.name,
				shortcut: body.shortcut,
				bodyText: body.bodyText,
				body: body.body ?? {},
				bodyHtml: body.bodyHtml ?? null,
				attachmentFileIds: body.attachmentFileIds ?? [],
				mergeVariables: body.mergeVariables ?? [],
				version: 1,
				createdAt: now,
				updatedAt: now
			}
			previewMailTemplates = [...previewMailTemplates, created]
			return created
		},
		async deleteMailTemplate(id) {
			previewMailTemplates = previewMailTemplates.filter((t) => t.id !== id)
		},
		async renderMailTemplate(id, body) {
			const tpl = previewMailTemplates.find((t) => t.id === id)
			if (!tpl) throw new Error('template not found')
			let bodyText = tpl.bodyText
			for (const [key, value] of Object.entries(body.variables ?? {})) {
				bodyText = bodyText.replaceAll(`{{${key}}}`, value)
			}
			return { bodyText, shortcut: tpl.shortcut }
		},
		async listMailMacros(inboxId) {
			if (!inboxId) return previewMailMacros
			return previewMailMacros.filter((m) => m.inboxId === null || m.inboxId === inboxId)
		},
		async upsertMailMacro(body, id) {
			const now = new Date().toISOString()
			if (id) {
				const existing = previewMailMacros.find((m) => m.id === id)
				if (!existing) throw new Error('macro not found')
				const next: MailMacroDto = {
					...existing,
					inboxId: body.inboxId ?? null,
					name: body.name,
					shortcut: body.shortcut ?? null,
					steps: [...body.steps],
					version: existing.version + 1,
					updatedAt: now
				}
				previewMailMacros = previewMailMacros.map((m) => (m.id === id ? next : m))
				return next
			}
			const created: MailMacroDto = {
				id: generateUuidV7(),
				inboxId: body.inboxId ?? null,
				name: body.name,
				shortcut: body.shortcut ?? null,
				steps: [...body.steps],
				version: 1,
				createdAt: now,
				updatedAt: now
			}
			previewMailMacros = [...previewMailMacros, created]
			return created
		},
		async deleteMailMacro(id) {
			previewMailMacros = previewMailMacros.filter((m) => m.id !== id)
		},
		async applyMailMacro(id, body) {
			const macro = previewMailMacros.find((m) => m.id === id)
			if (!macro) throw new Error('macro not found')
			for (const convId of body.conversationIds) {
				for (const step of macro.steps) {
					if (step.action === 'set_status' && step.value) {
						previewMailConversations = previewMailConversations.map((c) =>
							c.id === convId
								? { ...c, status: step.value as MailConversationDto['status'], version: c.version + 1 }
								: c
						)
					} else if (step.action === 'add_tag' && step.value) {
						const existing = previewConversationTags.get(convId) ?? []
						if (!existing.includes(step.value)) {
							previewConversationTags.set(convId, [...existing, step.value])
						}
					} else if (step.action === 'remove_tag' && step.value) {
						previewConversationTags.set(
							convId,
							(previewConversationTags.get(convId) ?? []).filter((tId) => tId !== step.value)
						)
					}
				}
			}
			return { appliedCount: body.conversationIds.length }
		},
		async createOutboundConversation(body) {
			const now = new Date().toISOString()
			const convId = generateUuidV7()
			const recipientEmail = body.recipients.to[0]?.email ?? 'customer@acme.example'
			const newConv: MailConversationDto = {
				id: convId,
				workspaceId: PREVIEW_WORKSPACE_ID,
				inboxId: body.inboxId,
				accountId: PREVIEW_MAIL_ACCOUNT_ID,
				subject: body.subject,
				status: 'open',
				assigneeId: body.assigneeId ?? PREVIEW_USER_ID,
				assigneeName: 'Hagen (Owner)',
				snoozedUntil: null,
				mergedIntoId: null,
				lastMessageAt: now,
				firstReplyAt: null,
				customerEmail: recipientEmail,
				contactId: null,
				followUpAt: body.followUpAt ?? null,
				followUpCondition: body.followUpCondition ?? null,
				slaNextDueAt: null,
				slaBreachedAt: null,
				priority: 'normal',
				snippet: body.bodyText.slice(0, 120),
				messageCount: 0,
				createdAt: now,
				updatedAt: now,
				version: 1
			}
			previewMailConversations = [newConv, ...previewMailConversations]
			const draft: MailDraftDto = {
				id: generateUuidV7(),
				conversationId: convId,
				identityId: body.identityId,
				createdBy: PREVIEW_USER_ID,
				body: body.body ?? {},
				bodyText: body.bodyText,
				recipients: body.recipients,
				inReplyToId: null,
				scheduledSendAt: body.scheduledSendAt ?? null,
				status: 'draft',
				lockedBy: null,
				lockedUntil: null,
				collabEnabled: body.collabEnabled ?? false,
				reviewStatus: 'none',
				reviewerId: null,
				reviewedAt: null,
				reviewNote: null,
				metadata: body.attachmentFileIds ? { attachmentFileIds: body.attachmentFileIds } : {},
				version: 1,
				createdAt: now,
				updatedAt: now
			}
			previewMailDrafts = [draft, ...previewMailDrafts]
			return { conversationId: convId, draft }
		},
		async forwardConversation(conversationId, body) {
			const conv = previewMailConversations.find((c) => c.id === conversationId)
			if (!conv) throw new Error('conversation not found')
			const now = new Date().toISOString()
			const fwdConvId = generateUuidV7()
			const history = body.includeHistory
				? `\n\n--- Forwarded from "${conv.subject}" ---\n${conv.snippet}`
				: ''
			const newConv: MailConversationDto = {
				...conv,
				id: fwdConvId,
				subject: `Fwd: ${conv.subject}`,
				customerEmail: body.recipients.to[0]?.email ?? conv.customerEmail,
				followUpAt: body.followUpAt ?? null,
				followUpCondition: body.followUpCondition ?? null,
				lastMessageAt: now,
				createdAt: now,
				updatedAt: now,
				messageCount: 0,
				version: 1
			}
			previewMailConversations = [newConv, ...previewMailConversations]
			const draft: MailDraftDto = {
				id: generateUuidV7(),
				conversationId: fwdConvId,
				identityId: body.identityId,
				createdBy: PREVIEW_USER_ID,
				body: {},
				bodyText: `${body.bodyText}${history}`,
				recipients: body.recipients,
				inReplyToId: null,
				scheduledSendAt: body.scheduledSendAt ?? null,
				status: 'draft',
				lockedBy: null,
				lockedUntil: null,
				collabEnabled: false,
				reviewStatus: 'none',
				reviewerId: null,
				reviewedAt: null,
				reviewNote: null,
				metadata: body.attachmentFileIds ? { attachmentFileIds: body.attachmentFileIds } : {},
				version: 1,
				createdAt: now,
				updatedAt: now
			}
			previewMailDrafts = [draft, ...previewMailDrafts]
			return { conversationId: fwdConvId, draft }
		},
		async splitConversation(conversationId, body) {
			const conv = previewMailConversations.find((c) => c.id === conversationId)
			if (!conv) throw new Error('conversation not found')
			const now = new Date().toISOString()
			const newConvId = generateUuidV7()
			const newConv: MailConversationDto = {
				...conv,
				id: newConvId,
				subject: body.subject ?? `Split: ${conv.subject}`,
				lastMessageAt: now,
				createdAt: now,
				updatedAt: now,
				messageCount: 1,
				version: 1
			}
			previewMailConversations = [newConv, ...previewMailConversations]
			return { conversationId: newConvId }
		},
		async bulkTriageConversations(body) {
			const idSet = new Set(body.conversationIds)
			let updatedCount = 0
			previewMailConversations = previewMailConversations.map((conv) => {
				if (!idSet.has(conv.id)) return conv
				updatedCount += 1
				const currentTags = new Set(previewConversationTags.get(conv.id) ?? conv.tagIds ?? [])
				for (const tId of body.addTagIds ?? []) currentTags.add(tId)
				for (const tId of body.removeTagIds ?? []) currentTags.delete(tId)
				const tagIds = [...currentTags]
				previewConversationTags.set(conv.id, tagIds)
				return {
					...conv,
					...(body.status !== undefined ? { status: body.status } : {}),
					...(body.assigneeId !== undefined ? { assigneeId: body.assigneeId } : {}),
					tagIds,
					version: conv.version + 1,
					updatedAt: new Date().toISOString()
				}
			})
			return { updatedCount }
		},
		async listContacts(q) {
			const query = q?.trim().toLowerCase()
			if (!query) return previewContacts
			return previewContacts.filter(
				(c) => c.email.toLowerCase().includes(query) || (c.displayName ?? '').toLowerCase().includes(query)
			)
		},
		async upsertContact(body, id) {
			const now = new Date().toISOString()
			const org = body.organizationId
				? (previewContactOrgs.find((o) => o.id === body.organizationId) ?? null)
				: null
			if (id) {
				const existing = previewContacts.find((c) => c.id === id)
				if (!existing) throw new Error('contact not found')
				const next: ContactDto = {
					...existing,
					email: body.email.toLowerCase(),
					displayName: body.displayName ?? null,
					title: body.title ?? null,
					phone: body.phone ?? null,
					vipTier: body.vipTier ?? existing.vipTier,
					notes: body.notes ?? null,
					metadata: body.metadata ?? existing.metadata,
					organizationId: body.organizationId ?? existing.organizationId,
					organizationName: org?.name ?? existing.organizationName ?? null,
					version: existing.version + 1,
					updatedAt: now
				}
				previewContacts = previewContacts.map((c) => (c.id === id ? next : c))
				return next
			}
			const created: ContactDto = {
				id: generateUuidV7(),
				email: body.email.toLowerCase(),
				displayName: body.displayName ?? null,
				title: body.title ?? null,
				phone: body.phone ?? null,
				vipTier: body.vipTier ?? 'standard',
				notes: body.notes ?? null,
				metadata: body.metadata ?? {},
				organizationId: body.organizationId ?? null,
				organizationName: org?.name ?? null,
				version: 1,
				createdAt: now,
				updatedAt: now
			}
			previewContacts = [created, ...previewContacts]
			return created
		},
		async listContactOrganizations() {
			return previewContactOrgs
		},
		async upsertContactOrganization(body, id) {
			const now = new Date().toISOString()
			if (id) {
				const existing = previewContactOrgs.find((o) => o.id === id)
				if (!existing) throw new Error('organization not found')
				const next: ContactOrganizationDto = {
					...existing,
					name: body.name,
					domain: body.domain ?? null,
					tier: body.tier ?? existing.tier,
					notes: body.notes ?? null,
					metadata: body.metadata ?? existing.metadata,
					version: existing.version + 1,
					updatedAt: now
				}
				previewContactOrgs = previewContactOrgs.map((o) => (o.id === id ? next : o))
				return next
			}
			const created: ContactOrganizationDto = {
				id: generateUuidV7(),
				name: body.name,
				domain: body.domain ?? null,
				tier: body.tier ?? 'standard',
				notes: body.notes ?? null,
				metadata: body.metadata ?? {},
				version: 1,
				createdAt: now,
				updatedAt: now
			}
			previewContactOrgs = [created, ...previewContactOrgs]
			return created
		},
		async getMailRoutingConfig(inboxId) {
			return (
				previewMailRoutingByInbox.get(inboxId) ?? {
					enabled: false,
					maxOpenCap: 10,
					requireOnline: true,
					respectDnd: true,
					respectWorkingHours: false,
					respectOoo: true,
					useOooDelegate: true
				}
			)
		},
		async upsertMailRoutingConfig(inboxId, body) {
			const next: MailRoutingConfigDto = {
				enabled: body.enabled,
				maxOpenCap: body.maxOpenCap ?? 10,
				requireOnline: body.requireOnline ?? true,
				respectDnd: body.respectDnd ?? true,
				respectWorkingHours: body.respectWorkingHours ?? false,
				respectOoo: body.respectOoo ?? true,
				useOooDelegate: body.useOooDelegate ?? true
			}
			previewMailRoutingByInbox.set(inboxId, next)
			return next
		},
		async routeConversationRoundRobin(conversationId) {
			const conv = previewMailConversations.find((c) => c.id === conversationId)
			if (!conv) throw new Error('conversation not found')
			const cfg = previewMailRoutingByInbox.get(conv.inboxId)
			if (!cfg?.enabled) return { assignedUserId: null }
			const candidates = [PREVIEW_USER_ID, '0190a0b1-0000-7000-8000-000000000002']
			const assignedUserId = candidates[previewRoutingIndex % candidates.length] ?? PREVIEW_USER_ID
			previewRoutingIndex += 1
			previewMailConversations = previewMailConversations.map((c) =>
				c.id === conversationId ? { ...c, assigneeId: assignedUserId, version: c.version + 1 } : c
			)
			return { assignedUserId }
		},
		async listMailSlaPolicies(inboxId) {
			if (!inboxId) return previewMailSlaPolicies
			return previewMailSlaPolicies.filter((p) => p.inboxId === null || p.inboxId === inboxId)
		},
		async upsertMailSlaPolicy(body, id) {
			const now = new Date().toISOString()
			if (id) {
				const existing = previewMailSlaPolicies.find((p) => p.id === id)
				if (!existing) throw new Error('policy not found')
				const next: MailSlaPolicyDto = {
					...existing,
					inboxId: body.inboxId ?? null,
					tagId: body.tagId ?? null,
					name: body.name,
					firstReplyMinutes: body.firstReplyMinutes ?? null,
					nextReplyMinutes: body.nextReplyMinutes ?? null,
					resolutionMinutes: body.resolutionMinutes ?? null,
					businessHours: body.businessHours ?? {},
					active: body.active ?? existing.active,
					version: existing.version + 1,
					updatedAt: now
				}
				previewMailSlaPolicies = previewMailSlaPolicies.map((p) => (p.id === id ? next : p))
				return next
			}
			const created: MailSlaPolicyDto = {
				id: generateUuidV7(),
				inboxId: body.inboxId ?? null,
				tagId: body.tagId ?? null,
				name: body.name,
				firstReplyMinutes: body.firstReplyMinutes ?? null,
				nextReplyMinutes: body.nextReplyMinutes ?? null,
				resolutionMinutes: body.resolutionMinutes ?? null,
				businessHours: body.businessHours ?? {},
				active: body.active ?? true,
				version: 1,
				createdAt: now,
				updatedAt: now
			}
			previewMailSlaPolicies = [...previewMailSlaPolicies, created]
			return created
		},
		async deleteMailSlaPolicy(id) {
			previewMailSlaPolicies = previewMailSlaPolicies.filter((p) => p.id !== id)
		},
		async getMailSlaAnalytics(inboxId) {
			const scoped = inboxId
				? previewMailConversations.filter((c) => c.inboxId === inboxId)
				: previewMailConversations
			const repliedCount = scoped.filter((c) => c.firstReplyAt !== null).length
			const breachedCount = scoped.filter((c) => c.slaBreachedAt !== null).length
			return {
				conversationCount: scoped.length,
				repliedCount,
				avgFirstReplyMinutes: repliedCount > 0 ? 15 : null,
				avgResolutionMinutes: null,
				breachedCount
			}
		},
		async requestMailDraftReview(draftId, body) {
			const existing = previewMailDrafts.find((d) => d.id === draftId)
			if (!existing) throw new Error('draft not found')
			const next: MailDraftDto = {
				...existing,
				reviewStatus: 'requested',
				reviewerId: body.reviewerId,
				reviewNote: body.note ?? null,
				version: existing.version + 1,
				updatedAt: new Date().toISOString()
			}
			previewMailDrafts = previewMailDrafts.map((d) => (d.id === draftId ? next : d))
			return next
		},
		async completeMailDraftReview(draftId, body) {
			const existing = previewMailDrafts.find((d) => d.id === draftId)
			if (!existing) throw new Error('draft not found')
			const next: MailDraftDto = {
				...existing,
				reviewStatus: body.decision,
				reviewedAt: new Date().toISOString(),
				reviewNote: body.note ?? existing.reviewNote,
				version: existing.version + 1,
				updatedAt: new Date().toISOString()
			}
			previewMailDrafts = previewMailDrafts.map((d) => (d.id === draftId ? next : d))
			return next
		},
		async updateMailInboxSettings(inboxId, body) {
			const existing = previewMailInboxes.find((i) => i.id === inboxId)
			if (!existing) throw new Error('inbox not found')
			const next: MailInboxDto = {
				...existing,
				settings: body.settings,
				version: (existing.version ?? 1) + 1
			}
			previewMailInboxes = previewMailInboxes.map((i) => (i.id === inboxId ? next : i))
			return next
		},
		async assistDocBlockWithAi(body) {
			return {
				pageId: body.pageId,
				blockId: body.blockId,
				text: `AI preview response for: ${body.instruction}`,
				model: 'preview-assistant',
				cached: false
			}
		},
		async assistMailWithAi(body) {
			const conv = previewMailConversations.find((c) => c.id === body.conversationId)
			if (!conv) throw new Error('conversation not found')
			const tasks = previewMailLinkedTasks.get(conv.id) ?? []
			const docs = previewMailLinkedDocs.get(conv.id) ?? []
			const citations: AiMailAssistResponse['citations'] = [
				...docs.map((d) => ({
					entityType: 'doc_page' as const,
					entityId: d.pageId,
					label: d.title ?? d.slug ?? d.pageId.slice(0, 8),
					slug: d.slug
				})),
				...tasks.map((task) => ({
					entityType: 'task' as const,
					entityId: task.taskId,
					label: task.identifier
						? `${task.identifier}${task.title ? ` — ${task.title}` : ''}`
						: (task.title ?? task.taskId.slice(0, 8)),
					slug: null
				}))
			]
			if (body.mode === 'summarize') {
				return {
					conversationId: conv.id,
					mode: 'summarize',
					text: `• Customer (${conv.customerEmail ?? 'unknown'}) reported: ${conv.subject}.\n• Current status: ${conv.status} (${conv.messageCount} messages).\n• Next step: confirm resolution in customer's workspace.`,
					suggestedTags: [],
					citations,
					model: 'preview-assistant',
					cached: false
				}
			}
			if (body.mode === 'suggest_tags') {
				const matching = previewMailTags
					.filter((tag) => conv.inboxId === tag.inboxId || tag.inboxId === null)
					.slice(0, 2)
					.map((tag) => tag.name)
				return {
					conversationId: conv.id,
					mode: 'suggest_tags',
					text: `Suggested workspace tags for "${conv.subject}": ${matching.join(', ') || 'none'}.`,
					suggestedTags: matching,
					citations,
					model: 'preview-assistant',
					cached: false
				}
			}
			return {
				conversationId: conv.id,
				mode: 'suggest_reply',
				text: `Hi there,\n\nThanks for following up on "${conv.subject}". We verified the workspace export fix and everything is ready to retry now. Please let us know if you hit any further trouble.\n\nBest,\nHuriro Support`,
				suggestedTags: [],
				citations,
				model: 'preview-assistant',
				cached: false
			}
		},
		async getBillingSubscription() {
			return {
				subscription: {
					id: '0190a0b1-0000-7000-8000-000000000b01',
					workspaceId: PREVIEW_WORKSPACE_ID,
					plan: 'free',
					status: 'active',
					provider: 'manual',
					providerCustomerId: null,
					providerSubscriptionId: null,
					billingEmail: null,
					billingPhone: null,
					currency: 'USD',
					amountCharged: 0,
					paymentMethod: null,
					billingInterval: 'monthly',
					seatLimit: 3,
					storageLimitBytes: 1_073_741_824,
					currentPeriodStart: now,
					currentPeriodEnd: null,
					gracePeriodEndsAt: null,
					cancelAtPeriodEnd: false,
					createdAt: now,
					updatedAt: now,
					version: 1
				},
				entitlements: {
					effectivePlan: 'free',
					limitsExempt: false,
					isSoftFrozen: false,
					inGracePeriod: false,
					seatLimit: 3,
					storageLimitBytes: 1_073_741_824,
					maxFileBytes: 10_485_760,
					mailInboxesLimit: 1,
					mailAccountsLimit: 1,
					mailSlasAndMacros: false,
					automationRulesLimit: 3,
					automationRunsPerMonth: 250,
					webhooksLimit: 2,
					apiKeysLimit: 2,
					agentPrincipalsLimit: 1,
					docHistoryDays: 14,
					auditLogDays: 7,
					auditExport: false,
					ssoScim: false,
					customRoles: false,
					legalHolds: false,
					passwordPublicShares: false
				},
				usage: {
					activeSeats: 2,
					pendingInvites: 0,
					occupiedSeats: 2,
					storageBytes: 12_582_912,
					aiTokensUsed: 4200,
					automationRunsThisMonth: 18,
					activeAutomationRules: 1,
					mailInboxesCount: 1,
					mailAccountsCount: 1
				},
				quote: {
					plan: 'pro',
					usdCents: 1500,
					annualUsdCents: 15000,
					usdAmount: 15,
					rwfAmount: 21000,
					businessUsdCents: 5000,
					businessAnnualUsdCents: 50000,
					businessUsdAmount: 50,
					businessRwfAmount: 70000,
					exchangeRateUsdToRwf: 1400,
					exchangeRateSource: 'fallback',
					exchangeRateFetchedAt: now
				},
				webOnlyCheckout: true,
				providers: { polar: true, flutterwave: true },
				momoCountries: [
					{
						countryCode: 'RW',
						countryName: 'Rwanda',
						currency: 'RWF',
						dialCode: '+250',
						checkoutMode: 'direct_charge',
						requiresNetwork: true,
						networks: [
							{ code: 'MTN', label: 'MTN Mobile Money', paymentMethod: 'mtn_momo' },
							{ code: 'AIRTEL', label: 'Airtel Money', paymentMethod: 'airtel_money' }
						]
					},
					{
						countryCode: 'KE',
						countryName: 'Kenya',
						currency: 'KES',
						dialCode: '+254',
						checkoutMode: 'direct_charge',
						requiresNetwork: false,
						networks: [{ code: 'MPESA', label: 'M-Pesa', paymentMethod: 'mpesa' }]
					}
				],
				activeIntents: []
			}
		},
		async getBillingQuote(item, countryCode) {
			return {
				item,
				countryCode: countryCode.toUpperCase(),
				currency: countryCode.toUpperCase() === 'KE' ? 'KES' : 'RWF',
				usdCents: 1000,
				localAmount: countryCode.toUpperCase() === 'KE' ? 1300 : 14000,
				exchangeRate: countryCode.toUpperCase() === 'KE' ? 130 : 1400,
				exchangeRateSource: 'fallback',
				exchangeRateFetchedAt: now,
				checkoutMode: 'direct_charge'
			}
		},
		async verifyFlutterwaveIntent(intentId) {
			return {
				intent: {
					id: intentId,
					txRef: `HUR-FLW-${intentId.slice(0, 8)}`,
					item: 'pro_monthly',
					countryCode: 'RW',
					network: 'MTN',
					paymentMethod: 'mtn_momo',
					phoneNumberMasked: '+250***456',
					checkoutMode: 'direct_charge',
					usdCents: 1000,
					expectedAmount: 14000,
					expectedCurrency: 'RWF',
					fxRateSnapshot: 1400,
					fxSource: 'fallback',
					status: 'succeeded',
					authMode: 'ussd',
					authRedirectUrl: null,
					authInstructions: 'Approved in preview',
					verifyAttempts: 1,
					lastVerifiedAt: now,
					settledAt: now,
					failureReason: null,
					expiresAt: now,
					createdAt: now
				},
				settledNow: true
			}
		},
		async createBillingCheckout(body) {
			if (body.provider === 'flutterwave') {
				const channel = body.paymentMethod ?? 'mtn_momo'
				return {
					provider: 'flutterwave',
					sessionId: '0190a0b1-0000-7000-8000-000000000f01',
					intentId: '0190a0b1-0000-7000-8000-000000000f01',
					url: channel === 'flutterwave_hosted' ? 'https://checkout.flutterwave.com/v3/preview' : null,
					currency: 'RWF',
					amount: 14000,
					exchangeRateUsdToRwf: 1400,
					exchangeRate: 1400,
					paymentMethod: channel,
					checkoutMode: channel === 'flutterwave_hosted' ? 'hosted_checkout' : 'direct_charge',
					authMode: channel === 'flutterwave_hosted' ? 'redirect' : 'ussd',
					invoiceNumber: 'HUR-FLW-PREVIEW-001',
					mobileMoneyPromptSent: channel !== 'flutterwave_hosted',
					instructions:
						channel === 'flutterwave_hosted'
							? 'Complete 14,000 RWF Mobile Money payment via Flutterwave.'
							: 'Approve the Mobile Money prompt on your phone (14,000 RWF).'
				}
			}
			return {
				provider: 'polar',
				sessionId: 'preview-polar-chk-001',
				url: 'https://polar.sh/checkout/preview-polar-chk-001',
				currency: 'USD',
				amount: 10,
				exchangeRateUsdToRwf: null,
				exchangeRate: null,
				paymentMethod: 'card',
				invoiceNumber: null,
				mobileMoneyPromptSent: false,
				instructions: null
			}
		},
		async createBillingPortal(body) {
			return { url: body.returnUrl }
		},
		async listWorkspaceExports() {
			return previewWorkspaceExports
		},
		async createWorkspaceExport(body) {
			const created: WorkspaceExportDto = {
				id: generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				requestedBy: PREVIEW_USER_ID,
				scopeType: body?.scopeType ?? 'workspace',
				scopeId: body?.scopeId ?? null,
				format: body?.format ?? 'json',
				status: 'completed' as const,
				byteSize: 2048,
				manifest: {
					format: body?.format ?? 'json',
					scopeType: body?.scopeType ?? 'workspace',
					counts: { tasks: 4, docs: 3 }
				},
				expiresAt: null,
				errorDetail: null,
				createdAt: new Date().toISOString(),
				updatedAt: new Date().toISOString()
			}
			previewWorkspaceExports = [created, ...previewWorkspaceExports]
			return created
		},
		getWorkspaceExportDownloadUrl(exportId) {
			return `#preview-export-${encodeURIComponent(exportId)}`
		},
		async eraseMyAccount(_body) {
			return {
				erased: true,
				userId: PREVIEW_USER_ID,
				revokedWorkspaceIds: [PREVIEW_WORKSPACE_ID]
			}
		},
		async listAssistantThreads() {
			return previewAssistantThreads
		},
		async getAssistantThread(threadId) {
			const thread = previewAssistantThreads.find((t) => t.id === threadId) ?? {
				id: threadId,
				workspaceId: PREVIEW_WORKSPACE_ID,
				title: 'Preview assistant',
				contextType: null,
				contextId: null,
				createdAt: new Date().toISOString(),
				updatedAt: new Date().toISOString()
			}
			return { thread, messages: [] }
		},
		async deleteAssistantThread(threadId) {
			previewAssistantThreads = previewAssistantThreads.filter((t) => t.id !== threadId)
		},
		async chatWithAssistant(body, opts) {
			const now = new Date().toISOString()
			const threadId = body.threadId ?? generateUuidV7()
			const thread: AiAssistantThreadDto = previewAssistantThreads.find((t) => t.id === threadId) ?? {
				id: threadId,
				workspaceId: PREVIEW_WORKSPACE_ID,
				title: body.message.slice(0, 60),
				contextType: body.contextType ?? null,
				contextId: body.contextId ?? null,
				createdAt: now,
				updatedAt: now
			}
			if (!previewAssistantThreads.some((t) => t.id === threadId)) {
				previewAssistantThreads = [thread, ...previewAssistantThreads]
			}
			const replyText = `Preview assistant grounded response for: "${body.message}"`
			opts?.onEvent?.('delta', { text: replyText })
			const res = {
				thread,
				userMessage: {
					id: generateUuidV7(),
					threadId,
					role: 'user' as const,
					content: body.message,
					citations: [],
					toolCalls: [],
					model: null,
					createdAt: now
				},
				assistantMessage: {
					id: generateUuidV7(),
					threadId,
					role: 'assistant' as const,
					content: replyText,
					citations: [],
					toolCalls: [],
					model: 'preview-local',
					createdAt: now
				}
			}
			opts?.onEvent?.('done', res)
			return res
		},
		async runContextualAi(body) {
			return {
				action: body.action,
				text: `Preview result for ${body.action}`,
				model: 'preview-local',
				cached: false,
				citations: []
			}
		},
		async getScopedAiAvailability() {
			// Preview mode is a product fixture, not a provider configuration surface:
			// scoped actions stay available so offline stories/tests can render every state.
			return { available: true, defaultModelTier: previewAiDefaultTier }
		},
		async runScopedAi(body, opts) {
			if (opts?.signal?.aborted) {
				const err = new Error('Scoped AI preview run aborted')
				err.name = 'AbortError'
				throw err
			}
			const response = previewScopedResponse(body)
			if (opts?.onEvent) {
				opts.onEvent('coverage', response.result.coverage)
				for (const citation of response.result.citations) opts.onEvent('citation', citation)
				const streamText = previewScopedStreamText(response.result)
				const midpoint = Math.max(1, Math.ceil(streamText.length / 2))
				if (streamText) {
					opts.onEvent('delta', { text: streamText.slice(0, midpoint) })
					opts.onEvent('delta', { text: streamText.slice(midpoint) })
				}
				opts.onEvent('result', response.result)
				opts.onEvent('done', response)
			}
			return response
		},
		async getAgentInspector() {
			return {
				principals: previewAgents,
				toolCalls: [],
				aiRuns: [],
				pendingApprovals: previewApprovals.filter((a) => a.status === 'pending'),
				telemetry: {
					totalCalls24h: 0,
					deniedCalls24h: 0,
					totalTokensIn24h: 0,
					totalTokensOut24h: 0,
					avgLatencyMs: 0
				}
			}
		},
		async getAgentAuditExport(opts) {
			const limit = Math.min(Math.max(opts?.limit ?? 500, 1), 2000)
			const principals = opts?.agentId ? previewAgents.filter((a) => a.id === opts.agentId) : previewAgents
			return {
				formatVersion: 1,
				generatedAt: new Date().toISOString(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				contentPolicy: {
					untrustedContent: 'excluded',
					secrets: 'excluded',
					rawArguments: 'hash_only'
				},
				principals: principals.slice(0, limit),
				toolCalls: [],
				approvals: previewApprovals.slice(0, limit).map((a) => ({
					id: a.id,
					requestId: null,
					agentId: a.agentId,
					tool: a.tool,
					tier: a.tier,
					status: a.status,
					decidedBy: a.decidedBy,
					decidedAt: a.decidedAt,
					expiresAt: a.expiresAt,
					errorCode: a.errorCode,
					createdAt: a.createdAt
				})),
				aiRuns: [],
				undos: []
			} satisfies AgentAuditExportResponse
		},
		async pauseAgent(id) {
			const idx = previewAgents.findIndex((a) => a.id === id)
			if (idx < 0 || !previewAgents[idx]) throw new Error('Agent not found')
			const updated = { ...previewAgents[idx], status: 'suspended' as const }
			previewAgents[idx] = updated
			return updated
		},
		async resumeAgent(id) {
			const idx = previewAgents.findIndex((a) => a.id === id)
			if (idx < 0 || !previewAgents[idx]) throw new Error('Agent not found')
			const updated = { ...previewAgents[idx], status: 'active' as const }
			previewAgents[idx] = updated
			return updated
		},
		async undoAgentAction(_undoId) {
			return { undone: true }
		},
		async listSsoProviders() {
			return previewSsoProviders
		},
		async upsertSsoProvider(body) {
			const now = new Date().toISOString()
			const existing = previewSsoProviders.find((p) => p.name === body.name)
			const next: SsoProviderDto = {
				id: existing?.id ?? generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				kind: body.kind,
				name: body.name,
				enabled: body.enabled ?? true,
				enforced: body.enforced ?? false,
				verifiedDomains: body.verifiedDomains,
				autoJoinRoleId: body.autoJoinRoleId ?? null,
				taskrUrl: body.taskrUrl ?? null,
				clientId: body.clientId ?? null,
				hasClientSecret: Boolean(body.clientSecret ?? existing?.hasClientSecret),
				discoveryUrl: body.discoveryUrl ?? null,
				samlSsoUrl: body.samlSsoUrl ?? null,
				samlEntityId: body.samlEntityId ?? null,
				hasSamlCert: Boolean(body.samlCertPem ?? existing?.hasSamlCert),
				attributeMapping: body.attributeMapping ?? {},
				createdAt: existing?.createdAt ?? now,
				updatedAt: now,
				version: (existing?.version ?? 0) + 1
			}
			previewSsoProviders = existing
				? previewSsoProviders.map((p) => (p.id === existing.id ? next : p))
				: [...previewSsoProviders, next]
			return next
		},
		async patchSsoProvider(id, body) {
			const existing = previewSsoProviders.find((p) => p.id === id)
			if (!existing) throw new Error('SSO provider not found')
			const next: SsoProviderDto = {
				...existing,
				...(body.name !== undefined ? { name: body.name } : {}),
				...(body.enabled !== undefined ? { enabled: body.enabled } : {}),
				...(body.enforced !== undefined ? { enforced: body.enforced } : {}),
				...(body.verifiedDomains !== undefined ? { verifiedDomains: body.verifiedDomains } : {}),
				updatedAt: new Date().toISOString(),
				version: existing.version + 1
			}
			previewSsoProviders = previewSsoProviders.map((p) => (p.id === id ? next : p))
			return next
		},
		async deleteSsoProvider(id) {
			previewSsoProviders = previewSsoProviders.filter((p) => p.id !== id)
		},
		async listScimTokens() {
			return previewScimTokens
		},
		async createScimToken(body) {
			const prefix = 'prev1234'
			const token: ScimTokenDto = {
				id: generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				name: body.name,
				prefix,
				createdBy: PREVIEW_USER_ID,
				lastUsedAt: null,
				expiresAt: null,
				revokedAt: null,
				createdAt: new Date().toISOString()
			}
			previewScimTokens = [token, ...previewScimTokens]
			return { token, secret: `scim_${prefix}_previewtokenpreviewtokenpreviewtoken0000` }
		},
		async revokeScimToken(id) {
			const idx = previewScimTokens.findIndex((t) => t.id === id)
			if (idx < 0 || !previewScimTokens[idx]) throw new Error('SCIM token not found')
			const updated: ScimTokenDto = { ...previewScimTokens[idx], revokedAt: new Date().toISOString() }
			previewScimTokens[idx] = updated
			return updated
		},
		async listRetentionHolds() {
			return previewRetentionHolds
		},
		async createRetentionHold(body) {
			const hold: RetentionHoldDto = {
				id: generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				name: body.name,
				reason: body.reason ?? '',
				scopeType: body.scopeType,
				scopeId: body.scopeId ?? null,
				active: true,
				createdBy: PREVIEW_USER_ID,
				releasedBy: null,
				releasedAt: null,
				createdAt: new Date().toISOString(),
				updatedAt: new Date().toISOString()
			}
			previewRetentionHolds = [hold, ...previewRetentionHolds]
			return hold
		},
		async releaseRetentionHold(id) {
			const idx = previewRetentionHolds.findIndex((h) => h.id === id)
			if (idx < 0 || !previewRetentionHolds[idx]) throw new Error('Hold not found')
			const updated: RetentionHoldDto = {
				...previewRetentionHolds[idx],
				active: false,
				releasedBy: PREVIEW_USER_ID,
				releasedAt: new Date().toISOString(),
				updatedAt: new Date().toISOString()
			}
			previewRetentionHolds[idx] = updated
			return updated
		},
		// M7 in the offline preview: read/write triage and cycles directly
		// against the local replica so full end-to-end flows work offline (§9.5).
		async listTriageQueue(projectId, state = 'pending') {
			return engine.collections.tasks.toArray
				.filter((task) => {
					if (task.deletedAt !== null || task.projectId !== projectId) return false
					if (state === 'resolved') {
						return (
							task.triageStatus === 'accepted' ||
							task.triageStatus === 'declined' ||
							task.triageStatus === 'merged'
						)
					}
					return task.triageStatus === state
				})
				.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
		},
		async triageTask(taskId, body) {
			const current = engine.collections.tasks.get(taskId)
			if (!current) throw new Error('Task not found')
			const now = new Date().toISOString()
			const projectStatuses = engine.collections.projectStatuses.toArray
				.filter((s) => s.projectId === current.projectId)
				.sort((a, b) => (a.position < b.position ? -1 : a.position > b.position ? 1 : 0))
			const defaultStatus = projectStatuses.find((s) => s.isDefault) ?? projectStatuses[0]
			const cancelledStatus =
				projectStatuses.find((s) => s.category === 'cancelled') ??
				projectStatuses.find((s) => s.category === 'completed')

			let updated: TaskDto
			if (body.action === 'accept') {
				const requestedStatus = body.statusId
					? projectStatuses.find((s) => s.id === body.statusId)
					: projectStatuses.find((s) => s.id === current.statusId)
				const nextStatus =
					requestedStatus &&
					requestedStatus.category !== 'completed' &&
					requestedStatus.category !== 'cancelled'
						? requestedStatus
						: (defaultStatus ?? requestedStatus)
				const assigneeId = body.assigneeId === undefined ? current.assigneeId : body.assigneeId
				const assigneeType =
					assigneeId === null
						? null
						: body.assigneeId !== undefined
							? ('user' as const)
							: current.assigneeType
				updated = {
					...current,
					statusId: nextStatus?.id ?? current.statusId,
					priority: body.priority ?? current.priority,
					assigneeId,
					assigneeType,
					labelIds: body.labelIds ?? current.labelIds,
					triageStatus: 'accepted',
					triageSnoozedUntil: null,
					triageDeclinedReason: null,
					updatedAt: now,
					version: current.version + 1
				}
			} else if (body.action === 'snooze') {
				updated = {
					...current,
					triageStatus: 'snoozed',
					triageSnoozedUntil: body.until,
					triageDeclinedReason: null,
					updatedAt: now,
					version: current.version + 1
				}
			} else if (body.action === 'decline') {
				updated = {
					...current,
					statusId: cancelledStatus?.id ?? current.statusId,
					closedAt: current.closedAt ?? now,
					triageStatus: 'declined',
					triageSnoozedUntil: null,
					triageDeclinedReason: body.reason,
					updatedAt: now,
					version: current.version + 1
				}
			} else if (body.action === 'request_info') {
				updated = {
					...current,
					triageStatus: body.snoozeUntil ? 'snoozed' : 'pending',
					triageSnoozedUntil: body.snoozeUntil ?? null,
					triageDeclinedReason: null,
					updatedAt: now,
					version: current.version + 1
				}
				pushPreviewActivity(updated, 'intake.info_requested', { note: body.note })
			} else if (body.action === 'merge') {
				if (body.duplicateOfTaskId !== taskId) {
					engine.collections.taskRelationsManaged.upsertMany([
						{
							id: generateUuidV7(),
							workspaceId: PREVIEW_WORKSPACE_ID,
							sourceTaskId: taskId,
							targetTaskId: body.duplicateOfTaskId,
							kind: 'duplicates',
							createdBy: PREVIEW_USER_ID,
							createdAt: now
						}
					])
				}
				updated = {
					...current,
					statusId: cancelledStatus?.id ?? current.statusId,
					closedAt: current.closedAt ?? now,
					triageStatus: 'merged',
					triageSnoozedUntil: null,
					triageDeclinedReason: null,
					updatedAt: now,
					version: current.version + 1
				}
			} else {
				throw new Error('Unsupported triage action')
			}
			engine.collections.tasksManaged.upsertMany([updated])
			void engine.persistReplica()
			return updated
		},
		async resolveTask(ref) {
			const task = engine.collections.tasks.toArray.find(
				(i) => i.id === ref || i.identifier.toUpperCase() === ref.toUpperCase()
			)
			return task ?? null
		},
		async listTaskTrash(cursor) {
			// Preview replica is the source of truth, same keyset order as the server.
			const deleted = engine.collections.tasks.toArray
				.filter((task) => task.deletedAt !== null)
				.sort((a, b) => {
					const cmp = (b.deletedAt ?? '').localeCompare(a.deletedAt ?? '')
					return cmp !== 0 ? cmp : b.id.localeCompare(a.id)
				})
			const start = cursor
				? (() => {
						try {
							const decoded = JSON.parse(atob(cursor)) as { deletedAt: string; id: string }
							const idx = deleted.findIndex(
								(task) => task.deletedAt === decoded.deletedAt && task.id === decoded.id
							)
							return idx >= 0 ? idx + 1 : 0
						} catch {
							return 0
						}
					})()
				: 0
			const page = deleted.slice(start, start + 50)
			const last = page.at(-1)
			const hasMore = start + page.length < deleted.length
			return {
				data: page.map((task) => ({
					id: task.id,
					projectId: task.projectId,
					identifier: task.identifier,
					title: task.title,
					version: task.version,
					deletedAt: task.deletedAt
				})),
				nextCursor: hasMore && last ? btoa(JSON.stringify({ deletedAt: last.deletedAt, id: last.id })) : null,
				hasMore
			}
		},
		async restoreTask(taskId, version, idempotencyKey) {
			void idempotencyKey
			const current = engine.collections.tasks.get(taskId)
			if (!current || current.deletedAt === null) throw new Error('Task not found in trash')
			if (current.version !== version) throw new Error('stale_version')
			const restored = {
				...current,
				deletedAt: null,
				updatedAt: new Date().toISOString(),
				version: current.version + 1
			}
			engine.collections.tasksManaged.upsertMany([restored])
			void engine.persistReplica()
			return { task: restored, linksIncomplete: false, parentDetached: false }
		},
		async getTriageSuggestions() {
			return { duplicates: [], suggestedPriority: null, suggestedLabelIds: [], suggestedAssigneeId: null }
		},
		async bulkUpdateTasks() {
			throw new Error('Bulk actions require a connected server')
		},
		async bulkRestoreTasks() {
			throw new Error('Bulk restore requires a connected server')
		},
		async queryTasks() {
			return { data: [], nextCursor: null, hasMore: false }
		},
		async createCycle(body) {
			const now = new Date().toISOString()
			const startsAt = body.startsAt ?? null
			const endsAt = body.endsAt ?? null
			const created: CycleDto = {
				id: generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				projectId: body.projectId,
				name: body.name.trim(),
				description: body.description ?? '',
				status: body.status ?? 'planned',
				startsAt,
				endsAt,
				isDraft: body.isDraft ?? (startsAt === null || endsAt === null),
				createdAt: now,
				updatedAt: now,
				version: 1
			}
			engine.collections.cyclesManaged.upsertMany([created])
			void engine.persistReplica()
			return created
		},
		async listCycleSnapshots() {
			return previewCycleSnapshots
		},
		async listArchivedProjects() {
			return engine.collections.projects.toArray.filter((p) => p.archivedAt !== null)
		},
		async patchProject(projectId, body) {
			// Preview mode has no server: apply the optimistic patch locally.
			await engine.updateProject(projectId, body as Omit<typeof body, 'version'>)
			const updated = engine.collections.projects.get(projectId)
			if (!updated) throw new Error('Project not found')
			// Avoid leaving an offline mutation queued in the preview replica.
			for (const item of engine.getPendingMutationIds()) void engine.discardPendingMutation(item)
			return engine.collections.projects.get(projectId) ?? updated
		},
		async setProjectFavorite(projectId, favorite) {
			const existing = engine.collections.projectFavorites.toArray.find(
				(f) => f.projectId === projectId && f.userId === PREVIEW_USER_ID
			)
			if (favorite) {
				if (existing) return { favorited: true }
				engine.collections.projectFavoritesManaged.upsertMany([
					{
						id: generateUuidV7(),
						workspaceId: PREVIEW_WORKSPACE_ID,
						projectId,
						userId: PREVIEW_USER_ID,
						createdAt: new Date().toISOString()
					}
				])
			} else if (existing) {
				engine.collections.projectFavoritesManaged.deleteMany([existing.id])
			}
			void engine.persistReplica()
			return { favorited: favorite }
		},
		async setSavedViewFavorite(viewId, favorite) {
			const existing = engine.collections.savedViewFavorites.toArray.find(
				(f) => f.viewId === viewId && f.userId === PREVIEW_USER_ID
			)
			if (favorite) {
				if (existing) return { favorited: true }
				engine.collections.savedViewFavoritesManaged.upsertMany([
					{
						id: generateUuidV7(),
						workspaceId: PREVIEW_WORKSPACE_ID,
						viewId,
						userId: PREVIEW_USER_ID,
						createdAt: new Date().toISOString()
					}
				])
			} else if (existing) {
				engine.collections.savedViewFavoritesManaged.deleteMany([existing.id])
			}
			void engine.persistReplica()
			return { favorited: favorite }
		},
		async getProjectAccess(projectId) {
			const project = engine.collections.projects.get(projectId)
			if (!project) throw new Error('Project not found')
			const acl = project.visibility === 'private' ? 'manage' : null
			return {
				projectId,
				canRead: true,
				canWrite: true,
				canManage: project.visibility !== 'private' || acl === 'manage',
				via: (acl ? 'acl' : 'role') as 'acl' | 'role',
				acl: acl as 'manage' | null
			}
		},
		async getProjectOverview(projectId) {
			const project = engine.collections.projects.get(projectId)
			if (!project) throw new Error('Project not found')
			const statuses = engine.collections.projectStatuses.toArray
			const statusById = new Map(statuses.map((s) => [s.id, s]))
			const tasks = engine.collections.tasks.toArray.filter(
				(t) =>
					t.projectId === projectId &&
					t.deletedAt === null &&
					!['pending', 'snoozed', 'declined', 'merged'].includes(t.triageStatus)
			)
			const categoryByStatusId = new Map(statuses.map((s) => [s.id, s.category]))
			const today = new Date().toLocaleDateString('en-CA')
			const completed = tasks.filter((t) => statusById.get(t.statusId)?.category === 'completed').length
			const cancelled = tasks.filter((t) => statusById.get(t.statusId)?.category === 'cancelled').length
			const openTasks = tasks.filter((t) => {
				const c = statusById.get(t.statusId)?.category
				return c !== 'completed' && c !== 'cancelled'
			})
			const openIds = new Set(openTasks.map((t) => t.id))
			const blockedIds = computeBlockedTaskIds(
				tasks,
				categoryByStatusId,
				engine.collections.taskRelations.toArray
			)
			const blocked = [...blockedIds].filter((id) => openIds.has(id)).length
			const overdue = tasks.filter((t) => isTaskOverdue(t, today)).length
			const totalEstimate = tasks
				.filter((t) => statusById.get(t.statusId)?.category !== 'cancelled')
				.reduce((sum, t) => sum + (t.estimate ?? 0), 0)
			const completedEstimate = tasks
				.filter((t) => statusById.get(t.statusId)?.category === 'completed')
				.reduce((sum, t) => sum + (t.estimate ?? 0), 0)
			const unestimated = tasks.filter(
				(t) => statusById.get(t.statusId)?.category !== 'cancelled' && t.estimate === null
			).length
			const progress = computeProgress({
				total: tasks.length,
				completed,
				cancelled,
				totalEstimate,
				completedEstimate,
				unestimated
			})
			const updates = engine.collections.projectUpdates.toArray
				.filter((u) => u.projectId === projectId)
				.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
			const activeCycle =
				engine.collections.cycles.toArray.find((c) => c.projectId === projectId && c.status === 'active') ??
				null
			const docPages = engine.collections.docPages.toArray
			const docByPage = new Map(docPages.map((p) => [p.id, p]))
			const pages = engine.collections.projectPageLinks.toArray
				.filter((l) => l.projectId === projectId)
				.sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.position.localeCompare(b.position))
				.flatMap((l) => {
					const doc = docByPage.get(l.pageId)
					if (!doc || doc.archivedAt !== null) return []
					return [
						{
							pageId: l.pageId,
							title: doc.title,
							slug: doc.slug,
							icon: doc.icon,
							pinned: l.pinned,
							position: l.position
						}
					]
				})
			const zeroScope = tasks.length === 0
			const overview: ProjectOverviewDto = {
				projectId,
				asOf: new Date().toISOString(),
				today,
				zeroScope,
				counts: {
					total: tasks.length,
					open: openTasks.length,
					completed,
					cancelled,
					overdue,
					blocked,
					unestimated
				},
				progress: {
					denominator: progress.denominator,
					open: progress.open,
					percentCompleted: progress.percentCompleted,
					estimatePercent: progress.estimatePercent,
					totalEstimate,
					completedEstimate,
					hasEstimate: progress.hasEstimate
				},
				health: zeroScope ? null : (updates[0]?.health ?? null),
				leadUserId: project.leadUserId,
				activeCycle,
				milestones: engine.collections.projectMilestones.toArray.filter((m) => m.projectId === projectId),
				latestUpdates: updates.slice(0, 3),
				pages
			}
			return overview
		},
		async listProjectLabels(projectId) {
			return engine.collections.projectLabelLinks.toArray.filter((l) => l.projectId === projectId)
		},
		async setProjectLabels(projectId, body) {
			const project = engine.collections.projects.get(projectId)
			if (!project) throw new Error('Project not found')
			const existing = engine.collections.projectLabelLinks.toArray.filter((l) => l.projectId === projectId)
			const wanted = new Set(body.labelIds)
			const removed = existing.filter((l) => !wanted.has(l.labelId)).map((l) => l.id)
			const kept = new Set(existing.map((l) => l.labelId))
			const added: ProjectLabelLinkDto[] = body.labelIds
				.filter((labelId) => !kept.has(labelId))
				.map((labelId) => ({
					id: generateUuidV7(),
					workspaceId: PREVIEW_WORKSPACE_ID,
					projectId,
					labelId,
					createdAt: new Date().toISOString()
				}))
			if (removed.length > 0) engine.collections.projectLabelLinksManaged.deleteMany(removed)
			if (added.length > 0) engine.collections.projectLabelLinksManaged.upsertMany(added)
			if (project.labelsRestricted !== body.restricted) {
				engine.collections.projectsManaged.upsertMany([
					{
						...project,
						labelsRestricted: body.restricted,
						version: project.version + 1,
						updatedAt: new Date().toISOString()
					}
				])
			}
			void engine.persistReplica()
			return {
				data: engine.collections.projectLabelLinks.toArray.filter((l) => l.projectId === projectId)
			}
		},
		async listProjectPages(projectId) {
			const docByPage = new Map(
				engine.collections.docPages.toArray.filter((p) => p.archivedAt === null).map((p) => [p.id, p])
			)
			return engine.collections.projectPageLinks.toArray
				.filter((l) => l.projectId === projectId)
				.sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.position.localeCompare(b.position))
				.flatMap((l) => {
					const doc = docByPage.get(l.pageId)
					if (!doc) return []
					const summary: ProjectPageSummaryDto = {
						pageId: l.pageId,
						title: doc.title,
						slug: doc.slug,
						icon: doc.icon,
						pinned: l.pinned,
						position: l.position
					}
					return [summary]
				})
		},
		async linkProjectPage(projectId, pageId, pinned) {
			const doc = engine.collections.docPages.get(pageId)
			if (!doc || doc.archivedAt !== null) throw new Error('Document page not found')
			const existing = engine.collections.projectPageLinks.toArray.find(
				(l) => l.projectId === projectId && l.pageId === pageId
			)
			const now = new Date().toISOString()
			let link: ProjectPageLinkDto
			if (existing) {
				link = {
					...existing,
					pinned: pinned ?? existing.pinned
				}
				engine.collections.projectPageLinksManaged.upsertMany([link])
			} else {
				const tail =
					engine.collections.projectPageLinks.toArray
						.filter((l) => l.projectId === projectId)
						.sort((a, b) => a.position.localeCompare(b.position))
						.at(-1)?.position ?? null
				link = {
					id: generateUuidV7(),
					workspaceId: PREVIEW_WORKSPACE_ID,
					projectId,
					pageId,
					pinned: pinned ?? false,
					position: generateKeyBetween(tail, null),
					createdBy: PREVIEW_USER_ID,
					createdAt: now
				}
				engine.collections.projectPageLinksManaged.upsertMany([link])
			}
			void engine.persistReplica()
			return link
		},
		async updateProjectPageLink(projectId, pageId, body) {
			const existing = engine.collections.projectPageLinks.toArray.find(
				(l) => l.projectId === projectId && l.pageId === pageId
			)
			if (!existing) throw new Error('Project page link not found')
			const updated: ProjectPageLinkDto = {
				...existing,
				pinned: body.pinned ?? existing.pinned,
				position: body.position ?? existing.position
			}
			engine.collections.projectPageLinksManaged.upsertMany([updated])
			void engine.persistReplica()
			return updated
		},
		async unlinkProjectPage(projectId, pageId) {
			const existing = engine.collections.projectPageLinks.toArray.find(
				(l) => l.projectId === projectId && l.pageId === pageId
			)
			if (!existing) throw new Error('Project page link not found')
			engine.collections.projectPageLinksManaged.deleteMany([existing.id])
			void engine.persistReplica()
		},
		async createProjectStatus(projectId, body) {
			const existing = engine.collections.projectStatuses.toArray
				.filter((s) => s.projectId === projectId)
				.sort((a, b) => a.position.localeCompare(b.position))
			const makeDefault = body.isDefault === true || existing.length === 0
			if (makeDefault) {
				engine.collections.statusesManaged.upsertMany(
					existing.filter((s) => s.isDefault).map((s) => ({ ...s, isDefault: false, version: s.version + 1 }))
				)
			}
			const now = new Date().toISOString()
			const created: ProjectStatusDto = {
				id: generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				projectId,
				name: body.name.trim(),
				category: body.category,
				color: body.color ?? 'neutral',
				position: body.position ?? generateKeyBetween(existing.at(-1)?.position ?? null, null),
				isDefault: makeDefault,
				createdAt: now,
				updatedAt: now,
				version: 1
			}
			engine.collections.statusesManaged.upsertMany([created])
			void engine.persistReplica()
			return created
		},
		async updateProjectStatus(statusId, body) {
			const current = engine.collections.projectStatuses.get(statusId)
			if (!current) throw new Error('Status not found')
			if (current.version !== body.version) throw new Error('stale_version')
			const makeDefault = body.isDefault === true && !current.isDefault
			if (makeDefault) {
				engine.collections.statusesManaged.upsertMany(
					engine.collections.projectStatuses.toArray
						.filter((s) => s.projectId === current.projectId && s.isDefault && s.id !== statusId)
						.map((s) => ({ ...s, isDefault: false, version: s.version + 1 }))
				)
			}
			const updated: ProjectStatusDto = {
				...current,
				name: body.name?.trim() ?? current.name,
				category: body.category ?? current.category,
				color: body.color ?? current.color,
				position: body.position ?? current.position,
				isDefault: body.isDefault ?? current.isDefault,
				version: current.version + 1,
				updatedAt: new Date().toISOString()
			}
			engine.collections.statusesManaged.upsertMany([updated])
			void engine.persistReplica()
			return updated
		},
		async retireProjectStatus(statusId, body) {
			const current = engine.collections.projectStatuses.get(statusId)
			if (!current) throw new Error('Status not found')
			const tasksUsing = engine.collections.tasks.toArray.filter((t) => t.statusId === statusId)
			const target = body.remapToStatusId
				? (engine.collections.projectStatuses.get(body.remapToStatusId) ?? null)
				: null
			if (tasksUsing.length > 0 && !target) {
				throw new Error('Remap in-use tasks to another state before retiring this status')
			}
			if (target) {
				const closed = target.category === 'completed' || target.category === 'cancelled'
				engine.collections.tasksManaged.upsertMany(
					tasksUsing.map((t) => ({
						...t,
						statusId: target.id,
						closedAt: closed ? (t.closedAt ?? new Date().toISOString()) : null,
						version: t.version + 1
					}))
				)
			}
			const remaining = engine.collections.projectStatuses.toArray
				.filter((s) => s.projectId === current.projectId && s.id !== statusId)
				.sort((a, b) => a.position.localeCompare(b.position))
			engine.collections.statusesManaged.deleteMany([statusId])
			if (current.isDefault && remaining[0]) {
				engine.collections.statusesManaged.upsertMany([
					{ ...remaining[0], isDefault: true, version: remaining[0].version + 1 }
				])
			}
			void engine.persistReplica()
			const result: RetireStatusResponse = {
				retiredStatusId: statusId,
				remappedTaskCount: target ? tasksUsing.length : 0,
				targetStatusId: target?.id ?? null
			}
			return result
		},
		async createLabel(body) {
			const now = new Date().toISOString()
			const created: LabelDto = {
				id: generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				name: body.name.trim(),
				color: body.color ?? 'neutral',
				createdAt: now,
				updatedAt: now,
				version: 1
			}
			engine.collections.labelsManaged.upsertMany([created])
			void engine.persistReplica()
			return created
		},
		async updateLabel(labelId, body) {
			const current = engine.collections.labels.get(labelId)
			if (!current) throw new Error('Label not found')
			if (current.version !== body.version) throw new Error('stale_version')
			const updated: LabelDto = {
				...current,
				name: body.name?.trim() ?? current.name,
				color: body.color ?? current.color,
				version: current.version + 1,
				updatedAt: new Date().toISOString()
			}
			engine.collections.labelsManaged.upsertMany([updated])
			void engine.persistReplica()
			return updated
		},
		async deleteLabel(labelId) {
			engine.collections.labelsManaged.deleteMany([labelId])
			engine.collections.projectLabelLinksManaged.deleteMany(
				engine.collections.projectLabelLinks.toArray.filter((l) => l.labelId === labelId).map((l) => l.id)
			)
			engine.collections.tasksManaged.upsertMany(
				engine.collections.tasks.toArray
					.filter((t) => t.labelIds.includes(labelId))
					.map((t) => ({
						...t,
						labelIds: t.labelIds.filter((id) => id !== labelId),
						version: t.version + 1
					}))
			)
			void engine.persistReplica()
		},
		async updateSavedView(viewId, body) {
			const current = engine.collections.savedViews.get(viewId)
			if (!current) throw new Error('Saved view not found')
			if (current.version !== body.version) throw new Error('stale_version')
			const updated: SavedViewDto = {
				...current,
				name: body.name?.trim() ?? current.name,
				layout: body.layout ?? current.layout,
				filters: body.filters ?? current.filters,
				filterExpr: body.filterExpr === undefined ? current.filterExpr : body.filterExpr,
				displayOptions: body.displayOptions ?? current.displayOptions,
				sort: body.sort ?? current.sort,
				isShared: body.isShared ?? current.isShared,
				version: current.version + 1,
				updatedAt: new Date().toISOString()
			}
			engine.collections.viewsManaged.upsertMany([updated])
			void engine.persistReplica()
			return updated
		},
		async deleteSavedView(viewId) {
			engine.collections.viewsManaged.deleteMany([viewId])
			engine.collections.savedViewFavoritesManaged.deleteMany(
				engine.collections.savedViewFavorites.toArray.filter((f) => f.viewId === viewId).map((f) => f.id)
			)
			void engine.persistReplica()
		},
		async updateCycle(cycleId, body) {
			const current = engine.collections.cycles.get(cycleId)
			if (!current) throw new Error('Cycle not found')
			if (current.version !== body.version) throw new Error('stale_version')
			const startsAt = body.startsAt === undefined ? current.startsAt : body.startsAt
			const endsAt = body.endsAt === undefined ? current.endsAt : body.endsAt
			const hasDates = startsAt !== null && endsAt !== null
			const nextIsDraft = body.isDraft ?? (hasDates ? current.isDraft : true)
			const updated: CycleDto = {
				...current,
				name: body.name?.trim() ?? current.name,
				description: body.description ?? current.description,
				status: body.status ?? current.status,
				startsAt,
				endsAt,
				isDraft: nextIsDraft,
				version: current.version + 1,
				updatedAt: new Date().toISOString()
			}
			engine.collections.cyclesManaged.upsertMany([updated])
			void engine.persistReplica()
			return updated
		},
		async previewCycleCompletion(cycleId, rolloverMode) {
			const cycle = engine.collections.cycles.get(cycleId)
			if (!cycle) throw new Error('Cycle not found')
			const project = engine.collections.projects.get(cycle.projectId)
			if (!project) throw new Error('Project not found')
			const mode = rolloverMode ?? project.cycleAutoRolloverMode
			const statusById = new Map(engine.collections.projectStatuses.toArray.map((s) => [s.id, s]))
			const unfinished = engine.collections.tasks.toArray
				.filter((t) => {
					if (t.cycleId !== cycleId || t.deletedAt !== null) return false
					const category = statusById.get(t.statusId)?.category
					return category !== 'completed' && category !== 'cancelled'
				})
				.map((t) => ({
					id: t.id,
					identifier: t.identifier,
					title: t.title,
					estimate: t.estimate,
					statusCategory: statusById.get(t.statusId)?.category ?? ('backlog' as const)
				}))
			let targetCycle: CycleDto | null = null
			if (mode === 'next_cycle' && cycle.endsAt) {
				targetCycle =
					engine.collections.cycles.toArray.find(
						(c) =>
							c.projectId === cycle.projectId &&
							c.status === 'planned' &&
							!c.isDraft &&
							c.startsAt !== null &&
							c.id !== cycle.id &&
							c.startsAt > (cycle.endsAt ?? '')
					) ?? null
			}
			const preview: CycleCompletionPreviewDto = {
				cycleId,
				rolloverMode: mode,
				unfinishedCount: unfinished.length,
				unfinishedEstimate: unfinished.reduce((sum, t) => sum + (t.estimate ?? 0), 0),
				targetCycleId: targetCycle?.id ?? null,
				targetCycleName: targetCycle?.name ?? null,
				willCreateNextCycle: mode === 'next_cycle' && !targetCycle,
				tasks: unfinished
			}
			return preview
		},
		async completeCycle(cycleId, body) {
			const cycle = engine.collections.cycles.get(cycleId)
			if (!cycle) throw new Error('Cycle not found')
			if (cycle.version !== body.version) throw new Error('stale_version')
			if (cycle.status !== 'active') throw new Error('Only an active cycle can be completed')
			const project = engine.collections.projects.get(cycle.projectId)
			if (!project) throw new Error('Project not found')
			const mode = body.rolloverMode ?? project.cycleAutoRolloverMode
			const now = new Date().toISOString()
			let target: CycleDto | null = null
			if (mode === 'next_cycle' && cycle.endsAt) {
				target =
					engine.collections.cycles.toArray.find(
						(c) =>
							c.projectId === cycle.projectId &&
							c.status === 'planned' &&
							!c.isDraft &&
							c.startsAt !== null &&
							c.id !== cycle.id &&
							c.startsAt > (cycle.endsAt ?? '')
					) ?? null
				if (!target) {
					const projectCycles = engine.collections.cycles.toArray.filter(
						(c) => c.projectId === cycle.projectId
					)
					const latestEnd = projectCycles.reduce<string | null>(
						(acc, c) => (c.endsAt && (acc === null || c.endsAt > acc) ? c.endsAt : acc),
						null
					)
					const startBase = (latestEnd ?? cycle.endsAt) as string
					const startDate = new Date(`${startBase}T00:00:00Z`)
					startDate.setUTCDate(startDate.getUTCDate() + 1 + project.cycleCooldownDays)
					const startsAt = startDate.toISOString().slice(0, 10)
					const endDate = new Date(`${startsAt}T00:00:00Z`)
					endDate.setUTCDate(endDate.getUTCDate() + project.cycleDurationDays - 1)
					target = {
						id: generateUuidV7(),
						workspaceId: PREVIEW_WORKSPACE_ID,
						projectId: cycle.projectId,
						name: `Cycle ${projectCycles.length + 1}`,
						description: '',
						status: 'planned',
						startsAt,
						endsAt: endDate.toISOString().slice(0, 10),
						isDraft: false,
						createdAt: now,
						updatedAt: now,
						version: 1
					}
					engine.collections.cyclesManaged.upsertMany([target])
				}
			}
			const completed: CycleDto = {
				...cycle,
				status: 'completed',
				isDraft: false,
				version: cycle.version + 1,
				updatedAt: now
			}
			const statusById = new Map(engine.collections.projectStatuses.toArray.map((s) => [s.id, s]))
			let rolled = 0
			if (mode !== 'none') {
				const targetCycleId = mode === 'next_cycle' ? (target?.id ?? null) : null
				const moved = engine.collections.tasks.toArray
					.filter((t) => {
						if (t.cycleId !== cycleId || t.deletedAt !== null) return false
						const category = statusById.get(t.statusId)?.category
						return category !== 'completed' && category !== 'cancelled'
					})
					.map((t) => ({ ...t, cycleId: targetCycleId, version: t.version + 1 }))
				rolled = moved.length
				if (moved.length > 0) engine.collections.tasksManaged.upsertMany(moved)
			}
			engine.collections.cyclesManaged.upsertMany([completed])
			void engine.persistReplica()
			const result: CycleCompletionResultDto = {
				cycle: completed,
				rolledOverCount: rolled,
				targetCycleId: mode === 'next_cycle' ? (target?.id ?? null) : null,
				targetCycleName: mode === 'next_cycle' ? (target?.name ?? null) : null
			}
			return result
		},
		async listEntityLinks(type, id) {
			return previewEntityLinks.filter(
				(l) => (l.sourceType === type && l.sourceId === id) || (l.targetType === type && l.targetId === id)
			)
		},
		async createEntityLink(body) {
			const next: EntityLinkDto = {
				id: generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				sourceType: body.sourceType,
				sourceId: body.sourceId,
				targetType: body.targetType,
				targetId: body.targetId,
				relationKind: body.relationKind ?? 'references',
				createdBy: PREVIEW_USER_ID,
				createdAt: new Date().toISOString()
			}
			previewEntityLinks.push(next)
			return next
		},
		async deleteEntityLink(linkId) {
			const idx = previewEntityLinks.findIndex((l) => l.id === linkId)
			if (idx >= 0) previewEntityLinks.splice(idx, 1)
		},
		async peekEntity(type, id) {
			const task = previewPeekTasks.find((i) => i.id === id)
			if (type === 'task' && task) {
				return {
					type,
					id,
					title: task.title,
					subtitle: task.identifier,
					status: { kind: 'status', label: task.statusCategory },
					meta: {},
					updatedAt: task.updatedAt
				}
			}
			// Replica fallback: any synced task is peekable in preview — without
			// this every hover/focus peek degrades to "no access" even though the
			// working set is right there in the local collections.
			if (type === 'task') {
				const row = engine.collections.tasks.get(id)
				if (row) {
					const status = engine.collections.projectStatuses.get(row.statusId)
					return {
						type,
						id,
						title: row.title,
						subtitle: row.identifier,
						...(status ? { status: { kind: 'status' as const, label: status.name } } : {}),
						meta: {},
						updatedAt: row.updatedAt
					}
				}
			}
			if (type === 'doc_page') {
				const page = findPreviewPage(id)
				if (page && page.archivedAt === null) {
					let boardMeta: {
						readonly boardElementCount: number
						readonly boardPreviewSvg: string | null
					} | null = null
					if (page.pageKind === 'whiteboard') {
						const st = ensurePreviewDocState(page)
						const ydoc = new Y.Doc()
						try {
							Y.applyUpdate(ydoc, st.state)
							const count = listBoardElements(ydoc).length
							boardMeta = {
								boardElementCount: count,
								boardPreviewSvg: count > 0 ? boardToSvg(ydoc) : null
							}
						} finally {
							ydoc.destroy()
						}
					}
					return {
						type,
						id,
						title: page.title,
						subtitle: page.path,
						meta: {
							slug: page.slug,
							path: page.path,
							visibility: page.visibility,
							parentId: page.parentId,
							pageKind: page.pageKind,
							...(boardMeta ?? {})
						},
						updatedAt: page.updatedAt
					}
				}
			}
			return null
		},
		async listTeamspaces() {
			return engine.collections.teamspaces.toArray.filter((ts) => ts.archivedAt === null)
		},
		async createTeamspace(body) {
			const tsNow = new Date().toISOString()
			const id = generateUuidV7()
			const slugBase =
				body.name
					.toLowerCase()
					.replace(/[^a-z0-9]+/g, '-')
					.replace(/^-+|-+$/g, '') || `teamspace-${id.slice(0, 6)}`
			const created: TeamspaceDto = {
				id,
				workspaceId: PREVIEW_WORKSPACE_ID,
				name: body.name,
				slug: body.slug ?? slugBase,
				icon: body.icon ?? '📁',
				description: body.description ?? '',
				visibility: body.visibility ?? 'open',
				defaultAcl: body.defaultAcl ?? [],
				position: `z${Date.now()}`,
				archivedAt: null,
				createdBy: PREVIEW_USER_ID,
				createdAt: tsNow,
				updatedAt: tsNow,
				version: 1
			}
			engine.collections.teamspacesManaged.upsertMany([created])
			previewTeamspaceMembers.set(id, [
				{
					workspaceId: PREVIEW_WORKSPACE_ID,
					teamspaceId: id,
					userId: PREVIEW_USER_ID,
					role: 'owner',
					createdAt: tsNow
				}
			])
			return created
		},
		async updateTeamspace(id, body) {
			const existing = engine.collections.teamspaces.get(id)
			if (!existing) throw new Error('Teamspace not found')
			const updated: TeamspaceDto = {
				...existing,
				...(body.name !== undefined ? { name: body.name } : {}),
				...(body.slug !== undefined ? { slug: body.slug } : {}),
				...(body.icon !== undefined ? { icon: body.icon } : {}),
				...(body.description !== undefined ? { description: body.description } : {}),
				...(body.visibility !== undefined ? { visibility: body.visibility } : {}),
				...(body.defaultAcl !== undefined ? { defaultAcl: body.defaultAcl } : {}),
				...(body.archived !== undefined
					? { archivedAt: body.archived ? new Date().toISOString() : null }
					: {}),
				updatedAt: new Date().toISOString(),
				version: existing.version + 1
			}
			engine.collections.teamspacesManaged.upsertMany([updated])
			return updated
		},
		async archiveTeamspace(id) {
			const existing = engine.collections.teamspaces.get(id)
			if (!existing) return
			engine.collections.teamspacesManaged.upsertMany([
				{
					...existing,
					archivedAt: new Date().toISOString(),
					updatedAt: new Date().toISOString(),
					version: existing.version + 1
				}
			])
		},
		async listTeamspaceMembers(id) {
			return previewTeamspaceMembers.get(id) ?? []
		},
		async addTeamspaceMember(id, body) {
			const list = [...(previewTeamspaceMembers.get(id) ?? [])]
			const next: TeamspaceMemberDto = {
				workspaceId: PREVIEW_WORKSPACE_ID,
				teamspaceId: id,
				userId: body.userId,
				role: body.role ?? 'member',
				createdAt: new Date().toISOString()
			}
			const filtered = list.filter((m) => m.userId !== body.userId)
			filtered.push(next)
			previewTeamspaceMembers.set(id, filtered)
			return next
		},
		async removeTeamspaceMember(id, userId) {
			const list = previewTeamspaceMembers.get(id) ?? []
			previewTeamspaceMembers.set(
				id,
				list.filter((m) => m.userId !== userId)
			)
		},
		async listSyncedBlocks() {
			return [...previewSyncedBlocks.values()]
				.filter((b) => b.archivedAt === null)
				.map(({ state: _s, ...dto }) => dto)
		},
		async createSyncedBlock(body) {
			const id = generateUuidV7()
			const sbNow = new Date().toISOString()
			const ydoc = body.prosemirrorJson
				? prosemirrorJsonToYDoc(body.prosemirrorJson as Parameters<typeof prosemirrorJsonToYDoc>[0])
				: (() => {
						const doc = new Y.Doc()
						const built = buildPreviewYDocState(body.markdown ?? '> Shared block content', `synced-${id}`)
						Y.applyUpdate(doc, built.state)
						return doc
					})()
			const state = Y.encodeStateAsUpdate(ydoc)
			const stateVector = Y.encodeStateVector(ydoc)
			const extracted = extractDocumentContent(ydoc)
			const entry: DocSyncedBlockDto & { state: Uint8Array } = {
				id,
				workspaceId: PREVIEW_WORKSPACE_ID,
				title: body.title ?? 'Synced block',
				sourcePageId: body.sourcePageId ?? null,
				stateBase64: bytesToBase64(state),
				stateVectorBase64: bytesToBase64(stateVector),
				byteSize: state.byteLength,
				plainText: extracted.plainText,
				createdBy: PREVIEW_USER_ID,
				archivedAt: null,
				createdAt: sbNow,
				updatedAt: sbNow,
				version: 1,
				state
			}
			previewSyncedBlocks.set(id, entry)
			const { state: _s, ...dto } = entry
			return dto
		},
		async getSyncedBlock(id) {
			const entry = previewSyncedBlocks.get(id)
			if (!entry || entry.archivedAt !== null) {
				const err = new Error('Synced block not found') as Error & { status?: number }
				err.status = 404
				throw err
			}
			const { state: _s, ...dto } = entry
			return dto
		},
		async updateSyncedBlock(id, body) {
			const entry = previewSyncedBlocks.get(id)
			if (!entry) throw new Error('Synced block not found')
			let nextState = entry.state
			let nextSv = entry.stateVectorBase64
			let nextText = entry.plainText
			if (body.markdown !== undefined) {
				const built = buildPreviewYDocState(body.markdown, `synced-${id}`)
				nextState = built.state
				nextSv = bytesToBase64(built.stateVector)
				nextText = built.extracted.plainText
			}
			const updated: DocSyncedBlockDto & { state: Uint8Array } = {
				...entry,
				...(body.title !== undefined ? { title: body.title } : {}),
				...(body.archived !== undefined
					? { archivedAt: body.archived ? new Date().toISOString() : null }
					: {}),
				state: nextState,
				stateBase64: bytesToBase64(nextState),
				stateVectorBase64: nextSv,
				byteSize: nextState.byteLength,
				plainText: nextText,
				updatedAt: new Date().toISOString(),
				version: entry.version + 1
			}
			previewSyncedBlocks.set(id, updated)
			const { state: _s, ...dto } = updated
			return dto
		},
		async issueSyncedBlockCollabTicket(id) {
			return {
				ticket: `preview-synced-${id}`,
				documentName: `synced_block:${PREVIEW_WORKSPACE_ID}:${id}`,
				permission: 'write',
				expiresAt: new Date(Date.now() + 60_000).toISOString(),
				collabUrl: '/collab'
			}
		},
		async listDocSuggestions(pageId) {
			const page = findPreviewPage(pageId)
			if (!page) return previewSuggestionsByPage.get(pageId) ?? []
			const st = ensurePreviewDocState(page)
			const ydoc = new Y.Doc()
			if (st.state.byteLength > 0) Y.applyUpdate(ydoc, st.state)
			const live = extractSuggestionsFromYDoc(ydoc)
			const existing = previewSuggestionsByPage.get(pageId) ?? []
			const existingByGroup = new Map(existing.map((s) => [s.groupId, s]))
			const merged: DocSuggestionDto[] = existing.filter(
				(s) => s.status !== 'open' || live.some((l) => l.groupId === s.groupId)
			)
			for (const g of live) {
				if (!existingByGroup.has(g.groupId)) {
					merged.push({
						id: generateUuidV7(),
						workspaceId: PREVIEW_WORKSPACE_ID,
						pageId,
						groupId: g.groupId,
						kind: g.kind,
						authorType: g.authorType,
						authorId: g.authorId || PREVIEW_USER_ID,
						anchorBlockId: g.anchorBlockId,
						beforeText: g.beforeText,
						afterText: g.afterText,
						status: 'open',
						resolvedBy: null,
						resolvedAt: null,
						createdAt: g.createdAt || new Date().toISOString(),
						updatedAt: g.createdAt || new Date().toISOString(),
						version: 1
					})
				}
			}
			previewSuggestionsByPage.set(pageId, merged)
			return merged
		},
		async proposeDocSuggestion(pageId, body) {
			const page = findPreviewPage(pageId)
			if (!page) throw new Error('Document not found')
			const st = ensurePreviewDocState(page)
			const ydoc = new Y.Doc()
			if (st.state.byteLength > 0) Y.applyUpdate(ydoc, st.state)
			const result = proposeSuggestionOnYDoc(ydoc, {
				kind: body.kind,
				authorType: 'user',
				authorId: PREVIEW_USER_ID,
				anchorBlockId: body.anchorBlockId ?? null,
				targetText: body.targetText,
				replacementText: body.replacementText,
				groupId: body.groupId
			})
			const nextState = Y.encodeStateAsUpdate(ydoc)
			const extracted = extractDocumentContent(ydoc)
			docStatesByPage.set(pageId, {
				state: nextState,
				stateVector: Y.encodeStateVector(ydoc),
				plainText: extracted.plainText,
				headings: extracted.headings
			})
			const sgNow = new Date().toISOString()
			const dto: DocSuggestionDto = {
				id: generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				pageId,
				groupId: result.groupId,
				kind: body.kind,
				authorType: 'user',
				authorId: PREVIEW_USER_ID,
				anchorBlockId: body.anchorBlockId ?? null,
				beforeText: body.targetText ?? '',
				afterText: body.replacementText ?? '',
				status: 'open',
				resolvedBy: null,
				resolvedAt: null,
				createdAt: sgNow,
				updatedAt: sgNow,
				version: 1
			}
			const list = previewSuggestionsByPage.get(pageId) ?? []
			previewSuggestionsByPage.set(pageId, [dto, ...list.filter((s) => s.groupId !== result.groupId)])
			return dto
		},
		async decideDocSuggestion(pageId, groupId, decision) {
			const page = findPreviewPage(pageId)
			if (!page) throw new Error('Document not found')
			const st = ensurePreviewDocState(page)
			const ydoc = new Y.Doc()
			if (st.state.byteLength > 0) Y.applyUpdate(ydoc, st.state)
			applySuggestionDecisionToYDoc(ydoc, groupId, decision)
			const nextState = Y.encodeStateAsUpdate(ydoc)
			const extracted = extractDocumentContent(ydoc)
			docStatesByPage.set(pageId, {
				state: nextState,
				stateVector: Y.encodeStateVector(ydoc),
				plainText: extracted.plainText,
				headings: extracted.headings
			})
			const list = previewSuggestionsByPage.get(pageId) ?? []
			const dNow = new Date().toISOString()
			const nextStatus = decision === 'accept' ? 'accepted' : 'rejected'
			let updatedDto: DocSuggestionDto | null = null
			const nextList = list.map((s) => {
				if (s.groupId !== groupId) return s
				updatedDto = {
					...s,
					status: nextStatus,
					resolvedBy: PREVIEW_USER_ID,
					resolvedAt: dNow,
					updatedAt: dNow,
					version: s.version + 1
				}
				return updatedDto
			})
			if (!updatedDto) {
				updatedDto = {
					id: generateUuidV7(),
					workspaceId: PREVIEW_WORKSPACE_ID,
					pageId,
					groupId,
					kind: 'replace',
					authorType: 'user',
					authorId: PREVIEW_USER_ID,
					anchorBlockId: null,
					beforeText: '',
					afterText: '',
					status: nextStatus,
					resolvedBy: PREVIEW_USER_ID,
					resolvedAt: dNow,
					createdAt: dNow,
					updatedAt: dNow,
					version: 1
				}
				nextList.unshift(updatedDto)
			}
			previewSuggestionsByPage.set(pageId, nextList)
			return updatedDto
		},
		async decideAllDocSuggestions(pageId, decision) {
			const page = findPreviewPage(pageId)
			if (!page) return { updatedCount: 0 }
			const st = ensurePreviewDocState(page)
			const ydoc = new Y.Doc()
			if (st.state.byteLength > 0) Y.applyUpdate(ydoc, st.state)
			applyAllSuggestionsDecisionToYDoc(ydoc, decision)
			const nextState = Y.encodeStateAsUpdate(ydoc)
			const extracted = extractDocumentContent(ydoc)
			docStatesByPage.set(pageId, {
				state: nextState,
				stateVector: Y.encodeStateVector(ydoc),
				plainText: extracted.plainText,
				headings: extracted.headings
			})
			const list = previewSuggestionsByPage.get(pageId) ?? []
			const dNow = new Date().toISOString()
			const nextStatus = decision === 'accept' ? 'accepted' : 'rejected'
			let updatedCount = 0
			previewSuggestionsByPage.set(
				pageId,
				list.map((s) => {
					if (s.status !== 'open') return s
					updatedCount += 1
					return {
						...s,
						status: nextStatus,
						resolvedBy: PREVIEW_USER_ID,
						resolvedAt: dNow,
						updatedAt: dNow,
						version: s.version + 1
					}
				})
			)
			return { updatedCount }
		},
		async getDocVerification(pageId) {
			return previewVerificationsByPage.get(pageId) ?? null
		},
		async setDocVerification(pageId, body) {
			const page = findPreviewPage(pageId)
			if (!page) throw new Error('Document not found')
			const vNow = new Date().toISOString()
			const existing = previewVerificationsByPage.get(pageId)
			const expiresAt =
				body.expiresAt !== undefined
					? body.expiresAt
					: body.ttlDays
						? new Date(Date.now() + body.ttlDays * 86_400_000).toISOString()
						: null
			const next: DocVerificationDto = {
				id: existing?.id ?? generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				pageId,
				status: body.status ?? 'verified',
				verifiedBy: PREVIEW_USER_ID,
				verifiedAt: vNow,
				expiresAt,
				note: body.note ?? '',
				createdAt: existing?.createdAt ?? vNow,
				updatedAt: vNow,
				version: (existing?.version ?? 0) + 1
			}
			previewVerificationsByPage.set(pageId, next)
			await savePreviewPage({
				...page,
				verificationStatus: next.status,
				verificationExpiresAt: next.expiresAt,
				updatedAt: vNow
			})
			return next
		},
		async clearDocVerification(pageId) {
			previewVerificationsByPage.delete(pageId)
			const page = findPreviewPage(pageId)
			if (page) {
				await savePreviewPage({
					...page,
					verificationStatus: 'unverified',
					verificationExpiresAt: null,
					updatedAt: new Date().toISOString()
				})
			}
		},
		async getDocPublicShare(pageId) {
			return previewPublicSharesByPage.get(pageId) ?? null
		},
		async upsertDocPublicShare(pageId, body) {
			const page = findPreviewPage(pageId)
			if (!page) throw new Error('Document not found')
			if (page.canvasChannelId) {
				const err = new Error('Channel canvases cannot be published independently') as Error & {
					status?: number
				}
				err.status = 403
				throw err
			}
			const existing = previewPublicSharesByPage.get(pageId)
			const psNow = new Date().toISOString()
			const next: DocPublicShareDto = {
				id: existing?.id ?? generateUuidV7(),
				workspaceId: PREVIEW_WORKSPACE_ID,
				pageId,
				publicSlug: body.publicSlug ?? existing?.publicSlug ?? page.slug,
				includeChildren: body.includeChildren ?? existing?.includeChildren ?? false,
				allowSearchIndexing: body.allowSearchIndexing ?? existing?.allowSearchIndexing ?? false,
				hasPassword: body.password === null ? false : Boolean(body.password || existing?.hasPassword),
				expiresAt: body.expiresAt !== undefined ? body.expiresAt : (existing?.expiresAt ?? null),
				revokedAt: null,
				createdBy: existing?.createdBy ?? PREVIEW_USER_ID,
				createdAt: existing?.createdAt ?? psNow,
				updatedAt: psNow,
				version: (existing?.version ?? 0) + 1
			}
			previewPublicSharesByPage.set(pageId, next)
			return next
		},
		async revokeDocPublicShare(pageId) {
			previewPublicSharesByPage.delete(pageId)
		},
		async exportDocHtml(pageId, print) {
			const page = findPreviewPage(pageId)
			if (!page) throw new Error('Document not found')
			const st = ensurePreviewDocState(page)
			const ydoc = new Y.Doc()
			if (st.state.byteLength > 0) Y.applyUpdate(ydoc, st.state)
			const bodyHtml = proseMirrorJsonToSafeHtml(ydocToProseMirrorJson(ydoc))
			const html = renderStandaloneHtmlDocument({
				title: page.title,
				html: bodyHtml,
				fontStyle: page.fontStyle ?? 'sans',
				fullWidth: page.fullWidth ?? false,
				smallText: page.smallText ?? false,
				printAuto: Boolean(print)
			})
			return { pageId: page.id, slug: page.slug, title: page.title, html }
		},
		async exportDocDocx(pageId) {
			const page = findPreviewPage(pageId)
			if (!page) throw new Error('Document not found')
			const { proseMirrorJsonToDocxParts } = await import('@huriro/editor')
			const { zipSync, strToU8 } = await import('fflate')
			const st = ensurePreviewDocState(page)
			const ydoc = new Y.Doc()
			if (st.state.byteLength > 0) Y.applyUpdate(ydoc, st.state)
			const parts = proseMirrorJsonToDocxParts({
				title: page.title,
				doc: ydocToProseMirrorJson(ydoc)
			})
			const entries: Record<string, Uint8Array> = {}
			for (const [name, xml] of Object.entries(parts)) entries[name] = strToU8(xml)
			return new Blob([Uint8Array.from(zipSync(entries))], {
				type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
			})
		},
		async exportDocZip(pageId, includeChildrenOrOpts) {
			const includeChildren =
				typeof includeChildrenOrOpts === 'boolean'
					? includeChildrenOrOpts
					: (includeChildrenOrOpts?.includeChildren ?? true)
			const page = findPreviewPage(pageId)
			if (!page) throw new Error('Document not found')
			const { zipSync, strToU8 } = await import('fflate')
			const pagesToPack = [page]
			if (includeChildren) {
				for (const p of engine.collections.docPages.toArray) {
					if (p.id !== page.id && p.archivedAt === null && p.path.startsWith(`${page.path}/`)) {
						pagesToPack.push(p)
					}
				}
			}
			const files: Record<string, Uint8Array> = {}
			for (const p of pagesToPack) {
				const st = ensurePreviewDocState(p)
				const ydoc = new Y.Doc()
				if (st.state.byteLength > 0) Y.applyUpdate(ydoc, st.state)
				files[`${p.slug}.md`] = strToU8(ydocToMarkdown(ydoc))
			}
			const zipped = zipSync(files)
			const ab = new ArrayBuffer(zipped.byteLength)
			new Uint8Array(ab).set(zipped)
			return new Blob([ab], { type: 'application/zip' })
		},
		async unfurlBookmark(url) {
			const parsed = new URL(url)
			return {
				url: parsed.toString(),
				title: parsed.hostname,
				description: 'Preview bookmark card',
				siteName: parsed.hostname,
				faviconUrl: null,
				imageUrl: null
			}
		},
		async triggerDocButton() {},
		async listDocDatabases() {
			return engine.collections.docDatabases.toArray
		},
		async getDocDatabaseDetail(databaseId) {
			const database = engine.collections.docDatabases.get(databaseId)
			if (!database) throw new Error('Database not found')
			const properties = engine.collections.docDatabaseProperties.toArray.filter(
				(property) => property.databaseId === databaseId
			)
			const views = engine.collections.docDatabaseViews.toArray.filter(
				(view) => view.databaseId === databaseId
			)
			return { database, properties, views }
		},
		async importDocDatabaseRows(databaseId, body) {
			// Preview mode intentionally keeps import simple: create title-only rows in
			// the local engine so offline behavior and change ordering stay realistic.
			const lines = body.format === 'csv' ? body.data.split(/\r?\n/).slice(1) : []
			let created = 0
			for (const line of lines) {
				const title = line.split(',')[0]?.trim()
				if (!title) continue
				await engine.createDocDatabaseRow(databaseId, { title })
				created += 1
			}
			const result: ImportDocDatabaseRowsResultDto = { created, skipped: 0, errors: [] }
			return result
		},
		async exportDocDatabaseRows(databaseId, format) {
			const properties = engine.collections.docDatabaseProperties.toArray.filter(
				(property) => property.databaseId === databaseId
			)
			const rows = engine.collections.docDatabaseRows.toArray.filter(
				(row) => row.databaseId === databaseId && row.archivedAt === null
			)
			return format === 'csv' ? databaseRowsToCsv(rows, properties) : databaseRowsToJson(rows, properties)
		},
		async ensureDocDatabaseRowPage(_databaseId, rowId) {
			const row = engine.collections.docDatabaseRows.get(rowId)
			if (row?.pageId) return { pageId: row.pageId, created: false }
			return { pageId: generateUuidV7(), created: true }
		},
		async getKnowledgeGraph(teamspaceId) {
			const teamspaces = engine.collections.teamspaces.toArray.filter((t) => t.archivedAt === null)
			const pages = engine.collections.docPages.toArray.filter(
				(p) => p.archivedAt === null && !p.isTemplate && (!teamspaceId || p.teamspaceId === teamspaceId)
			)
			const pageIds = new Set(pages.map((p) => p.id))
			const nodes: KnowledgeGraphResponse['nodes'] = [
				...teamspaces
					.filter((ts) => !teamspaceId || ts.id === teamspaceId)
					.map((ts) => ({
						id: ts.id,
						kind: 'teamspace' as const,
						label: ts.name,
						subtitle: ts.visibility,
						slug: ts.slug,
						teamspaceId: ts.id,
						verificationStatus: null
					})),
				...pages.map((p) => ({
					id: p.id,
					kind: 'doc_page' as const,
					label: p.title,
					subtitle: p.slug,
					slug: p.slug,
					teamspaceId: p.teamspaceId ?? null,
					verificationStatus: p.verificationStatus ?? null
				}))
			]
			const edges: KnowledgeGraphResponse['edges'] = []
			for (const p of pages) {
				if (p.parentId && pageIds.has(p.parentId)) {
					edges.push({
						id: `parent:${p.parentId}:${p.id}`,
						sourceId: p.parentId,
						targetId: p.id,
						relationKind: 'contains'
					})
				} else if (p.teamspaceId) {
					edges.push({
						id: `ts:${p.teamspaceId}:${p.id}`,
						sourceId: p.teamspaceId,
						targetId: p.id,
						relationKind: 'teamspace'
					})
				}
			}
			for (const link of previewEntityLinks) {
				if (
					(link.sourceType === 'doc_page' && pageIds.has(link.sourceId)) ||
					(link.targetType === 'doc_page' && pageIds.has(link.targetId))
				) {
					edges.push({
						id: link.id,
						sourceId: link.sourceId,
						targetId: link.targetId,
						relationKind: link.relationKind
					})
				}
			}
			return { nodes, edges }
		},
		async getMeetingsQuota() {
			return {
				mode: 'selfhost',
				byokConfigured: true,
				addonTier: 'none',
				addonStatus: 'inactive',
				monthlyIncludedMinutes: 0,
				periodMinutesUsed: 0,
				topupMinutesBalance: 0,
				remainingMinutes: 0,
				limitsExempt: false,
				warn80Pct: false,
				capped100Pct: false,
				canStartVoice: true,
				canStartVideo: true,
				reason: 'ok'
			}
		},
		async getMeetingProviderConfig(): Promise<MeetingProviderConfigDto> {
			return {
				source: 'workspace',
				provider: 'getstream',
				enabled: true,
				apiKeyPreview: 'prev…key',
				hasApiSecret: true,
				hasWebhookSecret: false,
				byokAllowed: true,
				updatedAt: new Date().toISOString()
			}
		},
		async upsertMeetingProviderConfig(body): Promise<MeetingProviderConfigDto> {
			return {
				source: 'workspace',
				provider: 'getstream',
				enabled: body.enabled ?? true,
				apiKeyPreview: `${body.apiKey.slice(0, 4)}…`,
				hasApiSecret: true,
				hasWebhookSecret: Boolean(body.webhookSecret),
				byokAllowed: true,
				updatedAt: new Date().toISOString()
			}
		},
		async listMeetings(): Promise<MeetingDto[]> {
			return []
		},
		async createMeeting(body): Promise<MeetingDto> {
			const id = generateUuidV7()
			const now = new Date().toISOString()
			const tier = body.tier ?? 'video'
			const callType = tier === 'voice' ? 'huriro_voice' : 'huriro_video'
			return {
				id,
				workspaceId: PREVIEW_WORKSPACE_ID,
				kind: body.kind ?? (body.scheduledStartAt ? 'scheduled' : 'instant'),
				tier,
				status: body.scheduledStartAt ? 'scheduled' : 'active',
				mediaProvider: 'getstream',
				externalCallType: callType,
				externalCallCid: `${callType}:ws_preview_${id.slice(0, 8)}`,
				channelId: body.channelId ?? null,
				messageId: null,
				linkedDocId: body.linkedDocId ?? null,
				linkedTaskId: body.linkedTaskId ?? null,
				title: body.title,
				description: body.description ?? '',
				scheduledStartAt: body.scheduledStartAt ?? null,
				scheduledEndAt: body.scheduledEndAt ?? null,
				timezone: body.timezone ?? 'UTC',
				allowExternalGuests: Boolean(body.allowExternalGuests),
				waitingRoomEnabled: body.waitingRoomEnabled ?? true,
				hasPasscode: Boolean(body.passcode),
				publicCode: body.allowExternalGuests ? id.slice(0, 8) : null,
				isLocked: false,
				hostUserId: PREVIEW_USER_ID,
				startedAt: body.scheduledStartAt ? null : now,
				endedAt: null,
				createdAt: now,
				updatedAt: now,
				version: 1,
				participants: []
			}
		},
		async getMeeting(id): Promise<MeetingDto> {
			const now = new Date().toISOString()
			return {
				id,
				workspaceId: PREVIEW_WORKSPACE_ID,
				kind: 'instant',
				tier: 'video',
				status: 'active',
				mediaProvider: 'getstream',
				externalCallType: 'huriro_video',
				externalCallCid: `huriro_video:ws_preview_${id.slice(0, 8)}`,
				channelId: null,
				messageId: null,
				linkedDocId: null,
				linkedTaskId: null,
				title: 'Preview Meeting',
				description: '',
				scheduledStartAt: null,
				scheduledEndAt: null,
				timezone: 'UTC',
				allowExternalGuests: false,
				waitingRoomEnabled: true,
				hasPasscode: false,
				publicCode: null,
				isLocked: false,
				hostUserId: PREVIEW_USER_ID,
				startedAt: now,
				endedAt: null,
				createdAt: now,
				updatedAt: now,
				version: 1,
				participants: []
			}
		},
		async updateMeeting(id) {
			return this.getMeeting(id)
		},
		async cancelMeeting(id) {
			return { id, status: 'canceled' }
		},
		async joinMeeting(id) {
			return {
				meetingId: id,
				provider: 'getstream',
				apiKey: 'preview_stream_key',
				callType: 'huriro_video',
				callId: `ws_preview_${id.slice(0, 8)}`,
				callCid: `huriro_video:ws_preview_${id.slice(0, 8)}`,
				token: 'preview-token',
				userId: PREVIEW_USER_ID,
				userName: 'Hagen (Owner)',
				tier: 'video',
				capabilities: {
					callType: 'huriro_video',
					allowAudio: true,
					allowCamera: true,
					allowScreenShare: true,
					allowExternalGuests: true,
					maxCameraHeight: 720,
					maxScreenShareHeight: 1080
				},
				expiresAt: new Date(Date.now() + 900_000).toISOString(),
				expiresIn: 900
			}
		},
		async leaveMeeting() {
			return { left: true, autoEnded: false }
		},
		async endMeeting(id) {
			return { id, status: 'ended' }
		},
		async applyMeetingControl() {
			return { applied: true }
		},
		async listMeetingWaitingRoom(): Promise<MeetingGuestRequestDto[]> {
			return []
		},
		async admitMeetingGuest(id, requestId): Promise<MeetingGuestRequestDto> {
			return {
				id: requestId,
				meetingId: id,
				displayName: 'Guest',
				status: 'admitted',
				createdAt: new Date().toISOString()
			}
		},
		async denyMeetingGuest(id, requestId): Promise<MeetingGuestRequestDto> {
			return {
				id: requestId,
				meetingId: id,
				displayName: 'Guest',
				status: 'denied',
				createdAt: new Date().toISOString()
			}
		},
		async listMeetingChat(): Promise<MeetingChatMessageDto[]> {
			return []
		},
		async postMeetingChat(id, bodyText, opts): Promise<MeetingChatMessageDto> {
			return {
				id: generateUuidV7(),
				meetingId: id,
				senderUserId: PREVIEW_USER_ID,
				channelMessageId: null,
				senderName: 'Hagen (Owner)',
				bodyText,
				attachments: (opts?.attachmentFileIds ?? []).map((fileId) => ({
					fileId,
					filename: 'attachment',
					contentType: 'application/octet-stream',
					byteSize: 0,
					scanStatus: 'clean' as const,
					downloadUrl: `/api/v1/files/${encodeURIComponent(fileId)}/download`
				})),
				createdAt: new Date().toISOString()
			}
		},
		async listCalendarConnections(): Promise<CalendarConnectionDto[]> {
			return []
		},
		async startCalendarConnect(provider, redirectUri) {
			return {
				provider,
				authorizationUrl: `${redirectUri}?code=preview&state=preview`
			}
		},
		async completeCalendarConnect(provider): Promise<CalendarConnectionDto> {
			return {
				id: generateUuidV7(),
				provider,
				accountEmail: 'preview@huriro.xyz',
				calendarId: 'primary',
				syncStatus: 'active',
				lastSyncedAt: new Date().toISOString(),
				lastError: null
			}
		},
		async disconnectCalendarConnection() {},
		async syncCalendarConnection() {
			return { syncedEvents: 0 }
		},
		async getMyProfile() {
			return {
				id: PREVIEW_USER_ID,
				email: 'hagen@huriro.local',
				displayName: previewUserDisplayName,
				avatarUrl: previewUserAvatarUrl
			}
		},
		async updateMyProfile(body) {
			if (body.displayName?.trim()) {
				previewUserDisplayName = body.displayName.trim()
				const self = previewMembers[0]
				if (self) {
					previewMembers[0] = { ...self, displayName: previewUserDisplayName }
				}
			}
			return {
				id: PREVIEW_USER_ID,
				email: 'hagen@huriro.local',
				displayName: previewUserDisplayName,
				avatarUrl: previewUserAvatarUrl
			}
		},
		async uploadMyAvatar(file, contentType) {
			const bytes =
				file instanceof Uint8Array
					? file
					: file instanceof ArrayBuffer
						? new Uint8Array(file)
						: new Uint8Array(await file.arrayBuffer())
			let binary = ''
			for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i] ?? 0)
			const mime = contentType ?? (file instanceof Blob && file.type ? file.type : 'image/png')
			previewUserAvatarUrl = `data:${mime};base64,${btoa(binary)}`
			const self = previewMembers[0]
			if (self) {
				previewMembers[0] = { ...self, avatarUrl: previewUserAvatarUrl }
			}
			return {
				id: PREVIEW_USER_ID,
				email: 'hagen@huriro.local',
				displayName: previewUserDisplayName,
				avatarUrl: previewUserAvatarUrl
			}
		},
		async deleteMyAvatar() {
			previewUserAvatarUrl = null
			const self = previewMembers[0]
			if (self) {
				previewMembers[0] = { ...self, avatarUrl: null }
			}
			return {
				id: PREVIEW_USER_ID,
				email: 'hagen@huriro.local',
				displayName: previewUserDisplayName,
				avatarUrl: null
			}
		}
	}
}

export async function createPreviewWorkspace(
	storage: ReplicaStorage = new MemoryReplicaStorage(),
	opts?: { readonly mode?: 'selfhost' | 'cloud' }
): Promise<BootstrappedWorkspace> {
	const seed = createPreviewSeedSnapshot()
	await storage.set('huriro:replica:v1', JSON.stringify(seed))
	const engine = new HuriroSyncEngine({
		workspaceId: PREVIEW_WORKSPACE_ID,
		currentUserId: PREVIEW_USER_ID,
		storage
	})
	await engine.bootstrap({ skipNetwork: true })
	return {
		engine,
		api: createPreviewApiBridge(engine, opts),
		workspaceId: PREVIEW_WORKSPACE_ID,
		workspaceName: 'Huriro Preview',
		currentUserId: PREVIEW_USER_ID,
		userDisplayName: 'Hagen (Owner)',
		userAvatarUrl: null,
		isPreview: true,
		mode: opts?.mode ?? 'selfhost',
		// Preview boots without a server: a single fake membership, no creation.
		workspaces: [{ id: PREVIEW_WORKSPACE_ID, slug: 'preview', name: 'Huriro Preview', roleKey: 'owner' }],
		canCreateWorkspace: false
	}
}

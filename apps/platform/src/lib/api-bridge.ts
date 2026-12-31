/**
 * API bridge contract shared by `sync-bootstrap` (live/preview wiring) and
 * `preview-workspace` (offline replica bridge, §9.5).
 *
 * Lives in its own module so the lazy `import('./preview-workspace')` in
 * sync-bootstrap stays a one-directional edge — importing these types and
 * preview constants from sync-bootstrap would close a dependency cycle.
 */
import type {
	AddChannelMemberBody,
	AddTeamspaceMemberBody,
	AgentApprovalDto,
	AgentAuditExportResponse,
	AgentInspectorResponse,
	AgentPrincipalDto,
	AiAssistantChatRequest,
	AiAssistantChatResponse,
	AiAssistantThreadDetailResponse,
	AiAssistantThreadDto,
	AiContextualActionRequest,
	AiContextualActionResponse,
	AiCreditsSummaryDto,
	AiDocBlockAssistRequest,
	AiDocBlockAssistResponse,
	AiMailAssistRequest,
	AiMailAssistResponse,
	AiMemberCapDto,
	AiProviderDto,
	AiProviderUpsert,
	AiScopedAvailabilityResponse,
	AiScopedRequest,
	AiScopedResponse,
	AiSettingsPatch,
	AiSettingsResponse,
	ApplyMailMacroBody,
	AutomationRuleDto,
	AutomationRunDto,
	AvailabilityWindowDto,
	BatchTaskUpdateBody,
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
	BulkRestoreBody,
	BulkTasksBody,
	BulkTasksResponse,
	CalendarConnectionDto,
	CalendarConnectStartResponseDto,
	CalendarProviderKind,
	CapacityAllocationDto,
	CapacityReportDto,
	ChannelChangesResponse,
	ChatBookmarkBody,
	ChatCanvasDto,
	ChatChannelBookmarkDto,
	ChatChannelCanvasResponse,
	ChatChannelDto,
	ChatChannelMemberDto,
	ChatDraftBody,
	ChatDraftDto,
	ChatHuddleJoinDto,
	ChatHuddleSessionDto,
	ChatMessageDto,
	ChatPinnedMessageDto,
	ChatPollDto,
	ChatSavedItemBody,
	ChatSavedItemDto,
	ChatScheduledMessageDto,
	ChatScheduleMessageBody,
	ChatSidebarSectionBody,
	ChatSidebarSectionDto,
	ChatSidebarSectionItemDto,
	ChatThreadSummaryDto,
	CheckoutSessionDto,
	CollabTicketResponse,
	CompleteDraftReviewBody,
	CompleteMailOAuthBody,
	ContactBody,
	ContactDto,
	ContactOrganizationBody,
	ContactOrganizationDto,
	ConversationTagsBody,
	ConvertBoardStickiesBody,
	ConvertBoardStickiesResponse,
	ConvertToTaskBody,
	CreateAutomationRuleBody,
	CreateAvailabilityWindowBody,
	CreateBillingPortalBody,
	CreateBoardVoteSessionBody,
	CreateCapacityAllocationBody,
	CreateChannelBody,
	CreateCheckoutBody,
	CreateCycleBody,
	CreateDmBody,
	CreateDocCommentBody,
	CreateEntityLinkBody,
	CreateGithubInstallationBody,
	CreateIntakeFormBody,
	CreateIntakeSlaPolicyBody,
	CreateLabelBody,
	CreateMailAccountBody,
	CreateMailIdentityBody,
	CreateMailInboxBody,
	CreateMailNoteBody,
	CreateMeetingBoardBody,
	CreateMeetingBody,
	CreateOutboundConversationBody,
	CreatePollBody,
	CreateProjectModuleBody,
	CreateProjectPropertyBody,
	CreateProjectReleaseBody,
	CreateProjectTaskTypeBody,
	CreateProjectTemplateBody,
	CreateRetentionHoldBody,
	CreateRoadmapPublicationBody,
	CreateSavedReportBody,
	CreateScimTokenBody,
	CreateScimTokenResponse,
	CreateStatusBody,
	CreateSyncedBlockBody,
	CreateTaskGithubLinkBody,
	CreateTaskLinkBody,
	CreateTaskRecurrenceBody,
	CreateTaskRecurrenceExceptionBody,
	CreateTaskTemplateBody,
	CreateTaskWorklogBody,
	CreateTeamspaceBody,
	CreateUserGroupBody,
	CreateWebhookBody,
	CreateWebhookResponse,
	CreateWebPushSubscriptionBody,
	CreateWhiteboardBody,
	CreateWorkspaceEmojiBody,
	CreateWorkspaceExportBody,
	CycleAutoRolloverMode,
	CycleCompleteBody,
	CycleCompletionPreviewDto,
	CycleCompletionResultDto,
	CycleDailySnapshotDto,
	CycleDto,
	DecideApprovalResult,
	DocAppendBody,
	DocButtonTriggerBody,
	DocCommentDto,
	DocDatabaseDetailDto,
	DocDatabaseDto,
	DocExportHtmlResponse,
	DocExportMarkdownResponse,
	DocHeadingDto,
	DocImportMarkdownBody,
	DocPageDetailDto,
	DocPageDto,
	DocPublicShareDto,
	DocSuggestionDto,
	DocSyncedBlockDto,
	DocVerificationDto,
	DocVersionDetailDto,
	DocVersionDto,
	DuplicateDocPageBody,
	DuplicateTaskBody,
	EmailPipelineStatusDto,
	EnsureChannelCanvasBody,
	EntityLinkDto,
	EntityType,
	EraseAccountBody,
	EraseAccountResponse,
	FileDto,
	FlutterwavePaymentIntentDto,
	ForwardConversationBody,
	ForwardMessageBody,
	GithubInstallationDto,
	ImportDocDatabaseRowsBody,
	ImportDocDatabaseRowsResultDto,
	ImportDryRunBody,
	ImportDryRunPreviewDto,
	ImportExecuteBody,
	ImportJobDto,
	InstantiateDatabaseTemplateBody,
	InstantiateDatabaseTemplateResponse,
	InstantiateStarterKitBody,
	InstantiateStarterKitResponse,
	InstantiateTaskTemplateBody,
	IntakeConfigDto,
	IntakeFormDto,
	IntakeRequestDto,
	IntakeRequestState,
	IntakeSlaPolicyDto,
	IntakeSlaStatusDto,
	KnowledgeGraphResponse,
	LabelDto,
	LinkConversationBody,
	ListMessagesResponse,
	MailAccountDto,
	MailBulkTriageBody,
	MailBulkTriageResultDto,
	MailConversationDto,
	MailConversationStatus,
	MailDraftDto,
	MailIdentityDto,
	MailInboxDto,
	MailInboxSettingsBody,
	MailMacroBody,
	MailMacroDto,
	MailNoteDto,
	MailOAuthProvider,
	MailOAuthProvidersDto,
	MailOutboundResultDto,
	MailRouteResultDto,
	MailRoutingConfigBody,
	MailRoutingConfigDto,
	MailSlaAnalyticsDto,
	MailSlaPolicyBody,
	MailSlaPolicyDto,
	MailSplitResultDto,
	MailSyncResponseDto,
	MailTagBody,
	MailTagDto,
	MailTemplateBody,
	MailTemplateDto,
	MailTimelineDto,
	MeetingBoardDto,
	MeetingChatMessageDto,
	MeetingControlBody,
	MeetingDto,
	MeetingGuestRequestDto,
	MeetingJoinTokenDto,
	MeetingKind,
	MeetingProviderConfigDto,
	MeetingQuotaDto,
	MeetingStatus,
	MoveTaskPreviewBody,
	MoveTaskPreviewDto,
	NotificationPreferencesDto,
	PatchSsoProviderBody,
	PeekCardDto,
	PreviewTaskTypeBody,
	ProjectAccessDto,
	ProjectAnalyticsDto,
	ProjectAnalyticsQuery,
	ProjectDto,
	ProjectLabelLinkDto,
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
	ProjectTemplateInstantiateBody,
	ProjectTemplateInstantiateResultDto,
	ProjectTemplatePreviewDto,
	ProposeDocSuggestionBody,
	QueryTasksBody,
	RelationKind,
	ReleaseChangelogPreviewDto,
	RenderedMailTemplateDto,
	RenderMailTemplateBody,
	RequestDraftReviewBody,
	RestoredTaskDto,
	RetentionHoldDto,
	RetireStatusBody,
	RetireStatusResponse,
	RoadmapPublicationDto,
	RoadmapPublicationPreviewBody,
	RoadmapPublicationPreviewDto,
	RunSavedReportBody,
	SavedReportDto,
	SavedReportRunDto,
	SavedViewDto,
	ScimTokenDto,
	SearchHitDto,
	SendMailDraftBody,
	SendMessageBody,
	SendTestEmailResponse,
	SendTestWebPushResponse,
	SetDocVerificationBody,
	SetProjectLabelsBody,
	SetReleaseTasksBody,
	SetTaskAssigneesBody,
	SetTaskPropertiesBody,
	SetTaskTypeBody,
	SplitConversationBody,
	SsoProviderDto,
	StartMailOAuthBody,
	StartMailOAuthResponseDto,
	StartTaskTimerBody,
	StopTaskTimerBody,
	SubmitIntakeRequestBody,
	SubmitIntakeRequestResponse,
	TaskActivityPage,
	TaskAssigneesResultDto,
	TaskAttachmentDto,
	TaskCommentDto,
	TaskDto,
	TaskGithubLinkDto,
	TaskLinkDto,
	TaskModulesResultDto,
	TaskPageSummaryDto,
	TaskRecurrenceDto,
	TaskRecurrenceExceptionDto,
	TaskRecurrenceOccurrenceDto,
	TaskRecurrenceRunResultDto,
	TaskRelationDto,
	TaskSubscriptionDto,
	TaskTemplateDto,
	TaskTemplateInstantiateResultDto,
	TaskTemplatePreviewDto,
	TaskTrashPage,
	TaskTypeConversionPreviewDto,
	TaskWorklogDto,
	TeamspaceDto,
	TeamspaceMemberDto,
	TestAiProviderBody,
	TestAiProviderResponse,
	TriageActionBody,
	TriageSuggestionsDto,
	UpdateAvailabilityWindowBody,
	UpdateCapacityAllocationBody,
	UpdateChannelBody,
	UpdateChatSavedItemBody,
	UpdateChatSidebarSectionBody,
	UpdateConversationBody,
	UpdateCycleBody,
	UpdateDocCommentBody,
	UpdateDocPageBody,
	UpdateGithubInstallationBody,
	UpdateIntakeConfigBody,
	UpdateIntakeFormBody,
	UpdateIntakeSlaPolicyBody,
	UpdateLabelBody,
	UpdateMailAccountBody,
	UpdateMeetingBody,
	UpdateMessageBody,
	UpdateMyAvailabilityBody,
	UpdateMyProfileBody,
	UpdateNotificationPreferencesBody,
	UpdateProjectBody,
	UpdateProjectModuleBody,
	UpdateProjectPropertyBody,
	UpdateProjectReleaseBody,
	UpdateProjectTaskTypeBody,
	UpdateProjectTemplateBody,
	UpdateSavedReportBody,
	UpdateSavedViewBody,
	UpdateStatusBody,
	UpdateSyncedBlockBody,
	UpdateTaskCommentBody,
	UpdateTaskRecurrenceBody,
	UpdateTaskSubscriptionBody,
	UpdateTaskTemplateBody,
	UpdateTaskWorklogBody,
	UpdateTeamspaceBody,
	UpdateUserStatusBody,
	UpdateWebhookBody,
	UpsertAiMemberCapBody,
	UpsertDocPublicShareBody,
	UpsertMailDraftBody,
	UpsertSsoProviderBody,
	UpsertStreamByokBody,
	UserAvailabilityDto,
	UserGroupDto,
	UserProfileDto,
	UserWorkspaceProfileDto,
	VerifyFlutterwaveIntentResponse,
	VotePollBody,
	WebhookDeliveryDto,
	WebhookEndpointDto,
	WebPushSubscriptionDto,
	WorkspaceEmojiDto,
	WorkspaceExportDto
} from '@huriro/contracts'
import type { HuriroSyncEngine } from '@huriro/sync-client'
import type { SocialProviderId } from './auth'

export const PREVIEW_WORKSPACE_ID = '0190a0b1-0000-7000-8000-000000000001'
export const PREVIEW_USER_ID = '0190a0b1-0000-7000-8000-000000000002'
export const PREVIEW_PROJECT_ENG_ID = '0190a0b1-0000-7000-8000-000000000010'
export const PREVIEW_PROJECT_SEC_ID = '0190a0b1-0000-7000-8000-000000000011'

export interface WorkspaceMemberSummary {
	readonly userId: string
	readonly displayName: string
	readonly email: string
	readonly role: string
	readonly avatarUrl?: string | null | undefined
	readonly status?: 'active' | 'suspended' | undefined
}

export interface WorkspaceInvitationSummary {
	readonly id: string
	readonly email: string
	readonly roleKey: string
	readonly roleName: string
	readonly expiresAt: string
	readonly createdAt: string
}

export interface ResourceAclItemDto {
	readonly id: string
	readonly principalType: 'user' | 'role' | 'workspace'
	readonly principalId: string | null
	readonly permission: 'read' | 'comment' | 'write' | 'manage'
}

/** API-key DTO as emitted by `agents/api-keys.ts` toDto (raw key only at create). */
export interface AgentApiKeyDto {
	readonly id: string
	readonly name: string
	readonly prefix: string
	readonly agentId: string
	readonly scopes: readonly string[]
	readonly status: 'active' | 'revoked' | 'expired'
	readonly expiresAt: string | null
	readonly lastUsedAt: string | null
	readonly createdAt: string
}

export interface CreatedApiKeyDto extends AgentApiKeyDto {
	readonly key: string
}

export interface CreateApiKeyBody {
	readonly name: string
	readonly scopes: readonly string[]
	readonly expiresInDays?: number | undefined
}

export type ApprovalStatusFilter =
	'pending' | 'approved' | 'denied' | 'expired' | 'executing' | 'executed' | 'failed'

export interface ListApprovalsResult {
	readonly data: readonly AgentApprovalDto[]
	readonly nextCursor: string | null
	readonly hasMore: boolean
}

/** Phase 4 advanced releases bridge methods, loaded in a separate chunk for live API boots. */
export interface TaskAdvancedApiBridge {
	listProjectTaskTypes(projectId: string): Promise<ProjectTaskTypeDto[]>
	createProjectTaskType(projectId: string, body: CreateProjectTaskTypeBody): Promise<ProjectTaskTypeDto>
	updateProjectTaskType(
		projectId: string,
		typeId: string,
		body: UpdateProjectTaskTypeBody
	): Promise<ProjectTaskTypeDto>
	listProjectProperties(projectId: string): Promise<ProjectPropertyDto[]>
	createProjectProperty(projectId: string, body: CreateProjectPropertyBody): Promise<ProjectPropertyDto>
	updateProjectProperty(
		projectId: string,
		propertyId: string,
		body: UpdateProjectPropertyBody
	): Promise<ProjectPropertyDto>
	previewTaskTypeConversion(taskId: string, body: PreviewTaskTypeBody): Promise<TaskTypeConversionPreviewDto>
	setTaskType(taskId: string, body: SetTaskTypeBody): Promise<TaskDto>
	setTaskProperties(taskId: string, body: SetTaskPropertiesBody): Promise<TaskDto>
	listProjectTemplates(): Promise<ProjectTemplateDto[]>
	createProjectTemplate(body: CreateProjectTemplateBody): Promise<ProjectTemplateDto>
	updateProjectTemplate(id: string, body: UpdateProjectTemplateBody): Promise<ProjectTemplateDto>
	deleteProjectTemplate(id: string): Promise<void>
	previewProjectTemplate(id: string, body: ProjectTemplateInstantiateBody): Promise<ProjectTemplatePreviewDto>
	instantiateProjectTemplate(
		id: string,
		body: ProjectTemplateInstantiateBody,
		idempotencyKey?: string
	): Promise<ProjectTemplateInstantiateResultDto>
	listTaskTemplates(projectId: string): Promise<TaskTemplateDto[]>
	createTaskTemplate(projectId: string, body: CreateTaskTemplateBody): Promise<TaskTemplateDto>
	updateTaskTemplate(id: string, body: UpdateTaskTemplateBody): Promise<TaskTemplateDto>
	previewTaskTemplate(id: string, body?: InstantiateTaskTemplateBody): Promise<TaskTemplatePreviewDto>
	instantiateTaskTemplate(
		id: string,
		body?: InstantiateTaskTemplateBody,
		idempotencyKey?: string
	): Promise<TaskTemplateInstantiateResultDto>
	listTaskRecurrences(projectId: string): Promise<TaskRecurrenceDto[]>
	createTaskRecurrence(projectId: string, body: CreateTaskRecurrenceBody): Promise<TaskRecurrenceDto>
	updateTaskRecurrence(id: string, body: UpdateTaskRecurrenceBody): Promise<TaskRecurrenceDto>
	listTaskRecurrenceOccurrences(id: string): Promise<TaskRecurrenceOccurrenceDto[]>
	listTaskRecurrenceExceptions(id: string): Promise<TaskRecurrenceExceptionDto[]>
	createTaskRecurrenceException(
		id: string,
		body: CreateTaskRecurrenceExceptionBody
	): Promise<TaskRecurrenceExceptionDto>
	deleteTaskRecurrenceException(id: string, occurrenceAt: string): Promise<void>
	runTaskRecurrence(id: string): Promise<TaskRecurrenceRunResultDto>
	setTaskAssignees(taskId: string, body: SetTaskAssigneesBody): Promise<TaskAssigneesResultDto>
	listTaskWorklogs(taskId: string): Promise<TaskWorklogDto[]>
	listTaskWorklogHistory(taskId: string): Promise<readonly Record<string, unknown>[]>
	createTaskWorklog(taskId: string, body: CreateTaskWorklogBody): Promise<TaskWorklogDto>
	startTaskTimer(taskId: string, body?: StartTaskTimerBody): Promise<TaskWorklogDto>
	stopTaskTimer(taskId: string, body?: StopTaskTimerBody): Promise<TaskWorklogDto>
	updateTaskWorklog(id: string, body: UpdateTaskWorklogBody): Promise<TaskWorklogDto>
	deleteTaskWorklog(id: string): Promise<void>
	getProjectCapacity(
		projectId: string,
		query?: {
			readonly from?: string | undefined
			readonly to?: string | undefined
			readonly userId?: string | undefined
		}
	): Promise<CapacityReportDto>
	listCapacityAllocations(projectId: string): Promise<CapacityAllocationDto[]>
	createCapacityAllocation(
		projectId: string,
		body: CreateCapacityAllocationBody
	): Promise<CapacityAllocationDto>
	updateCapacityAllocation(
		projectId: string,
		allocationId: string,
		body: UpdateCapacityAllocationBody
	): Promise<CapacityAllocationDto>
	deleteCapacityAllocation(projectId: string, allocationId: string): Promise<void>
	listIntakeSlaPolicies(projectId: string): Promise<IntakeSlaPolicyDto[]>
	createIntakeSlaPolicy(projectId: string, body: CreateIntakeSlaPolicyBody): Promise<IntakeSlaPolicyDto>
	updateIntakeSlaPolicy(id: string, body: UpdateIntakeSlaPolicyBody): Promise<IntakeSlaPolicyDto>
	listIntakeForms(projectId: string): Promise<IntakeFormDto[]>
	createIntakeForm(projectId: string, body: CreateIntakeFormBody): Promise<IntakeFormDto>
	updateIntakeForm(id: string, body: UpdateIntakeFormBody): Promise<IntakeFormDto>
	getProjectIntakeSlaStatuses(projectId: string, state?: string): Promise<IntakeSlaStatusDto[]>
	listProjectReleases(projectId: string): Promise<ProjectReleaseDto[]>
	createProjectRelease(projectId: string, body: CreateProjectReleaseBody): Promise<ProjectReleaseDto>
	updateProjectRelease(id: string, body: UpdateProjectReleaseBody): Promise<ProjectReleaseDto>
	setReleaseTasks(id: string, body: SetReleaseTasksBody): Promise<ProjectReleaseDto>
	getReleaseChangelogPreview(id: string): Promise<ReleaseChangelogPreviewDto>
	listRoadmapPublications(projectId: string): Promise<RoadmapPublicationDto[]>
	previewRoadmapPublication(
		projectId: string,
		body: RoadmapPublicationPreviewBody
	): Promise<RoadmapPublicationPreviewDto>
	createRoadmapPublication(
		projectId: string,
		body: CreateRoadmapPublicationBody
	): Promise<RoadmapPublicationDto>
	publishRoadmapPublication(id: string): Promise<RoadmapPublicationDto>
	revokeRoadmapPublication(id: string): Promise<RoadmapPublicationDto>
	listSavedReports(projectId?: string): Promise<SavedReportDto[]>
	createSavedReport(body: CreateSavedReportBody): Promise<SavedReportDto>
	updateSavedReport(id: string, body: UpdateSavedReportBody): Promise<SavedReportDto>
	deleteSavedReport(id: string): Promise<void>
	runSavedReport(id: string, body?: RunSavedReportBody): Promise<SavedReportRunDto>
	exportSavedReportCsv(id: string): Promise<string>
	listAutomationRules(): Promise<AutomationRuleDto[]>
	createAutomationRule(body: CreateAutomationRuleBody): Promise<AutomationRuleDto>
	listAutomationRuns(query?: {
		readonly ruleId?: string | undefined
		readonly limit?: number | undefined
	}): Promise<AutomationRunDto[]>
}

export interface TaskApiBridge extends TaskAdvancedApiBridge {
	listMembers(): Promise<WorkspaceMemberSummary[]>
	listComments(taskId: string): Promise<TaskCommentDto[]>
	createComment(taskId: string, bodyText: string, parentCommentId?: string | null): Promise<TaskCommentDto>
	updateComment(taskId: string, commentId: string, body: UpdateTaskCommentBody): Promise<TaskCommentDto>
	deleteComment(taskId: string, commentId: string): Promise<void>
	addCommentReaction(taskId: string, commentId: string, emoji: string): Promise<TaskCommentDto>
	removeCommentReaction(taskId: string, commentId: string, emoji: string): Promise<TaskCommentDto>
	// T3 core project management
	listModules(projectId: string, archived?: 'active' | 'archived' | 'all'): Promise<ProjectModuleDto[]>
	createModule(projectId: string, body: CreateProjectModuleBody): Promise<ProjectModuleDto>
	getModuleDetail(projectId: string, moduleId: string): Promise<ProjectModuleDetailDto>
	updateModule(projectId: string, moduleId: string, body: UpdateProjectModuleBody): Promise<ProjectModuleDto>
	setTaskModules(
		taskId: string,
		body: { readonly moduleIds: readonly string[]; readonly version: number }
	): Promise<TaskModulesResultDto>
	listTaskActivity(taskId: string, cursor?: string, limit?: number): Promise<TaskActivityPage>
	listTaskAttachments(taskId: string): Promise<TaskAttachmentDto[]>
	linkTaskAttachment(taskId: string, fileId: string): Promise<TaskAttachmentDto>
	unlinkTaskAttachment(taskId: string, fileId: string): Promise<void>
	listTaskLinks(taskId: string): Promise<TaskLinkDto[]>
	createTaskLink(taskId: string, body: CreateTaskLinkBody): Promise<TaskLinkDto>
	deleteTaskLink(taskId: string, linkId: string): Promise<void>
	listTaskPages(taskId: string): Promise<TaskPageSummaryDto[]>
	linkTaskPage(taskId: string, pageId: string): Promise<TaskPageSummaryDto>
	unlinkTaskPage(taskId: string, pageId: string): Promise<void>
	getTaskSubscription(taskId: string): Promise<TaskSubscriptionDto>
	updateTaskSubscription(taskId: string, body: UpdateTaskSubscriptionBody): Promise<TaskSubscriptionDto>
	duplicateTask(taskId: string, body: DuplicateTaskBody, idempotencyKey?: string): Promise<TaskDto>
	previewTaskMove(taskId: string, body: MoveTaskPreviewBody): Promise<MoveTaskPreviewDto>
	batchUpdateTasks(body: BatchTaskUpdateBody): Promise<BatchTaskUpdateResponse>
	getProjectIntakeConfig(projectId: string): Promise<IntakeConfigDto>
	updateProjectIntakeConfig(projectId: string, body: UpdateIntakeConfigBody): Promise<IntakeConfigDto>
	listIntakeRequests(projectId: string | null, state?: IntakeRequestState): Promise<IntakeRequestDto[]>
	submitIntakeRequest(projectId: string, body: SubmitIntakeRequestBody): Promise<SubmitIntakeRequestResponse>
	getProjectAnalytics(projectId: string, query?: ProjectAnalyticsQuery): Promise<ProjectAnalyticsDto>
	listRelations(taskId: string): Promise<TaskRelationDto[]>
	createRelation(taskId: string, targetTaskId: string, kind: RelationKind): Promise<TaskRelationDto>
	searchTasks(query: string): Promise<SearchHitDto[]>
	markAllNotificationsRead(): Promise<void>
	archiveNotification(notificationId: string): Promise<void>
	importDryRun(body: ImportDryRunBody): Promise<ImportDryRunPreviewDto>
	importExecute(body: ImportExecuteBody): Promise<ImportJobDto>
	// Docs & ACLs
	getDocBySlug(slug: string): Promise<DocPageDetailDto>
	getDocDetail(pageId: string): Promise<DocPageDetailDto>
	createWhiteboard(body: CreateWhiteboardBody): Promise<DocPageDto>
	instantiateDatabaseTemplate?(
		body: InstantiateDatabaseTemplateBody
	): Promise<InstantiateDatabaseTemplateResponse>
	instantiateStarterKit?(body: InstantiateStarterKitBody): Promise<InstantiateStarterKitResponse>
	getBoardCards?(
		pageId: string,
		refs: readonly { readonly entityType: string; readonly entityId: string }[]
	): Promise<readonly BoardCardDto[]>
	convertBoardStickies?(pageId: string, body: ConvertBoardStickiesBody): Promise<ConvertBoardStickiesResponse>
	undoBoardStickyConversion?(
		pageId: string,
		undoToken: string
	): Promise<{ readonly restored: number; readonly archivedTaskIds: readonly string[] }>
	listBoardVoteSessions?(pageId: string): Promise<readonly BoardVoteSessionDto[]>
	createBoardVoteSession?(pageId: string, body: CreateBoardVoteSessionBody): Promise<BoardVoteSessionDto>
	castBoardVote?(pageId: string, sessionId: string, elementId: string): Promise<BoardVoteSessionDto>
	removeBoardVote?(pageId: string, sessionId: string, elementId: string): Promise<BoardVoteSessionDto>
	updateBoardVoteSession?(
		pageId: string,
		sessionId: string,
		action: 'reveal' | 'close'
	): Promise<BoardVoteSessionDto>
	listFeatureFlags?(): Promise<Record<string, boolean>>
	aiGenerateBoardDiagram?(body: BoardAiGenerateBody): Promise<BoardAiProposalResponse>
	aiClusterBoardStickies?(body: BoardAiClusterBody): Promise<BoardAiProposalResponse>
	aiSummarizeBoard?(body: BoardAiSummarizeBody): Promise<BoardAiSummarizeResponse>
	acceptBoardGhostProposal?(
		pageId: string,
		proposalId: string,
		opts?: { readonly appliedLocally?: boolean | undefined }
	): Promise<{ readonly accepted: boolean; readonly opsCount: number }>
	discardBoardGhostProposal?(pageId: string, proposalId: string): Promise<{ readonly discarded: boolean }>
	exportBoardSvg?(
		pageId: string,
		opts?: {
			readonly dark?: boolean | undefined
			readonly frameId?: string | undefined
			readonly transparent?: boolean | undefined
		}
	): Promise<string>
	exportBoardPdfHtml?(
		pageId: string,
		opts?: { readonly dark?: boolean | undefined; readonly autoPrint?: boolean | undefined }
	): Promise<string>
	updateDocPage(pageId: string, body: UpdateDocPageBody): Promise<DocPageDto>
	duplicateDocPage(pageId: string, body?: DuplicateDocPageBody): Promise<DocPageDto>
	savePreviewDocState?(
		pageId: string,
		state: Uint8Array,
		plainText: string,
		headings: readonly DocHeadingDto[]
	): void
	issueCollabTicket(pageId: string): Promise<CollabTicketResponse>
	setDocFavorite(pageId: string, favorite: boolean): Promise<DocPageDto>
	splitDocPage(pageId: string, title: string, headingBlockId?: string, markdown?: string): Promise<DocPageDto>
	appendDocPage(pageId: string, body: DocAppendBody): Promise<DocPageDetailDto>
	exportDocMarkdown(pageId: string): Promise<DocExportMarkdownResponse>
	importDocMarkdown(body: DocImportMarkdownBody): Promise<DocPageDto>
	listDocVersions(pageId: string): Promise<DocVersionDto[]>
	createDocVersion(pageId: string, label: string): Promise<DocVersionDto>
	getDocVersionDetail(pageId: string, versionId: string): Promise<DocVersionDetailDto>
	restoreDocVersion(
		pageId: string,
		versionId: string,
		label?: string
	): Promise<{ readonly detail: DocPageDetailDto; readonly checkpointVersion: DocVersionDto }>
	createDocComment(pageId: string, body: CreateDocCommentBody): Promise<DocCommentDto>
	updateDocComment(pageId: string, commentId: string, body: UpdateDocCommentBody): Promise<DocCommentDto>
	resolveDocComment(pageId: string, commentId: string, resolved: boolean): Promise<DocCommentDto>
	deleteDocComment(pageId: string, commentId: string): Promise<void>
	listResourceAcls(
		resourceType: 'project' | 'doc_page' | 'teamspace',
		resourceId: string
	): Promise<ResourceAclItemDto[]>
	grantResourceAcl(input: {
		readonly resourceType: 'project' | 'doc_page' | 'teamspace'
		readonly resourceId: string
		readonly principalType: 'user' | 'role' | 'workspace'
		readonly principalId: string | null
		readonly permission: 'read' | 'comment' | 'write' | 'manage'
	}): Promise<ResourceAclItemDto>
	updateResourceAcl?(
		aclId: string,
		permission: 'read' | 'comment' | 'write' | 'manage'
	): Promise<ResourceAclItemDto>
	revokeResourceAcl(aclId: string): Promise<void>
	listRoles?(): Promise<
		Array<{ readonly id: string; readonly key: string; readonly name: string; readonly rank: number }>
	>
	// M4 Chat, Files, Notification Preferences, Web Push, Webhooks & GitHub Sync
	listChannels(): Promise<ChatChannelDto[]>
	getChannel(channelId: string): Promise<ChatChannelDto>
	createChannel(body: CreateChannelBody): Promise<ChatChannelDto>
	createOrGetDm(body: CreateDmBody): Promise<ChatChannelDto>
	updateChannel(channelId: string, body: UpdateChannelBody): Promise<ChatChannelDto>
	addChannelMember(channelId: string, body: AddChannelMemberBody): Promise<ChatChannelMemberDto>
	removeChannelMember(channelId: string, principalId: string): Promise<void>
	listMessages(channelId: string, beforeSeq?: number): Promise<ListMessagesResponse>
	listChannelChanges(channelId: string, sinceRev: number): Promise<ChannelChangesResponse>
	sendMessage(channelId: string, body: SendMessageBody): Promise<ChatMessageDto>
	updateMessage(messageId: string, body: UpdateMessageBody): Promise<ChatMessageDto>
	deleteMessage(messageId: string): Promise<ChatMessageDto>
	listThread(
		parentMessageId: string
	): Promise<{ readonly parent: ChatMessageDto; readonly replies: ChatMessageDto[] }>
	addReaction(messageId: string, emoji: string): Promise<ChatMessageDto>
	removeReaction(messageId: string, emoji: string): Promise<ChatMessageDto>
	markChannelRead(
		channelId: string,
		seq: number
	): Promise<{ readonly channelId: string; readonly lastReadSeq: number; readonly unreadCount: number }>
	updateChannelMute(
		channelId: string,
		muted: boolean,
		opts?: {
			readonly notifyLevel?: 'default' | 'all' | 'mentions' | 'none'
			readonly mutedUntil?: string | null
		}
	): Promise<{
		readonly channelId: string
		readonly muted: boolean
		readonly notifyLevel?: 'default' | 'all' | 'mentions' | 'none'
		readonly mutedUntil?: string | null
	}>
	listThreads(): Promise<ChatThreadSummaryDto[]>
	listPinnedMessages(channelId: string): Promise<ChatPinnedMessageDto[]>
	pinMessage(messageId: string): Promise<unknown>
	unpinMessage(messageId: string): Promise<unknown>
	// M11 Chat v2 (drafts, scheduled, saved, sidebar sections, bookmarks, status, groups, emoji, polls, forward, canvas, huddles)
	listChatDrafts(): Promise<ChatDraftDto[]>
	upsertChatDraft(
		channelId: string,
		body: ChatDraftBody
	): Promise<
		| ChatDraftDto
		| { readonly deleted: true; readonly channelId: string; readonly threadParentId: string | null }
	>
	deleteChatDraft(draftId: string): Promise<void>
	listScheduledChatMessages(): Promise<ChatScheduledMessageDto[]>
	scheduleChatMessage(channelId: string, body: ChatScheduleMessageBody): Promise<ChatScheduledMessageDto>
	cancelScheduledChatMessage(
		id: string,
		version: number
	): Promise<{ readonly id: string; readonly status: string; readonly version: number }>
	listSavedChatItems(): Promise<ChatSavedItemDto[]>
	createSavedChatItem(body: ChatSavedItemBody): Promise<ChatSavedItemDto>
	updateSavedChatItem(id: string, body: UpdateChatSavedItemBody): Promise<ChatSavedItemDto>
	deleteSavedChatItem(id: string): Promise<void>
	listChatSidebarSections(): Promise<ChatSidebarSectionDto[]>
	createChatSidebarSection(body: ChatSidebarSectionBody): Promise<ChatSidebarSectionDto>
	updateChatSidebarSection(id: string, body: UpdateChatSidebarSectionBody): Promise<ChatSidebarSectionDto>
	deleteChatSidebarSection(id: string): Promise<void>
	addChatSidebarSectionItem(
		sectionId: string,
		body: { readonly channelId: string; readonly position?: string }
	): Promise<ChatSidebarSectionItemDto>
	removeChatSidebarSectionItem(sectionId: string, channelId: string): Promise<void>
	listChannelBookmarks(channelId: string): Promise<ChatChannelBookmarkDto[]>
	createChannelBookmark(channelId: string, body: ChatBookmarkBody): Promise<ChatChannelBookmarkDto>
	deleteChannelBookmark(id: string): Promise<void>
	getMyChatStatus(): Promise<UserWorkspaceProfileDto>
	updateMyChatStatus(body: UpdateUserStatusBody): Promise<UserWorkspaceProfileDto>
	listWorkspaceAvailability(): Promise<UserAvailabilityDto[]>
	getMyAvailability(): Promise<UserAvailabilityDto>
	updateMyAvailability(body: UpdateMyAvailabilityBody): Promise<UserAvailabilityDto>
	listAvailabilityWindows(): Promise<AvailabilityWindowDto[]>
	createAvailabilityWindow(body: CreateAvailabilityWindowBody): Promise<AvailabilityWindowDto>
	updateAvailabilityWindow(id: string, body: UpdateAvailabilityWindowBody): Promise<AvailabilityWindowDto>
	deleteAvailabilityWindow(id: string): Promise<{ readonly deleted: true }>
	listUserGroups(): Promise<UserGroupDto[]>
	createUserGroup(body: CreateUserGroupBody): Promise<UserGroupDto>
	setUserGroupMembers(
		groupId: string,
		memberIds: readonly string[]
	): Promise<{ readonly memberIds: readonly string[] }>
	listWorkspaceEmojis(): Promise<WorkspaceEmojiDto[]>
	createWorkspaceEmoji(body: CreateWorkspaceEmojiBody): Promise<WorkspaceEmojiDto>
	deleteWorkspaceEmoji(id: string): Promise<void>
	listChannelPolls(channelId: string): Promise<ChatPollDto[]>
	createChatPoll(channelId: string, body: CreatePollBody): Promise<ChatPollDto>
	getChatPoll(pollId: string): Promise<ChatPollDto>
	voteChatPoll(pollId: string, body: VotePollBody): Promise<unknown>
	closeChatPoll(
		pollId: string
	): Promise<{ readonly id: string; readonly status: string; readonly version: number }>
	forwardChatMessage(messageId: string, body: ForwardMessageBody): Promise<ChatMessageDto>
	getChannelCanvas(channelId: string, kind?: 'doc' | 'whiteboard'): Promise<ChatChannelCanvasResponse>
	ensureChannelCanvas(channelId: string, body?: EnsureChannelCanvasBody): Promise<ChatCanvasDto>
	getActiveChannelHuddle(channelId: string): Promise<ChatHuddleSessionDto | null>
	startChatHuddle(channelId: string, tier?: 'voice' | 'video'): Promise<ChatHuddleSessionDto>
	joinChatHuddle(huddleId: string): Promise<ChatHuddleJoinDto>
	endChatHuddle(huddleId: string): Promise<{ readonly id: string; readonly status: string }>
	// Meetings, BYOK, waiting rooms & two-way calendar sync (ADR-0039)
	getMeetingsQuota(): Promise<MeetingQuotaDto>
	getMeetingProviderConfig(): Promise<MeetingProviderConfigDto>
	upsertMeetingProviderConfig(body: UpsertStreamByokBody): Promise<MeetingProviderConfigDto>
	listMeetings(filters?: {
		readonly status?: MeetingStatus | undefined
		readonly kind?: MeetingKind | undefined
		readonly limit?: number | undefined
	}): Promise<MeetingDto[]>
	createMeeting(body: CreateMeetingBody): Promise<MeetingDto>
	listMeetingBoards?(id: string): Promise<readonly MeetingBoardDto[]>
	createMeetingBoard?(id: string, body: CreateMeetingBoardBody): Promise<MeetingBoardDto>
	attachMeetingBoard?(id: string, pageId: string): Promise<MeetingBoardDto>
	detachMeetingBoard?(id: string, pageId: string): Promise<void>
	getMeeting(id: string): Promise<MeetingDto>
	updateMeeting(id: string, body: UpdateMeetingBody): Promise<MeetingDto>
	cancelMeeting(id: string): Promise<{ readonly id: string; readonly status: string }>
	joinMeeting(id: string): Promise<MeetingJoinTokenDto>
	leaveMeeting(id: string): Promise<{ readonly left: boolean; readonly autoEnded: boolean }>
	endMeeting(id: string): Promise<{ readonly id: string; readonly status: string }>
	applyMeetingControl(id: string, body: MeetingControlBody): Promise<{ readonly applied: boolean }>
	listMeetingWaitingRoom(id: string): Promise<MeetingGuestRequestDto[]>
	admitMeetingGuest(id: string, requestId: string): Promise<MeetingGuestRequestDto>
	denyMeetingGuest(id: string, requestId: string): Promise<MeetingGuestRequestDto>
	listMeetingChat(id: string): Promise<MeetingChatMessageDto[]>
	postMeetingChat(
		id: string,
		bodyText: string,
		opts?: { readonly attachmentFileIds?: readonly string[] | undefined }
	): Promise<MeetingChatMessageDto>
	listCalendarConnections(): Promise<CalendarConnectionDto[]>
	startCalendarConnect(
		provider: CalendarProviderKind,
		redirectUri: string
	): Promise<CalendarConnectStartResponseDto>
	completeCalendarConnect(
		provider: CalendarProviderKind,
		code: string,
		state: string
	): Promise<CalendarConnectionDto>
	disconnectCalendarConnection(id: string): Promise<void>
	syncCalendarConnection(id: string): Promise<{ readonly syncedEvents: number }>
	uploadFile(file: File): Promise<FileDto>
	getNotificationPreferences(): Promise<NotificationPreferencesDto>
	updateNotificationPreferences(body: UpdateNotificationPreferencesBody): Promise<NotificationPreferencesDto>
	getEmailStatus(): Promise<EmailPipelineStatusDto>
	sendTestEmail(to?: string): Promise<SendTestEmailResponse>
	createInvitation(body: {
		readonly email: string
		readonly role: 'admin' | 'member' | 'guest'
	}): Promise<CreateInvitationResponse>
	getVapidPublicKey(): Promise<string | null>
	listWebPushSubscriptions(): Promise<WebPushSubscriptionDto[]>
	registerWebPushSubscription(body: CreateWebPushSubscriptionBody): Promise<WebPushSubscriptionDto>
	deleteWebPushSubscription(id: string): Promise<void>
	sendTestWebPush(): Promise<SendTestWebPushResponse>
	listWebhooks(): Promise<WebhookEndpointDto[]>
	createWebhook(body: CreateWebhookBody): Promise<CreateWebhookResponse>
	updateWebhook(
		id: string,
		body: UpdateWebhookBody
	): Promise<{ readonly endpoint: WebhookEndpointDto; readonly signingSecret?: string | undefined }>
	deleteWebhook(id: string): Promise<void>
	listWebhookDeliveries(endpointId: string): Promise<WebhookDeliveryDto[]>
	replayWebhookDelivery(deliveryId: string): Promise<WebhookDeliveryDto>
	listGithubInstallations(): Promise<GithubInstallationDto[]>
	createGithubInstallation(body: CreateGithubInstallationBody): Promise<GithubInstallationDto>
	updateGithubInstallation(id: string, body: UpdateGithubInstallationBody): Promise<GithubInstallationDto>
	deleteGithubInstallation(id: string): Promise<void>
	listTaskGithubLinks(taskId: string): Promise<TaskGithubLinkDto[]>
	createTaskGithubLink(body: CreateTaskGithubLinkBody): Promise<TaskGithubLinkDto>
	deleteTaskGithubLink(id: string): Promise<void>
	retryTaskGithubPush(linkId: string): Promise<TaskGithubLinkDto>
	// M3: connected apps, agent management, API keys, approvals, AI settings
	listConnectedApps(): Promise<AgentPrincipalDto[]>
	revokeConnectedApp(agentId: string): Promise<void>
	listAgents(): Promise<AgentPrincipalDto[]>
	updateAgent(
		id: string,
		body: { readonly name?: string | undefined; readonly status?: 'active' | 'suspended' | undefined }
	): Promise<AgentPrincipalDto>
	revokeAgent(id: string): Promise<void>
	listApiKeys(): Promise<AgentApiKeyDto[]>
	createApiKey(body: CreateApiKeyBody): Promise<CreatedApiKeyDto>
	revokeApiKey(id: string): Promise<void>
	listApprovals(status?: ApprovalStatusFilter): Promise<ListApprovalsResult>
	getApproval(id: string): Promise<AgentApprovalDto>
	decideApproval(
		id: string,
		body: { readonly decision: 'approve' | 'deny'; readonly reason?: string }
	): Promise<DecideApprovalResult>
	getAiSettings(): Promise<AiSettingsResponse>
	updateAiSettings(body: AiSettingsPatch): Promise<AiSettingsResponse>
	upsertAiProvider(body: AiProviderUpsert): Promise<AiProviderDto>
	// M5: shared inbox mail
	listMailAccounts(): Promise<MailAccountDto[]>
	createMailAccount(body: CreateMailAccountBody): Promise<MailAccountDto>
	updateMailAccount(id: string, body: UpdateMailAccountBody): Promise<MailAccountDto>
	deleteMailAccount(id: string): Promise<void>
	verifyMailAccountDomain(
		id: string
	): Promise<{ readonly verified: boolean; readonly missingRecords: readonly string[] }>
	syncMailAccount(id: string): Promise<MailSyncResponseDto>
	getMailOAuthProviders(): Promise<MailOAuthProvidersDto>
	startMailOAuth(provider: MailOAuthProvider, body: StartMailOAuthBody): Promise<StartMailOAuthResponseDto>
	completeMailOAuth(body: CompleteMailOAuthBody): Promise<MailAccountDto>
	listMailIdentities(accountId?: string): Promise<MailIdentityDto[]>
	createMailIdentity(body: CreateMailIdentityBody): Promise<MailIdentityDto>
	listMailInboxes(): Promise<MailInboxDto[]>
	createMailInbox(body: CreateMailInboxBody): Promise<MailInboxDto>
	deleteMailInbox(id: string): Promise<void>
	listMailConversations(filter: {
		readonly inboxId?: string | undefined
		readonly status?: MailConversationStatus | undefined
		readonly assignee?: 'me' | 'unassigned' | string | undefined
		readonly tagId?: string | undefined
		readonly q?: string | undefined
		readonly cursor?: string | undefined
	}): Promise<{ readonly data: MailConversationDto[]; readonly nextCursor: string | null }>
	getMailTimeline(id: string): Promise<MailTimelineDto>
	/** Fetch a remote email image through the authenticated SSRF-safe proxy. */
	fetchMailImage(url: string): Promise<Blob>
	updateMailConversation(id: string, body: UpdateConversationBody): Promise<MailConversationDto>
	createMailNote(conversationId: string, body: CreateMailNoteBody): Promise<MailNoteDto>
	linkMailConversation(id: string, body: LinkConversationBody): Promise<void>
	unlinkMailTask(id: string, taskId: string): Promise<void>
	unlinkMailDoc(id: string, pageId: string): Promise<void>
	convertMailToTask(
		id: string,
		body: ConvertToTaskBody
	): Promise<{ readonly taskId: string; readonly identifier: string }>
	upsertMailDraft(conversationId: string, body: UpsertMailDraftBody): Promise<MailDraftDto>
	updateMailDraft(draftId: string, body: UpsertMailDraftBody): Promise<MailDraftDto>
	issueMailDraftCollabTicket(draftId: string): Promise<CollabTicketResponse>
	sendMailDraft(draftId: string, body: SendMailDraftBody): Promise<MailDraftDto>
	undoMailDraft(draftId: string): Promise<MailDraftDto>
	discardMailDraft(draftId: string): Promise<void>
	// M11: Mail v2 parity
	listMailTags(inboxId?: string): Promise<MailTagDto[]>
	createMailTag(body: MailTagBody): Promise<MailTagDto>
	deleteMailTag(id: string): Promise<void>
	listConversationTags(conversationId: string): Promise<MailTagDto[]>
	setConversationTags(
		conversationId: string,
		body: ConversationTagsBody
	): Promise<{ readonly tagIds: readonly string[] }>
	listMailTemplates(filter?: {
		readonly inboxId?: string | undefined
		readonly personal?: boolean | undefined
	}): Promise<MailTemplateDto[]>
	upsertMailTemplate(body: MailTemplateBody, id?: string): Promise<MailTemplateDto>
	deleteMailTemplate(id: string): Promise<void>
	renderMailTemplate(id: string, body: RenderMailTemplateBody): Promise<RenderedMailTemplateDto>
	listMailMacros(inboxId?: string): Promise<MailMacroDto[]>
	upsertMailMacro(body: MailMacroBody, id?: string): Promise<MailMacroDto>
	deleteMailMacro(id: string): Promise<void>
	applyMailMacro(id: string, body: ApplyMailMacroBody): Promise<{ readonly appliedCount: number }>
	createOutboundConversation(body: CreateOutboundConversationBody): Promise<MailOutboundResultDto>
	forwardConversation(conversationId: string, body: ForwardConversationBody): Promise<MailOutboundResultDto>
	splitConversation(conversationId: string, body: SplitConversationBody): Promise<MailSplitResultDto>
	bulkTriageConversations(body: MailBulkTriageBody): Promise<MailBulkTriageResultDto>
	listContacts(q?: string): Promise<ContactDto[]>
	upsertContact(body: ContactBody, id?: string): Promise<ContactDto>
	listContactOrganizations(): Promise<ContactOrganizationDto[]>
	upsertContactOrganization(body: ContactOrganizationBody, id?: string): Promise<ContactOrganizationDto>
	getMailRoutingConfig(inboxId: string): Promise<MailRoutingConfigDto>
	upsertMailRoutingConfig(inboxId: string, body: MailRoutingConfigBody): Promise<MailRoutingConfigDto>
	routeConversationRoundRobin(conversationId: string): Promise<MailRouteResultDto>
	listMailSlaPolicies(inboxId?: string): Promise<MailSlaPolicyDto[]>
	upsertMailSlaPolicy(body: MailSlaPolicyBody, id?: string): Promise<MailSlaPolicyDto>
	deleteMailSlaPolicy(id: string): Promise<void>
	getMailSlaAnalytics(inboxId?: string): Promise<MailSlaAnalyticsDto>
	requestMailDraftReview(draftId: string, body: RequestDraftReviewBody): Promise<MailDraftDto>
	completeMailDraftReview(draftId: string, body: CompleteDraftReviewBody): Promise<MailDraftDto>
	updateMailInboxSettings(inboxId: string, body: MailInboxSettingsBody): Promise<MailInboxDto>
	assistMailWithAi(body: AiMailAssistRequest): Promise<AiMailAssistResponse>
	assistDocBlockWithAi(body: AiDocBlockAssistRequest): Promise<AiDocBlockAssistResponse>
	getBillingSubscription(): Promise<BillingSummaryResponse>
	createBillingCheckout(body: CreateCheckoutBody): Promise<CheckoutSessionDto>
	createBillingPortal(body: CreateBillingPortalBody): Promise<BillingPortalDto>
	listWorkspaceExports(): Promise<WorkspaceExportDto[]>
	createWorkspaceExport(body?: CreateWorkspaceExportBody): Promise<WorkspaceExportDto>
	getWorkspaceExportDownloadUrl(exportId: string): string
	eraseMyAccount(body: EraseAccountBody): Promise<EraseAccountResponse>
	// M12: AI Assistant v2, Live Agent Run Inspector, SSO/SCIM & Retention Holds
	listAssistantThreads(): Promise<AiAssistantThreadDto[]>
	getAssistantThread(threadId: string): Promise<AiAssistantThreadDetailResponse>
	deleteAssistantThread(threadId: string): Promise<void>
	chatWithAssistant(
		body: AiAssistantChatRequest,
		opts?: {
			readonly onEvent?: (event: string, data: unknown) => void
			readonly signal?: AbortSignal
		}
	): Promise<AiAssistantChatResponse>
	runContextualAi(body: AiContextualActionRequest): Promise<AiContextualActionResponse>
	// Scoped assistance is intentionally separate from the saved workspace-assistant threads.
	getScopedAiAvailability(): Promise<AiScopedAvailabilityResponse>
	runScopedAi(
		body: AiScopedRequest,
		opts?: {
			readonly onEvent?: (event: string, data: unknown) => void
			readonly signal?: AbortSignal
		}
	): Promise<AiScopedResponse>
	getAgentInspector(agentId?: string): Promise<AgentInspectorResponse>
	getAgentAuditExport(opts?: {
		readonly agentId?: string | undefined
		readonly limit?: number | undefined
	}): Promise<AgentAuditExportResponse>
	pauseAgent(id: string): Promise<AgentPrincipalDto>
	resumeAgent(id: string): Promise<AgentPrincipalDto>
	undoAgentAction(undoId: string): Promise<{ readonly undone: boolean }>
	listSsoProviders(): Promise<SsoProviderDto[]>
	upsertSsoProvider(body: UpsertSsoProviderBody): Promise<SsoProviderDto>
	patchSsoProvider(id: string, body: PatchSsoProviderBody): Promise<SsoProviderDto>
	deleteSsoProvider(id: string): Promise<void>
	listScimTokens(): Promise<ScimTokenDto[]>
	createScimToken(body: CreateScimTokenBody): Promise<CreateScimTokenResponse>
	revokeScimToken(id: string): Promise<ScimTokenDto>
	listRetentionHolds(): Promise<RetentionHoldDto[]>
	createRetentionHold(body: CreateRetentionHoldBody): Promise<RetentionHoldDto>
	releaseRetentionHold(id: string): Promise<RetentionHoldDto>
	// M7: triage queue, bulk actions + undo, compound queries, cycles, entity graph
	listTriageQueue(projectId: string, state?: 'pending' | 'snoozed' | 'resolved'): Promise<TaskDto[]>
	triageTask(taskId: string, body: TriageActionBody): Promise<TaskDto>
	getTriageSuggestions(taskId: string): Promise<TriageSuggestionsDto>
	resolveTask(ref: string): Promise<TaskDto | null>
	listTaskTrash(cursor?: string): Promise<TaskTrashPage>
	restoreTask(taskId: string, version: number, idempotencyKey: string): Promise<RestoredTaskDto>
	bulkUpdateTasks(body: BulkTasksBody): Promise<BulkTasksResponse>
	bulkRestoreTasks(body: BulkRestoreBody): Promise<{ readonly restored: number }>
	queryTasks(body: QueryTasksBody): Promise<{
		readonly data: TaskDto[]
		readonly nextCursor: string | null
		readonly hasMore: boolean
	}>
	createCycle(body: CreateCycleBody): Promise<CycleDto>
	// T2 project-first beta
	listArchivedProjects(): Promise<ProjectDto[]>
	patchProject(projectId: string, body: UpdateProjectBody): Promise<ProjectDto>
	setProjectFavorite(projectId: string, favorite: boolean): Promise<{ readonly favorited: boolean }>
	setSavedViewFavorite(viewId: string, favorite: boolean): Promise<{ readonly favorited: boolean }>
	getProjectOverview(projectId: string): Promise<ProjectOverviewDto>
	getProjectAccess(projectId: string): Promise<ProjectAccessDto>
	listProjectLabels(projectId: string): Promise<ProjectLabelLinkDto[]>
	setProjectLabels(
		projectId: string,
		body: SetProjectLabelsBody
	): Promise<{ readonly data: ProjectLabelLinkDto[] }>
	listProjectPages(projectId: string): Promise<ProjectPageSummaryDto[]>
	linkProjectPage(projectId: string, pageId: string, pinned?: boolean): Promise<ProjectPageLinkDto>
	updateProjectPageLink(
		projectId: string,
		pageId: string,
		body: { readonly pinned?: boolean; readonly position?: string }
	): Promise<ProjectPageLinkDto>
	unlinkProjectPage(projectId: string, pageId: string): Promise<void>
	createProjectStatus(projectId: string, body: CreateStatusBody): Promise<ProjectStatusDto>
	updateProjectStatus(statusId: string, body: UpdateStatusBody): Promise<ProjectStatusDto>
	retireProjectStatus(statusId: string, body: RetireStatusBody): Promise<RetireStatusResponse>
	createLabel(body: CreateLabelBody): Promise<LabelDto>
	updateLabel(labelId: string, body: UpdateLabelBody): Promise<LabelDto>
	deleteLabel(labelId: string): Promise<void>
	updateSavedView(viewId: string, body: UpdateSavedViewBody): Promise<SavedViewDto>
	deleteSavedView(viewId: string): Promise<void>
	updateCycle(cycleId: string, body: UpdateCycleBody): Promise<CycleDto>
	previewCycleCompletion(
		cycleId: string,
		rolloverMode?: CycleAutoRolloverMode
	): Promise<CycleCompletionPreviewDto>
	completeCycle(cycleId: string, body: CycleCompleteBody): Promise<CycleCompletionResultDto>
	listCycleSnapshots(cycleId: string): Promise<CycleDailySnapshotDto[]>
	listEntityLinks(type: EntityType, id: string): Promise<EntityLinkDto[]>
	createEntityLink(body: CreateEntityLinkBody): Promise<EntityLinkDto>
	deleteEntityLink(linkId: string): Promise<void>
	peekEntity(type: EntityType, id: string): Promise<PeekCardDto | null>
	// M9: teamspaces, synced blocks, suggestions, verification, publishing, rich exports, bookmarks, buttons & graph
	listTeamspaces(): Promise<TeamspaceDto[]>
	createTeamspace(body: CreateTeamspaceBody): Promise<TeamspaceDto>
	updateTeamspace(id: string, body: UpdateTeamspaceBody): Promise<TeamspaceDto>
	archiveTeamspace(id: string, version?: number): Promise<void>
	listTeamspaceMembers(id: string): Promise<TeamspaceMemberDto[]>
	addTeamspaceMember(id: string, body: AddTeamspaceMemberBody): Promise<TeamspaceMemberDto>
	removeTeamspaceMember(id: string, userId: string): Promise<void>
	listSyncedBlocks(): Promise<DocSyncedBlockDto[]>
	createSyncedBlock(body: CreateSyncedBlockBody): Promise<DocSyncedBlockDto>
	getSyncedBlock(id: string): Promise<DocSyncedBlockDto>
	updateSyncedBlock(id: string, body: UpdateSyncedBlockBody): Promise<DocSyncedBlockDto>
	issueSyncedBlockCollabTicket(id: string): Promise<CollabTicketResponse>
	listDocSuggestions(pageId: string): Promise<DocSuggestionDto[]>
	proposeDocSuggestion(pageId: string, body: ProposeDocSuggestionBody): Promise<DocSuggestionDto>
	decideDocSuggestion(
		pageId: string,
		groupId: string,
		decision: 'accept' | 'reject'
	): Promise<DocSuggestionDto>
	decideAllDocSuggestions(
		pageId: string,
		decision: 'accept' | 'reject'
	): Promise<{ readonly updatedCount: number }>
	getDocVerification(pageId: string): Promise<DocVerificationDto | null>
	setDocVerification(pageId: string, body: SetDocVerificationBody): Promise<DocVerificationDto>
	clearDocVerification(pageId: string): Promise<void>
	getDocPublicShare(pageId: string): Promise<DocPublicShareDto | null>
	upsertDocPublicShare(pageId: string, body: UpsertDocPublicShareBody): Promise<DocPublicShareDto>
	revokeDocPublicShare(pageId: string): Promise<void>
	exportDocHtml(pageId: string, print?: boolean): Promise<DocExportHtmlResponse>
	exportDocDocx?(pageId: string): Promise<Blob>
	exportDocZip(
		pageId: string,
		includeChildrenOrOpts?: boolean | { readonly includeChildren?: boolean; readonly includeAssets?: boolean }
	): Promise<Blob>
	unfurlBookmark(url: string): Promise<BookmarkMetadataDto>
	triggerDocButton(pageId: string, body: DocButtonTriggerBody): Promise<void>
	getKnowledgeGraph(teamspaceId?: string): Promise<KnowledgeGraphResponse>
	// M10: structured document database discovery, import/export + row-page allocation. Row/property CRUD goes through HuriroSyncEngine.
	listDocDatabases?(): Promise<DocDatabaseDto[]>
	getDocDatabaseDetail?(databaseId: string): Promise<DocDatabaseDetailDto>
	importDocDatabaseRows(
		databaseId: string,
		body: ImportDocDatabaseRowsBody
	): Promise<ImportDocDatabaseRowsResultDto>
	exportDocDatabaseRows(databaseId: string, format: 'csv' | 'json', viewId?: string): Promise<string>
	ensureDocDatabaseRowPage(
		databaseId: string,
		rowId: string
	): Promise<{ readonly pageId: string; readonly created: boolean }>
	getBillingQuote?(item: string, countryCode: string): Promise<BillingLocalQuoteDto>
	getFlutterwaveIntent?(intentId: string): Promise<FlutterwavePaymentIntentDto>
	verifyFlutterwaveIntent?(intentId: string): Promise<VerifyFlutterwaveIntentResponse>
	testAiProvider?(body: TestAiProviderBody): Promise<TestAiProviderResponse>
	deleteAiProvider?(id: string): Promise<void>
	getAiCredits?(): Promise<AiCreditsSummaryDto>
	upsertAiMemberCap?(userId: string, body: UpsertAiMemberCapBody): Promise<AiMemberCapDto>
	deleteAiMemberCap?(userId: string): Promise<void>
	listInvitations?(): Promise<WorkspaceInvitationSummary[]>
	revokeInvitation?(invitationId: string): Promise<{ readonly revoked: boolean; readonly id: string }>
	updateMemberStatus?(
		userId: string,
		status: 'active' | 'suspended'
	): Promise<{ readonly userId: string; readonly status: 'active' | 'suspended' }>
	removeMember?(userId: string): Promise<{ readonly removed: boolean; readonly userId: string }>
	getMyProfile?(): Promise<UserProfileDto>
	updateMyProfile?(body: UpdateMyProfileBody): Promise<UserProfileDto>
	uploadMyAvatar?(file: Blob | ArrayBuffer | Uint8Array, contentType?: string): Promise<UserProfileDto>
	deleteMyAvatar?(): Promise<UserProfileDto>
}

export interface CreateInvitationResponse {
	readonly id: string
	readonly token: string
	/** true when an existing pending invite was renewed (token rotated) instead of freshly created. */
	readonly resent: boolean
	/** Delivery outcome of the invitation email: sent, skipped because no provider is
	 * configured, or attempted but failed (detail is in server logs, never on the wire). */
	readonly emailStatus: 'sent' | 'not_configured' | 'failed'
	readonly emailProvider: string
}

/** Workspace membership summary as returned by GET /api/v1/workspaces/current. */
export interface WorkspaceMembershipSummary {
	readonly id: string
	readonly slug: string
	readonly name: string
	readonly roleKey: string
}

export interface BootstrappedWorkspace {
	readonly engine: HuriroSyncEngine
	readonly api: TaskApiBridge
	readonly workspaceId: string
	readonly workspaceName: string
	readonly currentUserId: string
	readonly userDisplayName: string
	readonly userAvatarUrl?: string | null | undefined
	readonly isPreview: boolean
	readonly mode: 'selfhost' | 'cloud'
	/** All active memberships of the signed-in user — powers the sidebar switcher. */
	readonly workspaces: readonly WorkspaceMembershipSummary[]
	/** Server-computed `workspace_creation` policy — hides the create affordance when restricted. */
	readonly canCreateWorkspace: boolean
}

/** Gate rendered instead of a workspace when the api requires a session first. */
export interface AuthRequired {
	readonly kind: 'auth'
	readonly needsSetup: boolean
	readonly socialProviders: readonly SocialProviderId[]
	readonly authError?: string | undefined
}

/** Gate rendered when a signed-in user does not belong to any workspace yet. */
export interface OnboardingRequired {
	readonly kind: 'onboarding'
	readonly needsSetup: boolean
	readonly canCreateWorkspace: boolean
	readonly user: {
		readonly id: string
		readonly email: string
		readonly name: string
	}
}

export type BootResult = BootstrappedWorkspace | AuthRequired | OnboardingRequired

export function isAuthRequired(result: BootResult): result is AuthRequired {
	return (result as AuthRequired).kind === 'auth'
}

export function isOnboardingRequired(result: BootResult): result is OnboardingRequired {
	return (result as OnboardingRequired).kind === 'onboarding'
}

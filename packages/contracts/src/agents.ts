/**
 * Agent surface wire contract (§13.1a–13.4): agent principals, approvals,
 * tool-call inputs/results for the REST `/api/v1/agent/*` surface. The
 * `packages/agent-tools` registry references these schemas so one shape
 * serves REST, OpenAPI, MCP and the CLI.
 */
import { type Static, Type } from 'typebox'
import { PaginationQuery } from './pagination'
import { unionOf } from './union'
import { BoardBackgroundKind, BoardOp } from './whiteboard'

// ---------- agent principals ----------

export const AGENT_PRINCIPAL_STATUSES = ['active', 'suspended', 'revoked'] as const
export const AgentPrincipalStatus = unionOf(AGENT_PRINCIPAL_STATUSES)
export type AgentPrincipalStatus = Static<typeof AgentPrincipalStatus>

export const AGENT_PRINCIPAL_KINDS = ['external_mcp', 'builtin_assistant', 'automation'] as const
export const AgentPrincipalKind = unionOf(AGENT_PRINCIPAL_KINDS)
export type AgentPrincipalKind = Static<typeof AgentPrincipalKind>

export const AgentPrincipalDto = Type.Object(
	{
		id: Type.String({ format: 'uuid' }),
		workspaceId: Type.String({ format: 'uuid' }),
		kind: AgentPrincipalKind,
		name: Type.String(),
		ownerUserId: Type.String({ format: 'uuid' }),
		oauthClientId: Type.Union([Type.String(), Type.Null()]),
		scopeCeiling: Type.Array(Type.String()),
		tierOverrides: Type.Record(Type.String(), Type.String()),
		requireApprovalAllWrites: Type.Boolean(),
		status: AgentPrincipalStatus,
		lastActiveAt: Type.Union([Type.String({ format: 'date-time' }), Type.Null()]),
		createdAt: Type.String({ format: 'date-time' })
	},
	{ $id: 'AgentPrincipalDto', additionalProperties: false }
)
export type AgentPrincipalDto = Static<typeof AgentPrincipalDto>

export const ConnectAgentBody = Type.Object(
	{
		clientId: Type.String({ minLength: 1 }),
		name: Type.String({ minLength: 1, maxLength: 200 }),
		kind: Type.Optional(AgentPrincipalKind),
		scopes: Type.Array(Type.String(), {
			description: 'Requested agent scopes (§13.3); intersected with AGENT_SCOPES'
		})
	},
	{ $id: 'ConnectAgentBody', additionalProperties: false }
)
export type ConnectAgentBody = Static<typeof ConnectAgentBody>

export const CreateAgentBody = Type.Object(
	{
		ownerUserId: Type.Optional(Type.String({ format: 'uuid' })),
		name: Type.String({ minLength: 1, maxLength: 200 }),
		kind: AgentPrincipalKind,
		scopes: Type.Array(Type.String())
	},
	{ $id: 'CreateAgentBody', additionalProperties: false }
)
export type CreateAgentBody = Static<typeof CreateAgentBody>

export const UpdateAgentBody = Type.Partial(
	Type.Object({
		name: Type.String({ minLength: 1, maxLength: 200 }),
		status: Type.Union([Type.Literal('active'), Type.Literal('suspended')], {
			description: 'suspend/resume; revoke is DELETE'
		}),
		tierOverrides: Type.Record(
			Type.String({ description: 'tool name' }),
			Type.Union([Type.Literal('R0'), Type.Literal('R1'), Type.Literal('R2')], {
				description: 'raise-only tier override per tool'
			})
		),
		requireApprovalAllWrites: Type.Boolean()
	}),
	{ $id: 'UpdateAgentBody', additionalProperties: false }
)
export type UpdateAgentBody = Static<typeof UpdateAgentBody>

export const AgentIdParam = Type.Object(
	{ id: Type.String({ format: 'uuid' }) },
	{ additionalProperties: false }
)

// ---------- approvals ----------

export const APPROVAL_STATUSES = [
	'pending',
	'approved',
	'denied',
	'expired',
	'executing',
	'executed',
	'failed'
] as const
export const ApprovalStatus = unionOf(APPROVAL_STATUSES)
export type ApprovalStatus = Static<typeof ApprovalStatus>

export const AgentApprovalDto = Type.Object(
	{
		id: Type.String({ format: 'uuid' }),
		workspaceId: Type.String({ format: 'uuid' }),
		agentId: Type.String({ format: 'uuid' }),
		agentName: Type.String(),
		ownerUserId: Type.String({ format: 'uuid' }),
		tool: Type.String(),
		argsHash: Type.String(),
		tokenScopes: Type.Array(Type.String()),
		previewMd: Type.String(),
		tier: Type.String(),
		status: ApprovalStatus,
		decidedBy: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
		decidedAt: Type.Union([Type.String({ format: 'date-time' }), Type.Null()]),
		decisionReason: Type.Union([Type.String(), Type.Null()]),
		expiresAt: Type.String({ format: 'date-time' }),
		errorCode: Type.Union([Type.String(), Type.Null()]),
		createdAt: Type.String({ format: 'date-time' })
	},
	{ $id: 'AgentApprovalDto', additionalProperties: false }
)
export type AgentApprovalDto = Static<typeof AgentApprovalDto>

export const ListApprovalsQuery = Type.Object(
	{
		status: Type.Optional(ApprovalStatus),
		limit: PaginationQuery.properties.limit,
		cursor: PaginationQuery.properties.cursor
	},
	{ additionalProperties: false }
)
export type ListApprovalsQuery = Static<typeof ListApprovalsQuery>

export const DecideApprovalBody = Type.Object(
	{
		decision: Type.Union([Type.Literal('approve'), Type.Literal('deny')]),
		reason: Type.Optional(Type.String({ maxLength: 2000 }))
	},
	{ $id: 'DecideApprovalBody', additionalProperties: false }
)
export type DecideApprovalBody = Static<typeof DecideApprovalBody>

export const DecideApprovalResult = Type.Object(
	{
		status: ApprovalStatus,
		/** Executed result payload, or the failure error code when status='failed'. */
		executionResult: Type.Optional(Type.Unknown())
	},
	{ $id: 'DecideApprovalResult', additionalProperties: false }
)
export type DecideApprovalResult = Static<typeof DecideApprovalResult>

// ---------- tool calls & results ----------

export const TOOL_CALL_OUTCOMES = [
	'ok',
	'denied',
	'error',
	'needs_confirmation',
	'approval_required',
	'rate_limited'
] as const
export const ToolCallOutcome = unionOf(TOOL_CALL_OUTCOMES)
export type ToolCallOutcome = Static<typeof ToolCallOutcome>

/** A tool result carries structured data plus a sanitized Markdown rendering (§13.6). */
export const ToolResult = Type.Object(
	{
		data: Type.Unknown({ description: 'Structured result (tool-specific output schema)' }),
		markdown: Type.String({ description: 'Sanitized Markdown rendering; untrusted text delimited' }),
		trust: Type.Union([Type.Literal('trusted'), Type.Literal('untrusted')], {
			description: '"untrusted" when the result embeds user-authored text (§13.6)'
		}),
		nextCursor: Type.Optional(Type.Union([Type.String(), Type.Null()])),
		undoId: Type.Optional(Type.String({ format: 'uuid' }))
	},
	{ $id: 'ToolResult', additionalProperties: false }
)
export type ToolResult = Static<typeof ToolResult>

export const AgentToolCallDto = Type.Object(
	{
		id: Type.String({ format: 'uuid' }),
		tool: Type.String(),
		tier: Type.String(),
		status: ToolCallOutcome,
		errorCode: Type.Union([Type.String(), Type.Null()]),
		approvalId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
		durationMs: Type.Integer(),
		createdAt: Type.String({ format: 'date-time' })
	},
	{ $id: 'AgentToolCallDto', additionalProperties: false }
)
export type AgentToolCallDto = Static<typeof AgentToolCallDto>

export const AgentActivityDto = Type.Object(
	{
		kind: Type.Union([Type.Literal('tool_call'), Type.Literal('status_report'), Type.Literal('undo')]),
		id: Type.String({ format: 'uuid' }),
		createdAt: Type.String({ format: 'date-time' }),
		summary: Type.String(),
		detail: Type.Record(Type.String(), Type.Unknown())
	},
	{ $id: 'AgentActivityDto', additionalProperties: false }
)
export type AgentActivityDto = Static<typeof AgentActivityDto>

export const ListAgentActivityQuery = Type.Object(
	{
		limit: PaginationQuery.properties.limit,
		cursor: PaginationQuery.properties.cursor
	},
	{ additionalProperties: false }
)
export type ListAgentActivityQuery = Static<typeof ListAgentActivityQuery>

// ---------- per-tool input schemas (§13.4) ----------

export const Uuid = Type.String({ format: 'uuid' })

/** tasks.search */
export const TasksSearchInput = Type.Object(
	{
		query: Type.Optional(Type.String({ maxLength: 500 })),
		projectId: Type.Optional(Uuid),
		assigneeId: Type.Optional(Uuid),
		statusId: Type.Optional(Uuid),
		limit: PaginationQuery.properties.limit,
		cursor: PaginationQuery.properties.cursor
	},
	{ $id: 'TasksSearchInput', additionalProperties: false }
)
export type TasksSearchInput = Static<typeof TasksSearchInput>

/** tasks.get — accepts a UUID or a human identifier like "ENG-142" (§13.1a). */
export const TasksGetInput = Type.Object(
	{ task: Type.String({ minLength: 1, maxLength: 64 }) },
	{ $id: 'TasksGetInput', additionalProperties: false }
)
export type TasksGetInput = Static<typeof TasksGetInput>

/** tasks.my_queue — tasks assigned to this agent principal, excluding done. */
export const TasksMyQueueInput = Type.Object(
	{
		projectId: Type.Optional(Uuid),
		limit: PaginationQuery.properties.limit,
		cursor: PaginationQuery.properties.cursor
	},
	{ $id: 'TasksMyQueueInput', additionalProperties: false }
)
export type TasksMyQueueInput = Static<typeof TasksMyQueueInput>

export const TasksCreateInput = Type.Object(
	{
		projectId: Uuid,
		title: Type.String({ minLength: 1, maxLength: 500 }),
		description: Type.Optional(Type.String({ maxLength: 100_000 })),
		statusId: Type.Optional(Uuid),
		priority: Type.Optional(Type.Integer({ minimum: 0, maximum: 4 })),
		assigneeId: Type.Optional(Uuid),
		assigneeType: Type.Optional(Type.Union([Type.Literal('user'), Type.Literal('agent')])),
		labelIds: Type.Optional(Type.Array(Uuid)),
		parentId: Type.Optional(Uuid)
	},
	{ $id: 'TasksCreateInput', additionalProperties: false }
)
export type TasksCreateInput = Static<typeof TasksCreateInput>

export const TasksUpdateInput = Type.Object(
	{
		task: Type.String({ minLength: 1, maxLength: 64, description: 'UUID or identifier (ENG-142)' }),
		title: Type.Optional(Type.String({ minLength: 1, maxLength: 500 })),
		description: Type.Optional(Type.String({ maxLength: 100_000 })),
		statusId: Type.Optional(Uuid),
		priority: Type.Optional(Type.Integer({ minimum: 0, maximum: 4 })),
		assigneeId: Type.Optional(Type.Union([Uuid, Type.Null()])),
		assigneeType: Type.Optional(Type.Union([Type.Literal('user'), Type.Literal('agent'), Type.Null()]))
	},
	{ $id: 'TasksUpdateInput', additionalProperties: false }
)
export type TasksUpdateInput = Static<typeof TasksUpdateInput>

export const TasksCommentInput = Type.Object(
	{
		task: Type.String({ minLength: 1, maxLength: 64 }),
		body: Type.String({ minLength: 1, maxLength: 50_000 })
	},
	{ $id: 'TasksCommentInput', additionalProperties: false }
)
export type TasksCommentInput = Static<typeof TasksCommentInput>

export const AGENT_REPORT_STATES = ['working', 'needs_input', 'done', 'failed'] as const
export const AgentReportState = unionOf(AGENT_REPORT_STATES)
export type AgentReportState = Static<typeof AgentReportState>

export const TasksReportStatusInput = Type.Object(
	{
		task: Type.String({ minLength: 1, maxLength: 64 }),
		state: AgentReportState,
		message: Type.String({ minLength: 1, maxLength: 10_000 }),
		links: Type.Optional(Type.Array(Type.String({ format: 'uri' }), { maxItems: 20 }))
	},
	{ $id: 'TasksReportStatusInput', additionalProperties: false }
)
export type TasksReportStatusInput = Static<typeof TasksReportStatusInput>

/** tasks.bulk_update — same patch applied to up to 200 tasks (§13.5 R2). */
export const TasksBulkUpdateInput = Type.Object(
	{
		tasks: Type.Array(Type.String({ minLength: 1, maxLength: 64 }), {
			minItems: 1,
			maxItems: 200,
			description: 'UUIDs or identifiers; >20 requires human approval (R2)'
		}),
		statusId: Type.Optional(Uuid),
		priority: Type.Optional(Type.Integer({ minimum: 0, maximum: 4 })),
		assigneeId: Type.Optional(Type.Union([Uuid, Type.Null()])),
		assigneeType: Type.Optional(Type.Union([Type.Literal('user'), Type.Literal('agent'), Type.Null()]))
	},
	{ $id: 'TasksBulkUpdateInput', additionalProperties: false }
)
export type TasksBulkUpdateInput = Static<typeof TasksBulkUpdateInput>

export const DocsSearchInput = Type.Object(
	{
		query: Type.String({ minLength: 1, maxLength: 500 }),
		limit: PaginationQuery.properties.limit,
		cursor: PaginationQuery.properties.cursor
	},
	{ $id: 'DocsSearchInput', additionalProperties: false }
)
export type DocsSearchInput = Static<typeof DocsSearchInput>

export const DocsGetInput = Type.Object(
	{ page: Type.String({ minLength: 1, maxLength: 200, description: 'Page UUID or slug' }) },
	{ $id: 'DocsGetInput', additionalProperties: false }
)
export type DocsGetInput = Static<typeof DocsGetInput>

export const DocsAppendInput = Type.Object(
	{
		page: Type.String({ minLength: 1, maxLength: 200 }),
		markdown: Type.String({ minLength: 1, maxLength: 200_000 })
	},
	{ $id: 'DocsAppendInput', additionalProperties: false }
)
export type DocsAppendInput = Static<typeof DocsAppendInput>

export const DocsCreateInput = Type.Object(
	{
		title: Type.String({ minLength: 1, maxLength: 500 }),
		parentId: Type.Optional(Uuid),
		markdown: Type.Optional(Type.String({ maxLength: 200_000 }))
	},
	{ $id: 'DocsCreateInput', additionalProperties: false }
)
export type DocsCreateInput = Static<typeof DocsCreateInput>

export const ChatReadThreadInput = Type.Object(
	{ parentMessageId: Uuid },
	{ $id: 'ChatReadThreadInput', additionalProperties: false }
)
export type ChatReadThreadInput = Static<typeof ChatReadThreadInput>

export const SearchUnifiedInput = Type.Object(
	{
		query: Type.String({ minLength: 1, maxLength: 500 }),
		limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100, default: 20 }))
	},
	{ $id: 'SearchUnifiedInput', additionalProperties: false }
)
export type SearchUnifiedInput = Static<typeof SearchUnifiedInput>

export const ApprovalsStatusInput = Type.Object(
	{ approvalId: Uuid },
	{ $id: 'ApprovalsStatusInput', additionalProperties: false }
)
export type ApprovalsStatusInput = Static<typeof ApprovalsStatusInput>

export const WorkspaceDescribeInput = Type.Object(
	{},
	{ $id: 'WorkspaceDescribeInput', additionalProperties: false }
)
export type WorkspaceDescribeInput = Static<typeof WorkspaceDescribeInput>

// ---------- V2 agent tool inputs (§7.3) ----------

export const TasksTriageToolInput = Type.Object(
	{
		task: Type.String({ minLength: 1, maxLength: 64, description: 'UUID or identifier (ENG-142)' }),
		action: Type.Union([
			Type.Literal('accept'),
			Type.Literal('snooze'),
			Type.Literal('decline'),
			Type.Literal('merge')
		]),
		statusId: Type.Optional(Uuid),
		assigneeId: Type.Optional(Type.Union([Uuid, Type.Null()])),
		priority: Type.Optional(Type.Integer({ minimum: 0, maximum: 4 })),
		until: Type.Optional(Type.String({ format: 'date-time' })),
		reason: Type.Optional(Type.String({ minLength: 1, maxLength: 500 })),
		duplicateOfTaskId: Type.Optional(Uuid),
		version: Type.Optional(Type.Integer({ minimum: 1 }))
	},
	{ $id: 'TasksTriageToolInput', additionalProperties: false }
)
export type TasksTriageToolInput = Static<typeof TasksTriageToolInput>

export const TasksListCyclesToolInput = Type.Object(
	{
		projectId: Uuid,
		includeSnapshots: Type.Optional(Type.Boolean())
	},
	{ $id: 'TasksListCyclesToolInput', additionalProperties: false }
)
export type TasksListCyclesToolInput = Static<typeof TasksListCyclesToolInput>

export const TasksManageMilestonesToolInput = Type.Object(
	{
		operation: Type.Union([Type.Literal('list'), Type.Literal('create'), Type.Literal('update')]),
		projectId: Uuid,
		milestoneId: Type.Optional(Uuid),
		name: Type.Optional(Type.String({ minLength: 1, maxLength: 160 })),
		description: Type.Optional(Type.String({ maxLength: 5000 })),
		targetDate: Type.Optional(Type.Union([Type.String({ minLength: 8, maxLength: 32 }), Type.Null()])),
		status: Type.Optional(
			Type.Union([Type.Literal('planned'), Type.Literal('completed'), Type.Literal('missed')])
		),
		version: Type.Optional(Type.Integer({ minimum: 1 }))
	},
	{ $id: 'TasksManageMilestonesToolInput', additionalProperties: false }
)
export type TasksManageMilestonesToolInput = Static<typeof TasksManageMilestonesToolInput>

export const DocsQueryDatabaseToolInput = Type.Object(
	{
		databaseId: Uuid,
		query: Type.Optional(Type.String({ maxLength: 200 })),
		limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
		cursor: Type.Optional(Type.String())
	},
	{ $id: 'DocsQueryDatabaseToolInput', additionalProperties: false }
)
export type DocsQueryDatabaseToolInput = Static<typeof DocsQueryDatabaseToolInput>

export const DocsCreateDbRowToolInput = Type.Object(
	{
		databaseId: Uuid,
		title: Type.Optional(Type.String({ maxLength: 500 })),
		cells: Type.Optional(Type.Record(Type.String({ format: 'uuid' }), Type.Unknown()))
	},
	{ $id: 'DocsCreateDbRowToolInput', additionalProperties: false }
)
export type DocsCreateDbRowToolInput = Static<typeof DocsCreateDbRowToolInput>

export const DocsUpdateDbRowToolInput = Type.Object(
	{
		databaseId: Uuid,
		rowId: Uuid,
		title: Type.Optional(Type.String({ maxLength: 500 })),
		archived: Type.Optional(Type.Boolean()),
		cells: Type.Optional(Type.Record(Type.String({ format: 'uuid' }), Type.Unknown())),
		version: Type.Optional(Type.Integer({ minimum: 1 }))
	},
	{ $id: 'DocsUpdateDbRowToolInput', additionalProperties: false }
)
export type DocsUpdateDbRowToolInput = Static<typeof DocsUpdateDbRowToolInput>

export const DocsProposeSuggestionToolInput = Type.Object(
	{
		page: Type.String({ minLength: 1, maxLength: 200, description: 'Page UUID or slug' }),
		kind: Type.Union([Type.Literal('insert'), Type.Literal('delete'), Type.Literal('replace')]),
		anchorBlockId: Type.Optional(Type.Union([Type.String({ maxLength: 120 }), Type.Null()])),
		targetText: Type.Optional(Type.String({ maxLength: 2000 })),
		replacementText: Type.Optional(Type.String({ maxLength: 8000 }))
	},
	{ $id: 'DocsProposeSuggestionToolInput', additionalProperties: false }
)
export type DocsProposeSuggestionToolInput = Static<typeof DocsProposeSuggestionToolInput>

export const ChatListChannelsToolInput = Type.Object(
	{
		kind: Type.Optional(Type.Union([Type.Literal('public'), Type.Literal('private'), Type.Literal('dm')])),
		limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 }))
	},
	{ $id: 'ChatListChannelsToolInput', additionalProperties: false }
)
export type ChatListChannelsToolInput = Static<typeof ChatListChannelsToolInput>

export const ChatSearchToolInput = Type.Object(
	{
		query: Type.String({ minLength: 1, maxLength: 500 }),
		channelId: Type.Optional(Uuid),
		limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 50 }))
	},
	{ $id: 'ChatSearchToolInput', additionalProperties: false }
)
export type ChatSearchToolInput = Static<typeof ChatSearchToolInput>

export const ChatPostMessageToolInput = Type.Object(
	{
		channelId: Uuid,
		bodyText: Type.String({ minLength: 1, maxLength: 40_000 }),
		parentMessageId: Type.Optional(Uuid),
		replyBroadcast: Type.Optional(Type.Boolean())
	},
	{ $id: 'ChatPostMessageToolInput', additionalProperties: false }
)
export type ChatPostMessageToolInput = Static<typeof ChatPostMessageToolInput>

export const MailSearchToolInput = Type.Object(
	{
		query: Type.Optional(Type.String({ maxLength: 500 })),
		inboxId: Type.Optional(Uuid),
		status: Type.Optional(
			Type.Union([Type.Literal('open'), Type.Literal('snoozed'), Type.Literal('closed')])
		),
		limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 50 })),
		cursor: Type.Optional(Type.String())
	},
	{ $id: 'MailSearchToolInput', additionalProperties: false }
)
export type MailSearchToolInput = Static<typeof MailSearchToolInput>

export const MailGetThreadToolInput = Type.Object(
	{
		conversationId: Uuid
	},
	{ $id: 'MailGetThreadToolInput', additionalProperties: false }
)
export type MailGetThreadToolInput = Static<typeof MailGetThreadToolInput>

export const MailDraftReplyToolInput = Type.Object(
	{
		conversationId: Uuid,
		bodyText: Type.String({ minLength: 1, maxLength: 100_000 }),
		subject: Type.Optional(Type.String({ maxLength: 500 }))
	},
	{ $id: 'MailDraftReplyToolInput', additionalProperties: false }
)
export type MailDraftReplyToolInput = Static<typeof MailDraftReplyToolInput>

export const MailAddNoteToolInput = Type.Object(
	{
		conversationId: Uuid,
		bodyText: Type.String({ minLength: 1, maxLength: 50_000 })
	},
	{ $id: 'MailAddNoteToolInput', additionalProperties: false }
)
export type MailAddNoteToolInput = Static<typeof MailAddNoteToolInput>

export const MailTagToolInput = Type.Object(
	{
		conversationId: Uuid,
		tagIds: Type.Array(Uuid, { maxItems: 50 })
	},
	{ $id: 'MailTagToolInput', additionalProperties: false }
)
export type MailTagToolInput = Static<typeof MailTagToolInput>

export const AutomationsListToolInput = Type.Object(
	{
		enabled: Type.Optional(Type.Boolean())
	},
	{ $id: 'AutomationsListToolInput', additionalProperties: false }
)
export type AutomationsListToolInput = Static<typeof AutomationsListToolInput>

export const AutomationsSimulateToolInput = Type.Object(
	{
		ruleId: Uuid,
		eventType: Type.Optional(Type.String({ minLength: 1, maxLength: 120 })),
		payload: Type.Optional(Type.Record(Type.String(), Type.Unknown()))
	},
	{ $id: 'AutomationsSimulateToolInput', additionalProperties: false }
)
export type AutomationsSimulateToolInput = Static<typeof AutomationsSimulateToolInput>

export const GraphGetLinksToolInput = Type.Object(
	{
		entityType: Type.Union([
			Type.Literal('task'),
			Type.Literal('doc_page'),
			Type.Literal('doc_database_row'),
			Type.Literal('chat_message'),
			Type.Literal('mail_conversation'),
			Type.Literal('contact_org'),
			Type.Literal('vcs_pr')
		]),
		entityId: Uuid
	},
	{ $id: 'GraphGetLinksToolInput', additionalProperties: false }
)
export type GraphGetLinksToolInput = Static<typeof GraphGetLinksToolInput>

export const MeetingsListToolInput = Type.Object(
	{
		status: Type.Optional(
			Type.Union([
				Type.Literal('scheduled'),
				Type.Literal('active'),
				Type.Literal('ended'),
				Type.Literal('canceled')
			])
		),
		kind: Type.Optional(
			Type.Union([Type.Literal('huddle'), Type.Literal('instant'), Type.Literal('scheduled')])
		),
		limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 50 }))
	},
	{ $id: 'MeetingsListToolInput', additionalProperties: false }
)
export type MeetingsListToolInput = Static<typeof MeetingsListToolInput>

export const MeetingsGetToolInput = Type.Object(
	{ meetingId: Uuid },
	{ $id: 'MeetingsGetToolInput', additionalProperties: false }
)
export type MeetingsGetToolInput = Static<typeof MeetingsGetToolInput>

export const MeetingsScheduleToolInput = Type.Object(
	{
		title: Type.String({ minLength: 1, maxLength: 200 }),
		tier: Type.Optional(Type.Union([Type.Literal('voice'), Type.Literal('video')])),
		scheduledStartAt: Type.String(),
		scheduledEndAt: Type.Optional(Type.String()),
		timezone: Type.Optional(Type.String({ minLength: 1, maxLength: 80 })),
		description: Type.Optional(Type.String({ maxLength: 4000 })),
		allowExternalGuests: Type.Optional(Type.Boolean()),
		participantUserIds: Type.Optional(Type.Array(Uuid, { maxItems: 50 })),
		externalInvitees: Type.Optional(
			Type.Array(
				Type.Object({
					email: Type.String({ format: 'email' }),
					name: Type.Optional(Type.String({ minLength: 1, maxLength: 120 }))
				}),
				{ maxItems: 25 }
			)
		)
	},
	{ $id: 'MeetingsScheduleToolInput', additionalProperties: false }
)
export type MeetingsScheduleToolInput = Static<typeof MeetingsScheduleToolInput>

export const MeetingsUpdateToolInput = Type.Object(
	{
		meetingId: Uuid,
		title: Type.Optional(Type.String({ minLength: 1, maxLength: 200 })),
		scheduledStartAt: Type.Optional(Type.String()),
		scheduledEndAt: Type.Optional(Type.String()),
		description: Type.Optional(Type.String({ maxLength: 4000 }))
	},
	{ $id: 'MeetingsUpdateToolInput', additionalProperties: false }
)
export type MeetingsUpdateToolInput = Static<typeof MeetingsUpdateToolInput>

export const MeetingsCancelToolInput = Type.Object(
	{ meetingId: Uuid },
	{ $id: 'MeetingsCancelToolInput', additionalProperties: false }
)
export type MeetingsCancelToolInput = Static<typeof MeetingsCancelToolInput>

export const MeetingsCalendarStatusToolInput = Type.Object(
	{},
	{ $id: 'MeetingsCalendarStatusToolInput', additionalProperties: false }
)
export type MeetingsCalendarStatusToolInput = Static<typeof MeetingsCalendarStatusToolInput>

// ---------- Live Agent Run Inspector (§7.3) ----------

export const AgentRunSummaryDto = Type.Object(
	{
		id: Type.String({ format: 'uuid' }),
		runType: Type.String(),
		model: Type.Union([Type.String(), Type.Null()]),
		modelTier: Type.Union([Type.String(), Type.Null()]),
		userId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
		tokensIn: Type.Union([Type.Integer(), Type.Null()]),
		tokensOut: Type.Union([Type.Integer(), Type.Null()]),
		latencyMs: Type.Union([Type.Integer(), Type.Null()]),
		outcome: Type.String(),
		errorCode: Type.Union([Type.String(), Type.Null()]),
		creditsCharged: Type.Union([Type.Integer(), Type.Null()]),
		generationId: Type.Union([Type.String(), Type.Null()]),
		createdAt: Type.String({ format: 'date-time' })
	},
	{ $id: 'AgentRunSummaryDto', additionalProperties: false }
)
export type AgentRunSummaryDto = Static<typeof AgentRunSummaryDto>

export const AgentInspectorCallDto = Type.Object(
	{
		id: Type.String({ format: 'uuid' }),
		agentId: Type.String({ format: 'uuid' }),
		agentName: Type.String(),
		tool: Type.String(),
		effectiveTier: Type.String(),
		status: ToolCallOutcome,
		errorCode: Type.Union([Type.String(), Type.Null()]),
		approvalId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
		undoId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
		undoneAt: Type.Union([Type.String({ format: 'date-time' }), Type.Null()]),
		requestId: Type.Union([Type.String(), Type.Null()]),
		durationMs: Type.Integer(),
		createdAt: Type.String({ format: 'date-time' })
	},
	{ $id: 'AgentInspectorCallDto', additionalProperties: false }
)
export type AgentInspectorCallDto = Static<typeof AgentInspectorCallDto>

export const AgentInspectorResponse = Type.Object(
	{
		principals: Type.Array(AgentPrincipalDto),
		toolCalls: Type.Array(AgentInspectorCallDto),
		aiRuns: Type.Array(AgentRunSummaryDto),
		pendingApprovals: Type.Array(AgentApprovalDto),
		telemetry: Type.Object({
			totalCalls24h: Type.Integer(),
			deniedCalls24h: Type.Integer(),
			totalTokensIn24h: Type.Integer(),
			totalTokensOut24h: Type.Integer(),
			avgLatencyMs: Type.Integer()
		})
	},
	{ $id: 'AgentInspectorResponse', additionalProperties: false }
)
export type AgentInspectorResponse = Static<typeof AgentInspectorResponse>

/**
 * Operational audit export (§13.3): correlation ids and counts only. Raw tool
 * arguments, approval previews, prompts, and provider output are deliberately
 * excluded so exported files cannot leak secrets or carry untrusted content
 * into downstream tooling as instructions.
 */
export const AgentAuditExportToolCallDto = Type.Object(
	{
		id: Type.String({ format: 'uuid' }),
		requestId: Type.Union([Type.String(), Type.Null()]),
		agentId: Type.String({ format: 'uuid' }),
		agentName: Type.String(),
		tool: Type.String(),
		argsHash: Type.String(),
		requestedTier: Type.String(),
		effectiveTier: Type.String(),
		status: ToolCallOutcome,
		errorCode: Type.Union([Type.String(), Type.Null()]),
		approvalId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
		undoId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
		durationMs: Type.Integer(),
		createdAt: Type.String({ format: 'date-time' })
	},
	{ $id: 'AgentAuditExportToolCallDto', additionalProperties: false }
)
export type AgentAuditExportToolCallDto = Static<typeof AgentAuditExportToolCallDto>

export const AgentAuditExportApprovalDto = Type.Object(
	{
		id: Type.String({ format: 'uuid' }),
		requestId: Type.Union([Type.String(), Type.Null()]),
		agentId: Type.String({ format: 'uuid' }),
		tool: Type.String(),
		tier: Type.String(),
		status: ApprovalStatus,
		decidedBy: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
		decidedAt: Type.Union([Type.String({ format: 'date-time' }), Type.Null()]),
		expiresAt: Type.String({ format: 'date-time' }),
		errorCode: Type.Union([Type.String(), Type.Null()]),
		createdAt: Type.String({ format: 'date-time' })
	},
	{ $id: 'AgentAuditExportApprovalDto', additionalProperties: false }
)
export type AgentAuditExportApprovalDto = Static<typeof AgentAuditExportApprovalDto>

export const AgentAuditExportUndoDto = Type.Object(
	{
		id: Type.String({ format: 'uuid' }),
		toolCallId: Type.String({ format: 'uuid' }),
		agentId: Type.String({ format: 'uuid' }),
		tool: Type.String(),
		entityType: Type.String(),
		entityId: Type.String({ format: 'uuid' }),
		undoneAt: Type.Union([Type.String({ format: 'date-time' }), Type.Null()]),
		expiresAt: Type.String({ format: 'date-time' }),
		createdAt: Type.String({ format: 'date-time' })
	},
	{ $id: 'AgentAuditExportUndoDto', additionalProperties: false }
)
export type AgentAuditExportUndoDto = Static<typeof AgentAuditExportUndoDto>

export const AgentAuditExportResponse = Type.Object(
	{
		formatVersion: Type.Literal(1),
		generatedAt: Type.String({ format: 'date-time' }),
		workspaceId: Type.String({ format: 'uuid' }),
		contentPolicy: Type.Object(
			{
				untrustedContent: Type.Literal('excluded'),
				secrets: Type.Literal('excluded'),
				rawArguments: Type.Literal('hash_only')
			},
			{ additionalProperties: false }
		),
		principals: Type.Array(AgentPrincipalDto),
		toolCalls: Type.Array(AgentAuditExportToolCallDto),
		approvals: Type.Array(AgentAuditExportApprovalDto),
		aiRuns: Type.Array(AgentRunSummaryDto),
		undos: Type.Array(AgentAuditExportUndoDto)
	},
	{ $id: 'AgentAuditExportResponse', additionalProperties: false }
)
export type AgentAuditExportResponse = Static<typeof AgentAuditExportResponse>

// ---------- Whiteboards MCP tools (whiteboard-plan §10) ----------

export const WhiteboardGetToolInput = Type.Object(
	{
		page: Type.String({
			minLength: 1,
			maxLength: 200,
			description: 'Whiteboard page UUID or slug'
		})
	},
	{ $id: 'WhiteboardGetToolInput', additionalProperties: false }
)
export type WhiteboardGetToolInput = Static<typeof WhiteboardGetToolInput>

export const WhiteboardCreateToolInput = Type.Object(
	{
		title: Type.String({ minLength: 1, maxLength: 200 }),
		parentId: Type.Optional(Type.Union([Uuid, Type.Null()])),
		teamspaceId: Type.Optional(Type.Union([Uuid, Type.Null()])),
		templateId: Type.Optional(Type.String({ minLength: 1, maxLength: 100 })),
		background: Type.Optional(BoardBackgroundKind),
		visibility: Type.Optional(Type.Union([Type.Literal('workspace'), Type.Literal('private')]))
	},
	{ $id: 'WhiteboardCreateToolInput', additionalProperties: false }
)
export type WhiteboardCreateToolInput = Static<typeof WhiteboardCreateToolInput>

export const WhiteboardAddElementsToolInput = Type.Object(
	{
		page: Type.String({
			minLength: 1,
			maxLength: 200,
			description: 'Whiteboard page UUID or slug'
		}),
		ops: Type.Array(BoardOp, { minItems: 1, maxItems: 500 }),
		clientOpId: Type.Optional(
			Type.String({
				minLength: 1,
				maxLength: 128,
				description: 'Optional idempotency identifier used to derive deterministic element IDs'
			})
		)
	},
	{ $id: 'WhiteboardAddElementsToolInput', additionalProperties: false }
)
export type WhiteboardAddElementsToolInput = Static<typeof WhiteboardAddElementsToolInput>

export const WhiteboardProposeToolInput = Type.Object(
	{
		page: Type.String({
			minLength: 1,
			maxLength: 200,
			description: 'Whiteboard page UUID or slug'
		}),
		summary: Type.String({ minLength: 1, maxLength: 300 }),
		ops: Type.Array(BoardOp, { minItems: 1, maxItems: 500 })
	},
	{ $id: 'WhiteboardProposeToolInput', additionalProperties: false }
)
export type WhiteboardProposeToolInput = Static<typeof WhiteboardProposeToolInput>

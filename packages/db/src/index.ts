// @huriro/db public surface — all schema lives here (§7.2); apps never define tables.

// Re-exported so consumers build drizzle instances without carrying their own
// drizzle-orm dependency — one version source of truth lives in this package.
export { drizzle as drizzlePg } from 'drizzle-orm/postgres-js'
export type { PoolOptions, Queryable, Sql, TransactionSql } from './client'
export { createAppPool, createOwnerPool, resolveSecret } from './client'
export type { PlatformAdminContext, WorkspaceContext } from './context'
export {
	currentContext,
	NIL_UUID,
	setAutomationDepth,
	TenantContextError,
	withPlatformAdmin,
	withSystem,
	withWorkspace
} from './context'
export { isAcceptableClientId, isUuid, isUuidV7, uuid7, uuid7TimestampMs } from './ids'
export type { AppliedMigration } from './migrate'
export {
	findTopLevelTransactionControl,
	listMigrationFiles,
	migrate,
	migrationsDir,
	pendingMigrations
} from './migrate'
export { platformAdminInvites, platformAdminStepUps, platformAdmins } from './schema/admin'
export { agentPrincipals } from './schema/agents'
export {
	aiAssistantMessages,
	aiAssistantThreads,
	aiCache,
	aiCreditLedger,
	aiMemberCreditCaps,
	aiProviders,
	aiRuns,
	chunkEmbeddings,
	embeddingModels
} from './schema/ai'
export {
	authAccounts,
	authPasskeys,
	authSchema as authPgSchema,
	authSessions,
	authTwoFactors,
	authVerifications,
	betterAuthSchema
} from './schema/auth'
export { automationRules, automationRunSteps, automationRuns } from './schema/automations'
export { userAvailabilityWindows, userWorkspaceProfiles } from './schema/availability'
export {
	billingAddonSubscriptions,
	billingAiSubscriptions,
	billingPaymentAudit,
	billingPaymentIntents,
	billingSubscriptions,
	billingUsageSnapshots,
	billingWebhookEvents
} from './schema/billing'
export {
	chatChannelBookmarks,
	chatChannelMembers,
	chatChannels,
	chatDrafts,
	chatHuddleSessions,
	chatLinkPreviews,
	chatMessageAttachments,
	chatMessageLinkPreviews,
	chatMessageReactions,
	chatMessages,
	chatPinnedMessages,
	chatPolls,
	chatPollVotes,
	chatReadState,
	chatSavedItems,
	chatScheduledMessages,
	chatSidebarSectionItems,
	chatSidebarSections,
	chatThreadReadState,
	fileTranscripts,
	userGroupMembers,
	userGroups,
	workspaceEmojis
} from './schema/chat'
export {
	collabTickets,
	docComments,
	docDatabaseCellValues,
	docDatabaseProperties,
	docDatabaseRows,
	docDatabases,
	docDatabaseViews,
	docFavorites,
	docPages,
	docPublicShares,
	docRoomLeases,
	docState,
	docSuggestions,
	docSyncedBlocks,
	docVerifications,
	docVersions,
	teamspaceMembers,
	teamspaces,
	whiteboardVoteSessions,
	whiteboardVotes
} from './schema/docs'
export { files } from './schema/files'
export { retentionHolds, workspaceExports } from './schema/governance'
export { entityLinks } from './schema/graph'
export { users } from './schema/identity'
export { importJobs, importMappings } from './schema/imports'
export { githubInstallations, githubWebhookEvents, taskGithubLinks } from './schema/integrations'
export {
	contactOrganizations,
	contacts,
	mailAccounts,
	mailConversationComments,
	mailConversationDocs,
	mailConversationEvents,
	mailConversations,
	mailConversationTags,
	mailConversationTasks,
	mailDrafts,
	mailIdentities,
	mailInboxes,
	mailInboxRoutingState,
	mailMacros,
	mailMessageAttachments,
	mailMessages,
	mailSlaPolicies,
	mailTags,
	mailTemplates
} from './schema/mail'
export {
	calendarBusyBlocks,
	calendarConnections,
	calendarEventMappings,
	meetingChatMessages,
	meetingGuestRequests,
	meetingParticipants,
	meetingProviderConfigs,
	meetingPublicCodes,
	meetings,
	meetingUsageLedger,
	streamWebhookEvents
} from './schema/meetings'
export {
	mobilePushTokens,
	notificationDeliveryLog,
	notificationPreferences,
	notifications,
	webPushSubscriptions
} from './schema/notifications'
export { searchDocuments } from './schema/search'
export { scimTokens, ssoProviders } from './schema/sso'
export { realtimeTickets } from './schema/sync'
export {
	auditLog,
	changeLog,
	featureFlagOverrides,
	featureFlags,
	idempotencyKeys,
	instanceSettings,
	outbox,
	processedEvents,
	syncCursors,
	workspaceSeq
} from './schema/system'
export {
	cycleDailySnapshots,
	cycleMembershipHistory,
	cycles,
	initiativeProjects,
	initiatives,
	labels,
	projectMilestones,
	projectModuleMembers,
	projectModules,
	projectStatuses,
	projects,
	projectUpdates,
	savedViews,
	taskActivity,
	taskCommentReactions,
	taskComments,
	taskCounters,
	taskFileLinks,
	taskLabels,
	taskLinks,
	taskModules,
	taskPageLinks,
	taskRelations,
	taskSubscribers,
	tasks
} from './schema/tasks'
export { aclEntries, invitations, memberships, rolePermissions, roles, workspaces } from './schema/tenancy'
export { webhookDeliveries, webhookEndpoints } from './schema/webhooks'

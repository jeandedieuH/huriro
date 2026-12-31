// @huriro/domain public surface — pure, no I/O (§7.2).

export type { AgentScope, RiskTier } from './agent-scopes'
export {
	AGENT_SCOPES,
	actionsForScopes,
	effectiveRisk,
	isAgentExecutable,
	isAgentScope,
	RISK_TIERS,
	SCOPE_ACTIONS
} from './agent-scopes'
export type {
	AiCreditQuotaEvaluation,
	AiCreditQuotaInput,
	CloudAiModelPreset,
	CloudAiModelTier,
	CloudAiStatus,
	CloudAiTier
} from './ai-credits'
export {
	CLOUD_AI_MODEL_PRESETS,
	computeAiCreditsFromUsdMicros,
	estimateReserveCredits,
	estimateReserveCreditsForCost,
	evaluateAiCreditQuota,
	resolveCloudAiPreset
} from './ai-credits'
export type {
	AvailabilityProfileLike,
	AvailabilityWarning,
	AvailabilityWarningKey,
	AvailabilityWindowKind,
	AvailabilityWindowLike,
	EffectiveAvailabilityState,
	LivePresenceState,
	ManualAvailabilityState,
	NotificationSuppressionReason,
	ResolvedAvailability,
	WeekdayKey,
	WorkingHoursInterval,
	WorkingHoursSchedule,
	WorkingHoursValidation
} from './availability'
export {
	AVAILABILITY_WARNING_KEYS,
	AVAILABILITY_WINDOW_KINDS,
	buildAvailabilityWarning,
	defaultWorkingHours,
	EFFECTIVE_AVAILABILITY_STATES,
	evaluateNotificationSuppression,
	isAvailabilityRoutable,
	isValidHHMM,
	isValidIanaTimezone,
	localTimeLabel,
	MANUAL_AVAILABILITY_STATES,
	MAX_INTERVALS_PER_DAY,
	NEXT_AVAILABLE_HORIZON_DAYS,
	normalizeWorkingHours,
	resolveEffectiveAvailability,
	validateWorkingHours,
	WEEKDAYS
} from './availability'
export type { ExtractedChatMentions, ExtractedRichLink } from './chat'
export {
	computeDmKey,
	computeWebhookBackoffMs,
	extractChatMentions,
	extractRichLinks,
	extractUrls,
	isWithinQuietHours
} from './chat'
export type { MergeResolution } from './conflict'
export { resolveFieldMerge } from './conflict'
export type { CyclePolicy, CycleWindow } from './cycle-schedule'
export {
	alignToWeekday,
	isCycleDueToActivate,
	isCycleDueToComplete,
	nextCycleWindow,
	windowsToPreCreate
} from './cycle-schedule'
export type {
	DatabaseCellValueLike,
	DatabaseFilterExpr,
	DatabaseFilterOp,
	DatabaseFilterValidation,
	DatabasePropertyMeta,
	DatabaseRowLike,
	DatabaseSortSpec
} from './database-filter'
export {
	compareDatabaseRows,
	DATABASE_FILTER_LIMITS,
	databaseCellValue,
	evaluateDatabaseFilter,
	isIsoDateString,
	validateDatabaseFilter
} from './database-filter'
export type {
	PortableCellInput,
	PortableDatabaseProperty,
	PortableDatabaseRowInput,
	PortableExportRow
} from './database-portability'
export {
	databaseRowsFromCsv,
	databaseRowsFromJson,
	databaseRowsToCsv,
	databaseRowsToJson,
	parseCsv,
	portableCellDisplay,
	serializeCsv
} from './database-portability'
export type {
	DatabaseTemplateCategory,
	DatabaseTemplateCellSpec,
	DatabaseTemplateDef,
	DatabaseTemplateFilterPredicate,
	DatabaseTemplatePropertySpec,
	DatabaseTemplatePropType,
	DatabaseTemplateRollupAgg,
	DatabaseTemplateRowSpec,
	DatabaseTemplateTableSpec,
	DatabaseTemplateViewSpec,
	DatabaseTemplateViewType
} from './database-templates'
export {
	BUILTIN_DATABASE_TEMPLATES,
	getBuiltinDatabaseTemplate
} from './database-templates'
export type {
	BillingPlanKind,
	BillingStatusKind,
	DeploymentMode,
	EntitlementCheckResult,
	EntitlementDenialCode,
	EntitlementResolutionInput,
	WorkspaceEntitlements
} from './entitlements'
export {
	CLOUD_BUSINESS_LIMITS,
	CLOUD_ENTERPRISE_LIMITS,
	CLOUD_EXEMPT_ENTITLEMENTS,
	CLOUD_FREE_LIMITS,
	CLOUD_PRO_LIMITS,
	checkFeatureEnabled,
	checkNumericLimit,
	checkSeatLimit,
	checkStorageAndFileLimit,
	resolveWorkspaceEntitlements,
	SELFHOST_ENTITLEMENTS
} from './entitlements'
export type {
	FilterableTask,
	FilterContext,
	FilterExpr,
	FilterField,
	FilterFieldDef,
	FilterFieldType,
	FilterOp,
	FilterPredicate,
	FilterScalar,
	FilterValidation,
	FilterValidationError,
	FilterValue,
	RelativeDate
} from './filter-ast'
export {
	compileFilter,
	customPropertyIdOf,
	evaluateFilter,
	FILTER_FIELDS,
	FILTER_TRUE,
	legacyFiltersToExpr,
	normalizeFilter,
	resolveRelative,
	validateFilter
} from './filter-ast'
export type { FilterNodeEdit, FilterNodePath } from './filter-builder'
export {
	appendFilterNode,
	countFilterNodes,
	createGroup,
	createPredicate,
	filterExprEquals,
	getFilterNode,
	opNeedsValue,
	patchPredicate,
	removeFilterNode,
	setFilterCombinator,
	toggleFilterNot,
	updateFilterNode
} from './filter-builder'
export type {
	FlutterwaveChargeType,
	FlutterwaveCountrySpec,
	FlutterwaveNetworkSpec,
	FlutterwavePaymentMethod
} from './flutterwave-momo'
export {
	computeNextVerifyDelayMs,
	computePassRenewalPeriod,
	convertUsdCentsToLocalAmount,
	DEFAULT_USD_FX_FALLBACKS,
	FLUTTERWAVE_MOMO_COUNTRIES,
	getFlutterwaveCountrySpec,
	listFlutterwaveCountries,
	maskPhoneNumber,
	normalizeAfricaPhoneNumber
} from './flutterwave-momo'
export type {
	FormulaDateValue,
	FormulaErrorCode,
	FormulaEvalContext,
	FormulaExpr,
	FormulaLambdaValue,
	FormulaPrimitive,
	FormulaRuntimeValue,
	FormulaValidationResult,
	FormulaValue
} from './formula'
export {
	countFormulaAstNodes,
	detectFormulaDependencyCycle,
	evaluateFormula,
	evaluateFormulaAst,
	extractFormulaPropDependencies,
	FORMULA_LIMITS,
	FormulaError,
	isFormulaDate,
	isFormulaLambda,
	parseFormula,
	topologicalSortFormulas,
	validateFormulaSource
} from './formula'
export {
	comparePositions,
	DEFAULT_REBALANCE_MAX_LENGTH,
	generateKeyBetween,
	generateNKeysBetween,
	isValidPositionKey,
	needsRebalance,
	rebalanceKeys
} from './fractional-index'
export type { MailAddressLike, NormalizedMailAddress } from './mail'
export {
	computeReplyRecipients,
	dedupeMailAddresses,
	extractExternalParticipantEmails,
	isPlausibleEmail,
	normalizeEmail,
	normalizeMailSubject,
	normalizeRfcMessageId,
	parseEmailAddressInput,
	resolveInboundReplyTarget,
	rfcMessageIdVariants,
	splitRecipientInput,
	threadingKeyMatches
} from './mail'
export type {
	AddonStatus,
	AddonTier,
	CalendarBusyBlockLike,
	GuestRequestStatus,
	MediaTierCapabilities,
	MeetingKind,
	MeetingQuotaEvaluation,
	MeetingQuotaInput,
	MeetingStatus,
	MeetingTier,
	PlanIncludedCallingMinutes
} from './meetings'
export {
	canTransitionGuestRequest,
	computeSafeMaxDurationSeconds,
	evaluateMeetingQuota,
	findActiveCalendarBusyBlock,
	PLAN_INCLUDED_CALLING_MINUTES,
	resolveMediaTierEntitlement,
	resolvePlanIncludedMeetingMinutes
} from './meetings'
export type { Action, SystemRoleKey } from './permissions'
export {
	ACTIONS,
	ADMIN_BYPASS_RANK,
	isAction,
	ROLE_RANKS,
	SYSTEM_ROLE_KEYS,
	SYSTEM_ROLES
} from './permissions'
export type { PlatformAdminPermission, PlatformAdminRole } from './platform-admin'
export {
	canPlatformAdmin,
	isPlatformAdminRole,
	isValidAdminReason,
	listPermissionsForRole,
	MIN_ADMIN_REASON_LENGTH,
	PLATFORM_ADMIN_PERMISSIONS,
	PLATFORM_ADMIN_ROLES,
	requiresStepUp,
	STEP_UP_TTL_SECONDS
} from './platform-admin'
export type {
	AclLevel,
	AclResourceType,
	ActorContext,
	Decision,
	DenyReason,
	ResourceRef
} from './policy'
export { ACL_RESOURCE_TYPES, aclSatisfies, attributionOf, can, needsAcl, requiredAclLevel } from './policy'
export type {
	AnalyticsAggregate,
	AnalyticsRelationLike,
	AnalyticsSnapshotInput,
	AnalyticsTaskLike,
	CycleScopeEventLike,
	IntakeConfig,
	IntakeSubmitterRole,
	ModuleDrilldowns,
	ModuleProgress,
	ModuleProgressTaskLike,
	MoveClearPlan,
	MovePreviewTargetLike,
	MovePreviewTaskLike,
	ParentTaskLike,
	ReparentCheck,
	TablePasteError,
	TablePasteMemberLike,
	TablePastePlan,
	TablePasteStatusLike,
	TablePasteTaskLike,
	TablePasteUpdate,
	TaskTableColumn,
	TaskTableEditableColumn
} from './project-core'
export {
	addIsoDays,
	canSubmitIntake,
	computeAnalyticsAggregate,
	computeCrossProjectClears,
	computeModuleDrilldowns,
	computeModuleProgress,
	computeMoveClearPlan,
	DEFAULT_INTAKE_CONFIG,
	enumerateIsoDays,
	isAnalyticsEligibleTask,
	isModuleStatus,
	isValidIsoCalendarDate,
	MODULE_STATUSES,
	normalizeIntakeConfig,
	parseTablePaste,
	planTaskTablePaste,
	TASK_TABLE_ALL_COLUMNS,
	TASK_TABLE_EDITABLE_COLUMNS,
	validateTaskReparent
} from './project-core'
export type {
	BlockedRelationLike,
	EstimatePreset as ProjectEstimatePreset,
	ProgressInput,
	ProgressSummary,
	ProjectFeatureDefaultsInput,
	ProjectFeatureKey,
	ProjectFeaturePatch,
	ProjectFeatures,
	TaskStatusCategory
} from './project-rules'
export {
	availableProjectLabelIds,
	CORE_PROJECT_FEATURE_KEYS,
	canKeepOrSetEstimate,
	canScheduleCycle,
	computeBlockedTaskIds,
	computeProgress,
	defaultProjectFeatures,
	ESTIMATE_POINTS,
	ESTIMATE_PRESETS,
	isClosedCategory,
	isDraftCycle,
	isEstimatePreset,
	isTaskOverdue,
	isValidEstimateForPreset,
	normalizeProjectFeatures,
	PROJECT_FEATURE_KEYS
} from './project-rules'
export type { ParsedSearchQuery, SearchMode } from './search-query'
export { parseSearchQuery } from './search-query'
export type { StarterKitDef } from './starter-kits'
export { BUILTIN_STARTER_KITS, getStarterKit } from './starter-kits'
export type {
	AvailabilityWindowForCapacity,
	CapacityAllocationLike,
	CapacityReport,
	CapacityTaskLike,
	CapacityUserInput,
	CapacityUserSummary,
	IntakeFormFieldDefinition,
	IntakeFormFieldType,
	IntakeFormSubmissionValidation,
	IntakeSlaEvaluation,
	PauseIntervalLike,
	ProjectPropertyType,
	PropertyDefinitionLike,
	PropertyOptionDefinition,
	PropertyValuesValidation,
	PropertyValueValidation,
	PublicRoadmapField,
	PublicRoadmapProjectionInput,
	PublicRoadmapTaskInput,
	RecurrenceCatchUpMode,
	RecurrenceExceptionLike,
	RecurrenceFrequency,
	RecurrenceRule,
	RecurrenceSweepPlan,
	ReleaseChangelog,
	ReleaseChangelogEntryInput,
	SlaPolicyLike,
	TypeConversionIncompatibleField,
	TypeConversionMissingField,
	TypeConversionPreview,
	TypeDefinitionLike,
	WorklogLike
} from './task-advanced'
export {
	addBusinessMinutesExcludingPauses,
	buildReleaseChangelog,
	businessMinutesExcludingPauses,
	computeCapacityReport,
	computeWorklogDurationSeconds,
	evaluateIntakeSla,
	INTAKE_FORM_FIELD_TYPES,
	isProjectPropertyType,
	localDateParts,
	nextRecurrenceOccurrence,
	normalizeRecurrenceRule,
	normalizeRoadmapFieldAllowlist,
	PROJECT_PROPERTY_TYPES,
	PUBLIC_ROADMAP_FIELDS,
	planRecurrenceSweep,
	previewTypeConversion,
	projectPublicRoadmap,
	RECURRENCE_CATCH_UP_MODES,
	RECURRENCE_FREQUENCIES,
	validateIntakeFormSubmission,
	validatePropertyValue,
	validatePropertyValues,
	worklogSeconds,
	worklogSecondsInRange
} from './task-advanced'
export type {
	TimelineAxisCell,
	TimelineAxisGroup,
	TimelineAxisTicks,
	TimelineBarGeometry,
	TimelineRange,
	TimelineSafeBarGeometry,
	TimelineZoom
} from './timeline'
export {
	addDaysIso,
	calendarMonthGrid,
	calendarWeekDays,
	diffDaysIso,
	formatIsoDate,
	isValidIsoDate,
	localIsoDate,
	moveCalendarTaskDate,
	resizeDateSpan,
	shiftDateSpan,
	timelineAxisTicks,
	timelineBarGeometry,
	timelineBarGeometrySafe,
	timelineFitWindow,
	timelineRangeForZoom,
	todayIsoFromDate
} from './timeline'

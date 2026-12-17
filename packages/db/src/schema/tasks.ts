// Tasks tables — owned by the `tasks` module (§5.4, §8.3).
import { sql } from 'drizzle-orm'
import {
	boolean,
	check,
	customType,
	date,
	foreignKey,
	integer,
	jsonb,
	numeric,
	pgTable,
	primaryKey,
	smallint,
	text,
	timestamp,
	unique,
	uuid
} from 'drizzle-orm/pg-core'
import { users } from './identity'
import { workspaces } from './tenancy'

const tsvector = customType<{ data: string; driverData: string }>({
	dataType() {
		return 'tsvector'
	}
})

export const projects = pgTable(
	'projects',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		key: text('key').notNull(),
		name: text('name').notNull(),
		description: text('description').notNull().default(''),
		visibility: text('visibility', { enum: ['workspace', 'private'] })
			.notNull()
			.default('workspace'),
		position: text('position').notNull(),
		archivedAt: timestamp('archived_at', { withTimezone: true }),
		// M7: per-project triage inbox + cycle engine settings (§3.1, §3.3)
		triageEnabled: boolean('triage_enabled').notNull().default(false),
		cycleEnabled: boolean('cycle_enabled').notNull().default(false),
		cycleDurationDays: integer('cycle_duration_days').notNull().default(14),
		cycleCooldownDays: integer('cycle_cooldown_days').notNull().default(0),
		cycleAutoRolloverMode: text('cycle_auto_rollover_mode', {
			enum: ['next_cycle', 'backlog', 'none']
		})
			.notNull()
			.default('next_cycle'),
		cycleStartWeekday: smallint('cycle_start_weekday').notNull().default(1),
		leadUserId: uuid('lead_user_id').references(() => users.id, { onDelete: 'set null' }),
		icon: text('icon'),
		cover: text('cover'),
		timezone: text('timezone'),
		goal: text('goal').notNull().default(''),
		estimatePreset: text('estimate_preset', { enum: ['none', 'numeric', 'points'] })
			.notNull()
			.default('numeric'),
		labelsRestricted: boolean('labels_restricted').notNull().default(false),
		features: jsonb('features').notNull().default({}),
		featuresVersion: integer('features_version').notNull().default(1),
		// 0049: intake form defaults stored on the project.
		intakeConfig: jsonb('intake_config').notNull().default({}),
		createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
		version: integer('version').notNull().default(1)
	},
	(t) => [
		unique('uq_projects_ws_id').on(t.workspaceId, t.id),
		unique('uq_projects_ws_key').on(t.workspaceId, t.key)
	]
)

export const projectStatuses = pgTable(
	'project_statuses',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		projectId: uuid('project_id').notNull(),
		name: text('name').notNull(),
		category: text('category', {
			enum: ['backlog', 'unstarted', 'started', 'completed', 'cancelled']
		}).notNull(),
		color: text('color').notNull().default('neutral'),
		position: text('position').notNull(),
		isDefault: boolean('is_default').notNull().default(false),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
		version: integer('version').notNull().default(1)
	},
	(t) => [
		unique('uq_project_statuses_ws_id').on(t.workspaceId, t.id),
		unique('uq_project_statuses_proj_name').on(t.workspaceId, t.projectId, t.name),
		foreignKey({
			columns: [t.workspaceId, t.projectId],
			foreignColumns: [projects.workspaceId, projects.id],
			name: 'fk_project_statuses_project'
		}).onDelete('cascade')
	]
)

export const labels = pgTable(
	'labels',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		color: text('color').notNull().default('neutral'),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
		version: integer('version').notNull().default(1)
	},
	(t) => [
		unique('uq_labels_ws_id').on(t.workspaceId, t.id),
		unique('uq_labels_ws_name').on(t.workspaceId, t.name)
	]
)

export const cycles = pgTable(
	'cycles',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		projectId: uuid('project_id').notNull(),
		name: text('name').notNull(),
		description: text('description').notNull().default(''),
		status: text('status', { enum: ['planned', 'active', 'completed'] })
			.notNull()
			.default('planned'),
		startsAt: date('starts_at'),
		endsAt: date('ends_at'),
		isDraft: boolean('is_draft').notNull().default(false),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
		version: integer('version').notNull().default(1)
	},
	(t) => [
		unique('uq_cycles_ws_id').on(t.workspaceId, t.id),
		foreignKey({
			columns: [t.workspaceId, t.projectId],
			foreignColumns: [projects.workspaceId, projects.id],
			name: 'fk_cycles_project'
		}).onDelete('cascade')
	]
)

// Nightly burnup snapshots per active cycle — composite PK, no surrogate id (§3.3).
export const cycleDailySnapshots = pgTable(
	'cycle_daily_snapshots',
	{
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		cycleId: uuid('cycle_id').notNull(),
		snapshotDate: date('snapshot_date').notNull(),
		totalTasks: integer('total_tasks').notNull(),
		completedTasks: integer('completed_tasks').notNull(),
		startedTasks: integer('started_tasks').notNull(),
		totalEstimate: numeric('total_estimate', { precision: 10, scale: 2 }).notNull().default('0'),
		completedEstimate: numeric('completed_estimate', { precision: 10, scale: 2 }).notNull().default('0'),
		scopeAddedCount: integer('scope_added_count').notNull().default(0),
		scopeRemovedCount: integer('scope_removed_count').notNull().default(0),
		cancelledTasks: integer('cancelled_tasks').notNull().default(0),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		primaryKey({ columns: [t.workspaceId, t.cycleId, t.snapshotDate] }),
		foreignKey({
			columns: [t.workspaceId, t.cycleId],
			foreignColumns: [cycles.workspaceId, cycles.id],
			name: 'fk_cycle_daily_snapshots_cycle'
		}).onDelete('cascade')
	]
)

// M8: cross-project strategic initiatives (§3.2). The project edge table is
// ordered so roadmap rendering can keep a stable manual ordering.
export const initiatives = pgTable(
	'initiatives',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		description: jsonb('description'),
		descriptionText: text('description_text').notNull().default(''),
		health: text('health', { enum: ['on_track', 'at_risk', 'off_track', 'completed'] })
			.notNull()
			.default('on_track'),
		ownerId: uuid('owner_id').references(() => users.id, { onDelete: 'set null' }),
		targetDate: date('target_date'),
		position: text('position').notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
		version: integer('version').notNull().default(1)
	},
	(t) => [unique('uq_initiatives_ws_id').on(t.workspaceId, t.id)]
)

export const initiativeProjects = pgTable(
	'initiative_projects',
	{
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		initiativeId: uuid('initiative_id').notNull(),
		projectId: uuid('project_id').notNull(),
		position: text('position').notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		primaryKey({ columns: [t.workspaceId, t.initiativeId, t.projectId] }),
		foreignKey({
			columns: [t.workspaceId, t.initiativeId],
			foreignColumns: [initiatives.workspaceId, initiatives.id],
			name: 'fk_initiative_projects_initiative'
		}).onDelete('cascade'),
		foreignKey({
			columns: [t.workspaceId, t.projectId],
			foreignColumns: [projects.workspaceId, projects.id],
			name: 'fk_initiative_projects_project'
		}).onDelete('cascade')
	]
)

// M8: ordered project checkpoints. The extra (workspace, project, id) unique
// target lets tasks enforce same-project milestone links at the database layer.
export const projectMilestones = pgTable(
	'project_milestones',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		projectId: uuid('project_id').notNull(),
		name: text('name').notNull(),
		description: text('description').notNull().default(''),
		targetDate: date('target_date'),
		status: text('status', { enum: ['planned', 'completed', 'missed'] })
			.notNull()
			.default('planned'),
		position: text('position').notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
		version: integer('version').notNull().default(1)
	},
	(t) => [
		unique('uq_project_milestones_ws_id').on(t.workspaceId, t.id),
		unique('uq_project_milestones_ws_project_id').on(t.workspaceId, t.projectId, t.id),
		foreignKey({
			columns: [t.workspaceId, t.projectId],
			foreignColumns: [projects.workspaceId, projects.id],
			name: 'fk_project_milestones_project'
		}).onDelete('cascade')
	]
)

// M8: structured weekly project pulse updates with denormalized snapshots for
// roadmap/health rendering (§3.2).
export const projectUpdates = pgTable(
	'project_updates',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		projectId: uuid('project_id').notNull(),
		health: text('health', { enum: ['on_track', 'at_risk', 'off_track', 'completed'] }).notNull(),
		body: jsonb('body'),
		bodyText: text('body_text').notNull().default(''),
		completedTasks: integer('completed_tasks').notNull().default(0),
		totalTasks: integer('total_tasks').notNull().default(0),
		scopeChange: integer('scope_change').notNull().default(0),
		createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
		version: integer('version').notNull().default(1)
	},
	(t) => [
		unique('uq_project_updates_ws_id').on(t.workspaceId, t.id),
		foreignKey({
			columns: [t.workspaceId, t.projectId],
			foreignColumns: [projects.workspaceId, projects.id],
			name: 'fk_project_updates_project'
		}).onDelete('cascade')
	]
)

export const taskCounters = pgTable(
	'task_counters',
	{
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		projectId: uuid('project_id').primaryKey(),
		nextNumber: integer('next_number').notNull().default(1),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		foreignKey({
			columns: [t.workspaceId, t.projectId],
			foreignColumns: [projects.workspaceId, projects.id],
			name: 'fk_task_counters_project'
		}).onDelete('cascade')
	]
)

export const tasks = pgTable(
	'tasks',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		projectId: uuid('project_id').notNull(),
		number: integer('number').notNull(),
		parentId: uuid('parent_id'),
		cycleId: uuid('cycle_id'),
		// M8: optional project milestone link (§3.2); composite FK below enforces
		// same-project attachment at the database layer.
		milestoneId: uuid('milestone_id'),
		// T4.1: project-defined type (composite FK lives in migration 0050).
		typeId: uuid('type_id'),
		title: text('title').notNull(),
		searchTsv: tsvector('search_tsv').generatedAlwaysAs(sql`to_tsvector('simple', coalesce(title, ''))`),
		description: jsonb('description'),
		descriptionText: text('description_text').notNull().default(''),
		statusId: uuid('status_id').notNull(),
		priority: smallint('priority').notNull().default(0),
		assigneeType: text('assignee_type', { enum: ['user', 'agent'] }),
		assigneeId: uuid('assignee_id'),
		creatorId: uuid('creator_id')
			.notNull()
			.references(() => users.id),
		position: text('position').notNull(),
		startDate: date('start_date'),
		dueDate: date('due_date'),
		estimate: numeric('estimate', { precision: 6, scale: 2 }),
		// M7: triage lifecycle + intake provenance (§3.1)
		triageStatus: text('triage_status', {
			enum: ['none', 'pending', 'accepted', 'snoozed', 'declined', 'merged']
		})
			.notNull()
			.default('none'),
		triageSnoozedUntil: timestamp('triage_snoozed_until', { withTimezone: true }),
		triageDeclinedReason: text('triage_declined_reason'),
		sourceKind: text('source_kind', {
			enum: ['manual', 'mail', 'chat', 'form', 'github', 'gitlab', 'api', 'agent']
		})
			.notNull()
			.default('manual'),
		closedAt: timestamp('closed_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
		deletedAt: timestamp('deleted_at', { withTimezone: true }),
		// 0047: write-only recovery snapshot (never API-exposed) + immutable key
		// aliases from before cross-project moves.
		recoveryLinks: jsonb('recovery_links'),
		previousIdentifiers: text('previous_identifiers').array().notNull().default(sql`ARRAY[]::text[]`),
		version: integer('version').notNull().default(1)
	},
	(t) => [
		unique('uq_tasks_ws_id').on(t.workspaceId, t.id),
		unique('uq_tasks_ws_proj_num').on(t.workspaceId, t.projectId, t.number),
		check('ck_tasks_assignee_pair', sql`(assignee_type IS NULL) = (assignee_id IS NULL)`),
		foreignKey({
			columns: [t.workspaceId, t.projectId],
			foreignColumns: [projects.workspaceId, projects.id],
			name: 'fk_tasks_project'
		}).onDelete('cascade'),
		foreignKey({
			columns: [t.workspaceId, t.statusId],
			foreignColumns: [projectStatuses.workspaceId, projectStatuses.id],
			name: 'fk_tasks_status'
		}),
		foreignKey({
			columns: [t.workspaceId, t.cycleId],
			foreignColumns: [cycles.workspaceId, cycles.id],
			name: 'fk_tasks_cycle'
		}).onDelete('set null'),
		foreignKey({
			columns: [t.workspaceId, t.projectId, t.milestoneId],
			foreignColumns: [projectMilestones.workspaceId, projectMilestones.projectId, projectMilestones.id],
			name: 'fk_tasks_milestone'
		}).onDelete('set null')
	]
)

export const taskLabels = pgTable(
	'task_labels',
	{
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		taskId: uuid('task_id').notNull(),
		labelId: uuid('label_id').notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		primaryKey({ columns: [t.workspaceId, t.taskId, t.labelId] }),
		foreignKey({
			columns: [t.workspaceId, t.taskId],
			foreignColumns: [tasks.workspaceId, tasks.id],
			name: 'fk_task_labels_task'
		}).onDelete('cascade'),
		foreignKey({
			columns: [t.workspaceId, t.labelId],
			foreignColumns: [labels.workspaceId, labels.id],
			name: 'fk_task_labels_label'
		}).onDelete('cascade')
	]
)

export const taskRelations = pgTable(
	'task_relations',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		sourceTaskId: uuid('source_task_id').notNull(),
		targetTaskId: uuid('target_task_id').notNull(),
		kind: text('kind', { enum: ['blocks', 'relates_to', 'duplicates'] }).notNull(),
		createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		unique('uq_task_relations_ws_id').on(t.workspaceId, t.id),
		unique('uq_task_relations_edge').on(t.workspaceId, t.sourceTaskId, t.targetTaskId, t.kind),
		foreignKey({
			columns: [t.workspaceId, t.sourceTaskId],
			foreignColumns: [tasks.workspaceId, tasks.id],
			name: 'fk_task_relations_source'
		}).onDelete('cascade'),
		foreignKey({
			columns: [t.workspaceId, t.targetTaskId],
			foreignColumns: [tasks.workspaceId, tasks.id],
			name: 'fk_task_relations_target'
		}).onDelete('cascade')
	]
)

export const taskComments = pgTable(
	'task_comments',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		taskId: uuid('task_id').notNull(),
		authorType: text('author_type', { enum: ['user', 'agent'] })
			.notNull()
			.default('user'),
		authorId: uuid('author_id').notNull(),
		body: jsonb('body'),
		bodyText: text('body_text').notNull(),
		parentCommentId: uuid('parent_comment_id'),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
		deletedAt: timestamp('deleted_at', { withTimezone: true }),
		version: integer('version').notNull().default(1)
	},
	(t) => [
		unique('uq_task_comments_ws_id').on(t.workspaceId, t.id),
		foreignKey({
			columns: [t.workspaceId, t.taskId],
			foreignColumns: [tasks.workspaceId, tasks.id],
			name: 'fk_task_comments_task'
		}).onDelete('cascade')
	]
)

// 0048: per-user favorites, project label availability and linked project pages.
export const projectFavorites = pgTable(
	'project_favorites',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		projectId: uuid('project_id').notNull(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		unique('uq_project_favorites_ws_project_user').on(t.workspaceId, t.projectId, t.userId),
		foreignKey({
			columns: [t.workspaceId, t.projectId],
			foreignColumns: [projects.workspaceId, projects.id],
			name: 'fk_project_favorites_project'
		}).onDelete('cascade')
	]
)

export const savedViewFavorites = pgTable(
	'saved_view_favorites',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		viewId: uuid('view_id').notNull(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		unique('uq_saved_view_favorites_ws_view_user').on(t.workspaceId, t.viewId, t.userId),
		foreignKey({
			columns: [t.workspaceId, t.viewId],
			foreignColumns: [savedViews.workspaceId, savedViews.id],
			name: 'fk_saved_view_favorites_view'
		}).onDelete('cascade')
	]
)

export const projectLabelLinks = pgTable(
	'project_label_links',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		projectId: uuid('project_id').notNull(),
		labelId: uuid('label_id').notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		unique('uq_project_label_links_ws_project_label').on(t.workspaceId, t.projectId, t.labelId),
		foreignKey({
			columns: [t.workspaceId, t.projectId],
			foreignColumns: [projects.workspaceId, projects.id],
			name: 'fk_project_label_links_project'
		}).onDelete('cascade'),
		foreignKey({
			columns: [t.workspaceId, t.labelId],
			foreignColumns: [labels.workspaceId, labels.id],
			name: 'fk_project_label_links_label'
		}).onDelete('cascade')
	]
)

export const projectPageLinks = pgTable(
	'project_page_links',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		projectId: uuid('project_id').notNull(),
		pageId: uuid('page_id').notNull(),
		pinned: boolean('pinned').notNull().default(false),
		position: text('position').notNull(),
		createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		unique('uq_project_page_links_ws_project_page').on(t.workspaceId, t.projectId, t.pageId),
		foreignKey({
			columns: [t.workspaceId, t.projectId],
			foreignColumns: [projects.workspaceId, projects.id],
			name: 'fk_project_page_links_project'
		}).onDelete('cascade')
	]
)

export const savedViews = pgTable(
	'saved_views',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		projectId: uuid('project_id'),
		ownerUserId: uuid('owner_user_id').references(() => users.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		layout: text('layout', { enum: ['list', 'board', 'timeline', 'calendar', 'table'] })
			.notNull()
			.default('list'),
		filters: jsonb('filters').notNull().default({}),
		// M7: domain FilterExpr AST — when non-null it wins over `filters` (§3.4)
		filterExpr: jsonb('filter_expr'),
		displayOptions: jsonb('display_options').notNull().default({}),
		sort: jsonb('sort').notNull().default({}),
		isShared: boolean('is_shared').notNull().default(false),
		position: text('position').notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
		version: integer('version').notNull().default(1)
	},
	(t) => [
		unique('uq_saved_views_ws_id').on(t.workspaceId, t.id),
		foreignKey({
			columns: [t.workspaceId, t.projectId],
			foreignColumns: [projects.workspaceId, projects.id],
			name: 'fk_saved_views_project'
		}).onDelete('cascade')
	]
)

// ---------- Phase 3: modules, activity, subscriptions, attachments, links ----------

export const projectModules = pgTable(
	'project_modules',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		projectId: uuid('project_id').notNull(),
		name: text('name').notNull(),
		description: text('description').notNull().default(''),
		status: text('status', {
			enum: ['backlog', 'planned', 'in_progress', 'paused', 'completed', 'cancelled']
		})
			.notNull()
			.default('backlog'),
		leadUserId: uuid('lead_user_id').references(() => users.id, { onDelete: 'set null' }),
		startDate: date('start_date'),
		endDate: date('end_date'),
		archivedAt: timestamp('archived_at', { withTimezone: true }),
		links: jsonb('links').notNull().default([]),
		position: text('position').notNull(),
		createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
		version: integer('version').notNull().default(1)
	},
	(t) => [
		unique('uq_project_modules_ws_id').on(t.workspaceId, t.id),
		unique('uq_project_modules_ws_project_id').on(t.workspaceId, t.projectId, t.id),
		foreignKey({
			columns: [t.workspaceId, t.projectId],
			foreignColumns: [projects.workspaceId, projects.id],
			name: 'fk_project_modules_project'
		}).onDelete('cascade')
	]
)

export const projectModuleMembers = pgTable(
	'project_module_members',
	{
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		moduleId: uuid('module_id').notNull(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		primaryKey({ columns: [t.workspaceId, t.moduleId, t.userId] }),
		foreignKey({
			columns: [t.workspaceId, t.moduleId],
			foreignColumns: [projectModules.workspaceId, projectModules.id],
			name: 'fk_project_module_members_module'
		}).onDelete('cascade')
	]
)

export const taskModules = pgTable(
	'task_modules',
	{
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		projectId: uuid('project_id').notNull(),
		taskId: uuid('task_id').notNull(),
		moduleId: uuid('module_id').notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		primaryKey({ columns: [t.workspaceId, t.taskId, t.moduleId] }),
		foreignKey({
			columns: [t.workspaceId, t.projectId, t.taskId],
			foreignColumns: [tasks.workspaceId, tasks.projectId, tasks.id],
			name: 'fk_task_modules_task'
		}).onDelete('cascade'),
		foreignKey({
			columns: [t.workspaceId, t.projectId, t.moduleId],
			foreignColumns: [projectModules.workspaceId, projectModules.projectId, projectModules.id],
			name: 'fk_task_modules_module'
		}).onDelete('cascade')
	]
)

export const taskActivity = pgTable(
	'task_activity',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		projectId: uuid('project_id').notNull(),
		taskId: uuid('task_id').notNull(),
		actorType: text('actor_type', { enum: ['user', 'agent', 'system'] }).notNull(),
		actorId: uuid('actor_id'),
		source: text('source', {
			enum: ['manual', 'bulk', 'worker', 'automation', 'import', 'agent', 'api']
		})
			.notNull()
			.default('manual'),
		kind: text('kind').notNull(),
		entityType: text('entity_type'),
		entityId: uuid('entity_id'),
		changes: jsonb('changes').notNull().default({}),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		foreignKey({
			columns: [t.workspaceId, t.projectId],
			foreignColumns: [projects.workspaceId, projects.id],
			name: 'fk_task_activity_project'
		}).onDelete('cascade'),
		foreignKey({
			columns: [t.workspaceId, t.taskId],
			foreignColumns: [tasks.workspaceId, tasks.id],
			name: 'fk_task_activity_task'
		}).onDelete('cascade')
	]
)

export const taskSubscribers = pgTable(
	'task_subscribers',
	{
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		taskId: uuid('task_id').notNull(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		muted: boolean('muted').notNull().default(false),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		primaryKey({ columns: [t.workspaceId, t.taskId, t.userId] }),
		foreignKey({
			columns: [t.workspaceId, t.taskId],
			foreignColumns: [tasks.workspaceId, tasks.id],
			name: 'fk_task_subscribers_task'
		}).onDelete('cascade')
	]
)

export const taskFileLinks = pgTable(
	'task_file_links',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		taskId: uuid('task_id').notNull(),
		fileId: uuid('file_id').notNull(),
		createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		unique('uq_task_file_links_ws_task_file').on(t.workspaceId, t.taskId, t.fileId),
		foreignKey({
			columns: [t.workspaceId, t.taskId],
			foreignColumns: [tasks.workspaceId, tasks.id],
			name: 'fk_task_file_links_task'
		}).onDelete('cascade')
	]
)

export const taskLinks = pgTable(
	'task_links',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		taskId: uuid('task_id').notNull(),
		url: text('url').notNull(),
		title: text('title').notNull().default(''),
		createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		foreignKey({
			columns: [t.workspaceId, t.taskId],
			foreignColumns: [tasks.workspaceId, tasks.id],
			name: 'fk_task_links_task'
		}).onDelete('cascade')
	]
)

export const taskPageLinks = pgTable(
	'task_page_links',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		taskId: uuid('task_id').notNull(),
		pageId: uuid('page_id').notNull(),
		createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		unique('uq_task_page_links_ws_task_page').on(t.workspaceId, t.taskId, t.pageId),
		foreignKey({
			columns: [t.workspaceId, t.taskId],
			foreignColumns: [tasks.workspaceId, tasks.id],
			name: 'fk_task_page_links_task'
		}).onDelete('cascade')
	]
)

export const taskCommentReactions = pgTable(
	'task_comment_reactions',
	{
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		commentId: uuid('comment_id').notNull(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		emoji: text('emoji').notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		primaryKey({ columns: [t.workspaceId, t.commentId, t.userId, t.emoji] }),
		foreignKey({
			columns: [t.workspaceId, t.commentId],
			foreignColumns: [taskComments.workspaceId, taskComments.id],
			name: 'fk_task_comment_reactions_comment'
		}).onDelete('cascade')
	]
)

export const cycleMembershipHistory = pgTable(
	'cycle_membership_history',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		projectId: uuid('project_id').notNull(),
		cycleId: uuid('cycle_id').notNull(),
		taskId: uuid('task_id').notNull(),
		action: text('action', { enum: ['added', 'removed'] }).notNull(),
		source: text('source').notNull().default('manual'),
		actorId: uuid('actor_id'),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		foreignKey({
			columns: [t.workspaceId, t.projectId],
			foreignColumns: [projects.workspaceId, projects.id],
			name: 'fk_cycle_membership_history_project'
		}).onDelete('cascade'),
		foreignKey({
			columns: [t.workspaceId, t.cycleId],
			foreignColumns: [cycles.workspaceId, cycles.id],
			name: 'fk_cycle_membership_history_cycle'
		}).onDelete('cascade'),
		foreignKey({
			columns: [t.workspaceId, t.taskId],
			foreignColumns: [tasks.workspaceId, tasks.id],
			name: 'fk_cycle_membership_history_task'
		}).onDelete('cascade')
	]
)

// ---------- Phase 4: types/properties, templates/recurrence, assignees, worklogs, intake, releases, reports ----------

export const projectTaskTypes = pgTable(
	'project_task_types',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		projectId: uuid('project_id').notNull(),
		name: text('name').notNull(),
		description: text('description').notNull().default(''),
		icon: text('icon'),
		color: text('color').notNull().default('neutral'),
		isDefault: boolean('is_default').notNull().default(false),
		position: text('position').notNull(),
		archivedAt: timestamp('archived_at', { withTimezone: true }),
		createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
		version: integer('version').notNull().default(1)
	},
	(t) => [
		unique('uq_project_task_types_ws_id').on(t.workspaceId, t.id),
		unique('uq_project_task_types_ws_proj_id').on(t.workspaceId, t.projectId, t.id),
		foreignKey({
			columns: [t.workspaceId, t.projectId],
			foreignColumns: [projects.workspaceId, projects.id],
			name: 'fk_project_task_types_project'
		}).onDelete('cascade')
	]
)

export const projectProperties = pgTable(
	'project_properties',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		projectId: uuid('project_id').notNull(),
		name: text('name').notNull(),
		description: text('description').notNull().default(''),
		type: text('type', {
			enum: [
				'text',
				'number',
				'date',
				'checkbox',
				'single_select',
				'multi_select',
				'person',
				'url',
				'currency'
			]
		}).notNull(),
		options: jsonb('options').notNull().default([]),
		required: boolean('required').notNull().default(false),
		position: text('position').notNull(),
		archivedAt: timestamp('archived_at', { withTimezone: true }),
		createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
		version: integer('version').notNull().default(1)
	},
	(t) => [
		unique('uq_project_properties_ws_id').on(t.workspaceId, t.id),
		unique('uq_project_properties_ws_proj_id').on(t.workspaceId, t.projectId, t.id),
		foreignKey({
			columns: [t.workspaceId, t.projectId],
			foreignColumns: [projects.workspaceId, projects.id],
			name: 'fk_project_properties_project'
		}).onDelete('cascade')
	]
)

export const projectTypeProperties = pgTable(
	'project_type_properties',
	{
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		projectId: uuid('project_id').notNull(),
		typeId: uuid('type_id').notNull(),
		propertyId: uuid('property_id').notNull(),
		required: boolean('required').notNull().default(false),
		position: text('position').notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		primaryKey({ columns: [t.workspaceId, t.typeId, t.propertyId] }),
		foreignKey({
			columns: [t.workspaceId, t.projectId, t.typeId],
			foreignColumns: [projectTaskTypes.workspaceId, projectTaskTypes.projectId, projectTaskTypes.id],
			name: 'fk_project_type_properties_type'
		}).onDelete('cascade'),
		foreignKey({
			columns: [t.workspaceId, t.projectId, t.propertyId],
			foreignColumns: [projectProperties.workspaceId, projectProperties.projectId, projectProperties.id],
			name: 'fk_project_type_properties_property'
		}).onDelete('cascade')
	]
)

export const taskPropertyValues = pgTable(
	'task_property_values',
	{
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		projectId: uuid('project_id').notNull(),
		taskId: uuid('task_id').notNull(),
		propertyId: uuid('property_id').notNull(),
		value: jsonb('value').notNull(),
		updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		primaryKey({ columns: [t.workspaceId, t.taskId, t.propertyId] }),
		foreignKey({
			columns: [t.workspaceId, t.projectId, t.taskId],
			foreignColumns: [tasks.workspaceId, tasks.projectId, tasks.id],
			name: 'fk_task_property_values_task'
		}).onDelete('cascade'),
		foreignKey({
			columns: [t.workspaceId, t.projectId, t.propertyId],
			foreignColumns: [projectProperties.workspaceId, projectProperties.projectId, projectProperties.id],
			name: 'fk_task_property_values_property'
		}).onDelete('cascade')
	]
)

export const projectTemplates = pgTable(
	'project_templates',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		description: text('description').notNull().default(''),
		definition: jsonb('definition').notNull().default({}),
		createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
		version: integer('version').notNull().default(1)
	},
	(t) => [unique('uq_project_templates_ws_id').on(t.workspaceId, t.id)]
)

export const taskTemplates = pgTable(
	'task_templates',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		projectId: uuid('project_id').notNull(),
		name: text('name').notNull(),
		description: text('description').notNull().default(''),
		definition: jsonb('definition').notNull().default({}),
		archivedAt: timestamp('archived_at', { withTimezone: true }),
		createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
		version: integer('version').notNull().default(1)
	},
	(t) => [
		unique('uq_task_templates_ws_id').on(t.workspaceId, t.id),
		unique('uq_task_templates_ws_proj_id').on(t.workspaceId, t.projectId, t.id),
		foreignKey({
			columns: [t.workspaceId, t.projectId],
			foreignColumns: [projects.workspaceId, projects.id],
			name: 'fk_task_templates_project'
		}).onDelete('cascade')
	]
)

export const taskRecurrences = pgTable(
	'task_recurrences',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		projectId: uuid('project_id').notNull(),
		name: text('name').notNull(),
		templateId: uuid('template_id'),
		definition: jsonb('definition').notNull().default({}),
		rule: jsonb('rule').notNull().default({}),
		timezone: text('timezone').notNull().default('UTC'),
		anchorDate: date('anchor_date').notNull(),
		startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
		endsAt: timestamp('ends_at', { withTimezone: true }),
		enabled: boolean('enabled').notNull().default(true),
		catchUp: text('catch_up', { enum: ['latest', 'skip'] })
			.notNull()
			.default('latest'),
		nextOccurrenceAt: timestamp('next_occurrence_at', { withTimezone: true }),
		lastGeneratedAt: timestamp('last_generated_at', { withTimezone: true }),
		createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
		version: integer('version').notNull().default(1)
	},
	(t) => [
		unique('uq_task_recurrences_ws_id').on(t.workspaceId, t.id),
		unique('uq_task_recurrences_ws_proj_id').on(t.workspaceId, t.projectId, t.id),
		foreignKey({
			columns: [t.workspaceId, t.projectId],
			foreignColumns: [projects.workspaceId, projects.id],
			name: 'fk_task_recurrences_project'
		}).onDelete('cascade')
	]
)

export const taskRecurrenceOccurrences = pgTable(
	'task_recurrence_occurrences',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		projectId: uuid('project_id').notNull(),
		recurrenceId: uuid('recurrence_id').notNull(),
		occurrenceAt: timestamp('occurrence_at', { withTimezone: true }).notNull(),
		status: text('status', { enum: ['generated', 'skipped'] }).notNull(),
		taskId: uuid('task_id'),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		unique('uq_task_recurrence_occ_unique').on(t.workspaceId, t.recurrenceId, t.occurrenceAt),
		foreignKey({
			columns: [t.workspaceId, t.projectId, t.recurrenceId],
			foreignColumns: [taskRecurrences.workspaceId, taskRecurrences.projectId, taskRecurrences.id],
			name: 'fk_task_recurrence_occurrences_recurrence'
		}).onDelete('cascade'),
		foreignKey({
			columns: [t.workspaceId, t.taskId],
			foreignColumns: [tasks.workspaceId, tasks.id],
			name: 'fk_task_recurrence_occurrences_task'
		}).onDelete('set null')
	]
)

export const taskRecurrenceExceptions = pgTable(
	'task_recurrence_exceptions',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		projectId: uuid('project_id').notNull(),
		recurrenceId: uuid('recurrence_id').notNull(),
		occurrenceAt: timestamp('occurrence_at', { withTimezone: true }).notNull(),
		action: text('action', { enum: ['skip', 'reschedule'] }).notNull(),
		rescheduleTo: timestamp('reschedule_to', { withTimezone: true }),
		createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		unique('uq_task_recurrence_exc_unique').on(t.workspaceId, t.recurrenceId, t.occurrenceAt),
		foreignKey({
			columns: [t.workspaceId, t.projectId, t.recurrenceId],
			foreignColumns: [taskRecurrences.workspaceId, taskRecurrences.projectId, taskRecurrences.id],
			name: 'fk_task_recurrence_exceptions_recurrence'
		}).onDelete('cascade')
	]
)

export const taskAssignees = pgTable(
	'task_assignees',
	{
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		projectId: uuid('project_id').notNull(),
		taskId: uuid('task_id').notNull(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		primaryKey({ columns: [t.workspaceId, t.taskId, t.userId] }),
		foreignKey({
			columns: [t.workspaceId, t.projectId, t.taskId],
			foreignColumns: [tasks.workspaceId, tasks.projectId, tasks.id],
			name: 'fk_task_assignees_task'
		}).onDelete('cascade')
	]
)

export const taskWorklogs = pgTable(
	'task_worklogs',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		projectId: uuid('project_id').notNull(),
		taskId: uuid('task_id').notNull(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
		endedAt: timestamp('ended_at', { withTimezone: true }),
		durationSeconds: integer('duration_seconds'),
		note: text('note').notNull().default(''),
		timezone: text('timezone').notNull().default('UTC'),
		source: text('source', { enum: ['manual', 'timer'] })
			.notNull()
			.default('manual'),
		deletedAt: timestamp('deleted_at', { withTimezone: true }),
		createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
		version: integer('version').notNull().default(1)
	},
	(t) => [
		unique('uq_task_worklogs_ws_id').on(t.workspaceId, t.id),
		foreignKey({
			columns: [t.workspaceId, t.projectId, t.taskId],
			foreignColumns: [tasks.workspaceId, tasks.projectId, tasks.id],
			name: 'fk_task_worklogs_task'
		}).onDelete('cascade')
	]
)

export const taskWorklogHistory = pgTable(
	'task_worklog_history',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		projectId: uuid('project_id').notNull(),
		taskId: uuid('task_id').notNull(),
		worklogId: uuid('worklog_id').notNull(),
		action: text('action', { enum: ['created', 'updated', 'deleted', 'started', 'stopped'] }).notNull(),
		actorId: uuid('actor_id').references(() => users.id, { onDelete: 'set null' }),
		before: jsonb('before'),
		after: jsonb('after'),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		foreignKey({
			columns: [t.workspaceId, t.worklogId],
			foreignColumns: [taskWorklogs.workspaceId, taskWorklogs.id],
			name: 'fk_task_worklog_history_worklog'
		}).onDelete('cascade')
	]
)

export const capacityAllocations = pgTable(
	'capacity_allocations',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		projectId: uuid('project_id'),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		startDate: date('start_date').notNull(),
		endDate: date('end_date').notNull(),
		allocationPercent: numeric('allocation_percent', { precision: 5, scale: 2 }).notNull(),
		note: text('note').notNull().default(''),
		createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
		version: integer('version').notNull().default(1)
	},
	(t) => [unique('uq_capacity_allocations_ws_id').on(t.workspaceId, t.id)]
)

export const intakeSlaPolicies = pgTable(
	'intake_sla_policies',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		projectId: uuid('project_id'),
		name: text('name').notNull(),
		businessHours: jsonb('business_hours').notNull().default({}),
		firstResponseMinutes: integer('first_response_minutes').notNull(),
		resolutionMinutes: integer('resolution_minutes').notNull(),
		pauseOnSnooze: boolean('pause_on_snooze').notNull().default(true),
		escalationUserId: uuid('escalation_user_id').references(() => users.id, { onDelete: 'set null' }),
		enabled: boolean('enabled').notNull().default(true),
		createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
		version: integer('version').notNull().default(1)
	},
	(t) => [unique('uq_intake_sla_policies_ws_id').on(t.workspaceId, t.id)]
)

export const intakeForms = pgTable(
	'intake_forms',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		projectId: uuid('project_id').notNull(),
		name: text('name').notNull(),
		description: text('description').notNull().default(''),
		fields: jsonb('fields').notNull().default([]),
		token: text('token').notNull(),
		enabled: boolean('enabled').notNull().default(true),
		expiresAt: timestamp('expires_at', { withTimezone: true }),
		revokedAt: timestamp('revoked_at', { withTimezone: true }),
		submissionLimit: integer('submission_limit'),
		submissionsCount: integer('submissions_count').notNull().default(0),
		defaultStatusId: uuid('default_status_id'),
		defaultAssigneeId: uuid('default_assignee_id').references(() => users.id, { onDelete: 'set null' }),
		defaultLabelIds: jsonb('default_label_ids').notNull().default([]),
		reviewerUserIds: jsonb('reviewer_user_ids').notNull().default([]),
		slaPolicyId: uuid('sla_policy_id'),
		mailboxInboxId: uuid('mailbox_inbox_id'),
		createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
		version: integer('version').notNull().default(1)
	},
	(t) => [
		unique('uq_intake_forms_ws_id').on(t.workspaceId, t.id),
		unique('uq_intake_forms_ws_proj_id').on(t.workspaceId, t.projectId, t.id),
		foreignKey({
			columns: [t.workspaceId, t.projectId],
			foreignColumns: [projects.workspaceId, projects.id],
			name: 'fk_intake_forms_project'
		}).onDelete('cascade')
	]
)

export const intakeFormSubmissions = pgTable(
	'intake_form_submissions',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		projectId: uuid('project_id').notNull(),
		formId: uuid('form_id').notNull(),
		taskId: uuid('task_id').notNull(),
		submissionKey: text('submission_key'),
		receiptToken: text('receipt_token').notNull(),
		fields: jsonb('fields').notNull().default({}),
		submitterEmail: text('submitter_email'),
		submitterName: text('submitter_name'),
		customerRequestKey: text('customer_request_key'),
		sourceDetail: text('source_detail'),
		submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		unique('uq_intake_form_submissions_ws_id').on(t.workspaceId, t.id),
		foreignKey({
			columns: [t.workspaceId, t.projectId, t.formId],
			foreignColumns: [intakeForms.workspaceId, intakeForms.projectId, intakeForms.id],
			name: 'fk_intake_form_submissions_form'
		}).onDelete('cascade'),
		foreignKey({
			columns: [t.workspaceId, t.taskId],
			foreignColumns: [tasks.workspaceId, tasks.id],
			name: 'fk_intake_form_submissions_task'
		}).onDelete('cascade')
	]
)

export const intakeRequestSla = pgTable(
	'intake_request_sla',
	{
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		projectId: uuid('project_id').notNull(),
		taskId: uuid('task_id').notNull(),
		policyId: uuid('policy_id'),
		submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull().defaultNow(),
		firstResponseAt: timestamp('first_response_at', { withTimezone: true }),
		resolvedAt: timestamp('resolved_at', { withTimezone: true }),
		escalatedAt: timestamp('escalated_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		primaryKey({ columns: [t.workspaceId, t.taskId] }),
		foreignKey({
			columns: [t.workspaceId, t.projectId, t.taskId],
			foreignColumns: [tasks.workspaceId, tasks.projectId, tasks.id],
			name: 'fk_intake_request_sla_task'
		}).onDelete('cascade')
	]
)

export const intakeSlaPauses = pgTable(
	'intake_sla_pauses',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		projectId: uuid('project_id').notNull(),
		taskId: uuid('task_id').notNull(),
		startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
		endedAt: timestamp('ended_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		foreignKey({
			columns: [t.workspaceId, t.projectId, t.taskId],
			foreignColumns: [tasks.workspaceId, tasks.projectId, tasks.id],
			name: 'fk_intake_sla_pauses_task'
		}).onDelete('cascade')
	]
)

export const projectReleases = pgTable(
	'project_releases',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		projectId: uuid('project_id').notNull(),
		name: text('name').notNull(),
		description: text('description').notNull().default(''),
		status: text('status', {
			enum: ['planned', 'in_progress', 'frozen', 'released', 'cancelled']
		})
			.notNull()
			.default('planned'),
		ownerUserId: uuid('owner_user_id').references(() => users.id, { onDelete: 'set null' }),
		startDate: date('start_date'),
		releaseDate: date('release_date'),
		frozenAt: timestamp('frozen_at', { withTimezone: true }),
		releasedAt: timestamp('released_at', { withTimezone: true }),
		changelog: text('changelog').notNull().default(''),
		createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
		version: integer('version').notNull().default(1)
	},
	(t) => [
		unique('uq_project_releases_ws_id').on(t.workspaceId, t.id),
		unique('uq_project_releases_ws_proj_id').on(t.workspaceId, t.projectId, t.id),
		foreignKey({
			columns: [t.workspaceId, t.projectId],
			foreignColumns: [projects.workspaceId, projects.id],
			name: 'fk_project_releases_project'
		}).onDelete('cascade')
	]
)

export const releaseTasks = pgTable(
	'release_tasks',
	{
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		projectId: uuid('project_id').notNull(),
		releaseId: uuid('release_id').notNull(),
		taskId: uuid('task_id').notNull(),
		addedBy: uuid('added_by').references(() => users.id, { onDelete: 'set null' }),
		addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		primaryKey({ columns: [t.workspaceId, t.releaseId, t.taskId] }),
		foreignKey({
			columns: [t.workspaceId, t.projectId, t.releaseId],
			foreignColumns: [projectReleases.workspaceId, projectReleases.projectId, projectReleases.id],
			name: 'fk_release_tasks_release'
		}).onDelete('cascade'),
		foreignKey({
			columns: [t.workspaceId, t.projectId, t.taskId],
			foreignColumns: [tasks.workspaceId, tasks.projectId, tasks.id],
			name: 'fk_release_tasks_task'
		}).onDelete('cascade')
	]
)

export const roadmapPublications = pgTable(
	'roadmap_publications',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		projectId: uuid('project_id').notNull(),
		name: text('name').notNull(),
		targetType: text('target_type', { enum: ['releases', 'view'] }).notNull(),
		releaseId: uuid('release_id'),
		viewId: uuid('view_id'),
		token: text('token').notNull(),
		status: text('status', { enum: ['draft', 'published', 'revoked'] })
			.notNull()
			.default('draft'),
		fieldAllowlist: jsonb('field_allowlist').notNull().default([]),
		snapshot: jsonb('snapshot'),
		createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
		publishedAt: timestamp('published_at', { withTimezone: true }),
		revokedAt: timestamp('revoked_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
		version: integer('version').notNull().default(1)
	},
	(t) => [
		unique('uq_roadmap_publications_ws_id').on(t.workspaceId, t.id),
		unique('uq_roadmap_publications_ws_proj_id').on(t.workspaceId, t.projectId, t.id),
		foreignKey({
			columns: [t.workspaceId, t.projectId],
			foreignColumns: [projects.workspaceId, projects.id],
			name: 'fk_roadmap_publications_project'
		}).onDelete('cascade')
	]
)

export const savedReports = pgTable(
	'saved_reports',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		projectId: uuid('project_id'),
		name: text('name').notNull(),
		description: text('description').notNull().default(''),
		definition: jsonb('definition').notNull().default({}),
		createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
		version: integer('version').notNull().default(1)
	},
	(t) => [unique('uq_saved_reports_ws_id').on(t.workspaceId, t.id)]
)

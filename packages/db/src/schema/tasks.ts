// Tasks tables — owned by the `tasks` module (§5.4, §8.3).
import { sql } from 'drizzle-orm'
import {
	boolean,
	check,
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
		title: text('title').notNull(),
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

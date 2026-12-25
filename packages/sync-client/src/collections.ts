/**
 * TanStack DB reactive collections backed by Huriro's change feed (§9.5).
 */
import type {
	CycleDto,
	DocDatabaseDto,
	DocDatabasePropertyDto,
	DocDatabaseRowDto,
	DocDatabaseViewDto,
	DocPageDto,
	InitiativeDto,
	IntakeFormDto,
	LabelDto,
	NotificationDto,
	ProjectDto,
	ProjectFavoriteDto,
	ProjectLabelLinkDto,
	ProjectMilestoneDto,
	ProjectModuleDto,
	ProjectPageLinkDto,
	ProjectPropertyDto,
	ProjectReleaseDto,
	ProjectStatusDto,
	ProjectTaskTypeDto,
	ProjectUpdateDto,
	SavedViewDto,
	SavedViewFavoriteDto,
	SyncChangeDto,
	SyncSnapshotResponse,
	TaskDto,
	TaskRecurrenceDto,
	TaskRelationDto,
	TaskTemplateDto,
	TeamspaceDto,
	UserAvailabilityDto
} from '@huriro/contracts'
import { type Collection, createCollection } from '@tanstack/db'

interface SyncDriver<T extends { readonly id: string }> {
	begin: (options?: { snapshot?: boolean }) => void
	write: (msg: { type: 'insert' | 'update'; value: T } | { type: 'delete'; key: string }) => void
	commit: () => unknown
	markReady: () => void
	truncate: (options?: { markReady?: boolean }) => void
}

interface ManagedCollection<T extends { readonly id: string }> {
	readonly collection: Collection<T, string>
	replaceAll(items: readonly T[]): void
	upsertMany(items: readonly T[], upsertOpts?: { readonly force?: boolean }): void
	deleteMany(keys: readonly string[]): void
	markReady(): void
	values(): T[]
	hasLostState(): boolean
	clearLostState(): void
}

interface ManagedCollectionOptions<T> {
	/**
	 * Write guard consulted before overwriting an EXISTING row. Return false to
	 * skip the write — used by the tasks collection for version-guarded upserts
	 * so stale tier-2 hydration pages can never clobber newer rows that arrived
	 * through the change feed (§8.1, ADR-0031).
	 */
	readonly guardWrite?: ((incoming: T, existing: T) => boolean) | undefined
}

function makeManagedCollection<T extends { readonly id: string }>(
	id: string,
	opts?: ManagedCollectionOptions<T>
): ManagedCollection<T> {
	let driver: SyncDriver<T> | null = null
	let lost = false

	const collection = createCollection<T, string>({
		id,
		getKey: (item) => item.id,
		// These collections are the replica's source of truth (exportState reads
		// them), so idle garbage collection must never wipe them.
		gcTime: 0,
		startSync: true,
		sync: {
			rowUpdateMode: 'full',
			sync: (ctx) => {
				driver = {
					begin: (opts) => ctx.begin(opts),
					write: (msg) => ctx.write(msg as Parameters<typeof ctx.write>[0]),
					commit: () => ctx.commit(),
					markReady: () => ctx.markReady(),
					truncate: (opts) => ctx.truncate(opts)
				}
			}
		}
	})

	// Ensure sync adapter initialized even if startSync deferred.
	if (!driver) {
		void collection.preload().catch(() => {})
	}

	function ensureDriver(): SyncDriver<T> {
		if (collection.status === 'cleaned-up') {
			// Defense in depth for a pre-gcTime runtime or explicit cleanup: restart
			// the sync adapter so writes land, but remember that rows may be missing.
			lost = true
			collection.startSyncImmediate()
		}
		if (!driver) {
			throw new Error(`Sync driver for collection "${id}" is not initialized`)
		}
		return driver
	}

	return {
		collection,
		replaceAll(items) {
			const d = ensureDriver()
			d.begin({ snapshot: true })
			for (const item of items) {
				d.write({ type: 'insert', value: item })
			}
			d.commit()
			d.markReady()
		},
		upsertMany(items, upsertOpts) {
			if (items.length === 0) return
			const d = ensureDriver()
			d.begin()
			for (const item of items) {
				const existing = collection.get(item.id)
				if (
					existing !== undefined &&
					!upsertOpts?.force &&
					opts?.guardWrite &&
					!opts.guardWrite(item, existing)
				) {
					continue
				}
				d.write({ type: existing !== undefined ? 'update' : 'insert', value: item })
			}
			d.commit()
			d.markReady()
		},
		deleteMany(keys) {
			const existing = keys.filter((k) => collection.has(k))
			if (existing.length === 0) return
			const d = ensureDriver()
			d.begin()
			for (const k of existing) {
				d.write({ type: 'delete', key: k })
			}
			d.commit()
			d.markReady()
		},
		markReady() {
			ensureDriver().markReady()
		},
		values() {
			if (collection.status === 'cleaned-up') lost = true
			return [...collection.values()]
		},
		hasLostState() {
			return lost || collection.status === 'cleaned-up'
		},
		clearLostState() {
			lost = false
		}
	}
}

// Replicas persisted by builds affected by the idle-GC bug can carry an
// advanced cursor beside rows the GC silently removed. Bumping the schema makes
// bootstrap render those rows locally but reset the cursor to 0, so one
// authoritative full snapshot heals the replica.
export const REPLICA_SCHEMA_VERSION = 8

/** Tier-2 retention window — must mirror the server's 30d core-snapshot cutoff (§8.1). */
export const TIER2_RETENTION_MS = 30 * 24 * 60 * 60 * 1000

/**
 * True when a task belongs to the lazy tier-2 history tier: closed over 30
 * days ago or deleted over 30 days ago. Reopened/undone rows (closedAt/deletedAt
 * cleared, or recent) are tier-1 shaped and survive scope purges — this check is
 * the exact mirror of the server's `listCoreSnapshotTasks` exclusion filter.
 */
export function isTier2Task(task: Pick<TaskDto, 'closedAt' | 'deletedAt'>, nowMs: number): boolean {
	const cutoff = nowMs - TIER2_RETENTION_MS
	if (task.closedAt !== null && Date.parse(task.closedAt) < cutoff) return true
	if (task.deletedAt !== null && Date.parse(task.deletedAt) < cutoff) return true
	return false
}

export interface PersistedReplicaState {
	/** Versioned so older replicas can render locally without trusted-cursor drift. */
	readonly schemaVersion?: number | undefined
	readonly cursor: number
	readonly projects: ProjectDto[]
	readonly projectStatuses: ProjectStatusDto[]
	readonly labels: LabelDto[]
	readonly cycles: CycleDto[]
	readonly tasks: TaskDto[]
	readonly taskRelations?: TaskRelationDto[] | undefined
	readonly initiatives?: InitiativeDto[] | undefined
	readonly projectMilestones?: ProjectMilestoneDto[] | undefined
	readonly projectUpdates?: ProjectUpdateDto[] | undefined
	readonly savedViews: SavedViewDto[]
	readonly projectFavorites?: ProjectFavoriteDto[] | undefined
	readonly savedViewFavorites?: SavedViewFavoriteDto[] | undefined
	readonly projectLabelLinks?: ProjectLabelLinkDto[] | undefined
	readonly projectPageLinks?: ProjectPageLinkDto[] | undefined
	readonly projectModules?: ProjectModuleDto[] | undefined
	readonly projectTaskTypes?: ProjectTaskTypeDto[] | undefined
	readonly projectProperties?: ProjectPropertyDto[] | undefined
	readonly taskTemplates?: TaskTemplateDto[] | undefined
	readonly taskRecurrences?: TaskRecurrenceDto[] | undefined
	readonly projectReleases?: ProjectReleaseDto[] | undefined
	readonly intakeForms?: IntakeFormDto[] | undefined
	readonly notifications: NotificationDto[]
	readonly docPages?: DocPageDto[] | undefined
	readonly teamspaces?: TeamspaceDto[] | undefined
	readonly docDatabases?: DocDatabaseDto[] | undefined
	readonly docDatabaseProperties?: DocDatabasePropertyDto[] | undefined
	readonly docDatabaseRows?: DocDatabaseRowDto[] | undefined
	readonly docDatabaseViews?: DocDatabaseViewDto[] | undefined
	readonly userAvailability?: UserAvailabilityDto[] | undefined
}

export class HuriroSyncCollections {
	readonly projectsManaged = makeManagedCollection<ProjectDto>('projects')
	readonly statusesManaged = makeManagedCollection<ProjectStatusDto>('project_statuses')
	readonly labelsManaged = makeManagedCollection<LabelDto>('labels')
	readonly cyclesManaged = makeManagedCollection<CycleDto>('cycles')
	// Version-guarded upserts (§8.1): `version` is server-authoritative and
	// monotonic per task, so a write carrying a strictly older version is always
	// stale — critically, tier-2 history hydration pages must never clobber newer
	// rows that arrived through the change feed mid-pagination. Equal versions
	// pass so idempotent rewrites and same-version optimistic writes still apply.
	readonly tasksManaged = makeManagedCollection<TaskDto>('tasks', {
		guardWrite: (incoming, existing) => incoming.version >= existing.version
	})
	readonly taskRelationsManaged = makeManagedCollection<TaskRelationDto>('task_relations')
	readonly initiativesManaged = makeManagedCollection<InitiativeDto>('initiatives')
	readonly milestonesManaged = makeManagedCollection<ProjectMilestoneDto>('project_milestones')
	readonly projectUpdatesManaged = makeManagedCollection<ProjectUpdateDto>('project_updates')
	readonly viewsManaged = makeManagedCollection<SavedViewDto>('saved_views')
	readonly projectFavoritesManaged = makeManagedCollection<ProjectFavoriteDto>('project_favorites')
	readonly savedViewFavoritesManaged = makeManagedCollection<SavedViewFavoriteDto>('saved_view_favorites')
	readonly projectLabelLinksManaged = makeManagedCollection<ProjectLabelLinkDto>('project_label_links')
	readonly projectPageLinksManaged = makeManagedCollection<ProjectPageLinkDto>('project_page_links')
	readonly projectModulesManaged = makeManagedCollection<ProjectModuleDto>('project_modules', {
		guardWrite: (incoming, existing) => incoming.version >= existing.version
	})
	readonly projectTaskTypesManaged = makeManagedCollection<ProjectTaskTypeDto>('project_task_types', {
		guardWrite: (incoming, existing) => incoming.version >= existing.version
	})
	readonly projectPropertiesManaged = makeManagedCollection<ProjectPropertyDto>('project_properties', {
		guardWrite: (incoming, existing) => incoming.version >= existing.version
	})
	readonly taskTemplatesManaged = makeManagedCollection<TaskTemplateDto>('task_templates', {
		guardWrite: (incoming, existing) => incoming.version >= existing.version
	})
	readonly taskRecurrencesManaged = makeManagedCollection<TaskRecurrenceDto>('task_recurrences', {
		guardWrite: (incoming, existing) => incoming.version >= existing.version
	})
	readonly projectReleasesManaged = makeManagedCollection<ProjectReleaseDto>('project_releases', {
		guardWrite: (incoming, existing) => incoming.version >= existing.version
	})
	readonly intakeFormsManaged = makeManagedCollection<IntakeFormDto>('intake_forms', {
		guardWrite: (incoming, existing) => incoming.version >= existing.version
	})
	readonly notificationsManaged = makeManagedCollection<NotificationDto>('notifications')
	readonly docPagesManaged = makeManagedCollection<DocPageDto>('doc_pages')
	readonly teamspacesManaged = makeManagedCollection<TeamspaceDto>('teamspaces')
	readonly docDatabasesManaged = makeManagedCollection<DocDatabaseDto>('doc_databases')
	readonly docDatabasePropertiesManaged =
		makeManagedCollection<DocDatabasePropertyDto>('doc_database_properties')
	readonly docDatabaseRowsManaged = makeManagedCollection<DocDatabaseRowDto>('doc_database_rows', {
		guardWrite: (incoming, existing) => incoming.version >= existing.version
	})
	readonly docDatabaseViewsManaged = makeManagedCollection<DocDatabaseViewDto>('doc_database_views')
	readonly userAvailabilityManaged = makeManagedCollection<UserAvailabilityDto>('user_availability', {
		guardWrite: (incoming, existing) => incoming.version >= existing.version
	})

	private get allManagedCollections(): readonly { hasLostState(): boolean; clearLostState(): void }[] {
		return [
			this.projectsManaged,
			this.statusesManaged,
			this.labelsManaged,
			this.cyclesManaged,
			this.tasksManaged,
			this.taskRelationsManaged,
			this.initiativesManaged,
			this.milestonesManaged,
			this.projectUpdatesManaged,
			this.viewsManaged,
			this.projectFavoritesManaged,
			this.savedViewFavoritesManaged,
			this.projectLabelLinksManaged,
			this.projectPageLinksManaged,
			this.projectModulesManaged,
			this.projectTaskTypesManaged,
			this.projectPropertiesManaged,
			this.taskTemplatesManaged,
			this.taskRecurrencesManaged,
			this.projectReleasesManaged,
			this.intakeFormsManaged,
			this.notificationsManaged,
			this.docPagesManaged,
			this.teamspacesManaged,
			this.docDatabasesManaged,
			this.docDatabasePropertiesManaged,
			this.docDatabaseRowsManaged,
			this.docDatabaseViewsManaged,
			this.userAvailabilityManaged
		]
	}

	hasLostState(): boolean {
		return this.allManagedCollections.some((managed) => managed.hasLostState())
	}

	clearLostState(): void {
		for (const managed of this.allManagedCollections) {
			managed.clearLostState()
		}
	}

	get projects(): Collection<ProjectDto, string> {
		return this.projectsManaged.collection
	}
	get projectStatuses(): Collection<ProjectStatusDto, string> {
		return this.statusesManaged.collection
	}
	get labels(): Collection<LabelDto, string> {
		return this.labelsManaged.collection
	}
	get cycles(): Collection<CycleDto, string> {
		return this.cyclesManaged.collection
	}
	get tasks(): Collection<TaskDto, string> {
		return this.tasksManaged.collection
	}
	get taskRelations(): Collection<TaskRelationDto, string> {
		return this.taskRelationsManaged.collection
	}
	get initiatives(): Collection<InitiativeDto, string> {
		return this.initiativesManaged.collection
	}
	get projectMilestones(): Collection<ProjectMilestoneDto, string> {
		return this.milestonesManaged.collection
	}
	get projectUpdates(): Collection<ProjectUpdateDto, string> {
		return this.projectUpdatesManaged.collection
	}
	get savedViews(): Collection<SavedViewDto, string> {
		return this.viewsManaged.collection
	}
	get projectFavorites(): Collection<ProjectFavoriteDto, string> {
		return this.projectFavoritesManaged.collection
	}
	get savedViewFavorites(): Collection<SavedViewFavoriteDto, string> {
		return this.savedViewFavoritesManaged.collection
	}
	get projectLabelLinks(): Collection<ProjectLabelLinkDto, string> {
		return this.projectLabelLinksManaged.collection
	}
	get projectPageLinks(): Collection<ProjectPageLinkDto, string> {
		return this.projectPageLinksManaged.collection
	}
	get projectModules(): Collection<ProjectModuleDto, string> {
		return this.projectModulesManaged.collection
	}
	get projectTaskTypes(): Collection<ProjectTaskTypeDto, string> {
		return this.projectTaskTypesManaged.collection
	}
	get projectProperties(): Collection<ProjectPropertyDto, string> {
		return this.projectPropertiesManaged.collection
	}
	get taskTemplates(): Collection<TaskTemplateDto, string> {
		return this.taskTemplatesManaged.collection
	}
	get taskRecurrences(): Collection<TaskRecurrenceDto, string> {
		return this.taskRecurrencesManaged.collection
	}
	get projectReleases(): Collection<ProjectReleaseDto, string> {
		return this.projectReleasesManaged.collection
	}
	get intakeForms(): Collection<IntakeFormDto, string> {
		return this.intakeFormsManaged.collection
	}
	get notifications(): Collection<NotificationDto, string> {
		return this.notificationsManaged.collection
	}
	get docPages(): Collection<DocPageDto, string> {
		return this.docPagesManaged.collection
	}
	get teamspaces(): Collection<TeamspaceDto, string> {
		return this.teamspacesManaged.collection
	}
	get docDatabases(): Collection<DocDatabaseDto, string> {
		return this.docDatabasesManaged.collection
	}
	get docDatabaseProperties(): Collection<DocDatabasePropertyDto, string> {
		return this.docDatabasePropertiesManaged.collection
	}
	get docDatabaseRows(): Collection<DocDatabaseRowDto, string> {
		return this.docDatabaseRowsManaged.collection
	}
	get docDatabaseViews(): Collection<DocDatabaseViewDto, string> {
		return this.docDatabaseViewsManaged.collection
	}
	get userAvailability(): Collection<UserAvailabilityDto, string> {
		return this.userAvailabilityManaged.collection
	}

	markAllReady(): void {
		this.projectsManaged.markReady()
		this.statusesManaged.markReady()
		this.labelsManaged.markReady()
		this.cyclesManaged.markReady()
		this.tasksManaged.markReady()
		this.taskRelationsManaged.markReady()
		this.initiativesManaged.markReady()
		this.milestonesManaged.markReady()
		this.projectUpdatesManaged.markReady()
		this.viewsManaged.markReady()
		this.projectFavoritesManaged.markReady()
		this.savedViewFavoritesManaged.markReady()
		this.projectLabelLinksManaged.markReady()
		this.projectPageLinksManaged.markReady()
		this.projectModulesManaged.markReady()
		this.projectTaskTypesManaged.markReady()
		this.projectPropertiesManaged.markReady()
		this.taskTemplatesManaged.markReady()
		this.taskRecurrencesManaged.markReady()
		this.projectReleasesManaged.markReady()
		this.intakeFormsManaged.markReady()
		this.notificationsManaged.markReady()
		this.docPagesManaged.markReady()
		this.teamspacesManaged.markReady()
		this.docDatabasesManaged.markReady()
		this.docDatabasePropertiesManaged.markReady()
		this.docDatabaseRowsManaged.markReady()
		this.docDatabaseViewsManaged.markReady()
		this.userAvailabilityManaged.markReady()
	}

	applyFullSnapshot(snap: SyncSnapshotResponse | PersistedReplicaState): void {
		this.projectsManaged.replaceAll(snap.projects as unknown as ProjectDto[])
		this.statusesManaged.replaceAll(snap.projectStatuses as unknown as ProjectStatusDto[])
		this.labelsManaged.replaceAll(snap.labels as unknown as LabelDto[])
		this.cyclesManaged.replaceAll(snap.cycles as unknown as CycleDto[])
		// Tier-aware tasks handling (§8.1, ADR-0031): the server's tier-1 core
		// snapshot legitimately OMITS closed/deleted-over-30d tasks, so a plain
		// replace would silently wipe every hydrated tier-2 history row. Preserve
		// local rows that are still tier-2 shaped and absent from the snapshot;
		// rows present in the snapshot (e.g. reopened since hydration) take the
		// authoritative server copy. Tier-1 rows missing from the snapshot are
		// dropped as before — they were deleted or revoked.
		const snapTasks = snap.tasks as unknown as TaskDto[]
		const snapTaskIds = new Set(snapTasks.map((i) => i.id))
		const nowMs = Date.now()
		const preservedTier2 = this.tasksManaged
			.values()
			.filter((i) => !snapTaskIds.has(i.id) && isTier2Task(i, nowMs))
		this.tasksManaged.replaceAll([...snapTasks, ...preservedTier2])
		this.taskRelationsManaged.replaceAll((snap.taskRelations ?? []) as unknown as TaskRelationDto[])
		this.initiativesManaged.replaceAll((snap.initiatives ?? []) as unknown as InitiativeDto[])
		this.milestonesManaged.replaceAll((snap.projectMilestones ?? []) as unknown as ProjectMilestoneDto[])
		this.projectUpdatesManaged.replaceAll((snap.projectUpdates ?? []) as unknown as ProjectUpdateDto[])
		this.viewsManaged.replaceAll(snap.savedViews as unknown as SavedViewDto[])
		this.projectFavoritesManaged.replaceAll((snap.projectFavorites ?? []) as unknown as ProjectFavoriteDto[])
		this.savedViewFavoritesManaged.replaceAll(
			(snap.savedViewFavorites ?? []) as unknown as SavedViewFavoriteDto[]
		)
		this.projectLabelLinksManaged.replaceAll(
			(snap.projectLabelLinks ?? []) as unknown as ProjectLabelLinkDto[]
		)
		this.projectPageLinksManaged.replaceAll((snap.projectPageLinks ?? []) as unknown as ProjectPageLinkDto[])
		this.projectModulesManaged.replaceAll((snap.projectModules ?? []) as unknown as ProjectModuleDto[])
		this.projectTaskTypesManaged.replaceAll((snap.projectTaskTypes ?? []) as unknown as ProjectTaskTypeDto[])
		this.projectPropertiesManaged.replaceAll(
			(snap.projectProperties ?? []) as unknown as ProjectPropertyDto[]
		)
		this.taskTemplatesManaged.replaceAll((snap.taskTemplates ?? []) as unknown as TaskTemplateDto[])
		this.taskRecurrencesManaged.replaceAll((snap.taskRecurrences ?? []) as unknown as TaskRecurrenceDto[])
		this.projectReleasesManaged.replaceAll((snap.projectReleases ?? []) as unknown as ProjectReleaseDto[])
		this.intakeFormsManaged.replaceAll((snap.intakeForms ?? []) as unknown as IntakeFormDto[])
		this.notificationsManaged.replaceAll(snap.notifications as unknown as NotificationDto[])
		this.docPagesManaged.replaceAll((snap.docPages ?? []) as unknown as DocPageDto[])
		this.teamspacesManaged.replaceAll((snap.teamspaces ?? []) as unknown as TeamspaceDto[])
		this.userAvailabilityManaged.replaceAll((snap.userAvailability ?? []) as unknown as UserAvailabilityDto[])
		// Persisted replicas include tier-2 database collections; server core
		// snapshots omit them so existing hydrated databases are preserved.
		const maybePersisted = snap as PersistedReplicaState
		if (maybePersisted.docDatabases !== undefined) {
			this.docDatabasesManaged.replaceAll(maybePersisted.docDatabases)
		}
		if (maybePersisted.docDatabaseProperties !== undefined) {
			this.docDatabasePropertiesManaged.replaceAll(maybePersisted.docDatabaseProperties)
		}
		if (maybePersisted.docDatabaseRows !== undefined) {
			this.docDatabaseRowsManaged.replaceAll(maybePersisted.docDatabaseRows)
		}
		if (maybePersisted.docDatabaseViews !== undefined) {
			this.docDatabaseViewsManaged.replaceAll(maybePersisted.docDatabaseViews)
		}
	}

	applyScopedSnapshot(snap: SyncSnapshotResponse): void {
		this.projectsManaged.upsertMany(snap.projects as unknown as ProjectDto[])
		this.statusesManaged.upsertMany(snap.projectStatuses as unknown as ProjectStatusDto[])
		this.labelsManaged.upsertMany(snap.labels as unknown as LabelDto[])
		this.cyclesManaged.upsertMany(snap.cycles as unknown as CycleDto[])
		this.tasksManaged.upsertMany(snap.tasks as unknown as TaskDto[])
		this.taskRelationsManaged.upsertMany((snap.taskRelations ?? []) as unknown as TaskRelationDto[])
		this.initiativesManaged.upsertMany((snap.initiatives ?? []) as unknown as InitiativeDto[])
		this.milestonesManaged.upsertMany((snap.projectMilestones ?? []) as unknown as ProjectMilestoneDto[])
		this.projectUpdatesManaged.upsertMany((snap.projectUpdates ?? []) as unknown as ProjectUpdateDto[])
		this.viewsManaged.upsertMany(snap.savedViews as unknown as SavedViewDto[])
		this.projectFavoritesManaged.upsertMany((snap.projectFavorites ?? []) as unknown as ProjectFavoriteDto[])
		this.savedViewFavoritesManaged.upsertMany(
			(snap.savedViewFavorites ?? []) as unknown as SavedViewFavoriteDto[]
		)
		this.projectLabelLinksManaged.upsertMany(
			(snap.projectLabelLinks ?? []) as unknown as ProjectLabelLinkDto[]
		)
		this.projectPageLinksManaged.upsertMany((snap.projectPageLinks ?? []) as unknown as ProjectPageLinkDto[])
		this.projectModulesManaged.upsertMany((snap.projectModules ?? []) as unknown as ProjectModuleDto[])
		this.projectTaskTypesManaged.upsertMany((snap.projectTaskTypes ?? []) as unknown as ProjectTaskTypeDto[])
		this.projectPropertiesManaged.upsertMany(
			(snap.projectProperties ?? []) as unknown as ProjectPropertyDto[]
		)
		this.taskTemplatesManaged.upsertMany((snap.taskTemplates ?? []) as unknown as TaskTemplateDto[])
		this.taskRecurrencesManaged.upsertMany((snap.taskRecurrences ?? []) as unknown as TaskRecurrenceDto[])
		this.projectReleasesManaged.upsertMany((snap.projectReleases ?? []) as unknown as ProjectReleaseDto[])
		this.intakeFormsManaged.upsertMany((snap.intakeForms ?? []) as unknown as IntakeFormDto[])
		this.docPagesManaged.upsertMany((snap.docPages ?? []) as unknown as DocPageDto[])
		this.teamspacesManaged.upsertMany((snap.teamspaces ?? []) as unknown as TeamspaceDto[])
	}

	applyDatabaseScopeRows(rows: readonly unknown[]): void {
		const databases: DocDatabaseDto[] = []
		const properties: DocDatabasePropertyDto[] = []
		const dbRows: DocDatabaseRowDto[] = []
		const views: DocDatabaseViewDto[] = []
		for (const row of rows) {
			const envelope = row as { entity?: unknown; data?: unknown }
			if (!envelope || typeof envelope !== 'object' || typeof envelope.entity !== 'string') continue
			if (envelope.entity === 'doc_database') databases.push(envelope.data as DocDatabaseDto)
			if (envelope.entity === 'doc_database_property')
				properties.push(envelope.data as DocDatabasePropertyDto)
			if (envelope.entity === 'doc_database_row') dbRows.push(envelope.data as DocDatabaseRowDto)
			if (envelope.entity === 'doc_database_view') views.push(envelope.data as DocDatabaseViewDto)
		}
		this.docDatabasesManaged.upsertMany(databases)
		this.docDatabasePropertiesManaged.upsertMany(properties)
		this.docDatabaseRowsManaged.upsertMany(dbRows)
		this.docDatabaseViewsManaged.upsertMany(views)
	}

	purgeDatabaseScope(databaseId: string): void {
		this.docDatabasesManaged.deleteMany([databaseId])
		this.docDatabasePropertiesManaged.deleteMany(
			this.docDatabasePropertiesManaged
				.values()
				.filter((p) => p.databaseId === databaseId)
				.map((p) => p.id)
		)
		this.docDatabaseRowsManaged.deleteMany(
			this.docDatabaseRowsManaged
				.values()
				.filter((r) => r.databaseId === databaseId)
				.map((r) => r.id)
		)
		this.docDatabaseViewsManaged.deleteMany(
			this.docDatabaseViewsManaged
				.values()
				.filter((v) => v.databaseId === databaseId)
				.map((v) => v.id)
		)
	}

	purgeDocPageScope(pageId: string): void {
		const target = this.docPagesManaged.values().find((p) => p.id === pageId)
		const keys = this.docPagesManaged
			.values()
			.filter(
				(p) =>
					p.id === pageId || p.parentId === pageId || (target ? p.path.startsWith(`${target.path}/`) : false)
			)
			.map((p) => p.id)
		this.docPagesManaged.deleteMany(keys.length > 0 ? keys : [pageId])
		// Revoking access to a document removes its project associations from the
		// reader's UI, search and cached results (T2.7) — the link row is keyed by
		// pageId, so purge every link pointing at the now-hidden document.
		const hiddenPageIds = new Set(keys.length > 0 ? keys : [pageId])
		const linkKeys = this.projectPageLinksManaged
			.values()
			.filter((link) => hiddenPageIds.has(link.pageId))
			.map((link) => link.id)
		if (linkKeys.length > 0) this.projectPageLinksManaged.deleteMany(linkKeys)
	}

	purgeProjectScope(projectId: string): void {
		this.projectsManaged.deleteMany([projectId])
		const statusKeys = this.statusesManaged
			.values()
			.filter((s) => s.projectId === projectId)
			.map((s) => s.id)
		this.statusesManaged.deleteMany(statusKeys)

		const cycleKeys = this.cyclesManaged
			.values()
			.filter((c) => c.projectId === projectId)
			.map((c) => c.id)
		this.cyclesManaged.deleteMany(cycleKeys)

		const taskKeys = this.tasksManaged
			.values()
			.filter((i) => i.projectId === projectId)
			.map((i) => i.id)
		this.tasksManaged.deleteMany(taskKeys)

		const relationKeys = this.taskRelationsManaged
			.values()
			.filter((r) => taskKeys.includes(r.sourceTaskId) || taskKeys.includes(r.targetTaskId))
			.map((r) => r.id)
		this.taskRelationsManaged.deleteMany(relationKeys)

		this.milestonesManaged.deleteMany(
			this.milestonesManaged
				.values()
				.filter((m) => m.projectId === projectId)
				.map((m) => m.id)
		)
		this.projectUpdatesManaged.deleteMany(
			this.projectUpdatesManaged
				.values()
				.filter((u) => u.projectId === projectId)
				.map((u) => u.id)
		)

		// Initiative rows are workspace-level, but their embedded edge list is
		// project visibility-dependent. Strip revoked project edges locally so the
		// replica cannot retain project references after access is withdrawn; the
		// next authoritative initiative upsert can still restore visible edges.
		this.initiativesManaged.upsertMany(
			this.initiativesManaged
				.values()
				.filter((initiative) => initiative.projectIds.includes(projectId))
				.map((initiative) => ({
					...initiative,
					projectIds: initiative.projectIds.filter((id) => id !== projectId)
				}))
		)

		const viewKeys = this.viewsManaged
			.values()
			.filter((v) => v.projectId === projectId)
			.map((v) => v.id)
		this.viewsManaged.deleteMany(viewKeys)
		const viewKeySet = new Set(viewKeys)
		this.savedViewFavoritesManaged.deleteMany(
			this.savedViewFavoritesManaged
				.values()
				.filter((f) => viewKeySet.has(f.viewId))
				.map((f) => f.id)
		)

		this.projectFavoritesManaged.deleteMany(
			this.projectFavoritesManaged
				.values()
				.filter((f) => f.projectId === projectId)
				.map((f) => f.id)
		)
		this.projectLabelLinksManaged.deleteMany(
			this.projectLabelLinksManaged
				.values()
				.filter((l) => l.projectId === projectId)
				.map((l) => l.id)
		)
		this.projectPageLinksManaged.deleteMany(
			this.projectPageLinksManaged
				.values()
				.filter((l) => l.projectId === projectId)
				.map((l) => l.id)
		)
		this.projectModulesManaged.deleteMany(
			this.projectModulesManaged
				.values()
				.filter((m) => m.projectId === projectId)
				.map((m) => m.id)
		)
		this.projectTaskTypesManaged.deleteMany(
			this.projectTaskTypesManaged
				.values()
				.filter((t) => t.projectId === projectId)
				.map((t) => t.id)
		)
		this.projectPropertiesManaged.deleteMany(
			this.projectPropertiesManaged
				.values()
				.filter((p) => p.projectId === projectId)
				.map((p) => p.id)
		)
		this.taskTemplatesManaged.deleteMany(
			this.taskTemplatesManaged
				.values()
				.filter((t) => t.projectId === projectId)
				.map((t) => t.id)
		)
		this.taskRecurrencesManaged.deleteMany(
			this.taskRecurrencesManaged
				.values()
				.filter((r) => r.projectId === projectId)
				.map((r) => r.id)
		)
		this.projectReleasesManaged.deleteMany(
			this.projectReleasesManaged
				.values()
				.filter((r) => r.projectId === projectId)
				.map((r) => r.id)
		)
		this.intakeFormsManaged.deleteMany(
			this.intakeFormsManaged
				.values()
				.filter((f) => f.projectId === projectId)
				.map((f) => f.id)
		)
	}

	applyChanges(changes: readonly SyncChangeDto[]): {
		readonly grantScopes: string[]
		readonly revokedProjectIds: string[]
		readonly revokedDocPageIds: string[]
		readonly revokedDatabaseIds: string[]
	} {
		const grantScopes = new Set<string>()
		const revokedProjectIds = new Set<string>()
		const revokedDocPageIds = new Set<string>()
		const revokedDatabaseIds = new Set<string>()

		const projectUpserts: ProjectDto[] = []
		const projectDeletes: string[] = []
		const statusUpserts: ProjectStatusDto[] = []
		const statusDeletes: string[] = []
		const labelUpserts: LabelDto[] = []
		const labelDeletes: string[] = []
		const cycleUpserts: CycleDto[] = []
		const cycleDeletes: string[] = []
		const taskUpserts: TaskDto[] = []
		const taskDeletes: string[] = []
		const relationUpserts: TaskRelationDto[] = []
		const relationDeletes: string[] = []
		const initiativeUpserts: InitiativeDto[] = []
		const initiativeDeletes: string[] = []
		const milestoneUpserts: ProjectMilestoneDto[] = []
		const milestoneDeletes: string[] = []
		const projectUpdateUpserts: ProjectUpdateDto[] = []
		const projectUpdateDeletes: string[] = []
		const viewUpserts: SavedViewDto[] = []
		const viewDeletes: string[] = []
		const projectFavoriteUpserts: ProjectFavoriteDto[] = []
		const projectFavoriteDeletes: string[] = []
		const viewFavoriteUpserts: SavedViewFavoriteDto[] = []
		const viewFavoriteDeletes: string[] = []
		const projectLabelLinkUpserts: ProjectLabelLinkDto[] = []
		const projectLabelLinkDeletes: string[] = []
		const projectPageLinkUpserts: ProjectPageLinkDto[] = []
		const projectPageLinkDeletes: string[] = []
		const projectModuleUpserts: ProjectModuleDto[] = []
		const projectModuleDeletes: string[] = []
		const projectTaskTypeUpserts: ProjectTaskTypeDto[] = []
		const projectTaskTypeDeletes: string[] = []
		const projectPropertyUpserts: ProjectPropertyDto[] = []
		const projectPropertyDeletes: string[] = []
		const taskTemplateUpserts: TaskTemplateDto[] = []
		const taskTemplateDeletes: string[] = []
		const taskRecurrenceUpserts: TaskRecurrenceDto[] = []
		const taskRecurrenceDeletes: string[] = []
		const projectReleaseUpserts: ProjectReleaseDto[] = []
		const projectReleaseDeletes: string[] = []
		const intakeFormUpserts: IntakeFormDto[] = []
		const intakeFormDeletes: string[] = []
		const notifUpserts: NotificationDto[] = []
		const notifDeletes: string[] = []
		const docPageUpserts: DocPageDto[] = []
		const docPageDeletes: string[] = []
		const teamspaceUpserts: TeamspaceDto[] = []
		const teamspaceDeletes: string[] = []
		const dbUpserts: DocDatabaseDto[] = []
		const dbDeletes: string[] = []
		const dbPropUpserts: DocDatabasePropertyDto[] = []
		const dbPropDeletes: string[] = []
		const dbRowUpserts: DocDatabaseRowDto[] = []
		const dbRowDeletes: string[] = []
		const dbViewUpserts: DocDatabaseViewDto[] = []
		const dbViewDeletes: string[] = []
		const userAvailabilityUpserts: UserAvailabilityDto[] = []
		const userAvailabilityDeletes: string[] = []

		for (const c of changes) {
			if (c.action === 'grant') {
				for (const s of c.scope) {
					if (s.startsWith('project:') || s.startsWith('doc_page:')) grantScopes.add(s)
				}
				continue
			}
			if (c.action === 'revoke') {
				for (const s of c.scope) {
					if (s.startsWith('project:')) revokedProjectIds.add(s.slice('project:'.length))
					if (s.startsWith('doc_page:')) revokedDocPageIds.add(s.slice('doc_page:'.length))
					if (s.startsWith('doc_database:')) revokedDatabaseIds.add(s.slice('doc_database:'.length))
					if (s.startsWith('db:')) revokedDatabaseIds.add(s.slice('db:'.length))
				}
				if (c.entity === 'project') revokedProjectIds.add(c.id)
				if (c.entity === 'doc_page') revokedDocPageIds.add(c.id)
				if (c.entity === 'doc_database') revokedDatabaseIds.add(c.id)
				continue
			}

			const isDel = c.action === 'delete' || c.data === null
			switch (c.entity) {
				case 'project':
					if (isDel) projectDeletes.push(c.id)
					else projectUpserts.push(c.data as unknown as ProjectDto)
					break
				case 'project_status':
					if (isDel) statusDeletes.push(c.id)
					else statusUpserts.push(c.data as unknown as ProjectStatusDto)
					break
				case 'label':
					if (isDel) labelDeletes.push(c.id)
					else labelUpserts.push(c.data as unknown as LabelDto)
					break
				case 'cycle':
					if (isDel) cycleDeletes.push(c.id)
					else cycleUpserts.push(c.data as unknown as CycleDto)
					break
				case 'task':
					if (isDel) taskDeletes.push(c.id)
					else taskUpserts.push(c.data as unknown as TaskDto)
					break
				case 'task_relation':
					if (isDel) relationDeletes.push(c.id)
					else relationUpserts.push(c.data as unknown as TaskRelationDto)
					break
				case 'initiative':
					if (isDel) initiativeDeletes.push(c.id)
					else initiativeUpserts.push(c.data as unknown as InitiativeDto)
					break
				case 'project_milestone':
					if (isDel) milestoneDeletes.push(c.id)
					else milestoneUpserts.push(c.data as unknown as ProjectMilestoneDto)
					break
				case 'project_update':
					if (isDel) projectUpdateDeletes.push(c.id)
					else projectUpdateUpserts.push(c.data as unknown as ProjectUpdateDto)
					break
				case 'saved_view':
					if (isDel) viewDeletes.push(c.id)
					else viewUpserts.push(c.data as unknown as SavedViewDto)
					break
				case 'project_favorite':
					if (isDel) projectFavoriteDeletes.push(c.id)
					else projectFavoriteUpserts.push(c.data as unknown as ProjectFavoriteDto)
					break
				case 'saved_view_favorite':
					if (isDel) viewFavoriteDeletes.push(c.id)
					else viewFavoriteUpserts.push(c.data as unknown as SavedViewFavoriteDto)
					break
				case 'project_label_link':
					if (isDel) projectLabelLinkDeletes.push(c.id)
					else projectLabelLinkUpserts.push(c.data as unknown as ProjectLabelLinkDto)
					break
				case 'project_page_link':
					if (isDel) projectPageLinkDeletes.push(c.id)
					else projectPageLinkUpserts.push(c.data as unknown as ProjectPageLinkDto)
					break
				case 'project_module':
					if (isDel) projectModuleDeletes.push(c.id)
					else projectModuleUpserts.push(c.data as unknown as ProjectModuleDto)
					break
				case 'project_task_type':
					if (isDel) projectTaskTypeDeletes.push(c.id)
					else projectTaskTypeUpserts.push(c.data as unknown as ProjectTaskTypeDto)
					break
				case 'project_property':
					if (isDel) projectPropertyDeletes.push(c.id)
					else projectPropertyUpserts.push(c.data as unknown as ProjectPropertyDto)
					break
				case 'task_template':
					if (isDel) taskTemplateDeletes.push(c.id)
					else taskTemplateUpserts.push(c.data as unknown as TaskTemplateDto)
					break
				case 'task_recurrence':
					if (isDel) taskRecurrenceDeletes.push(c.id)
					else taskRecurrenceUpserts.push(c.data as unknown as TaskRecurrenceDto)
					break
				case 'project_release':
					if (isDel) projectReleaseDeletes.push(c.id)
					else projectReleaseUpserts.push(c.data as unknown as ProjectReleaseDto)
					break
				case 'intake_form':
					if (isDel) intakeFormDeletes.push(c.id)
					else intakeFormUpserts.push(c.data as unknown as IntakeFormDto)
					break
				case 'notification':
					if (isDel) notifDeletes.push(c.id)
					else notifUpserts.push(c.data as unknown as NotificationDto)
					break
				case 'doc_page':
					if (isDel) docPageDeletes.push(c.id)
					else docPageUpserts.push(c.data as unknown as DocPageDto)
					break
				case 'teamspace':
					if (isDel) teamspaceDeletes.push(c.id)
					else teamspaceUpserts.push(c.data as unknown as TeamspaceDto)
					break
				case 'doc_database':
					if (isDel) dbDeletes.push(c.id)
					else dbUpserts.push(c.data as unknown as DocDatabaseDto)
					break
				case 'doc_database_property':
					if (isDel) dbPropDeletes.push(c.id)
					else dbPropUpserts.push(c.data as unknown as DocDatabasePropertyDto)
					break
				case 'doc_database_row':
					if (isDel) dbRowDeletes.push(c.id)
					else dbRowUpserts.push(c.data as unknown as DocDatabaseRowDto)
					break
				case 'doc_database_view':
					if (isDel) dbViewDeletes.push(c.id)
					else dbViewUpserts.push(c.data as unknown as DocDatabaseViewDto)
					break
				case 'user_availability':
					if (isDel) userAvailabilityDeletes.push(c.id)
					else userAvailabilityUpserts.push(c.data as unknown as UserAvailabilityDto)
					break
				default:
					break
			}
		}

		this.projectsManaged.upsertMany(projectUpserts)
		this.projectsManaged.deleteMany(projectDeletes)
		this.statusesManaged.upsertMany(statusUpserts)
		this.statusesManaged.deleteMany(statusDeletes)
		this.labelsManaged.upsertMany(labelUpserts)
		this.labelsManaged.deleteMany(labelDeletes)
		this.cyclesManaged.upsertMany(cycleUpserts)
		this.cyclesManaged.deleteMany(cycleDeletes)
		this.tasksManaged.upsertMany(taskUpserts)
		this.tasksManaged.deleteMany(taskDeletes)
		this.taskRelationsManaged.upsertMany(relationUpserts)
		this.taskRelationsManaged.deleteMany(relationDeletes)
		this.initiativesManaged.upsertMany(initiativeUpserts)
		this.initiativesManaged.deleteMany(initiativeDeletes)
		this.milestonesManaged.upsertMany(milestoneUpserts)
		this.milestonesManaged.deleteMany(milestoneDeletes)
		this.projectUpdatesManaged.upsertMany(projectUpdateUpserts)
		this.projectUpdatesManaged.deleteMany(projectUpdateDeletes)
		this.viewsManaged.upsertMany(viewUpserts)
		this.viewsManaged.deleteMany(viewDeletes)
		if (viewDeletes.length > 0) {
			const deletedViewIds = new Set(viewDeletes)
			this.savedViewFavoritesManaged.deleteMany(
				this.savedViewFavoritesManaged
					.values()
					.filter((f) => deletedViewIds.has(f.viewId))
					.map((f) => f.id)
			)
		}
		this.projectFavoritesManaged.upsertMany(projectFavoriteUpserts)
		this.projectFavoritesManaged.deleteMany(projectFavoriteDeletes)
		this.savedViewFavoritesManaged.upsertMany(viewFavoriteUpserts)
		this.savedViewFavoritesManaged.deleteMany(viewFavoriteDeletes)
		this.projectLabelLinksManaged.upsertMany(projectLabelLinkUpserts)
		this.projectLabelLinksManaged.deleteMany(projectLabelLinkDeletes)
		this.projectPageLinksManaged.upsertMany(projectPageLinkUpserts)
		this.projectPageLinksManaged.deleteMany(projectPageLinkDeletes)
		this.projectModulesManaged.upsertMany(projectModuleUpserts)
		this.projectModulesManaged.deleteMany(projectModuleDeletes)
		this.projectTaskTypesManaged.upsertMany(projectTaskTypeUpserts)
		this.projectTaskTypesManaged.deleteMany(projectTaskTypeDeletes)
		this.projectPropertiesManaged.upsertMany(projectPropertyUpserts)
		this.projectPropertiesManaged.deleteMany(projectPropertyDeletes)
		this.taskTemplatesManaged.upsertMany(taskTemplateUpserts)
		this.taskTemplatesManaged.deleteMany(taskTemplateDeletes)
		this.taskRecurrencesManaged.upsertMany(taskRecurrenceUpserts)
		this.taskRecurrencesManaged.deleteMany(taskRecurrenceDeletes)
		this.projectReleasesManaged.upsertMany(projectReleaseUpserts)
		this.projectReleasesManaged.deleteMany(projectReleaseDeletes)
		this.intakeFormsManaged.upsertMany(intakeFormUpserts)
		this.intakeFormsManaged.deleteMany(intakeFormDeletes)
		this.notificationsManaged.upsertMany(notifUpserts)
		this.notificationsManaged.deleteMany(notifDeletes)
		this.docPagesManaged.upsertMany(docPageUpserts)
		this.docPagesManaged.deleteMany(docPageDeletes)
		this.teamspacesManaged.upsertMany(teamspaceUpserts)
		this.teamspacesManaged.deleteMany(teamspaceDeletes)
		this.docDatabasesManaged.upsertMany(dbUpserts)
		this.docDatabasesManaged.deleteMany(dbDeletes)
		this.docDatabasePropertiesManaged.upsertMany(dbPropUpserts)
		this.docDatabasePropertiesManaged.deleteMany(dbPropDeletes)
		this.docDatabaseRowsManaged.upsertMany(dbRowUpserts)
		this.docDatabaseRowsManaged.deleteMany(dbRowDeletes)
		this.docDatabaseViewsManaged.upsertMany(dbViewUpserts)
		this.docDatabaseViewsManaged.deleteMany(dbViewDeletes)
		this.userAvailabilityManaged.upsertMany(userAvailabilityUpserts)
		this.userAvailabilityManaged.deleteMany(userAvailabilityDeletes)

		for (const pid of revokedProjectIds) {
			this.purgeProjectScope(pid)
		}
		for (const pageId of revokedDocPageIds) {
			this.purgeDocPageScope(pageId)
		}
		for (const dbId of revokedDatabaseIds) {
			this.purgeDatabaseScope(dbId)
		}

		return {
			grantScopes: [...grantScopes],
			revokedProjectIds: [...revokedProjectIds],
			revokedDocPageIds: [...revokedDocPageIds],
			revokedDatabaseIds: [...revokedDatabaseIds]
		}
	}

	exportState(cursor: number): PersistedReplicaState {
		return {
			schemaVersion: REPLICA_SCHEMA_VERSION,
			cursor,
			projects: this.projectsManaged.values(),
			projectStatuses: this.statusesManaged.values(),
			labels: this.labelsManaged.values(),
			cycles: this.cyclesManaged.values(),
			tasks: this.tasksManaged.values(),
			taskRelations: this.taskRelationsManaged.values(),
			initiatives: this.initiativesManaged.values(),
			projectMilestones: this.milestonesManaged.values(),
			projectUpdates: this.projectUpdatesManaged.values(),
			savedViews: this.viewsManaged.values(),
			projectFavorites: this.projectFavoritesManaged.values(),
			savedViewFavorites: this.savedViewFavoritesManaged.values(),
			projectLabelLinks: this.projectLabelLinksManaged.values(),
			projectPageLinks: this.projectPageLinksManaged.values(),
			projectModules: this.projectModulesManaged.values(),
			projectTaskTypes: this.projectTaskTypesManaged.values(),
			projectProperties: this.projectPropertiesManaged.values(),
			taskTemplates: this.taskTemplatesManaged.values(),
			taskRecurrences: this.taskRecurrencesManaged.values(),
			projectReleases: this.projectReleasesManaged.values(),
			intakeForms: this.intakeFormsManaged.values(),
			notifications: this.notificationsManaged.values(),
			docPages: this.docPagesManaged.values(),
			teamspaces: this.teamspacesManaged.values(),
			docDatabases: this.docDatabasesManaged.values(),
			docDatabaseProperties: this.docDatabasePropertiesManaged.values(),
			docDatabaseRows: this.docDatabaseRowsManaged.values(),
			docDatabaseViews: this.docDatabaseViewsManaged.values(),
			userAvailability: this.userAvailabilityManaged.values()
		}
	}

	/**
	 * Hard wipe for sign-out/revoke — must NOT go through the tier-aware
	 * `applyFullSnapshot` (which preserves tier-2 rows): every row is tenant
	 * data and leaving any behind would leak across sessions (§16).
	 */
	clearAll(): void {
		this.projectsManaged.replaceAll([])
		this.statusesManaged.replaceAll([])
		this.labelsManaged.replaceAll([])
		this.cyclesManaged.replaceAll([])
		this.tasksManaged.replaceAll([])
		this.taskRelationsManaged.replaceAll([])
		this.initiativesManaged.replaceAll([])
		this.milestonesManaged.replaceAll([])
		this.projectUpdatesManaged.replaceAll([])
		this.viewsManaged.replaceAll([])
		this.projectFavoritesManaged.replaceAll([])
		this.savedViewFavoritesManaged.replaceAll([])
		this.projectLabelLinksManaged.replaceAll([])
		this.projectPageLinksManaged.replaceAll([])
		this.projectModulesManaged.replaceAll([])
		this.projectTaskTypesManaged.replaceAll([])
		this.projectPropertiesManaged.replaceAll([])
		this.taskTemplatesManaged.replaceAll([])
		this.taskRecurrencesManaged.replaceAll([])
		this.projectReleasesManaged.replaceAll([])
		this.intakeFormsManaged.replaceAll([])
		this.notificationsManaged.replaceAll([])
		this.docPagesManaged.replaceAll([])
		this.teamspacesManaged.replaceAll([])
		this.docDatabasesManaged.replaceAll([])
		this.docDatabasePropertiesManaged.replaceAll([])
		this.docDatabaseRowsManaged.replaceAll([])
		this.docDatabaseViewsManaged.replaceAll([])
		this.userAvailabilityManaged.replaceAll([])
	}
}

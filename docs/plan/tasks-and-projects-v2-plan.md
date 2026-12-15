# Huriro Tasks and Projects v2

**Development plan | 15 December 2026 | Proposed | Owner: founder-engineer**

Make a project the place where a team plans, executes and explains its work. Keep Tasks as the fast, cross-project way to see what needs doing. Fix situations where work disappears or a failed action appears successful before adding more ways to organize it.

## 1. Scope and release decisions

This is the delivery plan for web, the Expo companion, shared clients, server, workers, data, integrations and public documentation. It updates the direction of [Advanced Features, sections 3 and 9](./advaced-features-plan.md) for Tasks. Preserve M7/M8 work already built; do not restart those milestones or treat their forecasts as shipped features. [The platform roadmap](./23-roadmap-milestones.md) and [quality gates](./21-testing-quality-gates.md) still apply. This document proposes changes; it is not a passing test report or a release authorization.

| Gate | What must work | Release decision |
| --- | --- | --- |
| T1 - Trust | Correct scopes, recoverable writes, reliable links, truthful claims | Controlled beta on clients that pass; no broad rollout yet |
| T2 - Project home | Find a project, manage its team, configure it, plan a cycle, share a view and brief | Project-first beta for real teams |
| T3 - Core | Modules, all five layouts, collaboration, progress and in-app intake work together | Candidate for general availability (GA) of Tasks and Projects, subject to platform gates |
| T4 - Extensions | Independently tested advanced workflows | Opt-in releases after GA; evaluate each separately |

Do not hold the core release for every paid Plane capability. Do not label a missing or unreliable feature available on a shipping client. A web-only beta is possible if native is explicitly excluded; a native release must pass its own reconnect and parity checks. No separate task engine, document editor, permission system or sync protocol. No global rename of persisted `task` entities, API paths or agent tools.

**How to execute:** use two-week planning cycles, not a fixed date promise. Each numbered work package below is a backlog parent. Split it into independently reviewable changes in the order contract and fixtures, storage and policy, server and sync, clients, then release evidence. For a UI-only fix omit unrelated layers. Record owner, dependencies, test evidence and rollback in each tracking task. Re-estimate at each gate. Start with T1.1; it supplies the two-project fixture and scope rules used throughout.

## 2. Starting point and product model

Baseline: static review of `df53462`. Recheck behavior against a real workspace before changing it. Paths in this plan are relative to the repository root. A schema field, mock or roadmap entry alone is not a complete workflow.

| Keep and extend | Present limitation | Evidence |
| --- | --- | --- |
| Keyed projects, private/workspace visibility, workflow states, labels, archive, triage and cycle flags | No dedicated project destination or member, status and label management experience | `packages/contracts/src/tasks.ts`, `apps/platform/src/features/tasks/components/project-settings-dialog.tsx`, `apps/server/src/modules/tasks/service.ts` |
| Rich tasks, single user/agent assignment in the API, priority, dates, estimates, subtasks, labels and three relation kinds | Web picker selects people; discussions lack authors and times; no full activity or task file panel | `task-detail-panel.tsx`, `create-task-dialog.tsx`, `packages/db/src/schema/tasks.ts` |
| List, board, calendar, timeline, My Work, grouped lists, swimlanes, compound filters, bulk actions, keyboard shortcuts | Table is a contract value only; views and workspace boards can disagree across clients | `tasks-workspace.tsx`, `tasks-sidebar-nav.tsx`, `packages/sync-client/src/client-helpers.ts` |
| Burnup and rollover, initiatives, milestones, health updates, accept/snooze/decline/merge | Planning is buried in settings and Timeline. No project modules, pages collection or consolidated trustworthy intake | `cycle-maintenance.ts`, `service-triage.ts`, `task-timeline-view.tsx` |
| Offline outbox, lazy history, assignment notifications, GitHub issues, Chat creation, Mail links and live views in Docs | Direct API actions do not all queue; shared team views and task presence are not demonstrated by the main UI | `packages/sync-client/src/engine.ts`, `apps/platform/src/lib/sync-bootstrap.ts`, `apps/platform/src/features/docs/components/task-saved-view.tsx` |
| Linear, Jira and GitHub import paths, agent tools and automations | No Plane import; do not mistake source enums for configured intake channels | `apps/server/src/modules/imports/service.ts`, `packages/contracts/src/automations.ts` |

### Vocabulary and invariants

| Concept | Meaning and cardinality | Example |
| --- | --- | --- |
| Initiative | Strategic outcome spanning projects; not another task container | Public launch |
| Project | Durable home for work, people and configuration; belongs to one workspace | Mobile app |
| Module | Deliverable inside one project, with its own lead, contributors, dates and progress. A task can join several modules in its project | Offline onboarding |
| Cycle | Timebox in one project. A task has at most one current cycle; preserve historical scope separately | December sprint |
| Milestone | Target checkpoint, not a module or cycle | Beta ready |
| Task | One executable outcome, one current project, one accountable assignee or unassigned; type defaults to Task | Persist local changes |
| Subtask | A task with one parent in the same project; no cycles in ancestry | Replay the queued change |
| Page | A Huriro Doc linked to a project, not a copy or permission grant | Acceptance brief |
| View | Saved query and layout, not a second collection of tasks | Unassigned launch blockers |
| Intake | Requests awaiting a decision, separate from committed work | Feedback from a customer |

**Worked example:** a teammate links the acceptance brief, accepts a request into Mobile app and adds the same task to Offline onboarding and Beta polish. Scheduling it in December sprint does not change its modules. Completing it advances both modules but counts once in project totals. Removing a module does not delete the task or brief. An initiative can also include the Web project.

## 3. Navigation and behavior

Keep the existing Tasks shell entry, keyboard commands and global search. My Work is a scope, not a sixth layout. Preserve existing presets (including My Tasks, This Week, My Week, Overdue and Due Soon) while migrating preferences. Show workspace intake, views, initiatives, favorites, the project directory, archived projects and Trash. An expanded project shows Overview, Tasks, Views, Pages and permitted settings, plus enabled planning tools. Keep settings and heavy builders off the default task path.

| Proposed web destination | Required behavior |
| --- | --- |
| `/tasks`, `/tasks/intake`, `/tasks/views/:viewId`, `/tasks/trash` | Workspace scopes. Clear stale project selection, preserve chosen layout and explicit filters in history |
| `/projects`, `/projects/archived`, `/projects/:key` | Searchable directory, recovery and project overview. Reserve conflicting route segments and use canonical uppercase project keys |
| `/projects/:key/tasks`, `/projects/:key/tasks/:identifier` | Project work and full task. Open a panel from a list, restore scroll/focus on Back; fresh URL opens the full record |
| `/projects/:key/cycles`, `/projects/:key/modules`, `/projects/:key/views` | Index and `/:id` detail for each; sharing a URL never shares permissions |
| `/projects/:key/pages`, `/projects/:key/milestones`, `/projects/:key/updates`, `/projects/:key/intake`, `/projects/:key/settings` | Project resources, feature-aware navigation and permitted management |

Paths are proposed app routes, not REST routes. Resolve workspace first; include stable workspace context in copied links when keys can collide across workspaces. Never resolve a matching key from the wrong workspace. Keep opaque IDs as identity, human keys as display. Support cold starts, authentication redirects, deleted or moved targets, history and native universal links. Resolve older `/tasks/tasks/:keyOrId` and `/tasks?task=:keyOrId` forms through one compatibility parser. Never turn unknown links into an unrelated first project.

## 4. Phase 1 - Correctness and recovery

**T1.1 - Make scope explicit.** Start in `tasks-workspace.tsx`, `task-board-view.tsx`, `tasks-sidebar-nav.tsx`, `bulk-action-bar.tsx`, `apps/mobile/app/(tabs)/tasks.tsx` and `snap-board-view.tsx`. Today a workspace board takes the first project's status IDs. Derive one ordered visible task set from workspace/project, preset, filter, lifecycle and layout. Workspace boards group by the five status categories; project boards use exact workflow states. Map a cross-category move within the task's project; prompt for ambiguous states and disable unavailable targets. Apply the same rule to bulk moves. Reject invalid combinations before optimistic writes. Scope range selection, keyboard actions and counts to visible work; reset stale selection on scope changes. Filter milestones and default new cycles, updates, milestones, Chat conversions and mobile quick-add to the chosen or owning project. Ask for a destination when ambiguous.

**Accept:** two projects with distinct IDs, duplicate status names and one custom state show the same eligible tasks on list and board. Select-all cannot change hidden cards. Selecting project B never creates work in A. Calendar excludes unrelated milestones. Verify date-only deadlines at local midnight, time-zone changes and week boundaries.

**T1.2 - Align intake.** Depends on T1.1. Replace first-enabled-project fallback with a consolidated pending/snoozed view and explicit project filter. Use the same enabled, accessible, unarchived project set for badge, rows and quick-create. Keep the existing per-project API; add a paginated workspace query if needed for global ordering. In `triage-inbox.tsx`, distinguish initial load, cached/stale, failed with retry, empty and disabled. A task cannot enter the regular backlog while pending or snoozed. Declined/merged requests remain discoverable in history, not active work.

**Accept:** two queues containing three and two pending requests show five globally and three and two respectively; snooze changes the pending badge once, wake restores it once. An unavailable API never reports inbox zero. Disable/re-enable preserves outstanding requests and explains where they went.

**T1.3 - Make views round-trip.** Depends on T1.1. Normalize `SavedViewDto` into a shared definition in `packages/sync-client` and evaluate pure predicates through `packages/domain/src/filter-ast.ts`. Use it from web, native and Docs; align `filter-sql.ts` with differential tests. Save scope, layout, AST or legacy filters, assignee including Me/named/Unassigned, label, cycle, text, group/subgroup, sort direction, visible columns and subtask choice. Prefer an explicit AST; translate Unassigned to a null predicate, not an empty list. Restore Calendar and Timeline instead of forcing List. Preserve unsupported settings on native and show a labeled fallback without changing results. Invalid filters show repair/reset instead of silently returning everything. Distinguish personal presets from saved filters.

**Accept:** save, reload, duplicate and reopen each layout with the same membership and supported display settings. Test both legacy and new payloads, viewer-relative Me, deleted views, mobile selection and Docs embeds. A preview limit is labeled; it does not change membership.

**T1.4 - Tell the truth about writes.** In `apps/mobile/app/task/[id].tsx` replace local-only triage updates and ignored failures with confirmed online actions first. Restore the prior state and preserve input on failure. Apply the same failure/retry rules to direct web comments, relations, cycle creation, bulk and triage. Display comment author, date and edit status from the DTO. For supported offline writes retain the durable outbox, stable mutation IDs, base versions, conflict resolution and pending/failed indicators. Expand offline operations only after the server and every client negotiate replay support; never silently downgrade a queued write to a transient request.

**Accept:** for each operation, record offline behavior. Disconnect before submit, after server commit but before response, then restart. A queued edit survives and applies once; a confirmed-only action cannot report success offline. A stale edit offers recovery; revoked work is purged. Failed comment loads differ from no comments.

**T1.5 - Recover deleted work.** A single delete removes the replica row; the core snapshot excludes deleted tasks. Do not implement Trash by filtering core rows. Add a paginated authorized trash query and versioned restore command. Separate single restore from the existing short bulk undo. Require explicit delete confirmation and explain the retention deadline from the applicable retention policy. Preserve identity and history. Preserve recoverable link metadata for new deletions; restore only still-valid, permitted relationships. Report links removed by legacy deletion, missing parents and archived project conflicts; never invent lost associations. Do not introduce irreversible cleanup as part of this phase.

**Accept:** delete, reload from a second client, restore, repeat the restore request, and verify one active record and correct counters. Exercise missing parent, unavailable workflow state, expired retention, concurrent change, archive, unauthorized restore and bulk undo expiry.

**T1.6 - Resolve links consistently.** Depends on T1.1. Add the route shell from section 3, `apps/platform/src/lib/navigation.ts` integration and shared codecs in `packages/sync-client/src/deep-links.ts`. Update Search, Graph, Chat, Mail, notifications, AI citations, Whiteboard, imports and copy-link producers. Resolve UUID or readable identifier, fetch permitted history on a cold replica, and retain old aliases across project moves. Keep `/api/v1/tasks/by-key/:identifier` and Markdown consumers compatible. Add the project overview contents in T2.

**Accept:** test paste, refresh, Back/Forward, new device, signed-out redirect, two workspaces with the same project key, offline unavailable record and revoked access. One URL resolves the intended record on web and native, or gives an explicit unavailable state.

**T1.7 - Evidence and claims.** Run the T1 checks from section 9 with a real workspace and reconcile `packages/i18n/locales/marketing/en.ts`, `apps/docs/content/guides/tasks.mdx`, onboarding, screenshots and demos with what passes. Qualify offline operations and agent assignment. Remove or defer task viewer presence and team-view claims until demonstrated. Record any excluded client and outstanding defect with owner.

**T1 exit:** all T1 acceptance cases pass on the beta surface, no known silent omissions or false success in shipped flows, and a rehearsed rollback. Do not treat preview/demo fixtures as reconnect evidence.

## 5. Phase 2 - Project-first beta

| Work package | Delivery and dependencies | Acceptance |
| --- | --- | --- |
| T2.1 Directory and shell | After T1.6, add list/grid, search, favorites per user, create wizard, expandable projects, empty state, archive index and restore. Support name, key, description, icon, optional cover and lead. Keep archive distinct from Trash | Create a first project, favorite it, refresh, archive and restore it without losing tasks. Archived projects are excluded from active pickers and read-only until restored |
| T2.2 People and settings | After T2.1, expose existing resource ACL and workspace invite flows. Show explicit and inherited access, lead, roles, grant/change/revoke. Lead is responsibility, not authority. Handle departed leads and unavailable members. Add General, Members, Features, States, Labels, Estimates, Cycles, Intake and Archive sections | Manager invites a teammate into a private project and changes access; another client reflects each change. A guest sees only permitted actions and the last valid manager cannot accidentally be removed |
| T2.3 Workflows and features | After T2.2, wire existing status create/edit/reorder/default and workspace label management. Add project label availability without changing legacy label identities. Keep the five categories; remap in-use states before retirement. Support numeric/points presets with validation. Preserve old estimates | A non-engineering project can turn off planning tools and configure its own states. A new task uses the correct default; old rows, views and integrations still resolve |
| T2.4 Overview and updates | After T2.1-2, show goal, lead, people, progress, health, active cycle, milestone dates, overdue and blocked work, linked briefs and latest updates. Reuse planning dialogs, initiatives and snapshots outside Timeline. Add drill-downs using the same filters as each count | Compare totals with server fixtures including older completions. A zero-scope project shows an onboarding action, not misleading health. Updates preserve their as-of counts |
| T2.5 Views | After T1.3 and T2.2, give workspace and project views separate sections. Create, rename, update, duplicate, delete, favorite, copy link and choose private/team scope; default private. Clarify who may edit vs consume shared views | Two users open one shared view with their own permitted results. Unsharing removes it for the second user and updates embedded views. Private copies do not overwrite originals |
| T2.6 Cycle center | After T2.3, list active, planned and completed cycles with backlog, create/edit, schedule, membership, estimates, workload, burnup and close/rollover preview. Reuse the nightly engine. Add undated drafts without overloading `planned` or fabricating dates; only schedule when dates are valid. Keep one active cycle per project initially | Manual completion and a racing worker do not roll tasks twice. Test cooldown, project timezone, overlap, all rollover modes, completed history and empty burnup. Label legacy net scope deltas honestly |
| T2.7 Pages | After T2.2 and T2.5, create or link an existing Doc, list/search/pin, open in Docs with return context, embed a live task view and unlink without deleting the source. Use the existing editor and graph. Explain access mismatches; a project link never makes a document public | A permitted reader opens the same document from either surface. Revoking either permission removes the project association from that reader's UI, search and cached results. Unlink preserves the original document |

**Feature defaults:** for new projects enable Overview, Tasks, Views and Pages; keep Cycles, Modules, Milestones, Intake and Updates opt-in. Existing projects retain current triage/cycle choices and access to their existing planning data. Separate rollout flags from project preferences. Disabling a tool hides its entry and stops new automated work for that tool, not its stored data; explain impact, preserve history and allow re-enabling. Templates, automations and release settings appear only as those capabilities ship.

**T2 exit:** a team configures two different projects without operator assistance, assigns a lead, invites a member, creates and shares a saved view, writes a brief, schedules work, posts an update and restores an archive. Verify the same task identity and scope across all entry points. Run T1 regressions.

## 6. Phase 3 - Core project management

### T3.1 Modules (after T2.2-4)

Add a project module index and detail, active/archive filters, lead, members, description, state, dates, links, related pages, activity and progress. Proposed states: Backlog, Planned, In progress, Paused, Completed, Cancelled. State is explicit, not inferred from percentage. Support adding new or existing tasks and selecting multiple modules from a task, bulk edit, saved filters and drill-downs by status, assignee, label and priority. A module is not a security group. Archive prevents new links but preserves membership history. A cross-project move previews and clears or remaps invalid module, cycle, milestone, status and parent references in a single operation.

**Accept:** the worked example in section 2 passes, including duplicate requests, multi-module membership, member removal, archive/unarchive, task move and concurrent edits. Old completed tasks still count. A module cannot include another project's task.

### T3.2 Five layouts (after T1.1-3 and T2.5)

List and board retain keyboard moves, subtask trees, grouping and swimlanes. Add the lazy Spreadsheet renderer for the existing `table` value: typed inline cells, resizable/reorderable and hidden columns, multi-row selection, sort/group, keyboard navigation, paste preview with row errors, atomic bounded batches and conflict recovery. Preserve filters across layout changes. Calendar opens tasks, expands overflow beyond four items, exposes unscheduled work and supports date moves with keyboard alternatives. Timeline opens details, resizes and moves dates, shows dependencies, highlights invalid ranges and respects the selected project's milestones. My Work works across layouts.

**Accept:** use identical filters in all five layouts; account explicitly for undated rows. Open the fifth task on a busy day. An invalid paste commits nothing. Editing and undo preserve neighboring rows. Large fixtures do not load heavy grid/chart code in the entry shell.

### T3.3 Task detail and collaboration (after T1.4-6 and T2.2)

Share one task detail model across side panel, focused modal and full page. Support copy link, duplicate with selectable fields, move with preview, reparent/detach and navigate hierarchy. Reject ancestry cycles. Reuse availability warnings; expose agent assignment only when policy permits, with human review ownership. Add uploaded attachments via Files, titled URLs, linked pages, threaded replies, mentions, reactions, edit/delete, timestamps and retry. Preserve drafts across presentation changes. Add per-task subscriptions with mute/unsubscribe and preference-aware, deduplicated notifications. Show transient viewers only if scoped presence is enabled and verified; presence is not an edit lock.

Add an append-only user-facing activity stream separate from privileged audit logs. Record actor, time, source, entity and bounded field diffs for status, priority, owner, estimate, dates, labels, relations, cycles and modules. Render All, Comments and Activity with stable pagination. Capture manual, bulk, worker, automation, import and agent changes. Start history at deployment; do not invent older events.

**Accept:** two readers see one attributed change per operation, one reply per retry and expected notifications. Remove a watcher, revoke file access, open an older task and verify the history boundary. A draft survives switching from panel to page. Duplicating never copies history or silently resubscribes people.

### T3.4 Intake and integrations (after T1.2, T2.3 and T3.3)

Make project Intake a distinct submission and decision surface. Configure in-app submitters, reviewers and defaults. Include source, request owner, context, comments, reason and outcome. Accept into a chosen workflow state with optional assignment and labels; request information, snooze, decline or merge with an accessible existing task. Show pending, snoozed and resolved history. Keep the consolidated workspace queue. Route supported Chat conversions, Mail conversations, GitHub, API and reviewed agent proposals through the same decision rules, preserving source links and avoiding duplicate submissions. Retain direct task creation for authorized teams with Intake disabled. Keep external forms in T4.

**Accept:** replaying one source event yields one request. A reviewer accepts it once; the source and task remain linked. A merged request has one canonical target. Guests can submit only through enabled paths. Changing source visibility does not reveal restricted content.

### T3.5 Project analytics and launch scenario (after T3.1-4)

Provide scope, completion, overdue, blocked, workload by person, delivery trend and cycle scope changes with date range, accessible table alternatives and links to source tasks. Use the server for complete aggregates, not the last 30 days of cached work. Count distinct eligible task IDs including subtasks once each; exclude deleted, unaccepted intake and cancelled work from the denominator. Completed means completed category. Show cancelled separately, and no percentage for an empty denominator. Overdue means due before the project's local today and still open; blocked means an open, visible blocking dependency. Show count and estimate progress separately, report unestimated work, label as-of time and cached/stale results. Do not infer historical changes from current state.

**T3 exit:** in a fresh workspace, create a private project, invite a teammate, link a brief, receive a request, accept it, assign it to two modules and one cycle, share a view, discuss and attach a file, complete it offline, reconnect, then verify the update, activity and progress from a second account. Repeat with an existing upgraded workspace and a non-engineering project without cycles. Complete section 9 before recommending GA.

## 7. Phase 4 - Advanced releases

These are scoped backlog items, not hidden GA requirements. Use actual customer demand to order independent tracks. Bring T4.8 forward if Plane migration is a launch requirement. Each extension needs an opt-in rollout, operator documentation, import/export behavior, compatibility tests and a rollback that leaves data readable.

| ID and dependency | Delivery | Exit example |
| --- | --- | --- |
| T4.1 Types and properties; T3.2 | Project-defined Bug, Feature, Request and other types. Task remains default. Version definitions and store sparse values for text, number, date, checkbox, single/multi-select, person, URL and currency. Validate required fields, options and type conversion; extend filters, grid, bulk, search and API | Switch Bug to Feature with a preview of incompatible fields. Retired options remain readable; invalid values fail consistently on clients and server |
| T4.2 Templates and recurrence; T4.1 | Project templates capture optional tools, states, views, page structure and starter modules. Task templates capture type, fields and subtasks. Preview instantiation, remap identifiers and exclude grants, credentials and history. Add timezone-aware recurring rules, pause, exceptions, edit future and idempotent occurrence generation | Retry a template and a daylight-saving occurrence without duplicates. A missed run follows the documented catch-up rule; disabling stops future generation |
| T4.3 Multiple assignees; T3.3 | Retain the single primary accountable owner and compatible legacy field. Add secondary assignees, explicit primary changes, My Work membership, filters, notifications and agent attribution | Two people see the task once each. Project totals count it once. Old clients changing the primary do not erase collaborators |
| T4.4 Worklogs and capacity; T4.3 | Manual entries and start/stop timers with timezone, corrections and history. Separate actual duration from estimates. Use availability, working hours and explicit allocations for workload; never equate points to hours implicitly | Concurrent stops create one entry. A split task is not counted twice in capacity, and leave reduces available time |
| T4.5 External intake and SLAs; T3.4 | Configurable forms, expiring/revocable links, submission receipts, mailbox mapping, customer request linking and optional response targets with business hours, pauses and escalation. Apply submission limits and collect only required fields | Repeated submission yields one receipt. Revoked form stops accepting requests. Time spent paused is excluded from the target |
| T4.6 Releases and roadmaps; T3.1 and T3.5 | Versioned release scope, dates, owner, freeze, changelog preview and publish/unpublish. Public roadmap/view publishing is a separate explicit action with a field allowlist, preview and revocation, never implied by a team share | A private comment or document never appears on a public roadmap. Revocation removes the published projection and cached access |
| T4.7 Reporting and automation; T3.3-5 | Saved reports, date comparisons, throughput, lead/cycle time, scope trends, workload and exports. Extend existing automation rules with typed triggers, conditions, actions, dry run, retries, loop guard and run history. Optional GitHub PR/CI, GitLab and branch shortcuts stay separate from core issue sync | A replayed merge changes status once. Published metric definitions reconcile with history and acknowledge missing pre-rollout data |
| T4.8 Plane and Asana importers; T3.1 and T2.7 | Extend the existing dry-run/job pipeline. Inventory supported export formats before committing mappings. Map users, projects, states, labels, tasks, parents, relations, cycles, modules, comments and pages in dependency order. Show file/property limits, unmapped data and conflicts; preserve source IDs, links and a resumable run manifest. Defer rich fields until T4.1 | Dry-run writes no domain rows; restart and repeat produce no duplicate tasks. Reconcile counts, relationships and skipped records. Any reversal requires explicit review and must preserve later user edits |

## 8. Engineering blueprint

### Ownership and contracts

| Layer | Changes and responsibilities |
| --- | --- |
| `packages/domain` | Pure eligibility, category moves, progress, selection and filter rules with explicit clock/date context; permission catalog and matrix. No storage, fetch, randomness or clock reads |
| `packages/contracts` | TypeBox request, response, pagination, problem codes, sync envelopes and event schemas. Make additions backward-readable before sending new mutations. Regenerate machine-owned references from source |
| `packages/db` | Drizzle schema, SQL migrations, constraints and indexes. Expand, migrate, then contract separately; never edit an applied migration. Classify every new tenant table in `packages/test-utils/src/rls.ts` |
| `apps/server/src/modules/tasks` | Preserve `index.ts` as public entry. Separate focused services and repository operations for recovery, views, overview, modules and collaboration. Reuse existing status, label, cycle, triage, bulk and planning services |
| Server collaborators | Sync handles snapshots/deltas and replay. Tenancy supplies workspace membership and ACLs. Use Docs, Files, Notifications, Search, Imports, Integrations, Automations and Agents through their exported interfaces; use the existing entity-link write helper where required by ADR-0033 |
| `packages/sync-client` | Shared view normalization, durable write handling, collection adapters, supported scope subscriptions, invalidation, deep links, conflict UI inputs and eviction. Keep preview fixtures aligned, never substitute them for real testing |
| `apps/platform` | TanStack Router file routes and navigation bridge; compose small feature folders under `src/features/tasks` for overview, directory, settings, modules, cycles, views, intake and detail. Use `src/components/ui`, semantic Tailwind tokens and localized typed messages. Keep Zustand for UI state only |
| `apps/mobile` | Expo Router routes, Uniwind and existing native components. Reuse shared contracts and client logic, SQLite replica and outbox. Provide an explicit web handoff for large builders, not dead controls |

### Proposed data changes by phase

Names are design proposals, not applied migrations. Reuse existing identities and tables when their semantics match. Decide final DDL in the owning work package.

- **T1:** use existing task soft-delete metadata and indexes; add recovery metadata for detached relations and stable identifier aliases where needed. Index trash by workspace, project, deletion time and ID. Preserve old view payloads. Do not recreate historical graph edges without evidence.
- **T2:** extend project metadata with nullable lead, icon, cover reference and timezone fallback. Store feature preferences with explicit defaults and version. Use existing ACL grants for access; keep personal favorites separate. Use `project_page_links` with unique project/page pairs and scoped order, projecting into the graph only if supported. Make draft cycle dates optional only after older readers can tolerate them, otherwise keep drafts separate from scheduled rows.
- **T3:** add `project_modules`, `project_module_members`, `task_modules`, `task_activity`, `task_subscribers`, task-file associations, comment reply references and reactions. Require same-project edges using scoped composite references, unique membership pairs and reverse indexes. Index activity by task/time/ID. Preserve immutable cycle membership history for exact future scope changes.
- **T4:** add definitions/values, template versions, recurrence schedules and unique occurrences, secondary assignees, worklogs, intake configuration, release scope and publishing projections in separate increments. Extend current import mappings and automation definitions rather than building parallel job engines.

For every tenant entity include `workspace_id`, a composite `(workspace_id, id)` target, tenant-scoped references, ENABLE and FORCE RLS, coverage classification and deny-path tests. For join rows add unique natural keys as well. Use additive nullable columns, bounded resumable backfills, validate counts and constraints, then enable readers. Do not infer leads from creators or grant access from historical assignments. Backfill old features from current flags and existing data. Each migration requires a rollback note. Delay contract/removal until the supported client and offline replay window has passed.

### REST and event plan

Paths below are relative to `/api/v1`. Reuse existing endpoints before introducing new ones. Write exact schemas and examples in `packages/contracts` with each increment; these are proposed interfaces, not a current API reference.

| Slice | Existing interfaces to retain | Proposed additions |
| --- | --- | --- |
| Recovery and views | `/tasks/query`, `/tasks/bulk`, `/tasks/bulk/restore`, `/views`, `/tasks/by-key/:identifier` | `GET /tasks/trash`, `POST /tasks/:id/restore`, alias resolution, workspace intake query and saved-view compatibility |
| Projects | `/projects`, `/projects/:id`, project statuses, `/labels`, `/cycles`, snapshots, `/initiatives`, project milestones, updates and triage | `GET /projects/:id/overview`, versioned feature preferences, favorites, project page links and explicit cycle completion preview/commit |
| Modules | Task create/update and query | `GET/POST /projects/:id/modules`, `GET/PATCH /projects/:id/modules/:moduleId`, versioned `PUT /tasks/:id/modules` with set semantics and an archive field |
| Collaboration | Task comments, relations and graph links | Paginated `GET /tasks/:id/activity`, current-user subscription, attachment associations, reply/reaction and notification preference contracts |
| Extensions | Existing job, automation, webhook, import and agent surfaces | Separate typed commands per T4 package. Expose to CLI/MCP only after scope, approval tier, attribution and compatibility are defined |

Use bounded cursor pagination with a stable ID tie-breaker. Continue optimistic `version` checks and problem+json errors (`409` stale state; `422` invalid combinations). Use idempotency keys for retryable creates/actions and stable mutation IDs for offline replay. Emit versioned events following the existing Tasks naming convention for restore, configuration, module memberships and subscriptions. Consumers deduplicate event IDs. A successful write commits domain rows, relevant activity, audit and outbox in one transaction, appends change rows with cursor allocation last, then publishes the cursor after commit. No externally visible side effects before commit.

### Access and synchronization

- Run application traffic through `withWorkspace` or `withSystem` as `huriro_app`. Use existing `project.read`, `project.write`, `project.manage`, `task.read`, `task.write`, `task.delete` and `initiative.manage` decisions where appropriate. Define and test any new permission before exposing its action. Do not derive management solely from workspace role in the client.
- Readers see permitted data; writers edit eligible work; managers control access and tool configuration. Verify the effective role, ACL and capability for every action, including restore, sharing, export and workers. Restrict publishing separately. Guest intake submission must not imply backlog visibility. Lead, assignee and module participant are responsibilities, not grants.
- Preserve one workspace cursor. Keep active task/project data small; hydrate full history, activity, files, large membership sets and charts on demand. Use scoped invalidation for non-replicated aggregates. Do not add a second source of server truth in UI stores. On revoke or move, purge affected cached rows and reconcile queued changes before replay. Gracefully handle resync, an older snapshot and clients without new capabilities.
- Keep labels, modules, search results, graph edges, notifications, exports and aggregate counts within their authorized scope. Resolve document and file access independently. Push and socket messages carry the existing permitted hints, not task bodies. Include agents, CLI and automations in tests for attribution and approval boundaries.
- Preserve [lazy hydration](../adr/0031-sync-engine-v2-lazy-hydration.md), [entity links](../adr/0033-unified-entity-links-graph.md), [invalidation hints](../adr/0037-change-feed-invalidation-hints.md) and [workflow automation](../adr/0028-cross-pillar-workflow-automation-engine.md). Record an ADR before adopting cross-cutting changes to task identity, module relationships, page access or multi-assignment.

### Client delivery matrix

| Workflow | Web and installed web app | Native companion |
| --- | --- | --- |
| Daily execution | All layouts, bulk operations, full keyboard and pointer paths | List, snap board, week calendar, filters, create/edit, detail, comments and supported bulk actions |
| Project navigation | Full directory, home, planning, pages, views and settings | Project switcher, overview, cycle/module lists, linked briefs, matching view results, task deep links |
| Advanced editing | Grid paste, timeline editing, workflow builders, import and reporting configuration | Readable summary and precise Continue on web link for unsupported editing; never silently overwrite a layout |
| Connectivity | Show pending, conflict, stale, failed and retry states | Same status semantics after background, restart, sign-out and reconnect; distinguish local demo mode |

Every new interactive web surface gets a default and variant story, play interaction and axe test. Provide focus return, Escape, discoverable shortcuts, keyboard alternatives to drag, reduced motion, loading, empty, error, disabled and offline states. Test long translated strings, light/dark, narrow and wide screens. Add localized messages and regenerate catalogs. Lazy-load charts, grid and full editors.

## 9. Verification and release operations

### Repeatable fixtures and checks

Use an isolated test workspace pair with identical readable keys, two projects with disjoint status IDs, a private project, owner, manager, contributor, guest and a removed member. Include cross-project presets, six tasks due on one day, pending and snoozed requests, an old completion outside core sync, one deleted task, shared/private views and a restricted Doc. Add an upgraded pre-v2 workspace and an empty first-run workspace. Freeze time for calendar, recurrence and rollover tests.

| Layer | Required proof |
| --- | --- |
| Domain and contracts | Scope and category mapping, filter serialization, date boundaries, progress, transition and move invariants. Old payloads remain readable. Compare SQL and domain results using `filter-sql.integration.test.ts` |
| PostgreSQL integration | Extend `tasks.integration.test.ts`, `tasks-m7.integration.test.ts`, `cycles-m7.integration.test.ts`, `planning-m8.integration.test.ts` and sync tests. Verify rollback, single-effect retries, stale versions, tenant classifications, permission matrix and scoped changes |
| Client and component | Extend `tasks.test.tsx`, `tasks-m7.test.tsx`, `tasks-sidebar.test.tsx`, planning and timeline suites. Run shared fixtures against web, Docs and mobile. Verify outbox durability, evictions, old-client replay and visible failure handling |
| Browser | Add a real signed-in Playwright journey for the T3 scenario and two sessions. Validate URLs, keyboard moves, five layouts, activity, private sharing, role changes, archive and recovery, including a tab closed offline |
| Native | Keep `apps/mobile/.maestro/02-tasks-offline.yaml` as a demo smoke only. Add authenticated iOS/Android journeys for project B, filtered saved view, failed triage, offline restart/replay, push link and revoke |
| Scale and upgrade | Boot a workspace with 50,000 tasks in under 1.5 s. Keep 200-task bulk updates below 300 ms p95, two-browser propagation below 1 s p95, the web shell at most 200 KB gzip and shared client TypeScript at least 60%. Record fixture, hardware, versions and actual results; these are targets, not measured results |

Run the relevant commands during implementation, not as claims about this document. Server integration and RLS checks require an isolated `*_test` database or the repository testcontainers harness. A skipped suite is not evidence of a pass.

    bun test packages/domain packages/sync-client
    bun run --cwd apps/platform test src/features/tasks
    bun test --timeout 30000 apps/server/src/integration/tasks.integration.test.ts apps/server/src/integration/tasks-m7.integration.test.ts apps/server/src/integration/cycles-m7.integration.test.ts apps/server/src/integration/planning-m8.integration.test.ts apps/server/src/integration/filter-sql.integration.test.ts apps/server/src/integration/sync-m7.integration.test.ts
    bun test packages/test-utils
    bun run verify

`bun run verify` is required before merge; collect separate evidence for real-client, load, migration and recovery rehearsals. Update user, operator, REST, CLI and agent documentation from the correct sources. Do not edit generated files by hand.

### Rollout, monitoring and rollback

1. Capture the baseline on a disposable stack. Document the current failure, expected result and regression test for each T1 package. Confirm a restorable backup and previous-version upgrade path for schema work.
2. Expand storage first, deploy compatible readers and handlers, finish and reconcile backfills, then enable new writers by capability. Roll out internally, to opt-in beta workspaces, then more broadly. Exercise Cloud and self-hosted upgrades. Keep legacy links and older client reads functional.
3. Track aggregate mutation failures, replay retries, oldest pending age, conflicts, resyncs, queue/count mismatches, restore outcomes, activity lag, cycle job failures and latency by operation and client. Avoid task text, member details, secrets and high-cardinality identifiers. Compare to baseline; name the on-call owner and record a rollback decision at each gate.
4. Stop expansion for lost/duplicated writes, unauthorized visibility, incorrect task sets, unrecoverable deletes or a sustained regression against the budgets. Disable the affected writer or worker, retain compatible readers, pause impacted jobs without losing the queue, reconcile by mutation ID, and verify both clients. Roll back application code only to a compatible build. Never drop the expanded data to undo a rollout.
5. Attach a release record: build and migration versions, enabled features, browser/native evidence, old-client upgrade results, metrics, exclusions, recovery result and founder sign-off. Contract obsolete storage only in a later release.

### Decisions to close before the affected work

| Decision | Proposed default | When to resolve |
| --- | --- | --- |
| Recovery window and legal retention | Follow the platform retention policy, display the actual deadline, no new purge job without approval | Before T1.5 |
| Cross-workspace URLs and task moves | Bind links to workspace identity, preserve old identifiers and redirect only to the same accessible task | Before T1.6 |
| Project access and Pages | Existing project ACLs plus independent Docs checks; no automatic grants or deep copies | Before T2.2/T2.7 |
| Assignment policy | One accountable owner through GA; add collaborators only when teams need them | Before T4.3 |
| Launch audience | Core project teams first; prioritize importer or custom fields earlier only for confirmed pilot needs | At T1 and T2 review |

## 10. Reference material

- [Plane core concepts](https://docs.plane.so/introduction/core-concepts), [project settings](https://docs.plane.so/projects/project-settings) and [core versus advanced features](https://plane.so/pricing) inform project structure, not our pricing or release promises.
- [Modules](https://docs.plane.so/core-concepts/modules), [cycles](https://docs.plane.so/core-concepts/cycles), [views](https://docs.plane.so/core-concepts/views) and [intake](https://docs.plane.so/intake/overview) illustrate independent project tools.
- [Work item details](https://docs.plane.so/work-items/work-item-details), [comments and activity](https://docs.plane.so/communication-and-collaboration/comments-and-activity) and [page access](https://docs.plane.so/pages/access-and-sharing) are workflow references, not instructions to clone their UI.
- Huriro constraints: [sync](./09-sync-realtime-offline.md), [tenant isolation](./12-security-multi-tenancy.md), [API contracts](./16-api-design-contracts.md), [UX](./17-ui-ux-system.md), [mobile plan](./mobile-ui-design-plan.md) and [operations](./20-observability-reliability.md).

## Phase 1 implementation evidence (T1.1–T1.7)

Implemented in the working tree (uncommitted). Verification evidence per package:

| Package | State | Evidence |
| --- | --- | --- |
| T1.1 Scoping and eligibility | Done | Shared `task-scope.ts` (committed rows only, category projection, move guards) drives web workspace/board and mobile board/triage; 26 unit tests in `packages/sync-client/src/task-scope.test.ts`; regression suite `apps/platform/src/features/tasks/tasks-v2-phase1.test.tsx` |
| T1.2 Triage correctness | Done | Replica-derived consolidated + scoped inbox sharing one selector; confirmed-first actions with visible failure; empty/offline/error states distinct; keyboard paused while dialogs own focus. Declined/merged rows are excluded from active work on server AND clients (history-only, explicit triage AST escape) — the client/server divergence was caught in review and aligned |
| T1.3 View/filter persistence | Done | Shared `evaluateTaskView` in web workspace, mobile scope filtering, and the docs `task-saved-view` embed; invalid views fail closed with reset; re-save preserves labels/cycle/visible properties/legacy metadata; `unassigned` filter round-trips |
| T1.4 Action failure handling | Done | Mobile triage confirmed-write helper (single path, preview simulates locally); web detail panel separates comment/relation failures with retry, preserves drafts, guards concurrent submit, dedupes comments; delete confirmation dialogs on all surfaces |
| T1.5 Recovery and trash | Done | Migration `0047` (recovery_links snapshot + previous_identifiers); trash keyset paging with microsecond cursors; restore rebuilds graph links with incomplete surfacing; 8 Testcontainers tests in `task-recovery.integration.test.ts`; `TaskTrash` UI + axe/restore/error/stale-conflict tests |
| T1.6 Canonical deep links (+ in-app selection resolution) | Done | `taskWebHref` in contracts; all server + preview producers converted; canonical/legacy/custom-scheme parser shared by web + native; web routes redirect legacy shapes; workspace-mismatch guard with membership-scoped switch; cold-record resolution via `resolveTask`; native `+native-intent` + warm-start dedupe; copy-link in detail panel; in-app entity-id selections (notifications/search/home) resolve missing replica rows through the same bridge instead of failing silently |
| T1.7 Alignment and truthfulness | Done | Marketing claims narrowed to shipped scope (offline create/edit, personal views, comments instead of presence); `guides/tasks.mdx` capability matrix, agent-assignment API note, recovery and URL reference |

### Known limitations (honest gaps)

- Mobile trash is a web handoff, not a native listing.
- `share-intake` / mail project pickers preselect the first project inside an explicit picker (never a blind write) — intentional until pickers gain recency ordering.
- Timeline milestone editor preselects the first active project inside its explicit dialog.
- Mobile triage accept/snooze/decline strings are hardcoded English, matching that file's existing convention.
- Cold deep-link resolution requires connectivity; offline cold records show the explicit unavailable state rather than guessing.
- The bulk undo window (`BULK_UNDO_WINDOW_MS`) is the only expiry; trash rows themselves never expire.

## Phase 2 implementation evidence (T2.1–T2.7)

Implemented in the working tree. Verification evidence per package:

| Package | State | Evidence |
| --- | --- | --- |
| T2.1 Directory and shell | Done | `/projects`, `/projects/archived`, `/projects/:key` shell + expandable sidebar sub-sections; favorites (`project_favorites`) and archive/restore via `GET /projects/archived` + PATCH; two-step create wizard with icon, cover, goal, lead, visibility and feature choices; 1 project component test file (7 tests) covering directory/wizard/favorite/archive restore |
| T2.2 People and settings | Done | `/projects/:key/settings` sections General, Members, Features, Estimates, States, Labels, Cycles, Intake, Archive; server `GET /projects/:id/access` supplies effective capabilities (no role-only client gating); explicit/inherited/admin-bypass access display, grant/change/revoke, workspace invitation flow; deprecated-lead/unavailable-member handling; private-project last-manager guard in `DELETE /acl/:id` (integration test) |
| T2.3 Workflows and features | Done | Status create/edit/reorder/default (single default), in-use retirement with remap (`POST /statuses/:id/retire`), workspace label CRUD + project label availability (`PUT /projects/:id/labels`), estimate presets none/numeric/points validated server-side while preserving old estimates; migration `0048` backfills feature preferences and mirrors legacy triage/cycle switches; domain unit tests + PostgreSQL integration tests |
| T2.4 Overview and updates | Done | `GET /projects/:id/overview` server aggregate (cancelled excluded from denominator, project-timezone overdue, blocked by open dependency, older completions included, zero-scope flag); same domain predicates drive task drill-down filters (`?filter=`); overview page with clickable counts, progress/estimate progress, active cycle, milestones, briefs, latest updates with as-of counts; update posting via existing sync mutation |
| T2.5 Views | Done | Repaired private-by-default scope (`user:<id>` for private, project/workspace for shared) and unshare tombstones in change-feed filtering; separate workspace (`/tasks/views`) and project (`/projects/:key/views`) managers with create/rename/edit/share/duplicate/favorite/copy link/delete; shared views are read-only for consumers; per-user favorites collection; integration + component tests |
| T2.6 Cycle center | Done | `/projects/:key/cycles` with active/drafts/planned/completed sections, create/edit, draft scheduling (dates optional only for drafts), one-active-cycle enforcement, membership/backlog add-remove, workload, burnup (net scope deltas labeled honestly), `GET /cycles/:id/completion-preview` and `POST /cycles/:id/complete` with row lock + guarded status flip so manual completion and the nightly worker cannot roll twice; integration + component tests |
| T2.7 Pages | Done | `project_page_links` (unique project/page pairs, scoped order/pin) + `GET/POST/PATCH/DELETE /projects/:id/pages`; linking requires independent `doc.read` via Docs ACL, preview hides links to unreadable docs, doc revocation purges cached associations client-side; create/link/pin/unlink without deleting the source; Docs `?from=` return context; embedded live task view on project Pages; integration + component tests |
| Cross-cutting | Done | Migration `0048` (new tables/columns, RLS ENABLE+FORCE, grants, rollback note), Drizzle schema + RLS classification entries, TypeBox contracts + snapshot/changes fields, sync-client collections (`project_favorites`, `saved_view_favorites`, `project_label_links`, `project_page_links`, replica schema v6), regenerated OpenAPI/reference + pseudo locale, 388 domain+sync-client tests, 64 platform tasks tests, 5 PostgreSQL 19 Testcontainers integration tests (107 expects), `bun run verify` green |

### Known limitations (honest gaps)

- Project directory, overview, settings, views manager, cycle center and pages are web-only; mobile keeps task execution/deep links and has no project management surface yet.
- Project overview counts are server-computed; drill-downs evaluate the same predicates over the local replica, so a stale/partial replica can show a different row set than the count banner until sync settles.
- Manual cycle completion only accepts active cycles; activating a planned cycle is explicit in the cycle editor (or by the nightly engine), and planned cycles have no delete affordance yet.
- Project page links replicate for offline listing, while document bodies/titles still depend on Docs access; a locked-out document is hidden rather than showing a "restricted" placeholder.
- Burnup `scopeAddedCount`/`scopeRemovedCount` remain net total-task deltas (approximation) until exact cycle membership history lands in T3.
- Feature toggles mirror legacy `triage_enabled`/`cycle_enabled`; `modules` ships as an opt-in key in the model but no Modules surface exists until T3.1.
- Project settings/pages/views/cycles surfaces hide write affordances for read-only viewers based on `GET /projects/:id/access`; the legacy task workspace mutation controls (create/move/bulk) still rely on server authorization rather than capability-gated UI.
- Project overview drill-downs and project views operate over the replica; `project_page_links` replicate for offline listing while document titles/bodies depend on Docs access.

## Phase 3 implementation evidence (T3.1–T3.5)

Implemented in the working tree. Verification evidence per package:

| Package | State | Evidence |
| --- | --- | --- |
| T3.1 Modules | Done | Migration `0049` (`project_modules`, `project_module_members`, `task_modules` with composite same-project FKs, archive, member pairs); `GET/POST /projects/:id/modules`, `GET/PATCH /projects/:id/modules/:moduleId`, versioned `PUT /tasks/:id/modules`; module index/detail (lead, members, status, dates, links, related pages, recent activity, progress + status/assignee/label/priority drill-downs); active/archived filters; archive blocks new task links while preserving existing membership; cross-project move preview clears modules/cycle/milestone/parent and server move clears them in one tx; bulk module add/remove + undo capture; module and task-module changes ride sync snapshot/changes with version guard. Validated by domain project-core tests, sync-client collection tests, and `project-core-phase3.integration.test.ts` |
| T3.2 Five layouts | Done | Lazy `TaskTableView` renders the existing `table` view: typed inline cells (status/priority/assignee/dates/estimate/title), resizable columns with keyboard alternative, reorderable and hideable columns persisted in view display options, multi-row selection, sort/group, roving keyboard navigation, paste preview with row/column errors, bounded atomic `POST /tasks/batch` updates with stale-conflict recovery; invalid paste commits nothing. Calendar opens tasks, expands overflow beyond four items, exposes unscheduled work with date scheduling, and keeps keyboard date moves. Timeline opens details, pointer/keyboard move + edge resize, dependency connectors, invalid-range highlighting and scoped milestones. `tasksLayout` and `applySavedViewToUi` round-trip `table`; calendar/table/timeline chunks stay lazy so the entry shell is unaffected |
| T3.3 Task detail and collaboration | Done | Shared `TaskDetailPanel` model for side panel, focused overlay and full-page `/projects/:key/tasks/:identifier` route; copy link, duplicate with selectable fields (no copied history/subscribers), move preview dialog, reparent/detach with ancestry-cycle rejection via `validateTaskReparent`, hierarchy navigation, availability warnings, policy-gated agent assignment note, subscription mute/unsubscribe, comments with parent replies, reactions, edit/delete timestamps, retry-preserving drafts, mention-aware subscriber notifications, append-only `task_activity` stream (`GET /tasks/:id/activity` keyset paging, All/Comments/Activity tabs), Files attachments, titled URLs, linked Docs pages with independent doc ACL filtering; activity captured across manual/bulk/worker/automation/import/agent/triage/cycle rollover paths; immutable cycle membership history table written on create/update/bulk/rollover. Validated by project-core integration + client tests |
| T3.4 Intake | Done | Project intake settings (`intake_config` on projects + `GET/PUT /projects/:id/intake/config`) with allowed submitter roles, reviewers and defaults; distinct project intake surface (`GET /projects/:projectId/intake`, `/intake`, `POST /projects/:projectId/intake/requests`, idempotency keys) where guests can submit without gaining backlog visibility; pending/snoozed/resolved history with source, owner, context, comments, info-request note, decline reason and merged target; `request_info` triage action; accept into chosen state with optional member/label/module assignment; existing task triage/status/merge/decline engine reused; Mail conversion replay idempotency; consolidated workspace queue endpoint; project intake page configures and reviews requests |
| T3.5 Project analytics | Done | `GET /projects/:id/analytics` server aggregates: scope/completion/overdue/blocked/unestimated/estimates using eligible task rules (deleted and unaccepted intake excluded, cancelled excluded from denominator, project-timezone overdue, open blocking dependency visibility), workload by person, delivery trend by date range, cycle scope changes from immutable membership history; 366-day cap, empty denominator percentages are `null`, as-of timestamp + history boundary; accessible table alternatives and drill-down links to filtered project tasks (assignee/module/cycle/status/priority query params) in `ProjectAnalyticsPage`. Pure reference semantics in `packages/domain/src/project-core.ts` with unit tests |
| Cross-cutting | Done | Migration `0049` adds RLS ENABLE+FORCE policies/grants/rollback note; Drizzle schema + RLS classification entries; contract schemas + sync snapshot `projectModules`; sync-client collection `project_modules` with replica schema v7; OpenAPI + reference regenerated; pseudo locale regenerated; platform routes `/projects/:key/modules`, `/projects/:key/analytics`, `/projects/:key/tasks/:identifier` (full page); platform i18n catalog keys added. Evidence: domain/project-core tests, sync-client collections/durability tests, platform tasks suite (69 tests incl. phase-3 component suite), workspace typecheck/lint/build/gen:check |

Local verification runs: workspace `lint`, `typecheck`, `build`, `gen:check`, `check:boundaries`, `check:licenses`, `check:bundles` and `check:shared-code` pass; domain/sync-client/contracts/db/rls suites (440 tests) and platform tasks suites (69 tests, including the Phase 3 component suite) pass; the PostgreSQL 19 Testcontainers server suite reached 435/436 passing, with the one failure being an unrelated `docs-collab` 20s timing flake that passes when rerun in isolation. The Phase 3 integration file, the M7 bulk perf test (p95 257-295ms under the 300ms budget on this machine) and the collab suite each pass in isolation after the final `task_activity` batching fix.

### Known limitations (honest gaps)

- Phase 3 is web-first: the mobile companion keeps its task execution/deep-link surface and has no project module, intake-review, analytics or collaboration attachment/pages UI yet.
- Module list-card progress and preview analytics compute from the local replica (which excludes tier-2 tasks older than 30 days); the module detail and server analytics endpoints use complete server aggregates.
- Cross-project move clears invalid module/cycle/milestone/parent/label references automatically; remapping a status to a chosen target is offered in the move preview and move flow, not as a bulk remap editor.
- Task activity starts at deployment of this migration; older task changes are not reconstructed. Cycle scope history has the same boundary and is labeled in analytics.
- File attachment listing relies on the existing workspace-scoped Files permission model; per-file ACLs are not introduced in this phase.
- Analytics `cached` is always `false` from the server endpoint; clients show server freshness/as-of timestamp rather than a cached-review workflow.

## Phase 4 implementation evidence (T4.1-T4.8)

Implemented in the working tree. Verification evidence per package:

| Package | State | Evidence |
| --- | --- | --- |
| T4.1 Types and properties | Done | Migration `0050` (`project_task_types`, `project_properties`, `project_type_properties`, `task_property_values`, default Task type seed + `tasks.type_id` composite FK); `GET/POST/PATCH` task types and properties, `POST /tasks/:id/type-preview`, `PATCH /tasks/:id/type`, `PUT /tasks/:id/properties`; versioned definitions with retired selectable options that remain readable; pure domain validation/conversion preview in `packages/domain/src/task-advanced.ts`; filters accept `type_id` and `custom:<propertyUuid>` in `filter-ast`/`filter-sql`; task create/detail UI selectors render typed fields and conversion preview; grid/bulk patches validate properties (`POST /tasks/batch`, `POST /tasks/bulk` validation); preview workspace mirrors validation and collections. Validated by domain tests, platform Phase 4 suite, and `phase4-advanced.integration.test.ts` |
| T4.2 Templates and recurrence | Done | `project_templates`, `task_templates`, `task_recurrences`, `task_recurrence_occurrences`, `task_recurrence_exceptions`; project template capture excludes grants/members/credentials/history, instantiate previews/remaps identifiers and is idempotent via `idempotency-key`; task templates capture type/fields/subtasks and instantiate idempotently; timezone-aware recurrence rules with DST-safe occurrence math, pause/disable, skip/reschedule exceptions, documented latest/skip catch-up sweep and unique `(recurrence, occurrence_at)` idempotency; worker queue `tasks-recurrence-generate`; project/template/recurrence UI under `/projects/:key/templates` |
| T4.3 Multiple assignees | Done | `task_assignees` table with unique membership pairs and one primary retained in legacy `assignee_type`/`assignee_id`; `PUT /tasks/:id/assignees` explicit primary + secondary set; legacy PATCH primary edits preserve collaborators and promote a collaborator out of the secondary set; single-project composite FK cascade on moves; My Work query includes secondary assignees; filters support secondary membership via `assignee_id`; task creation/detail UI collaborator toggles and notification/activity events per added collaborator |
| T4.4 Worklogs and capacity | Done | `task_worklogs`, `task_worklog_history`, `capacity_allocations`; manual/time entries with corrections/deletes and append-only history; start/stop timers with active-timer uniqueness per user and idempotent concurrent stop; `GET /projects/:projectId/capacity` computes working hours minus OOO leave, explicit allocations capped per day, logged minutes from actual entries and distinct open tasks/estimate units; UI capacity report + allocations page `/projects/:key/capacity` and task-detail worklog timer/manual/correction/history sections |
| T4.5 External intake and SLAs | Done | `intake_forms`, `intake_form_submissions`, `intake_sla_policies`, `intake_request_sla`, `intake_sla_pauses`; `GET/POST/PATCH` forms and SLA policies, `GET /projects/:projectId/intake/sla-status`; public capability routes `/public/intake/forms/:token`, `/public/intake/forms/:token/submissions`, `/public/intake/receipts/:token` via SECURITY DEFINER token resolvers; field validation collects only listed fields, submission limits enforced atomically, submission keys return one receipt with duplicate flag, revocation/expiry stop acceptance; business-hours SLA evaluation with snooze pauses and first-response/resolution targets; intake UI adds form/SLA management and status table; public SSR page `/intake/:token` |
| T4.6 Releases and roadmaps | Done | `project_releases`, `release_tasks`, `roadmap_publications`; versioned release scope with planned/in-progress/frozen/released/cancelled states, dates/owner, freeze locks scope edits (`409`), changelog preview from completed scoped tasks; public roadmap draft -> allowlist preview -> explicit publish snapshot -> revoke (token returns `404` after revoke); comments/descriptions/documents are structurally absent from `projectPublicRoadmap`; UI `/projects/:key/releases` manages releases, scope, changelog and publications; public SSR page `/roadmap/:token` |
| T4.7 Reporting and automation | Done | `saved_reports` + `GET/POST/PATCH/DELETE /reports`, `POST /reports/:id/run`, `GET /reports/:id/export` CSV; metrics throughput, lead time, cycle time, scope trend and workload with previous-period comparison, published metric definitions, as-of timestamp and honest `historyBoundary`/`missingHistoryData`; automation rules extended with `maxRetries`/`retryDelaySeconds`, runs with `attempt`/`maxAttempts`/`nextRetryAt`, new typed actions `task.set_property`, `task.set_assignees`, `task.add_to_release`, dry-run/loop-guard preserved, `automations-retry` worker queue with advisory-locked claim; UI `/projects/:key/reports` covers saved reports, comparisons, CSV export and automation rule/run history |
| T4.8 Plane and Asana importers | Done | Existing dry-run/job pipeline extended with `source: plane \| asana` payload contracts, limits/conflicts/unmapped field previews, source ID mappings and resumable run manifest; Plane users/projects/states/labels/cycles/modules/issues/comments/pages/relations and Asana users/projects/sections/tags/tasks/parents/dependencies/comments/pages map in dependency order with dry-run zero-write, retry idempotency and count reconciliation; import dialog adds both JSON formats and preview/result summaries with limits/unmapped/conflicts |
| Cross-cutting | Done | Migration `0050` uses ENABLE + FORCE RLS, tenant-isolation policies, grants and rollback note; Drizzle schema sections + `packages/test-utils/src/rls.ts` classifications for all 22 new tables; contract schemas exported from `@huriro/contracts`; sync snapshot/changes include `project_task_types`, `project_properties`, `task_templates`, `task_recurrences`, `project_releases`, `intake_forms` with replica schema v8; OpenAPI + API reference regenerated; pseudo locale regenerated; platform routes `/projects/:key/{templates,releases,capacity,reports}`, `/intake/:token`, `/roadmap/:token`; i18n keys added; operator notes in `docs/guides/tasks-projects-v2.md`. Evidence: domain+sync-client+contracts (429 tests), platform tasks/imports suites (79 tests including Phase 4 suite + axe checks and stories), Phase 4 PostgreSQL 19 Testcontainers integration suite (8 tests/pass), bulk perf p95 295.4ms, workspace lint/typecheck/build/gen:check/boundaries/licenses/bundles/shared-code. |

Local verification runs: workspace `lint`, `typecheck`, `build`, `gen:check`, `check:boundaries`, `check:licenses`, `check:bundles` and `check:shared-code` pass; `packages/domain` + `packages/sync-client` + `packages/contracts` (429 tests), platform full suite (295 tests, including 79 tasks/imports tests and the Phase 4 component suite with axe checks), `packages/test-utils` RLS suite (18 tests), OpenAPI snapshot test and the Phase 4 PostgreSQL 19 Testcontainers integration suite (8 tests) pass; M7 bulk perf p95 measured 295.4ms under the 300ms budget.

### Known limitations (honest gaps)

- Phase 4 is web-first: the mobile companion keeps its task execution/deep-link surface and has no advanced types, templates, worklogs, releases, reports, public intake/admin or importer UI yet; shared contracts/replica collections remain mobile-ready.
- Opt-in rollout is additive API + explicit UI navigation rather than per-track feature-flag toggles; existing project ACLs (`project.manage`/`project.write`/`task.write`) govern writes, and public publishing is separately gated by manage rights.
- Public intake form mailbox routing stores/validates `mailboxInboxId` but does not yet auto-convert inbound mailbox messages into linked form submissions; existing internal intake/Mail conversion still handles those flows.
- Customer request references on public submissions are preserved in the created request context rather than a dedicated link table; SLA escalation sends stored escalation metadata but does not add a new notification escalation chain beyond existing notification/outbox paths.
- Recurrence sweeps generate at most one rolling batch per run under the documented latest/skip rule; edit-future semantics are represented by rule/exception updates rather than editing already-generated task fields retroactively.
- Release/publication projections are recomputed at publish time as snapshots; edits to tasks after publish require republishing to refresh the public roadmap.
- Plane/Asana support is JSON export payload mapping (no live Plane/Asana API fetchers or attachment binaries); rich payload fields beyond the listed contracts are reported as unmapped/conflicts instead of guessed. Import reversal stays manual/explicit and preserves later user edits.
- Auto-generated report tables in the offline preview bridge are simplified fixtures; live server reports compute against PostgreSQL history tables and disclose the pre-rollout boundary.

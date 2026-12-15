# Tasks & Projects v2 — operator notes

Phase 4 (advanced releases) adds additive endpoints under `/api/v1`; existing task,
project, sync and automation clients continue to work unchanged. All tenant tables
from migration `0050_phase4_advanced.sql` use `ENABLE` + `FORCE ROW LEVEL SECURITY`
and composite `(workspace_id, id)` references; the migration header carries the
expand/rollback note.

## Feature surfaces

| Track | Endpoints | Permissions / notes |
| --- | --- | --- |
| T4.1 Types & properties | `/projects/:projectId/task-types`, `/projects/:projectId/properties`, `/tasks/:id/type-preview`, `/tasks/:id/type`, `/tasks/:id/properties` | Type/property configuration requires `project.manage`; task writes require `task.write`. Filters accept `type_id` and `custom:<propertyUuid>`. |
| T4.2 Templates & recurrence | `/project-templates`, `/projects/:projectId/task-templates`, `/projects/:projectId/task-recurrences` | Instantiation uses `idempotency-key`. Worker queue `tasks-recurrence-generate` sweeps due rules; catch-up is `latest` (generate only most recent missed slot) or `skip`. |
| T4.3 Multiple assignees | `/tasks/:id/assignees` | Primary remains `assigneeType`/`assigneeId`; secondary rows live in `task_assignees`. Legacy primary PATCH preserves collaborators and promotes a collaborator when needed. |
| T4.4 Worklogs & capacity | `/tasks/:taskId/worklogs`, `/tasks/:taskId/worklogs/timer/{start,stop}`, `/worklogs/:id`, `/projects/:projectId/capacity`, `/projects/:projectId/capacity/allocations` | One active timer per user is enforced by a partial unique index; concurrent stops return the same stopped entry. Capacity uses working hours, leave, allocations and actual logs; estimate units are never converted to hours. |
| T4.5 External intake & SLAs | `/projects/:projectId/intake/forms`, `/projects/:projectId/intake/sla-policies`, `/projects/:projectId/intake/sla-status`, public `/public/intake/forms/:token`, `/public/intake/receipts/:token` | Public tokens are capability links resolved by SECURITY DEFINER functions; revocation and expiry stop submission. Form limits count submissions atomically; submission keys return one receipt. SLA pauses exclude snoozed time. |
| T4.6 Releases & roadmaps | `/projects/:projectId/releases`, `/releases/:id`, `/releases/:id/tasks`, `/releases/:id/changelog-preview`, `/projects/:projectId/roadmap-publications`, `/public/roadmaps/:token` | Frozen/released/cancelled releases reject scope edits (`409`). Publishing is a separate explicit action storing a field-allowlisted projection snapshot; revocation deletes the snapshot and public access returns `404`. |
| T4.7 Reports & automation | `/reports`, `/reports/:id/run`, `/reports/:id/export`, existing `/automations/rules` + `/automations/runs` | Reports disclose `historyBoundary` and `missingHistoryData` when pre-rollout history is unavailable. Automations support `task.set_property`, `task.set_assignees`, `task.add_to_release`, `maxRetries`, `retryDelaySeconds`; worker queue `automations-retry` retries failed runs with bounded attempts. |
| T4.8 Plane/Asana imports | Existing `/imports/dry-run` and `/imports/execute` with `source: "plane" \| "asana"` | Dry-run writes no domain rows, reports counts/limits/conflicts/unmapped fields, and execute preserves remote IDs in the mapping manifest so retries are idempotent. Limits: 10,000 tasks and 20,000 items per job, 10 MB file payloads. |

## Public links & revocation

- Intake forms: operator UI copies `/intake/<token>`; the public page never exposes backlog data.
- Roadmaps: publishing stores only allowlisted task fields plus safe release metadata; comments, descriptions and documents are structurally absent. Sharing a view internally never publishes it publicly.
- Public routes are served client/SSR at `/intake/:token` and `/roadmap/:token`; API responses are marked `noindex, nofollow`.

## Worker queues

- `tasks-recurrence-generate`: idempotent per `(recurrence, occurrence_at)`; disabled rules stop generating. Occurrence and skipped rows are recorded for reconciliation.
- `automations-retry`: scans failed runs with `next_retry_at <= now()`, claims under the existing run advisory lock, and increments `attempt` up to `max_attempts`.

## Rollback

Migration `0050` is additive/expand-phase. Disabling the UI/API surfaces or reverting to the
previous release leaves new tables and nullable columns in place without affecting older
readers. Dropping Phase 4 tables/columns requires the rollback SQL listed at the top of
`0050_phase4_advanced.sql` and should only happen after exporting any saved reports,
intake forms, roadmap publications and release scopes operators want to retain.

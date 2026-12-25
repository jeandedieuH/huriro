import {
	bold,
	buildDoc,
	bulletList,
	button,
	callout,
	code,
	codeBlock,
	columns,
	h1,
	h2,
	h3,
	hr,
	italic,
	mermaid,
	orderedList,
	p,
	starterTipToggle,
	table,
	taskList,
	toc,
	toggle,
	toggleHeading
} from './builders'
import type { DocTemplate } from './types'

export const ENGINEERING_DOC_TEMPLATES: readonly DocTemplate[] = [
	{
		id: 'rfc',
		title: 'Engineering RFC',
		description: 'Architecture proposal with Mermaid flow, trade-off matrix, rollout plan, and sign-offs.',
		icon: 'compass',
		emoji: '🧭',
		category: 'engineering',
		coverGradient: 'ocean',
		fontStyle: 'sans',
		fullWidth: false,
		featured: true,
		capabilities: ['2-Column Layout', 'Mermaid Diagram', 'TOC', 'Callouts', 'Toggle Sections'],
		previewBlocks: ['cover', 'callout', 'toc', 'columns-2', 'mermaid', 'table', 'checklist'],
		outline: [
			'Metadata & Status',
			'Context & Constraints',
			'Proposed Architecture',
			'Alternatives Considered',
			'Rollout & Rollback',
			'Sign-offs'
		],
		markdown: [
			'# RFC: Title',
			'',
			'> [!NOTE] Status: Draft · Owner: @author',
			'',
			'## Context',
			'',
			'Describe the problem and constraints.',
			'',
			'## Proposal',
			'',
			'Outline the architecture, invariants, and failure modes.',
			'',
			'## Alternatives considered',
			'',
			'- Option A — tradeoffs',
			'- Option B — tradeoffs',
			'',
			'## Rollout & rollback',
			'',
			'- [ ] Feature flag created',
			'- [ ] Observability metrics verified'
		].join('\n'),
		buildDocument: (opts) =>
			buildDoc('rfc', opts, (sample) => [
				...(sample
					? [
							starterTipToggle('Engineering RFC', [
								'Use the live Table of Contents below to navigate long proposals automatically.',
								'Click the Mermaid diagram to switch between Split, Diagram, and Code views.',
								'Highlight any sentence to open inline review comments or suggest edits.'
							])
						]
					: []),
				h1(sample ? 'RFC-042: Multi-Region Sync Relay' : 'RFC: Title'),
				callout(
					'info',
					p(
						bold('Status: '),
						sample ? 'In Review' : 'Draft',
						'  ·  ',
						bold('Owner: '),
						sample ? '@maya' : '@owner',
						'  ·  ',
						bold('Reviewers: '),
						sample ? 'Platform, Security' : 'TBD'
					)
				),
				toc(3),
				columns(
					[50, 50],
					[
						h3('Goals'),
						bulletList(
							sample ? 'Cut cross-region collab p95 latency under 120ms' : 'Primary goal 1',
							sample ? 'Preserve zero-data-loss failover invariants' : 'Primary goal 2'
						)
					],
					[
						h3('Non-goals'),
						bulletList(
							sample ? 'Active-active Postgres writes in v1' : 'Explicitly out of scope 1',
							sample ? 'Client-side protocol changes' : 'Explicitly out of scope 2'
						)
					]
				),
				h2('Context & Problem'),
				p(
					sample
						? 'EU and US workspaces experience 240–310ms WebSocket frame round-trips when connecting to a single primary realtime region. We want regional edge relays backed by Valkey pub/sub while keeping PostgreSQL as the single source of truth.'
						: 'Describe the problem, current pain points, and non-negotiable constraints.'
				),
				h2('Proposed Architecture'),
				mermaid(
					[
						'flowchart LR',
						'  Client["Web / Mobile Client"] -->|WS| Relay["Regional Sync Relay"]',
						'  Relay <-->|Pub/Sub| Valkey["Valkey Bus"]',
						'  Relay -->|Fenced Flush| Primary["Primary API + PG19"]'
					].join('\n'),
					'Proposed multi-region sync relay architecture',
					'diagram'
				),
				toggle(
					'Failure modes & invariants',
					sample,
					bulletList(
						sample
							? 'Split-brain prevention: only the fencing-lease holder flushes Y.Doc snapshots.'
							: 'Describe failure mode and mitigation.',
						sample
							? 'Valkey disconnect: clients transparently reconnect and resync state vectors.'
							: 'Describe fallback behavior.'
					)
				),
				h2('Alternatives Considered'),
				table(
					['Option', 'Latency', 'Complexity', 'Verdict'],
					sample
						? [
								['A. Single primary region', 'High (~280ms)', 'Low', 'Rejected — misses SLO'],
								['B. Regional relays + Valkey', 'Low (~95ms)', 'Medium', 'Recommended'],
								['C. Multi-master DB', 'Low (~70ms)', 'Very High', 'Deferred']
							]
						: [
								['Option A', '', '', ''],
								['Option B', '', '', '']
							]
				),
				h2('Rollout & Rollback Plan'),
				taskList(
					[false, sample ? 'Ship behind feature flag sync_edge_relay' : 'Feature flag created'],
					[false, sample ? 'Shadow 5% of internal workspace traffic for 48h' : 'Canary rollout verified'],
					[
						false,
						sample
							? 'Confirm p95 frame latency and zero fenced write errors'
							: 'Observability metrics verified'
					],
					[false, 'Document single-command rollback in Ops Runbook']
				)
			])
	},
	{
		id: 'incident-postmortem',
		title: 'Incident Postmortem',
		description: 'Blameless incident timeline, root cause analysis, impact metrics, and corrective actions.',
		icon: 'shield-alert',
		emoji: '🚨',
		category: 'engineering',
		coverGradient: 'sunrise',
		fontStyle: 'sans',
		fullWidth: false,
		featured: true,
		capabilities: ['Callouts', '2-Column Layout', 'Table', 'Checklist', 'Toggle Sections'],
		previewBlocks: ['cover', 'callout', 'columns-2', 'table', 'toggle', 'checklist'],
		outline: [
			'Incident Summary',
			'Impact Metrics',
			'Timeline (UTC)',
			'Root Cause & 5 Whys',
			'What Went Well / Gaps',
			'Corrective Actions'
		],
		markdown: [
			'# Incident postmortem',
			'',
			'> [!WARNING] Severity: SEV-2 · Impact window: TBD',
			'',
			'## Summary',
			'',
			'What happened and how customers were affected.',
			'',
			'## Timeline',
			'',
			'| Time (UTC) | Event |',
			'| --- | --- |',
			'| 00:00 | Alert triggered |',
			'',
			'## Corrective actions',
			'',
			'- [ ] Prevent recurrence'
		].join('\n'),
		buildDocument: (opts) =>
			buildDoc('incident-postmortem', opts, (sample) => [
				...(sample
					? [
							starterTipToggle('Incident Postmortem', [
								'Keep this document strictly blameless — focus on systems and guardrails.',
								'Convert action items into tracked tasks with owners and due dates.'
							])
						]
					: []),
				h1(sample ? 'Postmortem: Elevated API 503s (2026-12-18)' : 'Incident Postmortem'),
				callout(
					'danger',
					p(
						bold('Severity: '),
						sample ? 'SEV-2' : 'SEV-?',
						'  ·  ',
						bold('Duration: '),
						sample ? '28 min (14:12–14:40 UTC)' : 'TBD',
						'  ·  ',
						bold('Commander: '),
						sample ? '@priya' : '@owner'
					)
				),
				columns(
					[50, 50],
					[
						h3('Customer Impact'),
						p(
							sample
								? '12% of sync pull requests returned 503 errors during peak traffic. Zero data loss; clients retried cleanly.'
								: 'Describe user-facing impact and affected segments.'
						)
					],
					[
						h3('Detection & Recovery'),
						bulletList(
							sample ? 'Detected by: SLO burn alert (3 min)' : 'Detected by: ',
							sample ? 'Mitigated by: Pool cap + canary rollback' : 'Mitigated by: '
						)
					]
				),
				h2('Timeline (UTC)'),
				table(
					['Time (UTC)', 'Event', 'Actor'],
					sample
						? [
								['14:12', 'Latency alert fired for api-prod-eu', 'Alertmanager'],
								['14:16', 'Incident declared SEV-2; channel created', '@priya'],
								['14:24', 'Identified connection pool exhaustion on worker batch', '@daniel'],
								['14:33', 'Scaled pool limit & paused bulk import job', '@daniel'],
								['14:40', 'Error rate returned below 0.1%; resolved', '@priya']
							]
						: [['00:00', 'Alert triggered', '']]
				),
				h2('Root Cause'),
				p(
					sample
						? 'A scheduled bulk CSV import spawned unbounded concurrent queries against the primary pool without respecting the worker bulkhead semaphore.'
						: 'Summarize the contributing factors and technical trigger.'
				),
				toggle(
					'5 Whys analysis',
					sample,
					orderedList(
						sample ? 'Why did API return 503? Connection pool saturated.' : 'Why 1:',
						sample ? 'Why was pool saturated? Bulk import opened 40 concurrent transactions.' : 'Why 2:',
						sample ? 'Why were 40 allowed? Worker bulkhead config had a fallback of 0 (unlimited).' : 'Why 3:'
					)
				),
				columns(
					[50, 50],
					[
						h3('What went well'),
						bulletList(sample ? 'Fast detection (3 min) and clear role handoff' : 'Strength 1')
					],
					[h3('Where we got lucky'), bulletList(sample ? 'Import ran outside EU morning spike' : 'Gap 1')]
				),
				h2('Corrective Actions'),
				taskList(
					[
						true,
						sample ? 'Patch worker bulkhead default to max 4 concurrent imports' : 'Immediate mitigation'
					],
					[false, sample ? 'Add pool saturation chaos test to CI' : 'Prevent recurrence'],
					[false, sample ? 'Update Ops Runbook with import pause command' : 'Update documentation']
				)
			])
	},
	{
		id: 'runbook',
		title: 'Ops Runbook',
		description: 'Production verification commands, Mermaid triage tree, recovery steps, and escalation.',
		icon: 'terminal',
		emoji: '🛠️',
		category: 'engineering',
		coverGradient: 'slate',
		fontStyle: 'mono',
		fullWidth: true,
		capabilities: ['Code Blocks', 'Mermaid Diagram', 'Callouts', 'Toggle Sections', 'Full Width'],
		previewBlocks: ['cover', 'callout', 'code', 'mermaid', 'toggle', 'table'],
		outline: [
			'Service Overview & SLOs',
			'Preconditions',
			'Triage Decision Tree',
			'Recovery Playbooks',
			'Escalation Matrix'
		],
		markdown: [
			'# Ops runbook',
			'',
			'## Preconditions',
			'',
			'```bash',
			'huriro doctor',
			'```',
			'',
			'## Recovery procedure',
			'',
			'1. Check readiness and metrics.',
			'2. Execute verified recovery command.'
		].join('\n'),
		buildDocument: (opts) =>
			buildDoc('runbook', opts, (sample) => [
				...(sample
					? [
							starterTipToggle('Ops Runbook', [
								'Page font is set to Monospace + Full Width for effortless command copying.',
								'Verify this page every quarter using Doc Verification.'
							])
						]
					: []),
				h1(sample ? 'Runbook: Realtime Collab & Sync Service' : 'Ops Runbook: Service Name'),
				callout(
					'warning',
					p(bold('On-Call Rule: '), 'Always run read-only diagnostics before issuing any mutating command.')
				),
				h2('Preconditions & Health Check'),
				codeBlock(
					'bash',
					['huriro doctor', 'curl -sf https://api.example.internal/health/ready | jq .'].join('\n')
				),
				h2('Triage Decision Tree'),
				mermaid(
					[
						'flowchart TD',
						'  Alert["High Latency / Drops"] --> Ready{Readiness 200?}',
						'  Ready -->|No| DB["Check PG19 & Valkey"]',
						'  Ready -->|Yes| Lease["Check Room Leases"]',
						'  DB --> Restart["Graceful Roll Restart"]',
						'  Lease --> Rebalance["Drain & Rebalance Node"]'
					].join('\n'),
					'On-call triage flowchart',
					'diagram'
				),
				h2('Recovery Procedures'),
				toggleHeading(
					3,
					'Playbook A — Valkey Pub/Sub Failover',
					sample,
					orderedList(
						'Confirm sentinel quorum and current master address.',
						'Verify API rate limiter falls back cleanly without 5xx spike.'
					),
					codeBlock('bash', 'bun run chaos:smoke\nbun run doctor')
				),
				toggleHeading(
					3,
					'Playbook B — Database Restore Verification',
					false,
					p('Execute non-destructive restore drill against an isolated staging DB.'),
					codeBlock('bash', 'bun run dr:drill --live')
				),
				h2('Escalation Matrix'),
				table(
					['Tier', 'Owner', 'Response SLA', 'Channel'],
					sample
						? [
								['Primary', 'Platform On-Call', '10 min', '#ops-alerts'],
								['Secondary', 'Infra Lead (@daniel)', '20 min', '#ops-alerts'],
								['Executive', 'CTO (@elena)', '60 min', '#incident-cmd']
							]
						: [['Primary', '', '15 min', '']]
				)
			])
	},
	{
		id: 'adr',
		title: 'Architecture Decision Record',
		description: 'Concise ADR capturing context, options, final decision, and long-term consequences.',
		icon: 'scale',
		emoji: '⚖️',
		category: 'engineering',
		coverGradient: 'slate',
		fontStyle: 'sans',
		fullWidth: false,
		capabilities: ['Callouts', '2-Column Layout', 'Table'],
		previewBlocks: ['cover', 'callout', 'table', 'columns-2'],
		outline: ['Status & Metadata', 'Context', 'Decision', 'Options Matrix', 'Consequences'],
		markdown:
			'# ADR: Decision Title\n\n> [!NOTE] Status: Proposed\n\n## Context\n\n## Decision\n\n## Consequences',
		buildDocument: (opts) =>
			buildDoc('adr', opts, (sample) => [
				h1(sample ? 'ADR-0029: Structured Databases in Postgres Rows' : 'ADR-XXXX: Title'),
				callout(
					'success',
					p(
						bold('Status: '),
						sample ? 'Accepted' : 'Proposed',
						'  ·  ',
						bold('Date: '),
						sample ? '2026-12-25' : 'YYYY-MM-DD',
						'  ·  ',
						bold('Deciders: '),
						sample ? 'Core Architecture' : 'TBD'
					)
				),
				h2('Context'),
				p(
					sample
						? 'Users need sortable, filterable, formula-capable databases embedded inside collaborative Docs. Storing structured records inside a single Yjs blob breaks SQL indexing, pagination, and RLS guarantees.'
						: 'What is the architectural tension or force driving this decision?'
				),
				h2('Decision'),
				p(
					sample
						? 'Store database schemas, rows, and typed cell values in relational PostgreSQL tables protected by workspace-scoped RLS. Keep rich row body documents as ordinary collaborative Yjs pages.'
						: 'State the decision clearly in one or two active-voice sentences.'
				),
				h2('Options Matrix'),
				table(
					['Approach', 'SQL Filtering', 'RLS Safety', 'Offline Sync'],
					sample
						? [
								['Yjs CRDT blob', 'Poor', 'Coarse', 'Strong'],
								['Hybrid (PG rows + Yjs bodies)', 'Native', 'Row-level', 'Delta sync']
							]
						: [['Option 1', '', '', '']]
				),
				columns(
					[50, 50],
					[
						h3('Positive consequences'),
						bulletList(sample ? 'Fast SQL sorting, filtering, and rollups' : 'Benefit 1')
					],
					[
						h3('Trade-offs & debt'),
						bulletList(sample ? 'Requires explicit recalculation on formula edits' : 'Trade-off 1')
					]
				)
			])
	},
	{
		id: 'api-spec',
		title: 'API Spec & Contract',
		description: 'Endpoint overview, request/response schemas, Mermaid sequence diagram, and error codes.',
		icon: 'braces',
		emoji: '🔌',
		category: 'engineering',
		coverGradient: 'ocean',
		fontStyle: 'mono',
		fullWidth: true,
		capabilities: ['Code Blocks', 'Mermaid Diagram', 'Table', 'Full Width', 'Callouts'],
		previewBlocks: ['cover', 'mermaid', 'code', 'table'],
		outline: ['Overview & Auth', 'Sequence Flow', 'Endpoints', 'Request / Response', 'Problem+JSON Errors'],
		markdown: '# API Spec\n\n## Endpoints\n\n## Request & Response\n\n## Errors',
		buildDocument: (opts) =>
			buildDoc('api-spec', opts, (sample) => [
				h1(sample ? 'API Spec: Database Templates v1' : 'API Spec: Service / Resource'),
				callout(
					'info',
					p(
						bold('Base URL: '),
						code('/api/v1'),
						'  ·  ',
						bold('Auth: '),
						'Bearer JWT / Session Cookie  ·  ',
						bold('Format: '),
						code('application/json')
					)
				),
				h2('Sequence Flow'),
				mermaid(
					[
						'sequenceDiagram',
						'  Client->>API: POST /docs/databases/from-template',
						'  API->>DB: Single TX (tables + props + views + rows)',
						'  DB-->>API: Cursor + hydrated DTOs',
						'  API-->>Client: 201 Created'
					].join('\n'),
					'API request sequence diagram',
					'diagram'
				),
				h2('Endpoints'),
				table(
					['Method', 'Path', 'Permission', 'Description'],
					sample
						? [
								[
									'POST',
									'/docs/databases/from-template',
									'database.write',
									'Instantiate built-in or workspace template'
								],
								[
									'POST',
									'/docs/starter-kits/instantiate',
									'doc.write + database.write',
									'Create Hub Doc + Board + Database kit'
								]
							]
						: [['GET', '/resource', '', '']]
				),
				h2('Example Payload'),
				codeBlock(
					'json',
					JSON.stringify(
						{
							templateId: 'sales-crm',
							title: 'Q1 Revenue Pipeline',
							includeSampleContent: true
						},
						null,
						2
					)
				),
				h2('Error Codes (problem+json)'),
				table(
					['Status', 'Code', 'When returned'],
					[
						['404', 'not_found', 'Unknown templateId or archived workspace template'],
						['403', 'insufficient_role', 'Actor lacks required write permission'],
						['422', 'validation_failed', 'Schema validation failure on request body']
					]
				)
			])
	},
	{
		id: 'release-notes',
		title: 'Release Notes & Changelog',
		description:
			'Ship-ready changelog with highlight callout, release entry action button, and rollout checklist.',
		icon: 'rocket',
		emoji: '🚀',
		category: 'engineering',
		coverGradient: 'plum',
		fontStyle: 'sans',
		fullWidth: false,
		capabilities: ['Action Button', 'Callouts', 'Toggle Sections', 'Checklist'],
		previewBlocks: ['cover', 'button', 'callout', 'toggle', 'checklist'],
		outline: ['Latest Highlights', 'Changes by Area', 'Migration Notes', 'Post-Release Checks'],
		markdown: '# Release Notes\n\n## Highlights\n\n## Changes\n\n## Checklist',
		buildDocument: (opts) =>
			buildDoc('release-notes', opts, (sample) => [
				h1(sample ? 'Release Notes — v1.3.0' : 'Release Notes — vX.Y.Z'),
				callout(
					'success',
					p(
						bold('Headline: '),
						sample
							? '70 built-in templates across Docs, Whiteboards, Databases & Starter Kits!'
							: 'Summarize the biggest user-visible improvement.'
					)
				),
				button(
					'add-release-entry',
					'＋ Add Release Entry',
					'## vX.Y.Z — YYYY-MM-DD\n\n### Added\n- \n\n### Fixed\n- \n\n### Notes\n- ',
					'primary'
				),
				h2(sample ? 'v1.3.0 — 2026-12-25' : 'Version Details'),
				columns(
					[50, 50],
					[
						h3('✨ Added'),
						bulletList(
							sample ? 'Split-pane visual Template Gallery with live SVG previews' : 'New feature 1',
							sample ? '8 one-click Cross-Surface Starter Kits' : 'New feature 2'
						)
					],
					[
						h3('🐛 Fixed & Improved'),
						bulletList(
							sample ? 'Non-overlapping whiteboard template insertion' : 'Fix 1',
							sample ? 'Workspace DB template cloning preserves formulas' : 'Fix 2'
						)
					]
				),
				toggle(
					'Database & upgrade notes',
					false,
					p(
						sample
							? 'Expand-only migration 0057 adds doc_databases.is_template (default false). Zero downtime.'
							: 'Document migrations or breaking changes.'
					)
				),
				h2('Post-Release Verification'),
				taskList(
					[false, 'Production smoke test passed'],
					[false, 'Docs & changelog site updated'],
					[false, 'Customer announcement posted']
				),
				...(sample
					? [
							hr(),
							p(italic('Tip: Click the button above each sprint to append a new version block cleanly.'))
						]
					: [])
			])
	}
]

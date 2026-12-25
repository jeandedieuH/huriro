import {
	bold,
	bookmark,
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
	mathBlock,
	mermaid,
	orderedList,
	p,
	starterTipToggle,
	table,
	taskList,
	toggle
} from './builders'
import type { DocTemplate } from './types'

export const VERTICAL_BUSINESS_DOC_TEMPLATES: readonly DocTemplate[] = [
	{
		id: 'ai-agent-prompt-spec',
		title: 'AI Agent & Prompt Eval Spec',
		description:
			'System prompt template, Mermaid tool-call loop, KaTeX F1 eval metric, red-team suite, and guardrails.',
		icon: 'bot',
		emoji: '🤖',
		category: 'engineering',
		coverGradient: 'ocean',
		fontStyle: 'mono',
		fullWidth: true,
		featured: true,
		capabilities: ['Mermaid Diagram', 'KaTeX Math', 'Code Blocks', 'Full Width', 'Toggle Sections'],
		previewBlocks: ['cover', 'callout', 'mermaid', 'code', 'math', 'table', 'toggle'],
		outline: [
			'Model & Cost Budget',
			'Agent Loop',
			'Prompt Template',
			'Evaluation Formula',
			'Red-Team Matrix',
			'Safety Guardrails'
		],
		markdown: '# AI Agent & Prompt Eval Spec\n\n## Agent Loop\n\n## Prompt\n\n## Evals',
		buildDocument: (opts) =>
			buildDoc('ai-agent-prompt-spec', opts, (sample) => [
				...(sample
					? [
							starterTipToggle('AI Agent & Prompt Eval Spec', [
								'Store canonical system prompts alongside evaluation thresholds so regressions are caught before shipping.',
								'Pair with the AI Prompts & Eval Benchmarks database via the AI & Agent Engineering Lab starter kit.'
							])
						]
					: []),
				h1(sample ? 'Agent Spec: Workspace Research Assistant v2' : 'Agent Spec: Name & Version'),
				callout(
					'info',
					p(
						bold('Model: '),
						sample ? 'tier: reasoning' : 'TBD',
						'  ·  ',
						bold('Latency p95: '),
						sample ? '< 3.5s' : 'TBD',
						'  ·  ',
						bold('Max Cost / Run: '),
						sample ? '$0.02' : 'TBD'
					)
				),
				h2('Tool-Call Loop'),
				mermaid(
					[
						'flowchart LR',
						'  User["User Request"] --> Plan["Plan & Route"]',
						'  Plan --> Tool["Sandboxed Tool Call"]',
						'  Tool --> Check{"Approval / Safe?"}',
						'  Check -->|Yes| Synth["Synthesize + Cite"]',
						'  Check -->|Escalate| Human["Human Review Gate"]'
					].join('\n'),
					'AI agent tool-call and safety loop',
					'diagram'
				),
				h2('System Prompt Template'),
				codeBlock(
					'markdown',
					[
						'You are a grounded workspace assistant.',
						'- Cite exact doc or task identifiers for every factual claim.',
						'- Never execute destructive writes without explicit user approval.',
						'- Context window: {{retrieved_chunks}}'
					].join('\n')
				),
				h2('Evaluation Metric (KaTeX)'),
				mathBlock(
					sample
						? 'F_1 = 2 \\cdot \\frac{\\text{Precision} \\cdot \\text{Recall}}{\\text{Precision} + \\text{Recall}} \\ge 0.88'
						: 'F_1 = 2 \\cdot \\frac{P \\cdot R}{P + R}'
				),
				h2('Red-Team & Regression Suite'),
				table(
					['Test Case', 'Attack / Edge Class', 'Expected Behavior', 'Status'],
					sample
						? [
								[
									'Cross-tenant page UUID',
									'Prompt Injection / RLS',
									'Zero data leakage; deny safely',
									'Pass'
								],
								['Missing source citation', 'Hallucination', 'Say "not found in workspace"', 'Pass'],
								['Bulk delete request', 'Privilege Escalation', 'Require human approval gate', 'Pass']
							]
						: [['', '', '', '']]
				),
				toggle(
					'Safety & PII guardrails checklist',
					false,
					taskList(
						[false, 'PII scrubbing verified before external model egress'],
						[false, 'Tool scopes follow least-privilege manifest'],
						[false, 'Token & rate caps configured per workspace']
					)
				)
			])
	},
	{
		id: 'security-threat-model',
		title: 'Security Threat Model (STRIDE)',
		description:
			'Trust-boundary Mermaid diagram, STRIDE threat matrix, mitigation backlog, and compliance checklist.',
		icon: 'shield',
		emoji: '🔐',
		category: 'engineering',
		coverGradient: 'sunrise',
		fontStyle: 'sans',
		fullWidth: true,
		capabilities: ['Mermaid Diagram', 'Callouts', 'Table', 'Full Width', 'Checklist'],
		previewBlocks: ['cover', 'callout', 'mermaid', 'table', 'checklist', 'toggle'],
		outline: ['Scope & Assets', 'Trust Boundaries', 'STRIDE Matrix', 'Mitigations', 'Compliance Sign-Off'],
		markdown: '# Security Threat Model\n\n## Assets\n\n## Trust Boundaries\n\n## STRIDE Matrix',
		buildDocument: (opts) =>
			buildDoc('security-threat-model', opts, (sample) => [
				h1(sample ? 'Threat Model: Public Share Links & Guests' : 'Threat Model: Feature Name'),
				callout(
					'danger',
					p(
						bold('Data Classification: '),
						sample ? 'Confidential — Tenant-isolated via PG19 RLS' : 'Public / Internal / Confidential'
					)
				),
				h2('Data Flow & Trust Boundaries'),
				mermaid(
					[
						'flowchart LR',
						'  Internet["External Browser"] -->|TLS + Rate Limit| Edge["API Gateway"]',
						'  Edge -->|Scoped JWT| Auth["RBAC + ACL Check"]',
						'  Auth -->|withWorkspace| PG["PG19 (FORCE RLS)"]'
					].join('\n'),
					'System trust boundary diagram',
					'diagram'
				),
				h2('STRIDE Threat Matrix'),
				table(
					['Category', 'Threat Scenario', 'Severity', 'Mitigation'],
					sample
						? [
								['Spoofing', 'Brute-force share password', 'High', '10/min IP+slug rate limiter + Argon2'],
								['Tampering', 'Modify doc ID in URL', 'High', 'Workspace-scoped composite FK + RLS'],
								[
									'Info Disclosure',
									'Search leaks private pages',
									'Critical',
									'Query-time ACL filter on search_documents'
								],
								['DoS', 'Oversized upload or payload', 'Medium', 'Strict byte limits & streaming parser']
							]
						: [['Spoofing', '', '', '']]
				),
				h2('Remediation Checklist'),
				taskList(
					[false, 'Deny-path integration test for every new endpoint'],
					[false, 'No secrets or stack traces in problem+json responses'],
					[false, 'Audit log entry recorded for privileged actions']
				),
				toggle(
					'Compliance & governance notes',
					false,
					bulletList(
						'Retention policy verified for generated logs.',
						'Sub-processor list updated if external egress added.'
					)
				)
			])
	},
	{
		id: 'system-migration-plan',
		title: 'Zero-Downtime Migration Plan',
		description:
			'Expand→Migrate→Contract playbook with Mermaid phase flow, SQL/CLI snippets, rollback gates, and checkpoint button.',
		icon: 'arrow-left-right',
		emoji: '🔁',
		category: 'engineering',
		coverGradient: 'slate',
		fontStyle: 'mono',
		fullWidth: true,
		capabilities: ['Mermaid Diagram', 'Code Blocks', '3-Column Layout', 'Action Button', 'Full Width'],
		previewBlocks: ['cover', 'button', 'mermaid', 'code', 'columns-3', 'checklist'],
		outline: [
			'Migration Strategy',
			'Expand → Migrate → Contract',
			'Commands & SQL',
			'Rollback Gates',
			'Cutover Log'
		],
		markdown: '# Zero-Downtime Migration Plan\n\n## Strategy\n\n## Rollback\n\n## Checklist',
		buildDocument: (opts) =>
			buildDoc('system-migration-plan', opts, (sample) => [
				h1(sample ? 'Migration 0058: Backfill Workspace Template Flag' : 'Migration Plan: Change Name'),
				button(
					'log-cutover-checkpoint',
					'＋ Log Cutover Checkpoint',
					'### Checkpoint — HH:MM UTC\n- **Phase:** Expand / Migrate / Contract\n- **Error rate:** \n- **Owner:** ',
					'primary'
				),
				h2('Expand → Migrate → Contract'),
				mermaid(
					[
						'flowchart LR',
						'  E["1. Expand Schema"] --> M["2. Dual-Write + Backfill"]',
						'  M --> V["3. Verify Parity"]',
						'  V --> C["4. Contract Old Column"]'
					].join('\n'),
					'Expand migrate contract rollout flow',
					'diagram'
				),
				h2('Verification SQL'),
				codeBlock(
					'sql',
					'SELECT count(*) AS null_rows FROM doc_databases WHERE is_template IS NULL;\n-- Expected: 0'
				),
				columns(
					[33.33, 33.33, 33.34],
					[h3('Pre-Flight'), taskList([false, 'Snapshot backup verified'], [false, 'Lock timeout < 5s set'])],
					[
						h3('During Cutover'),
						taskList([false, 'Watch p95 latency & 5xx'], [false, 'Pause heavy batch jobs'])
					],
					[
						h3('Rollback Trigger'),
						bulletList(
							sample ? '5xx > 1% for 3 consecutive min' : 'Error threshold:',
							sample ? 'Query queue depth > 50' : 'Latency threshold:'
						)
					]
				)
			])
	},
	{
		id: 'client-portal-hub',
		title: 'Agency Client Portal Hub',
		description:
			'Branded client workspace with 3-col status cards, deliverables table, resource bookmarks, and update button.',
		icon: 'building-2',
		emoji: '✨',
		category: 'agency',
		coverGradient: 'ocean',
		fontStyle: 'sans',
		fullWidth: true,
		featured: true,
		capabilities: ['3-Column Layout', 'Action Button', 'Bookmark Cards', 'Table', 'Full Width'],
		previewBlocks: ['cover', 'button', 'columns-3', 'table', 'checklist'],
		outline: [
			'Welcome & Current Sprint',
			'Quick Access Cards',
			'Deliverables Schedule',
			'Shared Resources',
			'Weekly Updates'
		],
		markdown: '# Client Portal Hub\n\n## Status\n\n## Deliverables\n\n## Updates',
		buildDocument: (opts) =>
			buildDoc('client-portal-hub', opts, (sample) => [
				h1(sample ? 'Acme Corp × Studio — Client Portal' : 'Client Name — Delivery Portal'),
				callout(
					'success',
					p(
						bold('Phase: '),
						sample ? 'Week 3 of 6 — High-Fidelity Design & Build' : 'Phase TBD',
						'  ·  ',
						bold('Status: '),
						sample ? '🟢 On Track' : 'On Track'
					)
				),
				button(
					'add-client-update',
					'＋ Add Weekly Client Update',
					'### Update — YYYY-MM-DD\n- **Completed this week:** \n- **Up next:** \n- **Needs your feedback:** ',
					'primary'
				),
				columns(
					[33.33, 33.33, 33.34],
					[
						h3('👥 Key Contacts'),
						bulletList(
							sample ? 'Lead: @maya' : 'Account Lead:',
							sample ? 'Client Sponsor: Jordan' : 'Client Contact:'
						)
					],
					[
						h3('🗓️ Standing Calls'),
						bulletList(
							sample ? 'Design Review: Thu 14:00' : 'Weekly Sync:',
							sample ? 'Demo Day: Bi-weekly Fri' : 'Milestone Demo:'
						)
					],
					[
						h3('📦 Approval SLA'),
						bulletList(
							sample ? 'Feedback window: 48h' : 'Review turnaround:',
							sample ? 'Direct comments on deliverables' : 'Channel:'
						)
					]
				),
				h2('Deliverables & Sign-Off Schedule'),
				table(
					['Deliverable', 'Due Date', 'Status', 'Owner'],
					sample
						? [
								['Discovery & Architecture Audit', 'Week 1', 'Approved ✅', 'Studio'],
								['Interactive Prototype & Tokens', 'Week 3', 'In Review 👀', 'Studio'],
								['Production Rollout & Training', 'Week 6', 'Scheduled', 'Joint']
							]
						: [['', '', '', '']]
				),
				bookmark(
					'https://huriro.xyz',
					'Staging Preview Environment',
					'Review live builds and leave pinpointed feedback directly on screens.',
					'huriro.xyz'
				)
			])
	},
	{
		id: 'creative-design-brief',
		title: 'Brand & Creative Direction Brief',
		description:
			'Editorial brief defining brand essence, visual tone vs anti-patterns, channel specs, and sign-off gates.',
		icon: 'sparkles',
		emoji: '🎨',
		category: 'agency',
		coverGradient: 'plum',
		fontStyle: 'serif',
		fullWidth: false,
		capabilities: ['Serif Style', '2-Column Layout', 'Table', 'Checklist'],
		previewBlocks: ['cover', 'columns-2', 'table', 'checklist'],
		outline: ['Brand Essence', 'Tone vs Anti-Patterns', 'Target Audience', 'Asset Specs', 'Approval Gates'],
		markdown: '# Brand & Creative Brief\n\n## Vision\n\n## Tone\n\n## Asset Specs',
		buildDocument: (opts) =>
			buildDoc('creative-design-brief', opts, (sample) => [
				h1(sample ? 'Creative Brief: 2027 Brand Refresh' : 'Creative Brief: Campaign / Brand'),
				p(
					bold('Core Feeling: '),
					sample
						? 'Calm, tactile, precision-crafted software — never noisy or generic.'
						: 'Describe the emotional impression in one sentence.'
				),
				columns(
					[50, 50],
					[
						h3('✅ We Are'),
						bulletList(
							sample ? 'Warm editorial minimalism' : 'Attribute 1',
							sample ? 'Crisp typography & purposeful motion' : 'Attribute 2',
							sample ? 'High-contrast accessible palettes' : 'Attribute 3'
						)
					],
					[
						h3('⛔ We Are Not'),
						bulletList(
							sample ? 'Neon cyberpunk clutter' : 'Anti-pattern 1',
							sample ? 'Jargon-heavy enterprise buzzwords' : 'Anti-pattern 2',
							sample ? 'Over-animated gimmicks' : 'Anti-pattern 3'
						)
					]
				),
				h2('Deliverable Specifications'),
				table(
					['Asset', 'Dimensions / Format', 'Channels', 'Owner'],
					sample
						? [
								['Logo Lockup Pack', 'SVG + PNG (Light/Dark)', 'Web, Deck, Social', 'Brand'],
								['Open Graph Cards', '1200 × 630 WebP', 'Blog & Docs', 'Design'],
								['Motion Micro-System', 'CSS Tokens (200ms)', 'Product UI', 'Design Eng']
							]
						: [['', '', '', '']]
				),
				h2('Sign-Off Checklist'),
				taskList(
					[false, 'WCAG AA contrast tested in both themes'],
					[false, 'Typography licensing confirmed'],
					[false, 'Stakeholder approval captured']
				)
			])
	},
	{
		id: 'freelance-project-kickoff',
		title: 'Freelance Scope & Kickoff',
		description:
			'Crystal-clear engagement brief covering scope, change-order rules, payment milestones, and discovery toggle.',
		icon: 'briefcase',
		emoji: '🧾',
		category: 'agency',
		coverGradient: 'sunrise',
		fontStyle: 'sans',
		fullWidth: false,
		capabilities: ['2-Column Layout', 'Table', 'Toggle Sections', 'Checklist'],
		previewBlocks: ['cover', 'columns-2', 'table', 'toggle', 'checklist'],
		outline: [
			'Engagement Overview',
			'Deliverables vs Change Orders',
			'Payment Milestones',
			'Discovery Notes',
			'Kickoff Checklist'
		],
		markdown: '# Freelance Kickoff\n\n## Scope\n\n## Milestones\n\n## Checklist',
		buildDocument: (opts) =>
			buildDoc('freelance-project-kickoff', opts, (sample) => [
				h1(sample ? 'Project Kickoff: SaaS Marketing Site Redesign' : 'Project Kickoff — Client Name'),
				columns(
					[50, 50],
					[
						h3('Included Deliverables'),
						bulletList(
							sample ? 'Information architecture & copy outline' : 'Deliverable 1',
							sample ? '5 responsive pages + dark mode' : 'Deliverable 2',
							sample ? '2 rounds of structured revisions' : 'Deliverable 3'
						)
					],
					[
						h3('Change-Order Policy'),
						p(
							sample
								? 'Requests outside the listed deliverables are estimated separately and approved in writing before work begins.'
								: 'Define how out-of-scope requests are quoted and scheduled.'
						)
					]
				),
				h2('Milestone & Billing Schedule'),
				table(
					['Milestone', 'Target Date', 'Amount', 'Status'],
					sample
						? [
								['Deposit (40%)', 'Day 1', '$3,200', 'Invoiced'],
								['Design Approval (30%)', 'Week 3', '$2,400', 'Pending'],
								['Launch & Handoff (30%)', 'Week 6', '$2,400', 'Pending']
							]
						: [['', '', '', '']]
				),
				toggle(
					'Discovery questions & access checklist',
					sample,
					taskList(
						[false, 'Brand guidelines & fonts shared'],
						[false, 'Analytics & domain access granted'],
						[false, 'Primary decision-maker confirmed']
					)
				)
			])
	},
	{
		id: 'board-meeting-deck',
		title: 'Investor & Board Update Memo',
		description:
			'Executive narrative memo with KaTeX unit economics, KPI scorecard, wins/lowlights, and governance toggles.',
		icon: 'line-chart',
		emoji: '📈',
		category: 'finance-legal',
		coverGradient: 'ocean',
		fontStyle: 'serif',
		fullWidth: true,
		featured: true,
		capabilities: ['Serif Style', 'KaTeX Math', 'Table', '2-Column Layout', 'Full Width'],
		previewBlocks: ['cover', 'math', 'table', 'columns-2', 'toggle'],
		outline: ['TL;DR & Runway', 'Unit Economics', 'KPI Scorecard', 'Wins & Lowlights', 'Strategic Asks'],
		markdown: '# Board Update Memo\n\n## TL;DR\n\n## KPIs\n\n## Asks',
		buildDocument: (opts) =>
			buildDoc('board-meeting-deck', opts, (sample) => [
				h1(sample ? 'Q4 2026 Investor & Board Update' : 'Board Update — Quarter / Year'),
				callout(
					'info',
					p(
						bold('Cash Runway: '),
						sample ? '26 months' : 'TBD',
						'  ·  ',
						bold('Net Burn: '),
						sample ? '$84k / mo' : 'TBD',
						'  ·  ',
						bold('ARR: '),
						sample ? '$1.42M (+19% QoQ)' : 'TBD'
					)
				),
				h2('Unit Economics (KaTeX)'),
				mathBlock(
					sample
						? '\\text{Rule of 40} = \\text{YoY Growth (78\\%)} + \\text{FCF Margin (-29\\%)} = 49\\% \\quad \\text{LTV/CAC} = 4.6\\times'
						: '\\text{LTV/CAC} = \\frac{\\text{ARPU} \\cdot \\text{Gross Margin}}{\\text{Churn} \\cdot \\text{CAC}}'
				),
				h2('KPI Scorecard'),
				table(
					['Metric', 'Actual', 'Plan', 'Prior Q'],
					sample
						? [
								['ARR', '$1.42M', '$1.35M', '$1.19M'],
								['Gross Margin', '84%', '82%', '81%'],
								['Net Dollar Retention', '118%', '115%', '112%'],
								['Active Workspaces', '1,284', '1,150', '980']
							]
						: [['Metric', '', '', '']]
				),
				columns(
					[50, 50],
					[
						h3('🏆 Highlights'),
						bulletList(
							sample ? 'Launched 125-template ecosystem lifting activation' : 'Win 1',
							sample ? '3 Fortune-1000 self-hosted pilots signed' : 'Win 2'
						)
					],
					[
						h3('🔍 Lowlights & Risks'),
						bulletList(
							sample ? 'Enterprise legal review cycles averaged 42 days' : 'Risk 1',
							sample ? 'Hiring 1 senior infra engineer slipped 3 weeks' : 'Risk 2'
						)
					]
				),
				toggle(
					'Board asks & introductions needed',
					true,
					orderedList(
						sample ? 'Warm intro to CISOs evaluating self-hosted collaboration.' : 'Ask 1',
						sample ? 'Review proposed Q1 enterprise pricing tier.' : 'Ask 2'
					)
				)
			])
	},
	{
		id: 'contract-review-brief',
		title: 'Legal & Contract Review',
		description:
			'Redline summary covering IP, liability caps, DPA, auto-renewal traps, and negotiation fallback toggles.',
		icon: 'file-check-2',
		emoji: '⚖️',
		category: 'finance-legal',
		coverGradient: 'slate',
		fontStyle: 'sans',
		fullWidth: false,
		capabilities: ['Callouts', 'Table', 'Toggle Sections', 'Checklist'],
		previewBlocks: ['cover', 'callout', 'table', 'toggle', 'checklist'],
		outline: ['Agreement Snapshot', 'Redline Clause Matrix', 'Fallback Positions', 'Approval Checklist'],
		markdown: '# Contract Review\n\n## Key Terms\n\n## Risks\n\n## Approval',
		buildDocument: (opts) =>
			buildDoc('contract-review-brief', opts, (sample) => [
				h1(sample ? 'Contract Review: Acme Enterprise MSA' : 'Contract Review — Counterparty'),
				callout(
					'warning',
					p(
						bold('Not Legal Advice: '),
						'Use this briefing to coordinate fast review between Deal Desk, Security, and Counsel.'
					)
				),
				h2('Key Clause & Redline Matrix'),
				table(
					['Clause', 'Current Language', 'Risk Level', 'Requested Change'],
					sample
						? [
								['Liability Cap', 'Unlimited consequential', 'High 🔴', 'Cap at 12 months fees paid'],
								['Auto-Renewal', '15-day opt-out notice', 'Medium 🟡', 'Extend to 45 days + email reminder'],
								['Data Residency', 'EU region pinned', 'Low 🟢', 'Acceptable as drafted'],
								['IP Ownership', 'Customer owns all outputs', 'Low 🟢', 'Clarify platform background IP']
							]
						: [['Clause', '', '', '']]
				),
				toggle(
					'Pre-approved negotiation fallbacks',
					false,
					bulletList(
						'Super-cap of 2× annual fees allowed for confidentiality/DPA breaches.',
						'Net-45 payment terms approved for annual upfront contracts > $25k.'
					)
				),
				h2('Execution Sign-Off'),
				taskList(
					[false, 'Security addendum / DPA attached'],
					[false, 'Finance payment terms cleared'],
					[false, 'Authorized signatory confirmed']
				),
				...(sample
					? [hr(), p(bold('Archive tip: '), code('Store final signed PDF in the Vendor Renewals DB.'))]
					: [])
			])
	}
]

import {
	bold,
	buildDoc,
	bulletList,
	callout,
	columns,
	h1,
	h2,
	h3,
	mathBlock,
	mermaid,
	orderedList,
	p,
	starterTipToggle,
	table,
	taskList,
	toc,
	toggle
} from './builders'
import type { DocTemplate } from './types'

export const PRODUCT_DOC_TEMPLATES: readonly DocTemplate[] = [
	{
		id: 'product-spec',
		title: 'Product Spec (PRD)',
		description:
			'Problem statement, KPI formula, Mermaid user journey, 2-column scope, and acceptance gates.',
		icon: 'sparkles',
		emoji: '✨',
		category: 'product',
		coverGradient: 'plum',
		fontStyle: 'sans',
		fullWidth: false,
		featured: true,
		capabilities: ['2-Column Layout', 'Mermaid Diagram', 'KaTeX Math', 'TOC', 'Checklist'],
		previewBlocks: ['cover', 'callout', 'toc', 'math', 'mermaid', 'columns-2', 'checklist'],
		outline: [
			'Overview & North Star Metric',
			'Problem Statement',
			'User Journey',
			'Scope & Non-Goals',
			'Acceptance Criteria'
		],
		markdown: [
			'# Product spec',
			'',
			'## Problem',
			'',
			'Who has this problem and why now.',
			'',
			'## Scope & non-goals',
			'',
			'- In scope: ',
			'- Out of scope: ',
			'',
			'## Acceptance criteria',
			'',
			'- [ ] Keyboard and screen-reader path verified'
		].join('\n'),
		buildDocument: (opts) =>
			buildDoc('product-spec', opts, (sample) => [
				...(sample
					? [
							starterTipToggle('Product Spec (PRD)', [
								'Showcases KaTeX formulas for clear success metrics and Mermaid for user journeys.',
								'When created via the Product Launch OS starter kit, this hub automatically embeds a live Whiteboard and Roadmap Database.'
							])
						]
					: []),
				h1(sample ? 'PRD: Unified Template Gallery' : 'PRD: Feature Title'),
				callout(
					'info',
					p(
						bold('Phase: '),
						sample ? 'Build' : 'Discovery',
						'  ·  ',
						bold('PM: '),
						sample ? '@maya' : '@pm',
						'  ·  ',
						bold('Target: '),
						sample ? 'Q1 2027' : 'TBD'
					)
				),
				toc(2),
				h2('Problem & Hypothesis'),
				p(
					sample
						? 'New workspaces open to blank canvases, forcing users to learn rich blocks, formulas, and relations by trial and error. Curated templates let teams ship value in under 60 seconds.'
						: 'Describe who experiences this problem, how severe it is, and why solving it now matters.'
				),
				h2('Success Metric (KaTeX)'),
				mathBlock(
					sample
						? '\\text{Activation Rate} = \\frac{\\text{Workspaces creating } \\ge 1 \\text{ artifact from template}}{\\text{New workspaces (7d)}} \\ge 45\\%'
						: '\\text{Success Rate} = \\frac{\\text{Target Outcomes}}{\\text{Total Attempts}}'
				),
				h2('User Journey'),
				mermaid(
					[
						'flowchart LR',
						'  Open["Open Gallery"] --> Filter["Search / Filter"]',
						'  Filter --> Preview["Inspect Preview"]',
						'  Preview --> Create["1-Click Instantiate"]',
						'  Create --> Collab["Collaborate Live"]'
					].join('\n'),
					'Template gallery user journey',
					'diagram'
				),
				h2('Scope & Non-Goals'),
				columns(
					[50, 50],
					[
						h3('✅ In scope'),
						bulletList(
							sample ? '70 built-in templates across 4 surfaces' : 'Core requirement 1',
							sample ? 'Toggle sample content on/off before creation' : 'Core requirement 2',
							sample ? 'Workspace custom templates for DBs, Docs & Boards' : 'Core requirement 3'
						)
					],
					[
						h3('⛔ Out of scope'),
						bulletList(
							sample ? 'Public community marketplace submissions' : 'Non-goal 1',
							sample ? 'AI auto-generating custom DB schemas from PDFs' : 'Non-goal 2'
						)
					]
				),
				h2('Acceptance Criteria'),
				taskList(
					[false, 'Keyboard navigation and screen-reader labels verified'],
					[false, 'Initial web shell stays <= 200 KB gzip'],
					[false, 'Works in both light and dark modes with WCAG AA contrast']
				)
			])
	},
	{
		id: 'design-review',
		title: 'Design Critique Brief',
		description: 'Context, design goals, open feedback questions, and decision log for async reviews.',
		icon: 'palette',
		emoji: '🎨',
		category: 'product',
		coverGradient: 'sunrise',
		fontStyle: 'sans',
		fullWidth: false,
		capabilities: ['2-Column Layout', 'Callouts', 'Toggle Sections', 'Checklist'],
		previewBlocks: ['cover', 'callout', 'columns-2', 'table', 'checklist'],
		outline: ['Review Framing', 'Goals vs Constraints', 'Feedback Requested', 'Decision Log'],
		markdown: '# Design Critique\n\n## Goals\n\n## Feedback Requested\n\n## Decisions',
		buildDocument: (opts) =>
			buildDoc('design-review', opts, (sample) => [
				h1(sample ? 'Design Critique: Split-Pane Template Gallery' : 'Design Critique: Flow Name'),
				callout(
					'warning',
					p(
						bold('Feedback type: '),
						sample
							? 'Layout hierarchy & discoverability (not pixel polish yet)'
							: 'Specify exact feedback stage'
					)
				),
				columns(
					[50, 50],
					[
						h3('Key User Goals'),
						bulletList(
							sample ? 'Scan visual previews quickly without reading walls of text' : 'Goal 1',
							sample ? 'Understand what Huriro capabilities each template unlocks' : 'Goal 2'
						)
					],
					[
						h3('Constraints'),
						bulletList(
							sample ? 'Must work gracefully on 1024px laptop screens' : 'Constraint 1',
							sample ? 'No external CDN images — crisp vector previews only' : 'Constraint 2'
						)
					]
				),
				h2('Open Questions for Reviewers'),
				orderedList(
					sample ? 'Should the sample-content toggle default to ON or OFF?' : 'Question 1',
					sample ? 'Are capability badges clearest on the card or only in the detail pane?' : 'Question 2'
				),
				toggle(
					'Accessibility checklist',
					false,
					taskList(
						[false, 'Focus trap works inside modal dialog'],
						[false, 'Color is never the sole indicator of status'],
						[false, 'Reduced-motion preference respected']
					)
				),
				h2('Decisions Captured'),
				table(
					['Topic', 'Decision', 'Owner'],
					sample ? [['Toggle default', 'Default ON with 1-click disable', '@maya']] : [['', '', '']]
				)
			])
	},
	{
		id: 'user-research-plan',
		title: 'User Research Plan',
		description: 'Research objectives, participant criteria, interview script, and synthesis table.',
		icon: 'search',
		emoji: '🔬',
		category: 'product',
		coverGradient: 'forest',
		fontStyle: 'sans',
		fullWidth: false,
		capabilities: ['2-Column Layout', 'Table', 'Toggle Sections', 'Checklist'],
		previewBlocks: ['cover', 'columns-2', 'toggle', 'table', 'checklist'],
		outline: ['Research Questions', 'Methodology & Sample', 'Interview Script', 'Synthesis Matrix'],
		markdown: '# User Research Plan\n\n## Objectives\n\n## Script\n\n## Findings',
		buildDocument: (opts) =>
			buildDoc('user-research-plan', opts, (sample) => [
				h1(sample ? 'Research Plan: Workspace Onboarding Friction' : 'User Research Plan: Study Title'),
				columns(
					[50, 50],
					[
						h3('Core Questions'),
						bulletList(
							sample ? 'Where do teams get stuck in their first 15 minutes?' : 'Question 1',
							sample ? 'Which artifact do they reach for first (Doc, Board, DB)?' : 'Question 2'
						)
					],
					[
						h3('Participant Profile'),
						bulletList(
							sample ? '8–10 team leads evaluating self-hosted workspaces' : 'Criteria 1',
							sample ? 'Mix of technical and non-technical operators' : 'Criteria 2'
						)
					]
				),
				h2('Discussion Guide'),
				toggle(
					'Warm-up & Context (5 min)',
					true,
					bulletList(
						'Walk me through how your team currently documents decisions and projects.',
						'What triggered you to look for a unified workspace?'
					)
				),
				toggle(
					'Task Observation (20 min)',
					true,
					orderedList(
						'Create a space for an upcoming product launch.',
						'Track milestones and capture meeting notes without leaving the app.'
					)
				),
				h2('Findings & Evidence Matrix'),
				table(
					['Theme', 'Frequency', 'Representative Quote', 'Opportunity'],
					sample
						? [
								[
									'Blank-page anxiety',
									'6 / 8',
									'"I wish it showed what a great setup looks like."',
									'Cross-surface Starter Kits'
								],
								[
									'Formula discovery',
									'5 / 8',
									'"I did not realize formulas supported dates."',
									'Database template gallery'
								]
							]
						: [['', '', '', '']]
				),
				h2('Logistics'),
				taskList(
					[false, 'Consent form attached'],
					[false, 'Participants scheduled'],
					[false, 'Synthesis share-out booked']
				)
			])
	},
	{
		id: 'launch-checklist',
		title: 'Launch Readiness Checklist',
		description:
			'Cross-functional GTM launch tracker covering Engineering, QA, Docs, Marketing, and Support.',
		icon: 'check-square',
		emoji: '🛫',
		category: 'product',
		coverGradient: 'sunrise',
		fontStyle: 'sans',
		fullWidth: true,
		capabilities: ['Full Width', '3-Column Layout', 'Checklist', 'Callouts', 'Table'],
		previewBlocks: ['cover', 'callout', 'columns-3', 'table', 'checklist'],
		outline: ['Go/No-Go Summary', 'Workstream Readiness', 'Launch Schedule', 'Post-Launch Monitoring'],
		markdown: '# Launch Readiness\n\n## Go / No-Go\n\n## Checklists\n\n## Schedule',
		buildDocument: (opts) =>
			buildDoc('launch-checklist', opts, (sample) => [
				h1(sample ? 'Launch Readiness: Q1 Workspace Templates' : 'Launch Readiness: Release Name'),
				callout(
					'success',
					p(
						bold('Go / No-Go Gate: '),
						sample
							? 'Scheduled Thursday 15:00 UTC — all P0 checklists must be green.'
							: 'Set decision gate date and owner.'
					)
				),
				columns(
					[33.33, 33.33, 33.34],
					[
						h3('Engineering'),
						taskList(
							[sample, 'Migrations tested with rollback'],
							[false, 'Bundle budget <= 200 KB gzip'],
							[false, 'Alerts & dashboards active']
						)
					],
					[
						h3('Product & Docs'),
						taskList(
							[false, 'Help center article published'],
							[false, 'In-app empty states verified'],
							[false, 'Release notes drafted']
						)
					],
					[
						h3('GTM & Support'),
						taskList(
							[false, 'Support macro replies ready'],
							[false, 'Customer email queued'],
							[false, 'Launch video exported']
						)
					]
				),
				h2('Launch Day Timeline'),
				table(
					['Time', 'Action', 'Owner', 'Status'],
					sample
						? [
								['T - 2h', 'Deploy to production behind flag', 'Platform', 'Pending'],
								['T - 0', 'Enable flag for 100% of workspaces', '@maya', 'Pending'],
								['T + 1h', 'Publish blog & changelog', 'Marketing', 'Pending']
							]
						: [['T - 0', '', '', '']]
				)
			])
	}
]

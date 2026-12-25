import {
	bold,
	buildDoc,
	bulletList,
	button,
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
	toggle,
	toggleHeading
} from './builders'
import type { DocTemplate } from './types'

export const MARKETING_OPS_PERSONAL_DOC_TEMPLATES: readonly DocTemplate[] = [
	{
		id: 'campaign-brief',
		title: 'Marketing Campaign Brief',
		description: 'Target audience, messaging pillars, Mermaid funnel, channel mix table, and launch KPIs.',
		icon: 'megaphone',
		emoji: '📣',
		category: 'marketing',
		coverGradient: 'sunrise',
		fontStyle: 'sans',
		fullWidth: false,
		capabilities: ['Mermaid Diagram', '2-Column Layout', 'Table', 'Checklist'],
		previewBlocks: ['cover', 'columns-2', 'mermaid', 'table', 'checklist'],
		outline: [
			'Campaign Goal',
			'Audience & Messaging',
			'Conversion Funnel',
			'Channel Plan',
			'Assets Checklist'
		],
		markdown: '# Campaign Brief\n\n## Audience\n\n## Funnel\n\n## Channels',
		buildDocument: (opts) =>
			buildDoc('campaign-brief', opts, (sample) => [
				h1(sample ? 'Campaign Brief: Template Gallery Launch' : 'Campaign Brief: Name'),
				columns(
					[50, 50],
					[
						h3('Target Audience'),
						bulletList(
							sample ? 'Engineering managers consolidating Notion + Miro + Linear' : 'Segment 1',
							sample ? 'Ops leads needing repeatable workflows' : 'Segment 2'
						)
					],
					[
						h3('Core Message'),
						p(
							sample
								? 'Start with battle-tested workflows in one click — Docs, Whiteboards, and Databases wired together.'
								: 'One-sentence positioning hook.'
						)
					]
				),
				h2('Conversion Funnel'),
				mermaid(
					[
						'flowchart LR',
						'  Impr["Social / Blog"] --> LP["Template Showcase"]',
						'  LP --> Try["Start Free / Self-Host"]',
						'  Try --> Kit["Launch Starter Kit"]'
					].join('\n'),
					'Campaign conversion funnel',
					'diagram'
				),
				h2('Channel Mix'),
				table(
					['Channel', 'Format', 'Launch Date', 'Goal'],
					sample
						? [
								['Blog', 'Deep-dive guide', 'Jan 12', '8,000 reads'],
								['Email', 'Product update', 'Jan 12', '35% open rate'],
								['Video', '90s walkthrough', 'Jan 14', '2,500 views']
							]
						: [['', '', '', '']]
				),
				h2('Creative Deliverables'),
				taskList(
					[false, 'Hero graphics & social cards'],
					[false, 'Tracking UTM links validated'],
					[false, 'Landing page CTA QA complete']
				)
			])
	},
	{
		id: 'editorial-blog-draft',
		title: 'Long-Form Article & SEO Brief',
		description:
			'Editorial serif workspace with TOC, SEO metadata box, outline, draft, and review checklist.',
		icon: 'pen-tool',
		emoji: '✍️',
		category: 'marketing',
		coverGradient: 'plum',
		fontStyle: 'serif',
		fullWidth: false,
		capabilities: ['Serif Style', 'TOC', 'Callouts', 'Checklist'],
		previewBlocks: ['cover', 'callout', 'toc', 'checklist'],
		outline: ['SEO Metadata', 'Table of Contents', 'Introduction', 'Core Sections', 'Publishing Checklist'],
		markdown: '# Article Title\n\n## SEO Brief\n\n## Outline\n\n## Draft',
		buildDocument: (opts) =>
			buildDoc('editorial-blog-draft', opts, (sample) => [
				h1(sample ? 'Why Unified Workspaces Beat Duct-Taped SaaS Stacks' : 'Working Title: Article Headline'),
				callout(
					'info',
					p(
						bold('Primary Keyword: '),
						sample ? 'self-hosted workspace platform' : 'keyword',
						'  ·  ',
						bold('Target Length: '),
						'1,400 words  ·  ',
						bold('Slug: '),
						sample ? '/blog/unified-workspace' : '/blog/...'
					)
				),
				toc(2),
				h2('Introduction'),
				p(
					sample
						? 'Hook the reader with the hidden cost of context switching across four separate tools every morning.'
						: 'Write a concise 2–3 sentence hook.'
				),
				h2('Key Argument 1'),
				p(
					sample
						? 'Explain how linking specs, diagrams, and structured data inside one permission boundary eliminates drift.'
						: 'Draft main section.'
				),
				h2('Key Argument 2'),
				p(
					sample
						? 'Show concrete examples of teams starting from Starter Kits instead of blank pages.'
						: 'Draft second section.'
				),
				h2('Pre-Publish Checklist'),
				taskList(
					[false, 'Meta title & description finalized'],
					[false, 'Alt text added to every image and diagram'],
					[false, 'Internal links checked'],
					[false, 'Peer edit complete']
				)
			])
	},
	{
		id: 'employee-onboarding',
		title: '30-60-90 Day Onboarding',
		description: 'Warm new-hire guide with buddy details and collapsible Day 1, Week 1, and 30/60/90 phases.',
		icon: 'graduation-cap',
		emoji: '🌱',
		category: 'hr-ops',
		coverGradient: 'forest',
		fontStyle: 'sans',
		fullWidth: false,
		featured: true,
		capabilities: ['Toggle Sections', '2-Column Layout', 'Checklist', 'Callouts'],
		previewBlocks: ['cover', 'callout', 'columns-2', 'toggle', 'checklist'],
		outline: [
			'Welcome & Contacts',
			'First Week Checklist',
			'Days 1–30: Learn',
			'Days 31–60: Contribute',
			'Days 61–90: Own'
		],
		markdown: '# 30-60-90 Day Onboarding\n\n## Day 1\n\n## First 30 Days\n\n## 60–90 Days',
		buildDocument: (opts) =>
			buildDoc('employee-onboarding', opts, (sample) => [
				h1(sample ? 'Welcome Aboard — 30-60-90 Plan' : 'New Hire Onboarding Plan'),
				callout(
					'success',
					p(
						bold('We are thrilled you are here! '),
						'Take this at a steady pace and lean on your buddy with any question.'
					)
				),
				columns(
					[50, 50],
					[
						h3('Your Team'),
						bulletList(
							sample ? 'Manager: @elena' : 'Manager: ',
							sample ? 'Onboarding Buddy: @daniel' : 'Buddy: '
						)
					],
					[
						h3('First Meetings'),
						bulletList(
							sample ? 'Workspace tour (Day 1)' : 'Day 1 intro',
							sample ? 'First 1:1 check-in (Day 3)' : 'First 1:1'
						)
					]
				),
				toggleHeading(
					2,
					'Days 1–30: Learn & Ship First Win',
					true,
					taskList(
						[false, 'Set up local environment and run doctor check'],
						[false, 'Read the Company Wiki Home & architecture overview'],
						[false, 'Ship one small real improvement end-to-end']
					)
				),
				toggleHeading(
					2,
					'Days 31–60: Contribute Independently',
					false,
					taskList(
						[false, 'Own a scoped feature or operational project'],
						[false, 'Pair with 2 teammates across adjacent teams']
					)
				),
				toggleHeading(
					2,
					'Days 61–90: Lead & Improve',
					false,
					taskList(
						[false, 'Author your first RFC or process improvement'],
						[false, 'Complete 90-day retrospective with your manager']
					)
				)
			])
	},
	{
		id: 'sop-playbook',
		title: 'SOP Playbook',
		description: 'Repeatable Standard Operating Procedure with Mermaid workflow, steps, and QA checklist.',
		icon: 'clipboard-check',
		emoji: '📋',
		category: 'hr-ops',
		coverGradient: 'slate',
		fontStyle: 'sans',
		fullWidth: false,
		capabilities: ['Mermaid Diagram', 'Callouts', 'Checklist', 'Table'],
		previewBlocks: ['cover', 'callout', 'mermaid', 'checklist', 'table'],
		outline: ['Purpose & Owner', 'Workflow Overview', 'Step-by-Step Procedure', 'QA & Exceptions'],
		markdown: '# SOP Playbook\n\n## Purpose\n\n## Steps\n\n## Checklist',
		buildDocument: (opts) =>
			buildDoc('sop-playbook', opts, (sample) => [
				h1(sample ? 'SOP: Monthly Customer Billing Reconciliation' : 'SOP: Process Title'),
				callout(
					'info',
					p(bold('Owner: '), sample ? 'Finance Ops' : '@owner', '  ·  ', bold('Review Cycle: '), 'Quarterly')
				),
				h2('Workflow Overview'),
				mermaid(
					[
						'flowchart LR',
						'  Export["Export Invoices"] --> Match["Match Payouts"]',
						'  Match --> Flag{"Discrepancy?"}',
						'  Flag -->|No| Close["Close Month"]',
						'  Flag -->|Yes| Ticket["Open Review Task"]'
					].join('\n'),
					'Standard operating procedure workflow',
					'diagram'
				),
				h2('Step-by-Step Procedure'),
				orderedList(
					sample ? 'Export finalized invoices CSV on the 1st business day.' : 'Step 1:',
					sample ? 'Cross-check payment processor ledger against internal records.' : 'Step 2:',
					sample ? 'Log any exception > $25 and escalate before closing.' : 'Step 3:'
				),
				h2('QA Sign-Off'),
				taskList(
					[false, 'Totals match within rounding tolerance'],
					[false, 'Exceptions documented and assigned'],
					[false, 'Reviewer sign-off recorded']
				)
			])
	},
	{
		id: 'research-paper-notes',
		title: 'Technical Paper Notes',
		description:
			'Academic & technical study template with serif typography, KaTeX equations, and Mermaid diagram.',
		icon: 'book-marked',
		emoji: '📚',
		category: 'personal',
		coverGradient: 'ocean',
		fontStyle: 'serif',
		fullWidth: false,
		capabilities: ['Serif Style', 'KaTeX Math', 'Mermaid Diagram', 'Toggle Sections'],
		previewBlocks: ['cover', 'math', 'mermaid', 'toggle'],
		outline: ['Citation & TL;DR', 'Key Equations', 'System / Concept Map', 'Open Questions & Takeaways'],
		markdown: '# Paper Notes\n\n## TL;DR\n\n## Key Equations\n\n## Takeaways',
		buildDocument: (opts) =>
			buildDoc('research-paper-notes', opts, (sample) => [
				h1(sample ? 'Notes: Conflict-Free Replicated Data Types (CRDTs)' : 'Paper Title & Authors'),
				callout(
					'neutral',
					p(
						bold('Authors: '),
						sample ? 'Shapiro et al.' : 'Authors',
						'  ·  ',
						bold('Year: '),
						sample ? '2011' : 'YYYY',
						'  ·  ',
						bold('TL;DR: '),
						sample ? 'Strong eventual consistency without central coordination.' : 'One-line summary.'
					)
				),
				h2('Core Formalism'),
				mathBlock(
					sample
						? 'a \\sqcup b = \\sup(a, b) \\quad \\text{(commutative, associative, idempotent)}'
						: 'f(x) = \\sum_{i=1}^{n} w_i x_i'
				),
				h2('Concept Diagram'),
				mermaid(
					[
						'flowchart LR',
						'  R1["Replica A"] -->|merge| State["Converged State"]',
						'  R2["Replica B"] -->|merge| State',
						'  R3["Replica C"] -->|merge| State'
					].join('\n'),
					'Concept relationship diagram',
					'diagram'
				),
				h2('Key Takeaways'),
				bulletList(
					sample ? 'Semilattice join properties make offline edits naturally mergeable.' : 'Takeaway 1',
					sample ? 'Compaction & state vectors keep long-lived doc sizes bounded.' : 'Takeaway 2'
				),
				toggle('Further reading & citations', false, p('Add follow-up papers and links to explore next.'))
			])
	},
	{
		id: 'personal-dashboard',
		title: 'Personal Weekly Planner',
		description:
			'Clean 3-column weekly dashboard with top priorities, habits checklist, and "+ Add Day" button.',
		icon: 'sun',
		emoji: '☀️',
		category: 'personal',
		coverGradient: 'sunrise',
		fontStyle: 'sans',
		fullWidth: true,
		featured: true,
		capabilities: ['3-Column Layout', 'Action Button', 'Checklist', 'Full Width'],
		previewBlocks: ['cover', 'button', 'columns-3', 'checklist'],
		outline: ['Weekly Focus', 'Top 3 / Habits / Notes', 'Daily Plan Button', 'Weekly Reflection'],
		markdown: '# Personal Weekly Planner\n\n## Top Priorities\n\n## Habits\n\n## Reflection',
		buildDocument: (opts) =>
			buildDoc('personal-dashboard', opts, (sample) => [
				...(sample
					? [
							starterTipToggle('Personal Weekly Planner', [
								'Hit "+ Add Day" each morning to generate a focused daily agenda.',
								'Pair with the Goals & Habits Database template for long-term tracking.'
							])
						]
					: []),
				h1(sample ? 'Weekly Focus Dashboard' : 'My Week — YYYY-MM-DD'),
				button(
					'add-daily-plan',
					'＋ Add Day',
					'### Day — Focus\n\n- [ ] Must-do #1\n- [ ] Must-do #2\n- [ ] Quick win\n\n**Notes:** ',
					'primary'
				),
				columns(
					[33.33, 33.33, 33.34],
					[
						h3('🎯 Top 3 Priorities'),
						taskList(
							[false, sample ? 'Finish Q1 roadmap narrative' : 'Priority 1'],
							[false, sample ? 'Clear design review queue' : 'Priority 2'],
							[false, sample ? 'Book dentist appointment' : 'Priority 3']
						)
					],
					[
						h3('🔁 Daily Habits'),
						taskList([sample, '30 min deep reading'], [false, 'Exercise / walk'], [false, 'Inbox zero check'])
					],
					[
						h3('🧠 Quick Capture'),
						bulletList(sample ? 'Idea: Keyboard shortcut cheat-sheet poster' : 'Capture note...')
					]
				),
				h2('Friday Reflection'),
				columns(
					[50, 50],
					[h3('What gave me energy'), p(sample ? 'Deep uninterrupted design block on Tuesday morning.' : '')],
					[h3('What to adjust next week'), p(sample ? 'Cluster meetings onto Wed/Thu afternoons.' : '')]
				)
			])
	}
]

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
	orderedList,
	p,
	starterTipToggle,
	table,
	taskList,
	toggle
} from './builders'
import type { DocTemplate } from './types'

export const MEETINGS_DOC_TEMPLATES: readonly DocTemplate[] = [
	{
		id: 'meeting-notes',
		title: 'Meeting Notes',
		description:
			'Recurring sync hub with 1-click "+ Add meeting" button, agenda, decisions, and action items.',
		icon: 'calendar',
		emoji: '📅',
		category: 'meetings',
		coverGradient: 'forest',
		fontStyle: 'sans',
		fullWidth: false,
		featured: true,
		capabilities: ['Action Button', '2-Column Layout', 'Checklist', 'Toggle Sections'],
		previewBlocks: ['cover', 'button', 'columns-2', 'checklist', 'toggle'],
		outline: ['Meeting Details', 'Agenda', 'Discussion Notes', 'Decisions & Actions', 'Previous Meetings'],
		markdown: [
			'# Meeting notes',
			'',
			'## Attendees',
			'',
			'- ',
			'',
			'## Agenda',
			'',
			'1. ',
			'',
			'## Decisions & action items',
			'',
			'- [ ] Follow up with owner'
		].join('\n'),
		buildDocument: (opts) =>
			buildDoc('meeting-notes', opts, (sample) => [
				...(sample
					? [
							starterTipToggle('Meeting Notes', [
								'Click "Add Meeting Entry" each week to append a fresh dated agenda without creating dozens of pages.',
								'Type @ to mention teammates or # to link tasks right inside action items.'
							])
						]
					: []),
				h1(sample ? 'Weekly Product & Eng Sync' : 'Meeting Notes'),
				button(
					'add-meeting-entry',
					'＋ Add Meeting Entry',
					'## Sync — YYYY-MM-DD\n\n### Agenda\n1. Wins & metrics\n2. Blockers\n3. Decisions\n\n### Action Items\n- [ ] Follow up with owner',
					'primary'
				),
				columns(
					[50, 50],
					[
						h3('Details'),
						bulletList(
							sample ? 'Cadence: Tuesdays, 10:00 AM' : 'Cadence: ',
							sample ? 'Facilitator: @maya' : 'Facilitator: ',
							sample ? 'Attendees: Product, Design, Eng' : 'Attendees: '
						)
					],
					[
						h3('Standing Goals'),
						bulletList(
							sample ? 'Unblock top sprint risks' : 'Goal 1',
							sample ? 'Confirm weekly release scope' : 'Goal 2'
						)
					]
				),
				h2(sample ? 'Latest Sync — 2026-12-22' : 'Agenda'),
				orderedList(
					sample ? 'Review template launch readiness & QA findings' : 'Agenda item 1',
					sample ? 'Walk through customer feedback themes' : 'Agenda item 2',
					sample ? 'Assign owners for January roadmap kickoff' : 'Agenda item 3'
				),
				h2('Decisions & Action Items'),
				callout(
					'info',
					p(
						bold('Decision: '),
						sample
							? 'Ship Starter Kits to all workspaces in beta on Monday.'
							: 'Record key decisions clearly here.'
					)
				),
				taskList(
					[false, sample ? '@daniel — Verify migration 0057 rollback on staging' : 'Follow up with owner'],
					[
						false,
						sample ? '@maya — Share updated onboarding copy in #product' : 'Confirm next meeting agenda'
					]
				),
				toggle(
					'Archive: Previous meeting notes',
					false,
					p(
						sample
							? 'Drag older weekly sections inside this toggle to keep the page fast and tidy.'
							: 'Store past notes here.'
					)
				)
			])
	},
	{
		id: 'one-on-one',
		title: '1:1 Check-In',
		description:
			'Structured manager/report 1:1 tracker with talking points, growth goals, and action button.',
		icon: 'users',
		emoji: '💬',
		category: 'meetings',
		coverGradient: 'sunrise',
		fontStyle: 'sans',
		fullWidth: false,
		capabilities: ['Action Button', '2-Column Layout', 'Checklist', 'Toggle Sections'],
		previewBlocks: ['cover', 'button', 'columns-2', 'checklist', 'toggle'],
		outline: [
			'Growth Focus',
			'Check-in Template Button',
			'Talking Points',
			'Feedback & Recognition',
			'Action Items'
		],
		markdown: '# 1:1 Check-In\n\n## Talking Points\n\n## Feedback\n\n## Action Items',
		buildDocument: (opts) =>
			buildDoc('one-on-one', opts, (sample) => [
				h1(sample ? '1:1 Check-In — Maya & Daniel' : '1:1 Check-In — Name'),
				callout(
					'neutral',
					p(bold('Private shared doc: '), 'Add items asynchronously ahead of each session.')
				),
				button(
					'add-1on1-entry',
					'＋ Log New 1:1',
					'## 1:1 — YYYY-MM-DD\n\n### Energy & Wins\n- \n\n### Priorities / Blockers\n- \n\n### Action Items\n- [ ] ',
					'secondary'
				),
				columns(
					[50, 50],
					[
						h3('Quarterly Growth Goals'),
						taskList(
							[false, sample ? 'Lead cross-team RFC review' : 'Goal 1'],
							[false, sample ? 'Mentor 1 new engineer through onboarding' : 'Goal 2']
						)
					],
					[
						h3('Working Preferences'),
						bulletList(
							sample ? 'Async updates preferred on deep-work mornings' : 'Best hours:',
							sample ? 'Direct, actionable feedback appreciated' : 'Feedback style:'
						)
					]
				),
				h2(sample ? 'Upcoming Session — 2026-12-29' : 'Talking Points'),
				bulletList(
					sample ? 'Win: Sync reliability hit 99.98% this month' : 'Top win this week',
					sample ? 'Blocker: Waiting on security sign-off for OAuth scopes' : 'Current blocker',
					sample ? 'Career: Stretch scope for Q1' : 'Career / growth topic'
				),
				toggle(
					'Past sessions archive',
					false,
					p('Collapse past 1:1 entries here to preserve context without clutter.')
				)
			])
	},
	{
		id: 'weekly-status',
		title: 'Weekly Update (PPP)',
		description: 'Progress, Plans, and Problems in a crisp 3-column executive digest with action button.',
		icon: 'bar-chart-3',
		emoji: '📊',
		category: 'meetings',
		coverGradient: 'ocean',
		fontStyle: 'sans',
		fullWidth: true,
		capabilities: ['3-Column Layout', 'Action Button', 'Full Width', 'Callouts'],
		previewBlocks: ['cover', 'button', 'columns-3', 'table'],
		outline: ['Health Status', 'Progress / Plans / Problems', 'Key Metrics', 'Risks & Asks'],
		markdown: '# Weekly Update\n\n## Progress\n\n## Plans\n\n## Problems',
		buildDocument: (opts) =>
			buildDoc('weekly-status', opts, (sample) => [
				h1(sample ? 'Weekly Team Update — W52' : 'Weekly Team Update'),
				callout(
					'success',
					p(
						bold('Overall Health: '),
						sample ? '🟢 On Track' : '🟢 On Track / 🟡 At Risk / 🔴 Blocked',
						'  ·  ',
						bold('Owner: '),
						sample ? '@maya' : '@owner'
					)
				),
				button(
					'add-weekly-ppp',
					'＋ Add New Week',
					'## Week XX — YYYY-MM-DD\n\n- **Progress:** \n- **Plans:** \n- **Problems:** ',
					'primary'
				),
				columns(
					[33.33, 33.33, 33.34],
					[
						h3('✅ Progress'),
						bulletList(
							sample ? 'Completed 20 board template SVG previews' : 'Completed item 1',
							sample ? 'Merged DB template cloning service' : 'Completed item 2'
						)
					],
					[
						h3('🎯 Plans (Next Week)'),
						bulletList(
							sample ? 'Finish mobile verification pass' : 'Next priority 1',
							sample ? 'Publish beta changelog' : 'Next priority 2'
						)
					],
					[
						h3('⚠️ Problems / Asks'),
						bulletList(sample ? 'Need final copy approval by Wednesday' : 'Blocker or ask 1')
					]
				),
				h2('Snapshot Metrics'),
				table(
					['Metric', 'This Week', 'Last Week', 'Target'],
					sample
						? [
								['Active Workspaces', '1,284', '1,190', '1,500'],
								['Template Activations', '48%', '29%', '45%']
							]
						: [['Metric', '', '', '']]
				)
			])
	},
	{
		id: 'all-hands',
		title: 'Company All-Hands',
		description: 'Town hall deck-style doc with wins, KPI scorecard, live Q&A toggle, and announcements.',
		icon: 'megaphone',
		emoji: '📣',
		category: 'meetings',
		coverGradient: 'plum',
		fontStyle: 'sans',
		fullWidth: true,
		capabilities: ['Full Width', '2-Column Layout', 'Table', 'Toggle Sections', 'Callouts'],
		previewBlocks: ['cover', 'callout', 'table', 'columns-2', 'toggle'],
		outline: ['Welcome & Shout-outs', 'Company Scorecard', 'Team Spotlights', 'Announcements', 'Q&A'],
		markdown: '# Company All-Hands\n\n## Wins\n\n## Metrics\n\n## Q&A',
		buildDocument: (opts) =>
			buildDoc('all-hands', opts, (sample) => [
				h1(sample ? 'December Company All-Hands' : 'Company All-Hands — Month'),
				callout(
					'info',
					p(
						bold('How to participate: '),
						'Drop questions inside the Q&A toggle below or leave an inline comment.'
					)
				),
				h2('Company Scorecard'),
				table(
					['KPI', 'Actual', 'Target', 'Trend'],
					sample
						? [
								['ARR Growth', '+18% QoQ', '+15%', '🟢 Ahead'],
								['Net Retention', '118%', '115%', '🟢 Ahead'],
								['Uptime (30d)', '99.98%', '99.95%', '🟢 Healthy']
							]
						: [['KPI', '', '', '']]
				),
				columns(
					[50, 50],
					[
						h3('🎉 Wins & Shout-outs'),
						bulletList(
							sample ? 'Shipped Huriro whiteboards to GA!' : 'Win 1',
							sample ? 'Closed 3 enterprise self-hosted pilots' : 'Win 2'
						)
					],
					[
						h3('📣 Announcements'),
						bulletList(
							sample ? 'Q1 kickoff offsite scheduled Feb 10–12' : 'Announcement 1',
							sample ? 'New security & compliance handbook live' : 'Announcement 2'
						)
					]
				),
				toggle(
					'Open Q&A (add questions before Friday)',
					true,
					bulletList(
						sample ? 'What is our top focus for mobile parity in Q1?' : 'Q1:',
						sample ? 'When will custom SSO group mapping launch?' : 'Q2:'
					)
				)
			])
	}
]

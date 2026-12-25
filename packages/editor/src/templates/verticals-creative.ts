import {
	bold,
	bookmark,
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

export const VERTICAL_CREATIVE_DOC_TEMPLATES: readonly DocTemplate[] = [
	{
		id: 'quarterly-business-review',
		title: 'Customer QBR & Renewal Playbook',
		description:
			'Executive review template with adoption metrics, ROI equation, expansion path, and mutual plan.',
		icon: 'award',
		emoji: '🏆',
		category: 'sales',
		coverGradient: 'forest',
		fontStyle: 'sans',
		fullWidth: false,
		capabilities: ['2-Column Layout', 'KaTeX Math', 'Mermaid Diagram', 'Checklist'],
		previewBlocks: ['cover', 'columns-2', 'math', 'mermaid', 'checklist'],
		outline: [
			'Partnership Snapshot',
			'Value Delivered',
			'ROI Calculation',
			'Expansion Roadmap',
			'Mutual Action Plan'
		],
		markdown: '# Customer QBR\n\n## Value\n\n## ROI\n\n## Next Steps',
		buildDocument: (opts) =>
			buildDoc('quarterly-business-review', opts, (sample) => [
				h1(sample ? 'QBR: Solstice Health — Q4 2026' : 'Customer QBR — Account Name'),
				columns(
					[50, 50],
					[
						h3('Adoption Snapshot'),
						bulletList(
							sample ? 'Weekly Active Seats: 118 / 130 (91%)' : 'Active seats:',
							sample ? 'Docs & Boards created: 640 (+38%)' : 'Usage highlight:'
						)
					],
					[
						h3('Business Outcomes'),
						bulletList(
							sample ? 'Cut onboarding ramp time by 32%' : 'Outcome 1',
							sample ? 'Replaced 2 legacy wiki subscriptions' : 'Outcome 2'
						)
					]
				),
				h2('Estimated Annual ROI'),
				mathBlock(
					sample
						? '\\text{ROI} = \\frac{\\$114{,}000 \\text{ (savings)} - \\$62{,}000 \\text{ (license)}}{\\$62{,}000} = 83.9\\%'
						: '\\text{ROI} = \\frac{\\text{Annual Value} - \\text{Cost}}{\\text{Cost}}'
				),
				h2('Expansion Journey'),
				mermaid(
					[
						'flowchart LR',
						'  Q4["Q4: Eng + Product"] --> Q1["Q1: Rollout to Ops"]',
						'  Q1 --> Q2["Q2: Enterprise SSO + Audit"]',
						'  Q2 --> Q3["Q3: Multi-Year Renewal"]'
					].join('\n'),
					'Account expansion roadmap',
					'diagram'
				),
				h2('Mutual Action Plan'),
				taskList(
					[false, 'Enable Starter Kits for Ops department'],
					[false, 'Confirm renewal procurement timeline']
				)
			])
	},
	{
		id: 'youtube-video-script',
		title: 'YouTube & Video Script Studio',
		description:
			'Creator production studio with Hook/CTA callouts, Visual B-Roll vs Script table, sponsor toggle, and scene button.',
		icon: 'video',
		emoji: '🎬',
		category: 'creator',
		coverGradient: 'sunrise',
		fontStyle: 'sans',
		fullWidth: true,
		featured: true,
		capabilities: ['Action Button', 'Table', 'Callouts', 'Toggle Sections', 'Full Width'],
		previewBlocks: ['cover', 'callout', 'button', 'table', 'toggle', 'checklist'],
		outline: [
			'Packaging (Title & Thumbnail)',
			'Hook & Retention Goal',
			'Script & B-Roll Table',
			'Sponsor Read',
			'Publish Checklist'
		],
		markdown: '# YouTube Video Script\n\n## Packaging\n\n## Script\n\n## Publish Checklist',
		buildDocument: (opts) =>
			buildDoc('youtube-video-script', opts, (sample) => [
				...(sample
					? [
							starterTipToggle('YouTube Video Script Studio', [
								'Draft title & thumbnail concepts BEFORE writing the script for stronger click-through rate.',
								'Click "+ Add Scene" to append timestamped B-roll rows cleanly.'
							])
						]
					: []),
				h1(sample ? 'Video: I Replaced 4 Apps With One Self-Hosted Workspace' : 'Working Video Title'),
				callout(
					'warning',
					p(
						bold('First 15s Hook: '),
						sample
							? 'Open on the messy 4-tab stack, then click ONE Starter Kit to build a full Product Launch Hub live.'
							: 'Write the exact opening line + visual pattern interrupt.'
					)
				),
				button(
					'add-video-scene',
					'＋ Add Scene Beat',
					'### Scene — 00:00\n- **Visual / B-Roll:** \n- **Spoken Line:** ',
					'primary'
				),
				h2('A/B Script & Visual Table'),
				table(
					['Time', 'Visual / B-Roll', 'Spoken Script', 'Cue'],
					sample
						? [
								[
									'0:00',
									'Split-screen 4 tabs → 1 clean tab',
									'Every morning starts with the same tax...',
									'Fast cut'
								],
								[
									'0:25',
									'Screen recording: Template Gallery',
									'Watch what happens when I launch a Kit.',
									'Zoom 120%'
								],
								['2:10', 'Diagram: PG19 + RLS boundary', 'And every row stays strictly isolated.', 'SFX pop'],
								['6:40', 'Outro card + docs link', 'Link to self-host in 2 minutes is below.', 'CTA']
							]
						: [['0:00', '', '', '']]
				),
				toggle(
					'Optional sponsor integration read (45s)',
					false,
					p('Insert talking points, tracking URL, and FTC disclosure reminder.')
				),
				h2('Publish Checklist'),
				taskList(
					[false, '3 thumbnail variants tested for legibility'],
					[false, 'Chapters & pinned comment added'],
					[false, 'Captions proofread']
				)
			])
	},
	{
		id: 'podcast-episode-prep',
		title: 'Podcast Show Notes & Guest Brief',
		description:
			'Episode prep sheet with guest bio, question arc, timestamped segments, audio checklist, and clip ideas.',
		icon: 'mic',
		emoji: '🎙️',
		category: 'creator',
		coverGradient: 'plum',
		fontStyle: 'sans',
		fullWidth: false,
		capabilities: ['2-Column Layout', 'Table', 'Checklist', 'Toggle Sections'],
		previewBlocks: ['cover', 'columns-2', 'table', 'toggle', 'checklist'],
		outline: ['Episode Details', 'Guest Bio & Angle', 'Run of Show', 'Promo Clip Moments', 'Audio Check'],
		markdown: '# Podcast Episode Prep\n\n## Guest\n\n## Run of Show\n\n## Clips',
		buildDocument: (opts) =>
			buildDoc('podcast-episode-prep', opts, (sample) => [
				h1(sample ? 'Ep. 42: Local-First Software That Actually Scales' : 'Episode # — Title'),
				columns(
					[50, 50],
					[
						h3('Guest Profile'),
						bulletList(
							sample ? 'Guest: Dr. Elena Torres' : 'Name:',
							sample ? 'Role: Distributed Systems Lead' : 'Role / Bio:',
							sample ? 'Recording: Tue 16:00 UTC (60m)' : 'Date:'
						)
					],
					[
						h3('Core Story Arc'),
						bulletList(
							sample ? 'Why cloud-only lags frustrate power users' : 'Hook:',
							sample ? 'How CRDTs + SQLite stay harmonious' : 'Deep dive:',
							sample ? 'One takeaway listeners can apply today' : 'Takeaway:'
						)
					]
				),
				h2('Segment Plan'),
				table(
					['Timestamp', 'Segment', 'Key Question'],
					sample
						? [
								['00:00', 'Cold Open', 'Best contrarian engineering belief?'],
								['08:00', 'Architecture', 'Where should CRDTs stop and SQL begin?'],
								['36:00', 'Rapid Fire', 'Favorite paper published in the last decade?']
							]
						: [['00:00', '', '']]
				),
				toggle(
					'Short-form clip timestamps (mark live during edit)',
					false,
					bulletList('Clip 1 (60s): ', 'Clip 2 (45s): ')
				),
				h2('Pre-Flight Audio Checklist'),
				taskList(
					[false, 'Local backup WAV recording enabled'],
					[false, 'Headphones on to eliminate echo'],
					[false, 'Notifications silenced on desktop & phone']
				)
			])
	},
	{
		id: 'newsletter-issue',
		title: 'Newsletter Issue Builder',
		description:
			'Editorial issue planner with 3-column Lead / Links / Tool curation, bookmarks, and send QA.',
		icon: 'mail',
		emoji: '💌',
		category: 'creator',
		coverGradient: 'sunrise',
		fontStyle: 'serif',
		fullWidth: false,
		capabilities: ['Serif Style', '3-Column Layout', 'Bookmark Cards', 'Checklist'],
		previewBlocks: ['cover', 'columns-3', 'callout', 'checklist'],
		outline: ['Subject Line Ideas', 'Issue Layout', 'Lead Essay', 'Featured Links', 'Pre-Send QA'],
		markdown: '# Newsletter Issue\n\n## Subject Lines\n\n## Draft\n\n## QA',
		buildDocument: (opts) =>
			buildDoc('newsletter-issue', opts, (sample) => [
				h1(sample ? 'Dispatch #18: Building Calm Software in 2027' : 'Newsletter Issue #XX'),
				callout(
					'info',
					p(
						bold('Subject Line Test A/B: '),
						sample
							? 'A) Why blank pages stall teams  ·  B) 125 templates you can self-host'
							: 'Option A / Option B'
					)
				),
				columns(
					[33.33, 33.33, 33.34],
					[h3('1. Lead Essay'), p(sample ? '450 words on instant onboarding.' : 'Core idea...')],
					[h3('2. 3 Worth Reading'), bulletList('Link 1', 'Link 2', 'Link 3')],
					[h3('3. Tool Pick'), p(sample ? 'Browser-safe SVG previews' : 'Pick of the week')]
				),
				h2('Featured Bookmark'),
				bookmark(
					'https://huriro.xyz',
					'Huriro Open Source Platform',
					'Unified Docs, Whiteboards, Databases, Tasks, Mail, and Chat.',
					'huriro.xyz'
				),
				h2('Pre-Send QA'),
				taskList(
					[false, 'Every link clicked and verified'],
					[false, 'Test email checked on dark-mode mobile'],
					[false, 'Preview text & unsubscribe footer intact']
				)
			])
	},
	{
		id: 'course-syllabus-hub',
		title: 'Course & Study Hub (Cornell)',
		description:
			'Student mastery workspace with live TOC, KaTeX formula sheet, collapsible lecture toggles, and note button.',
		icon: 'graduation-cap',
		emoji: '🎓',
		category: 'education',
		coverGradient: 'ocean',
		fontStyle: 'sans',
		fullWidth: false,
		featured: true,
		capabilities: ['TOC', 'KaTeX Math', 'Toggle Sections', 'Action Button', 'Checklist'],
		previewBlocks: ['cover', 'toc', 'button', 'math', 'toggle', 'checklist'],
		outline: ['Course Overview', 'Key Formulas', 'Weekly Lecture Notes', 'Exam Prep Checklist'],
		markdown: '# Course & Study Hub\n\n## Syllabus\n\n## Formulas\n\n## Notes',
		buildDocument: (opts) =>
			buildDoc('course-syllabus-hub', opts, (sample) => [
				h1(sample ? 'CS 301 — Distributed Systems Hub' : 'Course Code & Title'),
				toc(2),
				button(
					'add-lecture-note',
					'＋ Add Lecture Notes',
					'### Lecture — YYYY-MM-DD\n- **Cues / Questions:** \n- **Notes:** \n- **2-Line Summary:** ',
					'primary'
				),
				h2('Core Equations & Complexity'),
				mathBlock(
					sample
						? 'T(n) = 2T(n/2) + O(n) \\implies O(n \\log n) \\qquad P(\\text{quorum}) = \\lfloor N/2 \\rfloor + 1'
						: 'f(n) = O(n \\log n)'
				),
				toggleHeading(
					2,
					'Week 1 — Logical Clocks & Ordering',
					true,
					bulletList(
						sample ? 'Lamport timestamps capture happens-before (a → b).' : 'Key concept 1',
						sample ? 'Vector clocks detect concurrent writes accurately.' : 'Key concept 2'
					)
				),
				toggleHeading(
					2,
					'Week 2 — Consensus & Raft',
					false,
					bulletList('Leader election, log replication, safety invariants.')
				),
				h2('Exam Readiness Checklist'),
				taskList(
					[false, 'Summarize every lecture in 2 sentences'],
					[false, 'Complete 2 timed practice exams'],
					[false, 'Review concept map whiteboard']
				)
			])
	},
	{
		id: 'book-synthesis-notes',
		title: 'Book Summary & Zettelkasten Note',
		description:
			'Capture thesis, favorite quotes, chapter toggles, and practical takeaways in classic serif styling.',
		icon: 'book-open',
		emoji: '📖',
		category: 'education',
		coverGradient: 'plum',
		fontStyle: 'serif',
		fullWidth: false,
		capabilities: ['Serif Style', '2-Column Layout', 'Toggle Sections', 'Checklist'],
		previewBlocks: ['cover', 'columns-2', 'toggle', 'checklist'],
		outline: ['3-Sentence Thesis', 'Key Ideas vs Quotes', 'Chapter Notes', 'How I Will Apply This'],
		markdown: '# Book Synthesis Notes\n\n## Thesis\n\n## Quotes\n\n## Takeaways',
		buildDocument: (opts) =>
			buildDoc('book-synthesis-notes', opts, (sample) => [
				h1(sample ? 'Book Notes: A Philosophy of Software Design' : 'Book Title — Author'),
				columns(
					[50, 50],
					[
						h3('Core Thesis'),
						p(
							sample
								? 'Great software minimizes complexity through deep modules — simple interfaces hiding rich implementations.'
								: 'Summarize the central idea in your own words.'
						)
					],
					[
						h3('Standout Quote'),
						p(
							sample
								? '"The best modules are those whose interfaces are much simpler than their implementations."'
								: '"Paste memorable quote + page #"'
						)
					]
				),
				toggle(
					'Chapter-by-chapter breakdown',
					true,
					orderedList(
						sample ? 'Ch. 4: Modules Should Be Deep' : 'Chapter 1:',
						sample ? 'Ch. 10: Define Errors Out of Existence' : 'Chapter 2:'
					)
				),
				h2('Actionable Takeaways'),
				taskList(
					[false, sample ? 'Audit 1 overly shallow wrapper module this week' : 'Apply idea #1'],
					[false, sample ? 'Link permanent note in knowledge graph' : 'Connect to related notes']
				)
			])
	},
	{
		id: 'travel-itinerary',
		title: 'Trip & Travel Itinerary Planner',
		description:
			'Complete travel hub with 3-col flights/stays/packing lists, day-by-day schedule table, and add-day button.',
		icon: 'plane',
		emoji: '✈️',
		category: 'personal',
		coverGradient: 'sunrise',
		fontStyle: 'sans',
		fullWidth: true,
		featured: true,
		capabilities: ['3-Column Layout', 'Action Button', 'Table', 'Checklist', 'Full Width'],
		previewBlocks: ['cover', 'button', 'columns-3', 'table', 'checklist'],
		outline: ['Trip Snapshot', 'Flights / Stay / Packing', 'Day-by-Day Itinerary', 'Local Picks'],
		markdown: '# Travel Itinerary\n\n## Bookings\n\n## Schedule\n\n## Packing',
		buildDocument: (opts) =>
			buildDoc('travel-itinerary', opts, (sample) => [
				h1(sample ? 'Lisbon & Porto — 6-Day Trip' : 'Destination — Trip Dates'),
				button(
					'add-trip-day',
					'＋ Add Trip Day',
					'### Day X — Neighborhood\n- **Morning:** \n- **Lunch:** \n- **Afternoon:** \n- **Dinner:** ',
					'primary'
				),
				columns(
					[33.33, 33.33, 33.34],
					[
						h3('✈️ Flights'),
						bulletList(
							sample ? 'Outbound: Mon 08:40' : 'Departure:',
							sample ? 'Return: Sun 19:20' : 'Return:'
						)
					],
					[
						h3('🏨 Lodging'),
						bulletList(
							sample ? 'Alfama Boutique Loft' : 'Hotel / Airbnb:',
							sample ? 'Check-in: 15:00' : 'Confirmation #:'
						)
					],
					[
						h3('🎒 Packing'),
						taskList(
							[sample, 'Passport & offline tickets'],
							[false, 'Universal power adapter'],
							[false, 'Walking shoes + rain shell']
						)
					]
				),
				h2('Day-by-Day Schedule'),
				table(
					['Day', 'Morning', 'Afternoon', 'Dinner'],
					sample
						? [
								['Day 1', 'Arrive & coffee in Chiado', 'Tram 28 + Miradouro walk', 'Seafood tasca'],
								['Day 2', 'Belém bakeries & river walk', 'LX Factory galleries', 'Time Out Market']
							]
						: [['Day 1', '', '', '']]
				)
			])
	},
	{
		id: 'decision-journal',
		title: 'Executive Decision Journal',
		description:
			'Clear-thinking journal with KaTeX expected value, best-case vs pre-mortem, calibration, and review toggle.',
		icon: 'compass',
		emoji: '🧠',
		category: 'personal',
		coverGradient: 'slate',
		fontStyle: 'serif',
		fullWidth: false,
		capabilities: ['Serif Style', 'KaTeX Math', '2-Column Layout', 'Table', 'Toggle Sections'],
		previewBlocks: ['cover', 'math', 'columns-2', 'table', 'toggle'],
		outline: [
			'Decision Context',
			'Expected Value',
			'Best Case vs Pre-Mortem',
			'Confidence Calibration',
			'6-Month Review'
		],
		markdown: '# Decision Journal\n\n## Decision\n\n## Pre-Mortem\n\n## Review',
		buildDocument: (opts) =>
			buildDoc('decision-journal', opts, (sample) => [
				h1(sample ? 'Decision: Self-Host Primary Stack vs Managed Cloud' : 'Decision Title & Date'),
				p(
					bold('Reversibility: '),
					sample ? 'Two-way door (reversible in ~1 week)' : 'One-way / Two-way door',
					'  ·  ',
					bold('Confidence: '),
					sample ? '75%' : '__%'
				),
				h2('Expected Value Framing'),
				mathBlock(
					sample
						? '\\mathbb{E}[V] = \\sum_i p_i \\cdot v_i = 0.75(+10) + 0.25(-4) = +6.5'
						: '\\mathbb{E}[V] = p(\\text{upside}) \\cdot U - p(\\text{downside}) \\cdot D'
				),
				columns(
					[50, 50],
					[
						h3('🚀 Best-Case Outcome'),
						p(
							sample
								? 'Lower monthly infra spend by 55% and gain full data residency control.'
								: 'What does great look like in 12 months?'
						)
					],
					[
						h3('🪦 Pre-Mortem (If It Failed)'),
						p(
							sample
								? 'Team spent too many weekends tuning backups instead of shipping product.'
								: 'Assume it failed — why did that happen?'
						)
					]
				),
				h2('Assumptions to Track'),
				table(
					['Assumption', 'Confidence', 'How We Will Verify'],
					sample
						? [
								['Restore drill < 15 min', '80%', 'Monthly automated dr:drill'],
								['Zero unplanned downtime', '70%', '30-day uptime SLO monitor']
							]
						: [['', '', '']]
				),
				toggle(
					'6-Month retrospective (fill in later)',
					false,
					p('Compare actual results against your original forecast to calibrate judgment over time.')
				)
			])
	}
]

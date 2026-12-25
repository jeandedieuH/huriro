import { buildDoc } from './builders'
import { ENGINEERING_DOC_TEMPLATES } from './engineering'
import { MARKETING_OPS_PERSONAL_DOC_TEMPLATES } from './marketing-ops-personal'
import { MEETINGS_DOC_TEMPLATES } from './meetings'
import { PRODUCT_DOC_TEMPLATES } from './product'
import { STRATEGY_SALES_DOC_TEMPLATES } from './strategy-sales'
import type { ChannelCanvasTemplate, DocTemplate } from './types'
import { VERTICAL_BUSINESS_DOC_TEMPLATES } from './verticals-business'
import { VERTICAL_CREATIVE_DOC_TEMPLATES } from './verticals-creative'

export type {
	BuiltDocDocument,
	ChannelCanvasTemplate,
	DocPreviewBlockKind,
	DocTemplate,
	DocTemplateBuildOptions,
	DocTemplateCategory,
	DocTemplateCoverGradient,
	DocTemplateEmbedRefs,
	DocTemplateFontStyle,
	TemplateMarkJson,
	TemplateNodeJson
} from './types'

export const BLANK_DOC_TEMPLATE: DocTemplate = {
	id: 'blank',
	title: 'Blank page',
	description: 'Start from an empty canvas.',
	icon: 'file-text',
	emoji: '📄',
	category: 'personal',
	coverGradient: null,
	fontStyle: 'sans',
	fullWidth: false,
	capabilities: [],
	previewBlocks: [],
	outline: [],
	markdown: '',
	buildDocument: (opts) => buildDoc('blank', opts, () => [{ type: 'paragraph' }])
}

/** All built-in document templates (blank + 40 rich structured templates). */
export const BUILTIN_DOC_TEMPLATES: readonly DocTemplate[] = [
	BLANK_DOC_TEMPLATE,
	...ENGINEERING_DOC_TEMPLATES,
	...PRODUCT_DOC_TEMPLATES,
	...MEETINGS_DOC_TEMPLATES,
	...STRATEGY_SALES_DOC_TEMPLATES,
	...MARKETING_OPS_PERSONAL_DOC_TEMPLATES,
	...VERTICAL_BUSINESS_DOC_TEMPLATES,
	...VERTICAL_CREATIVE_DOC_TEMPLATES
]

export const CHANNEL_CANVAS_TEMPLATES: readonly ChannelCanvasTemplate[] = [
	{
		id: 'channel-hub',
		title: 'Channel Hub',
		description: 'Shared overview with purpose, key links, decisions, and action items.',
		icon: '📋',
		markdown: [
			'## Purpose',
			'',
			'Summarize what this channel covers and how the team works together here.',
			'',
			'## Key links & resources',
			'',
			'- ',
			'',
			'## Active decisions',
			'',
			'- ',
			'',
			'## Action items',
			'',
			'- [ ] Capture first channel milestone'
		].join('\n')
	},
	{
		id: 'meeting-notes',
		title: 'Meeting Notes',
		description: 'Recurring sync notes with attendees, agenda, and follow-ups.',
		icon: '📝',
		markdown: [
			'## Attendees',
			'',
			'- ',
			'',
			'## Agenda',
			'',
			'1. ',
			'',
			'## Discussion',
			'',
			'- ',
			'',
			'## Decisions & action items',
			'',
			'- [ ] Follow up with owner'
		].join('\n')
	},
	{
		id: 'runbook',
		title: 'Ops Runbook',
		description: 'Incident response overview, preconditions, recovery steps, and escalation.',
		icon: '🛠️',
		markdown: [
			'## Overview',
			'',
			'Service scope, SLOs, and primary dashboards.',
			'',
			'## Preconditions',
			'',
			'```bash',
			'huriro doctor',
			'```',
			'',
			'## Recovery procedure',
			'',
			'1. Verify health checks and recent deploys.',
			'2. Execute mitigation and post status in channel.',
			'',
			'## Escalation',
			'',
			'- Primary on-call: '
		].join('\n')
	},
	{
		id: 'blank',
		title: 'Blank Canvas',
		description: 'Start from a clean collaborative canvas.',
		icon: '✨',
		markdown: ''
	}
]

export function getBuiltinDocTemplate(templateId: string): DocTemplate | null {
	return BUILTIN_DOC_TEMPLATES.find((t) => t.id === templateId) ?? null
}

export function getChannelCanvasTemplate(templateId: string): ChannelCanvasTemplate | null {
	return CHANNEL_CANVAS_TEMPLATES.find((t) => t.id === templateId) ?? null
}

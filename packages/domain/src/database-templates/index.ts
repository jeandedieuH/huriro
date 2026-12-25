import { CREATIVE_AGENCY_DATABASE_TEMPLATES } from './creative-agency'
import { GTM_OPS_PERSONAL_DATABASE_TEMPLATES } from './gtm-ops-personal'
import { LIFE_FINANCE_AI_DATABASE_TEMPLATES } from './life-finance-ai'
import { PRODUCT_ENG_DATABASE_TEMPLATES } from './product-eng'
import { RELATIONAL_DATABASE_TEMPLATES } from './relational'
import type { DatabaseTemplateDef } from './types'

export type {
	DatabaseTemplateCategory,
	DatabaseTemplateCellSpec,
	DatabaseTemplateDef,
	DatabaseTemplateFilterPredicate,
	DatabaseTemplatePropertySpec,
	DatabaseTemplatePropType,
	DatabaseTemplateRollupAgg,
	DatabaseTemplateRowSpec,
	DatabaseTemplateTableSpec,
	DatabaseTemplateViewSpec,
	DatabaseTemplateViewType
} from './types'

/** All 34 built-in database templates (6 paired relational kits + 28 single-table databases). */
export const BUILTIN_DATABASE_TEMPLATES: readonly DatabaseTemplateDef[] = [
	...RELATIONAL_DATABASE_TEMPLATES,
	...PRODUCT_ENG_DATABASE_TEMPLATES,
	...GTM_OPS_PERSONAL_DATABASE_TEMPLATES,
	...CREATIVE_AGENCY_DATABASE_TEMPLATES,
	...LIFE_FINANCE_AI_DATABASE_TEMPLATES
]

export function getBuiltinDatabaseTemplate(id: string): DatabaseTemplateDef | null {
	return BUILTIN_DATABASE_TEMPLATES.find((t) => t.id === id) ?? null
}

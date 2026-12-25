import { GTM_OPS_PERSONAL_DATABASE_TEMPLATES } from './gtm-ops-personal'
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

/** All 18 built-in database templates (3 paired relational kits + 15 single-table databases). */
export const BUILTIN_DATABASE_TEMPLATES: readonly DatabaseTemplateDef[] = [
	...RELATIONAL_DATABASE_TEMPLATES,
	...PRODUCT_ENG_DATABASE_TEMPLATES,
	...GTM_OPS_PERSONAL_DATABASE_TEMPLATES
]

export function getBuiltinDatabaseTemplate(id: string): DatabaseTemplateDef | null {
	return BUILTIN_DATABASE_TEMPLATES.find((t) => t.id === id) ?? null
}

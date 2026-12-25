/**
 * Pure TypeScript schema & metadata types for Huriro built-in database templates.
 * Zero external imports (`packages/domain` purity invariant).
 */

export type DatabaseTemplateCategory =
	| 'engineering'
	| 'product'
	| 'meetings'
	| 'strategy'
	| 'sales'
	| 'marketing'
	| 'hr-ops'
	| 'agency'
	| 'creator'
	| 'education'
	| 'finance-legal'
	| 'personal'

export type DatabaseTemplatePropType =
	| 'title'
	| 'text'
	| 'number'
	| 'select'
	| 'multi_select'
	| 'status'
	| 'date'
	| 'person'
	| 'checkbox'
	| 'url'
	| 'email'
	| 'phone'
	| 'file'
	| 'relation'
	| 'rollup'
	| 'formula'
	| 'created_time'
	| 'created_by'
	| 'updated_time'
	| 'updated_by'

export type DatabaseTemplateViewType = 'table' | 'board' | 'gallery' | 'calendar' | 'timeline' | 'list'

export type DatabaseTemplateRollupAgg =
	'count' | 'unique_values' | 'sum' | 'avg' | 'min' | 'max' | 'percent_checked'

export interface DatabaseTemplatePropertySpec {
	readonly key: string
	readonly name: string
	readonly propType: DatabaseTemplatePropType
	readonly config?: Readonly<Record<string, unknown>> | undefined
}

export interface DatabaseTemplateFilterPredicate {
	readonly kind: 'predicate'
	readonly propertyKey: string
	readonly op: string
	readonly value?: unknown
}

export interface DatabaseTemplateViewSpec {
	readonly key: string
	readonly name: string
	readonly viewType: DatabaseTemplateViewType
	readonly groupByPropertyKey?: string | undefined
	readonly datePropertyKey?: string | undefined
	readonly dependencyPropertyKey?: string | undefined
	readonly sorts?: readonly { readonly propertyKey: string; readonly direction: 'asc' | 'desc' }[] | undefined
	readonly filter?:
		| {
				readonly kind: 'group'
				readonly combinator: 'and' | 'or'
				readonly children: readonly DatabaseTemplateFilterPredicate[]
		  }
		| DatabaseTemplateFilterPredicate
		| undefined
	readonly hiddenPropertyKeys?: readonly string[] | undefined
	readonly wrapText?: boolean | undefined
	readonly aggregations?: Readonly<Record<string, string>> | undefined
}

export type DatabaseTemplateCellSpec =
	| { readonly kind: 'text'; readonly value: string }
	| { readonly kind: 'number'; readonly value: number }
	| { readonly kind: 'boolean'; readonly value: boolean }
	| { readonly kind: 'select'; readonly value: string }
	| { readonly kind: 'multi_select'; readonly values: readonly string[] }
	| {
			readonly kind: 'relativeDate'
			readonly offsetDays: number
			readonly endOffsetDays?: number | undefined
	  }
	| { readonly kind: 'relation'; readonly rowKeys: readonly string[] }

export interface DatabaseTemplateRowSpec {
	readonly key: string
	readonly title: string
	readonly cells: Readonly<Record<string, DatabaseTemplateCellSpec>>
	readonly bodyMarkdown?: string | undefined
}

export interface DatabaseTemplateTableSpec {
	readonly key: string
	readonly title: string
	readonly icon: string
	readonly properties: readonly DatabaseTemplatePropertySpec[]
	readonly views: readonly DatabaseTemplateViewSpec[]
	readonly sampleRows: readonly DatabaseTemplateRowSpec[]
}

export interface DatabaseTemplateDef {
	readonly id: string
	readonly title: string
	readonly icon: string
	readonly category: DatabaseTemplateCategory
	readonly description: string
	readonly featured?: boolean | undefined
	readonly capabilities: readonly string[]
	readonly primaryTableKey: string
	readonly tables: readonly DatabaseTemplateTableSpec[]
}

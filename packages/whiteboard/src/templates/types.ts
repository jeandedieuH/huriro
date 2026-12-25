import type { BoardBackgroundKind } from '@huriro/contracts'
import type { CreateBoardElementInput } from '../ops/mutations'

export type BoardTemplateCategory =
	'diagram' | 'planning' | 'workshop' | 'product' | 'strategy' | 'creative' | 'education'

export interface BoardTemplateElementSpec
	extends Omit<CreateBoardElementInput, 'id' | 'parentId' | 'start' | 'end'> {
	readonly ref: string
	readonly parentRef?: string | undefined
	readonly startRef?:
		| { readonly ref: string; readonly anchor: { readonly x: number; readonly y: number } }
		| undefined
	readonly endRef?:
		| { readonly ref: string; readonly anchor: { readonly x: number; readonly y: number } }
		| undefined
	readonly startPoint?: { readonly x: number; readonly y: number } | undefined
	readonly endPoint?: { readonly x: number; readonly y: number } | undefined
	/** Omitted when user instantiates with `includeSampleContent: false`. */
	readonly sampleOnly?: boolean | undefined
}

export interface BoardTemplateDef {
	readonly id: string
	readonly name: string
	readonly category: BoardTemplateCategory
	readonly description: string
	readonly recommendedBackground: BoardBackgroundKind
	readonly featured?: boolean | undefined
	readonly capabilities: readonly string[]
	readonly elements: readonly BoardTemplateElementSpec[]
}

export interface ApplyBoardTemplateOptions {
	readonly includeSampleContent?: boolean | undefined
}

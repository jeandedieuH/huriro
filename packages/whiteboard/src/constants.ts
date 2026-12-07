// Constants, limits, and token palettes for Huriro whiteboards.

export const BOARD_SCHEMA_VERSION = 1

/** Room size warning threshold (10 MB, whiteboard-plan §2 Q7). */
export const BOARD_SIZE_WARN_BYTES = 10 * 1024 * 1024

/** Hard Y.Doc size limit (40 MB, whiteboard-plan §2 Q7). */
export const BOARD_SIZE_MAX_BYTES = 40 * 1024 * 1024

/** Maximum element count per board (whiteboard-plan §2 Q7). */
export const BOARD_MAX_ELEMENTS = 50_000

/** Maximum stored SVG thumbnail size in `doc_versions.preview_svg` (256 KB). */
export const BOARD_THUMBNAIL_MAX_BYTES = 256 * 1024

export const DEFAULT_GRID_SIZE = 24

export interface StickyPaletteEntry {
	readonly token: string
	readonly label: string
	readonly lightBg: string
	readonly lightText: string
	readonly darkBg: string
	readonly darkText: string
	readonly border: string
}

/**
 * Sticky note palette tokens checked for WCAG AA contrast in both light and dark modes.
 * Light/dark hex fallbacks are used by SVG export; the Pixi renderer resolves CSS tokens when available.
 */
export const STICKY_PALETTE_TOKENS: readonly StickyPaletteEntry[] = [
	{
		token: 'sticky-yellow',
		label: 'Yellow',
		lightBg: '#FEF08A',
		lightText: '#1F2937',
		darkBg: '#854D0E',
		darkText: '#FEF9C3',
		border: '#EAB308'
	},
	{
		token: 'sticky-blue',
		label: 'Blue',
		lightBg: '#BFDBFE',
		lightText: '#1E293B',
		darkBg: '#1E3A8A',
		darkText: '#EFF6FF',
		border: '#3B82F6'
	},
	{
		token: 'sticky-green',
		label: 'Green',
		lightBg: '#BBF7D0',
		lightText: '#14532D',
		darkBg: '#14532D',
		darkText: '#ECFDF5',
		border: '#22C55E'
	},
	{
		token: 'sticky-pink',
		label: 'Pink',
		lightBg: '#FBCFE8',
		lightText: '#500724',
		darkBg: '#831843',
		darkText: '#FDF2F8',
		border: '#EC4899'
	},
	{
		token: 'sticky-purple',
		label: 'Purple',
		lightBg: '#DDD6FE',
		lightText: '#2E1065',
		darkBg: '#4C1D95',
		darkText: '#F5F3FF',
		border: '#8B5CF6'
	},
	{
		token: 'sticky-orange',
		label: 'Orange',
		lightBg: '#FED7AA',
		lightText: '#431407',
		darkBg: '#7C2D12',
		darkText: '#FFF7ED',
		border: '#F97316'
	}
] as const

export const STICKY_SIZE_PRESETS = {
	s: { w: 160, h: 160 },
	m: { w: 200, h: 200 },
	l: { w: 280, h: 240 }
} as const

export function getStickyPaletteEntry(token: string): StickyPaletteEntry {
	const found = STICKY_PALETTE_TOKENS.find((entry) => entry.token === token)
	if (found) return found
	const fallback = STICKY_PALETTE_TOKENS[0]
	if (fallback) return fallback
	return {
		token: 'sticky-yellow',
		label: 'Yellow',
		lightBg: '#FEF08A',
		lightText: '#1F2937',
		darkBg: '#854D0E',
		darkText: '#FEF9C3',
		border: '#EAB308'
	}
}

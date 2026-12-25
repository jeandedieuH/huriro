import type { DocCoverGradient } from '@huriro/contracts'
import type { CSSProperties } from 'react'

export type CoverCategory = 'gradients' | 'patterns' | 'minimal'

export interface CoverCategoryMeta {
	readonly id: CoverCategory
	readonly labelKey:
		| 'cover.picker.category.gradients'
		| 'cover.picker.category.patterns'
		| 'cover.picker.category.minimal'
}

export interface CoverPreset {
	readonly id: DocCoverGradient
	readonly category: CoverCategory
	readonly labelKey:
		| 'docs.cover.gradient.sunrise'
		| 'docs.cover.gradient.ocean'
		| 'docs.cover.gradient.forest'
		| 'docs.cover.gradient.plum'
		| 'docs.cover.gradient.aurora'
		| 'docs.cover.gradient.sunset'
		| 'docs.cover.gradient.lagoon'
		| 'docs.cover.gradient.ember'
		| 'docs.cover.gradient.blueprint'
		| 'docs.cover.gradient.dots'
		| 'docs.cover.gradient.stripes'
		| 'docs.cover.gradient.topo'
		| 'docs.cover.gradient.mesh'
		| 'docs.cover.gradient.prism'
		| 'docs.cover.gradient.slate'
		| 'docs.cover.gradient.linen'
		| 'docs.cover.gradient.sage'
		| 'docs.cover.gradient.midnight'
	readonly projectLabelKey:
		| 'projects.cover.sunrise'
		| 'projects.cover.ocean'
		| 'projects.cover.forest'
		| 'projects.cover.plum'
		| 'projects.cover.aurora'
		| 'projects.cover.sunset'
		| 'projects.cover.lagoon'
		| 'projects.cover.ember'
		| 'projects.cover.blueprint'
		| 'projects.cover.dots'
		| 'projects.cover.stripes'
		| 'projects.cover.topo'
		| 'projects.cover.mesh'
		| 'projects.cover.prism'
		| 'projects.cover.slate'
		| 'projects.cover.linen'
		| 'projects.cover.sage'
		| 'projects.cover.midnight'
	/** CSS `background-image` composed strictly from semantic design tokens. */
	readonly background: string
	/** Optional base `background-color` for crisp pattern layering. */
	readonly backgroundColor?: string | undefined
	/** Optional `background-size` so gradients pan smoothly and patterns stay crisp. */
	readonly backgroundSize?: string | undefined
	/** Optional `background-repeat` override. */
	readonly backgroundRepeat?: string | undefined
}

export const COVER_CATEGORIES: readonly CoverCategoryMeta[] = [
	{ id: 'gradients', labelKey: 'cover.picker.category.gradients' },
	{ id: 'patterns', labelKey: 'cover.picker.category.patterns' },
	{ id: 'minimal', labelKey: 'cover.picker.category.minimal' }
] as const

/**
 * 18 semantic-token cover presets shared across Docs, Projects, and Chat Canvas.
 * Every color mixes theme CSS variables in OKLCH so covers adapt seamlessly to
 * light and `.dark` modes without raw hex or palette literals.
 */
export const COVER_PRESETS: readonly CoverPreset[] = [
	// ---------- Gradients (8) ----------
	{
		id: 'sunrise',
		category: 'gradients',
		labelKey: 'docs.cover.gradient.sunrise',
		projectLabelKey: 'projects.cover.sunrise',
		background:
			'radial-gradient(120% 90% at 15% 20%, color-mix(in oklch, var(--warning) 48%, transparent), transparent 62%), radial-gradient(90% 80% at 85% 85%, color-mix(in oklch, var(--pink) 30%, transparent), transparent 60%), linear-gradient(135deg, color-mix(in oklch, var(--warning) 36%, var(--card)), color-mix(in oklch, var(--destructive) 28%, var(--card)))',
		backgroundSize: '100% 180%'
	},
	{
		id: 'ocean',
		category: 'gradients',
		labelKey: 'docs.cover.gradient.ocean',
		projectLabelKey: 'projects.cover.ocean',
		background:
			'radial-gradient(110% 90% at 85% 15%, color-mix(in oklch, var(--info) 48%, transparent), transparent 58%), radial-gradient(85% 80% at 18% 82%, color-mix(in oklch, var(--teal) 32%, transparent), transparent 60%), linear-gradient(135deg, color-mix(in oklch, var(--info) 38%, var(--card)), color-mix(in oklch, var(--primary) 26%, var(--card)))',
		backgroundSize: '100% 180%'
	},
	{
		id: 'forest',
		category: 'gradients',
		labelKey: 'docs.cover.gradient.forest',
		projectLabelKey: 'projects.cover.forest',
		background:
			'radial-gradient(100% 90% at 20% 80%, color-mix(in oklch, var(--success) 44%, transparent), transparent 58%), radial-gradient(95% 85% at 82% 20%, color-mix(in oklch, var(--teal) 34%, transparent), transparent 60%), linear-gradient(135deg, color-mix(in oklch, var(--success) 34%, var(--card)), color-mix(in oklch, var(--info) 22%, var(--card)))',
		backgroundSize: '100% 180%'
	},
	{
		id: 'plum',
		category: 'gradients',
		labelKey: 'docs.cover.gradient.plum',
		projectLabelKey: 'projects.cover.plum',
		background:
			'radial-gradient(115% 90% at 25% 15%, color-mix(in oklch, var(--primary) 42%, transparent), transparent 60%), radial-gradient(95% 85% at 82% 85%, color-mix(in oklch, var(--violet) 38%, transparent), transparent 60%), linear-gradient(135deg, color-mix(in oklch, var(--violet) 32%, var(--card)), color-mix(in oklch, var(--primary) 26%, var(--card)))',
		backgroundSize: '100% 180%'
	},
	{
		id: 'aurora',
		category: 'gradients',
		labelKey: 'docs.cover.gradient.aurora',
		projectLabelKey: 'projects.cover.aurora',
		background:
			'radial-gradient(95% 95% at 15% 18%, color-mix(in oklch, var(--teal) 52%, transparent), transparent 58%), radial-gradient(85% 85% at 52% 82%, color-mix(in oklch, var(--violet) 44%, transparent), transparent 60%), radial-gradient(90% 80% at 88% 22%, color-mix(in oklch, var(--pink) 38%, transparent), transparent 58%), linear-gradient(125deg, color-mix(in oklch, var(--info) 26%, var(--card)), color-mix(in oklch, var(--violet) 26%, var(--card)))',
		backgroundSize: '100% 180%'
	},
	{
		id: 'sunset',
		category: 'gradients',
		labelKey: 'docs.cover.gradient.sunset',
		projectLabelKey: 'projects.cover.sunset',
		background:
			'radial-gradient(100% 90% at 22% 78%, color-mix(in oklch, var(--orange) 52%, transparent), transparent 60%), radial-gradient(95% 90% at 78% 18%, color-mix(in oklch, var(--pink) 46%, transparent), transparent 58%), linear-gradient(140deg, color-mix(in oklch, var(--orange) 34%, var(--card)), color-mix(in oklch, var(--violet) 28%, var(--card)))',
		backgroundSize: '100% 180%'
	},
	{
		id: 'lagoon',
		category: 'gradients',
		labelKey: 'docs.cover.gradient.lagoon',
		projectLabelKey: 'projects.cover.lagoon',
		background:
			'radial-gradient(105% 85% at 18% 22%, color-mix(in oklch, var(--teal) 52%, transparent), transparent 58%), radial-gradient(95% 85% at 82% 78%, color-mix(in oklch, var(--info) 46%, transparent), transparent 60%), linear-gradient(135deg, color-mix(in oklch, var(--teal) 32%, var(--card)), color-mix(in oklch, var(--info) 30%, var(--card)))',
		backgroundSize: '100% 180%'
	},
	{
		id: 'ember',
		category: 'gradients',
		labelKey: 'docs.cover.gradient.ember',
		projectLabelKey: 'projects.cover.ember',
		background:
			'radial-gradient(100% 95% at 28% 82%, color-mix(in oklch, var(--destructive) 48%, transparent), transparent 58%), radial-gradient(90% 85% at 80% 18%, color-mix(in oklch, var(--orange) 46%, transparent), transparent 60%), linear-gradient(145deg, color-mix(in oklch, var(--primary) 34%, var(--card)), color-mix(in oklch, var(--orange) 26%, var(--card)))',
		backgroundSize: '100% 180%'
	},

	// ---------- Patterns & Textures (6) ----------
	{
		id: 'blueprint',
		category: 'patterns',
		labelKey: 'docs.cover.gradient.blueprint',
		projectLabelKey: 'projects.cover.blueprint',
		backgroundColor: 'color-mix(in oklch, var(--info) 16%, var(--card))',
		background:
			'linear-gradient(to right, color-mix(in oklch, var(--info) 24%, transparent) 1px, transparent 1px), linear-gradient(to bottom, color-mix(in oklch, var(--info) 24%, transparent) 1px, transparent 1px), radial-gradient(120% 100% at 80% 15%, color-mix(in oklch, var(--info) 24%, transparent), transparent 60%)',
		backgroundSize: '28px 28px, 28px 28px, 100% 100%'
	},
	{
		id: 'dots',
		category: 'patterns',
		labelKey: 'docs.cover.gradient.dots',
		projectLabelKey: 'projects.cover.dots',
		backgroundColor: 'color-mix(in oklch, var(--muted) 75%, var(--card))',
		background:
			'radial-gradient(color-mix(in oklch, var(--primary) 32%, transparent) 1.5px, transparent 1.5px), radial-gradient(110% 90% at 15% 20%, color-mix(in oklch, var(--violet) 16%, transparent), transparent 65%)',
		backgroundSize: '20px 20px, 100% 100%'
	},
	{
		id: 'stripes',
		category: 'patterns',
		labelKey: 'docs.cover.gradient.stripes',
		projectLabelKey: 'projects.cover.stripes',
		backgroundColor: 'color-mix(in oklch, var(--teal) 12%, var(--card))',
		background:
			'repeating-linear-gradient(-45deg, color-mix(in oklch, var(--teal) 22%, transparent) 0px, color-mix(in oklch, var(--teal) 22%, transparent) 2px, transparent 2px, transparent 16px), linear-gradient(135deg, color-mix(in oklch, var(--teal) 18%, transparent), color-mix(in oklch, var(--info) 16%, transparent))',
		backgroundSize: 'auto, 100% 180%'
	},
	{
		id: 'topo',
		category: 'patterns',
		labelKey: 'docs.cover.gradient.topo',
		projectLabelKey: 'projects.cover.topo',
		backgroundColor: 'color-mix(in oklch, var(--success) 12%, var(--card))',
		background:
			'repeating-radial-gradient(circle at 18% 85%, transparent 0, transparent 18px, color-mix(in oklch, var(--success) 20%, transparent) 19px, transparent 20px), repeating-radial-gradient(circle at 82% 20%, transparent 0, transparent 22px, color-mix(in oklch, var(--teal) 18%, transparent) 23px, transparent 24px)',
		backgroundSize: '100% 160%'
	},
	{
		id: 'mesh',
		category: 'patterns',
		labelKey: 'docs.cover.gradient.mesh',
		projectLabelKey: 'projects.cover.mesh',
		backgroundColor: 'color-mix(in oklch, var(--violet) 12%, var(--card))',
		background:
			'repeating-linear-gradient(60deg, color-mix(in oklch, var(--violet) 16%, transparent) 0 1px, transparent 1px 20px), repeating-linear-gradient(-60deg, color-mix(in oklch, var(--pink) 16%, transparent) 0 1px, transparent 1px 20px), linear-gradient(135deg, color-mix(in oklch, var(--violet) 18%, transparent), color-mix(in oklch, var(--primary) 16%, transparent))',
		backgroundSize: 'auto, auto, 100% 180%'
	},
	{
		id: 'prism',
		category: 'patterns',
		labelKey: 'docs.cover.gradient.prism',
		projectLabelKey: 'projects.cover.prism',
		backgroundColor: 'var(--card)',
		background:
			'conic-gradient(from 135deg at 65% 45%, color-mix(in oklch, var(--pink) 28%, transparent), color-mix(in oklch, var(--orange) 24%, transparent), color-mix(in oklch, var(--warning) 20%, transparent), color-mix(in oklch, var(--teal) 26%, transparent), color-mix(in oklch, var(--info) 28%, transparent), color-mix(in oklch, var(--violet) 28%, transparent), color-mix(in oklch, var(--pink) 28%, transparent))',
		backgroundSize: '100% 180%'
	},

	// ---------- Minimal & Tonal Solids (4) ----------
	{
		id: 'slate',
		category: 'minimal',
		labelKey: 'docs.cover.gradient.slate',
		projectLabelKey: 'projects.cover.slate',
		background:
			'radial-gradient(110% 85% at 80% 20%, color-mix(in oklch, var(--foreground) 12%, transparent), transparent 60%), linear-gradient(135deg, var(--muted), var(--secondary))',
		backgroundSize: '100% 180%'
	},
	{
		id: 'linen',
		category: 'minimal',
		labelKey: 'docs.cover.gradient.linen',
		projectLabelKey: 'projects.cover.linen',
		background:
			'radial-gradient(100% 85% at 22% 20%, color-mix(in oklch, var(--orange) 16%, transparent), transparent 62%), linear-gradient(135deg, color-mix(in oklch, var(--warning) 10%, var(--muted)), color-mix(in oklch, var(--orange) 10%, var(--card)))',
		backgroundSize: '100% 180%'
	},
	{
		id: 'sage',
		category: 'minimal',
		labelKey: 'docs.cover.gradient.sage',
		projectLabelKey: 'projects.cover.sage',
		background:
			'radial-gradient(105% 85% at 75% 78%, color-mix(in oklch, var(--success) 16%, transparent), transparent 62%), linear-gradient(135deg, color-mix(in oklch, var(--success) 10%, var(--muted)), color-mix(in oklch, var(--teal) 10%, var(--card)))',
		backgroundSize: '100% 180%'
	},
	{
		id: 'midnight',
		category: 'minimal',
		labelKey: 'docs.cover.gradient.midnight',
		projectLabelKey: 'projects.cover.midnight',
		background:
			'radial-gradient(115% 90% at 72% 18%, color-mix(in oklch, var(--violet) 32%, transparent), transparent 58%), radial-gradient(90% 85% at 20% 85%, color-mix(in oklch, var(--info) 26%, transparent), transparent 62%), linear-gradient(135deg, color-mix(in oklch, var(--foreground) 22%, var(--muted)), color-mix(in oklch, var(--info) 22%, var(--secondary)))',
		backgroundSize: '100% 180%'
	}
] as const

export const COVER_PRESET_IDS: readonly DocCoverGradient[] = COVER_PRESETS.map((p) => p.id)

export function isCoverPresetId(value: string | null | undefined): value is DocCoverGradient {
	if (!value) return false
	return COVER_PRESETS.some((p) => p.id === value)
}

export function getCoverPreset(id: string | null | undefined): CoverPreset | null {
	if (!id) return null
	return COVER_PRESETS.find((p) => p.id === id) ?? null
}

/** Build an inline CSS style object for rendering any preset cover at focal `positionY` (0–100). */
export function getCoverStyle(id: string | null | undefined, positionY = 50): CSSProperties | undefined {
	const preset = getCoverPreset(id)
	if (!preset) return undefined
	const clamped = Math.max(0, Math.min(100, positionY))
	return {
		...(preset.backgroundColor ? { backgroundColor: preset.backgroundColor } : {}),
		backgroundImage: preset.background,
		...(preset.backgroundSize ? { backgroundSize: preset.backgroundSize } : {}),
		...(preset.backgroundRepeat ? { backgroundRepeat: preset.backgroundRepeat } : {}),
		backgroundPositionY: `${clamped}%`
	}
}

/** Pick a random cover preset ID, avoiding the current preset when possible. */
export function pickRandomCoverPreset(currentId?: string | null): DocCoverGradient {
	const pool = currentId ? COVER_PRESETS.filter((p) => p.id !== currentId) : COVER_PRESETS
	const list = pool.length > 0 ? pool : COVER_PRESETS
	const idx = Math.floor(Math.random() * list.length)
	return list[idx]?.id ?? 'ocean'
}

import { DOC_COVER_GRADIENTS, type DocCoverGradient } from '@huriro/contracts'
import { darkTheme, lightTheme } from '@huriro/design-tokens/rn-theme'
import type { MessageId } from '@huriro/i18n'
import type { HuriroMobileColors } from '../../lib/theme'

export type MobileCoverCategory = 'gradients' | 'patterns' | 'minimal'

export type MobileCoverToken =
	| 'surface'
	| 'foreground'
	| 'muted'
	| 'secondary'
	| 'primary'
	| 'info'
	| 'success'
	| 'warning'
	| 'danger'
	| 'teal'
	| 'violet'
	| 'pink'
	| 'orange'

export interface MobileCoverStop {
	readonly offset: string
	readonly token: MobileCoverToken
	readonly opacity: number
}

export interface MobileCoverLinearLayer {
	readonly x1: string
	readonly y1: string
	readonly x2: string
	readonly y2: string
	readonly stops: readonly MobileCoverStop[]
}

export interface MobileCoverRadialLayer {
	readonly cx: string
	readonly cy: string
	readonly rx: string
	readonly ry: string
	readonly token: MobileCoverToken
	readonly opacity: number
}

export type MobileCoverPatternSpec =
	| {
			readonly kind: 'blueprint'
			readonly lineToken: MobileCoverToken
			readonly lineOpacity: number
	  }
	| {
			readonly kind: 'dots'
			readonly dotToken: MobileCoverToken
			readonly dotOpacity: number
	  }
	| {
			readonly kind: 'stripes'
			readonly strokeToken: MobileCoverToken
			readonly strokeOpacity: number
	  }
	| {
			readonly kind: 'topo'
			readonly primaryToken: MobileCoverToken
			readonly primaryOpacity: number
			readonly secondaryToken: MobileCoverToken
			readonly secondaryOpacity: number
	  }
	| {
			readonly kind: 'mesh'
			readonly primaryToken: MobileCoverToken
			readonly primaryOpacity: number
			readonly secondaryToken: MobileCoverToken
			readonly secondaryOpacity: number
	  }

export interface MobileCoverPreset {
	readonly id: DocCoverGradient
	readonly category: MobileCoverCategory
	readonly labelKey: Extract<
		MessageId,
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
	>
	/** Optional soft tinted base layered over `colors.surface` for patterns. */
	readonly baseTint?: {
		readonly token: MobileCoverToken
		readonly opacity: number
	}
	readonly linear?: MobileCoverLinearLayer
	readonly radials: readonly MobileCoverRadialLayer[]
	readonly pattern?: MobileCoverPatternSpec
}

/**
 * Mobile SVG equivalents of the 18 semantic-token cover presets in
 * `apps/platform/src/components/ui/cover-presets.ts`.
 * Keyed by `Record<DocCoverGradient, ...>` so contract additions fail typecheck
 * until a mobile preset is provided.
 */
export const MOBILE_COVER_PRESETS: Record<DocCoverGradient, MobileCoverPreset> = {
	// ---------- Gradients (8) ----------
	sunrise: {
		id: 'sunrise',
		category: 'gradients',
		labelKey: 'docs.cover.gradient.sunrise',
		linear: {
			x1: '0%',
			y1: '0%',
			x2: '100%',
			y2: '100%',
			stops: [
				{ offset: '0%', token: 'warning', opacity: 0.36 },
				{ offset: '100%', token: 'danger', opacity: 0.28 }
			]
		},
		radials: [
			{ cx: '15%', cy: '20%', rx: '68%', ry: '62%', token: 'warning', opacity: 0.48 },
			{ cx: '85%', cy: '85%', rx: '58%', ry: '56%', token: 'pink', opacity: 0.3 }
		]
	},
	ocean: {
		id: 'ocean',
		category: 'gradients',
		labelKey: 'docs.cover.gradient.ocean',
		linear: {
			x1: '0%',
			y1: '0%',
			x2: '100%',
			y2: '100%',
			stops: [
				{ offset: '0%', token: 'info', opacity: 0.38 },
				{ offset: '100%', token: 'primary', opacity: 0.26 }
			]
		},
		radials: [
			{ cx: '85%', cy: '15%', rx: '64%', ry: '62%', token: 'info', opacity: 0.48 },
			{ cx: '18%', cy: '82%', rx: '56%', ry: '56%', token: 'teal', opacity: 0.32 }
		]
	},
	forest: {
		id: 'forest',
		category: 'gradients',
		labelKey: 'docs.cover.gradient.forest',
		linear: {
			x1: '0%',
			y1: '0%',
			x2: '100%',
			y2: '100%',
			stops: [
				{ offset: '0%', token: 'success', opacity: 0.34 },
				{ offset: '100%', token: 'info', opacity: 0.22 }
			]
		},
		radials: [
			{ cx: '20%', cy: '80%', rx: '60%', ry: '62%', token: 'success', opacity: 0.44 },
			{ cx: '82%', cy: '20%', rx: '60%', ry: '58%', token: 'teal', opacity: 0.34 }
		]
	},
	plum: {
		id: 'plum',
		category: 'gradients',
		labelKey: 'docs.cover.gradient.plum',
		linear: {
			x1: '0%',
			y1: '0%',
			x2: '100%',
			y2: '100%',
			stops: [
				{ offset: '0%', token: 'violet', opacity: 0.32 },
				{ offset: '100%', token: 'primary', opacity: 0.26 }
			]
		},
		radials: [
			{ cx: '25%', cy: '15%', rx: '66%', ry: '62%', token: 'primary', opacity: 0.42 },
			{ cx: '82%', cy: '85%', rx: '60%', ry: '58%', token: 'violet', opacity: 0.38 }
		]
	},
	aurora: {
		id: 'aurora',
		category: 'gradients',
		labelKey: 'docs.cover.gradient.aurora',
		linear: {
			x1: '0%',
			y1: '10%',
			x2: '100%',
			y2: '90%',
			stops: [
				{ offset: '0%', token: 'info', opacity: 0.26 },
				{ offset: '100%', token: 'violet', opacity: 0.26 }
			]
		},
		radials: [
			{ cx: '15%', cy: '18%', rx: '58%', ry: '62%', token: 'teal', opacity: 0.52 },
			{ cx: '52%', cy: '82%', rx: '56%', ry: '58%', token: 'violet', opacity: 0.44 },
			{ cx: '88%', cy: '22%', rx: '56%', ry: '56%', token: 'pink', opacity: 0.38 }
		]
	},
	sunset: {
		id: 'sunset',
		category: 'gradients',
		labelKey: 'docs.cover.gradient.sunset',
		linear: {
			x1: '0%',
			y1: '0%',
			x2: '100%',
			y2: '100%',
			stops: [
				{ offset: '0%', token: 'orange', opacity: 0.34 },
				{ offset: '100%', token: 'violet', opacity: 0.28 }
			]
		},
		radials: [
			{ cx: '22%', cy: '78%', rx: '60%', ry: '62%', token: 'orange', opacity: 0.52 },
			{ cx: '78%', cy: '18%', rx: '58%', ry: '60%', token: 'pink', opacity: 0.46 }
		]
	},
	lagoon: {
		id: 'lagoon',
		category: 'gradients',
		labelKey: 'docs.cover.gradient.lagoon',
		linear: {
			x1: '0%',
			y1: '0%',
			x2: '100%',
			y2: '100%',
			stops: [
				{ offset: '0%', token: 'teal', opacity: 0.32 },
				{ offset: '100%', token: 'info', opacity: 0.3 }
			]
		},
		radials: [
			{ cx: '18%', cy: '22%', rx: '62%', ry: '60%', token: 'teal', opacity: 0.52 },
			{ cx: '82%', cy: '78%', rx: '60%', ry: '60%', token: 'info', opacity: 0.46 }
		]
	},
	ember: {
		id: 'ember',
		category: 'gradients',
		labelKey: 'docs.cover.gradient.ember',
		linear: {
			x1: '0%',
			y1: '0%',
			x2: '100%',
			y2: '100%',
			stops: [
				{ offset: '0%', token: 'primary', opacity: 0.34 },
				{ offset: '100%', token: 'orange', opacity: 0.26 }
			]
		},
		radials: [
			{ cx: '28%', cy: '82%', rx: '60%', ry: '64%', token: 'danger', opacity: 0.48 },
			{ cx: '80%', cy: '18%', rx: '58%', ry: '58%', token: 'orange', opacity: 0.46 }
		]
	},

	// ---------- Patterns & Textures (6) ----------
	blueprint: {
		id: 'blueprint',
		category: 'patterns',
		labelKey: 'docs.cover.gradient.blueprint',
		baseTint: { token: 'info', opacity: 0.16 },
		radials: [{ cx: '80%', cy: '15%', rx: '72%', ry: '76%', token: 'info', opacity: 0.24 }],
		pattern: { kind: 'blueprint', lineToken: 'info', lineOpacity: 0.24 }
	},
	dots: {
		id: 'dots',
		category: 'patterns',
		labelKey: 'docs.cover.gradient.dots',
		baseTint: { token: 'muted', opacity: 0.75 },
		radials: [{ cx: '15%', cy: '20%', rx: '68%', ry: '66%', token: 'violet', opacity: 0.16 }],
		pattern: { kind: 'dots', dotToken: 'primary', dotOpacity: 0.32 }
	},
	stripes: {
		id: 'stripes',
		category: 'patterns',
		labelKey: 'docs.cover.gradient.stripes',
		baseTint: { token: 'teal', opacity: 0.12 },
		linear: {
			x1: '0%',
			y1: '0%',
			x2: '100%',
			y2: '100%',
			stops: [
				{ offset: '0%', token: 'teal', opacity: 0.18 },
				{ offset: '100%', token: 'info', opacity: 0.16 }
			]
		},
		radials: [],
		pattern: { kind: 'stripes', strokeToken: 'teal', strokeOpacity: 0.22 }
	},
	topo: {
		id: 'topo',
		category: 'patterns',
		labelKey: 'docs.cover.gradient.topo',
		baseTint: { token: 'success', opacity: 0.12 },
		radials: [],
		pattern: {
			kind: 'topo',
			primaryToken: 'success',
			primaryOpacity: 0.22,
			secondaryToken: 'teal',
			secondaryOpacity: 0.2
		}
	},
	mesh: {
		id: 'mesh',
		category: 'patterns',
		labelKey: 'docs.cover.gradient.mesh',
		baseTint: { token: 'violet', opacity: 0.12 },
		linear: {
			x1: '0%',
			y1: '0%',
			x2: '100%',
			y2: '100%',
			stops: [
				{ offset: '0%', token: 'violet', opacity: 0.18 },
				{ offset: '100%', token: 'primary', opacity: 0.16 }
			]
		},
		radials: [],
		pattern: {
			kind: 'mesh',
			primaryToken: 'violet',
			primaryOpacity: 0.16,
			secondaryToken: 'pink',
			secondaryOpacity: 0.16
		}
	},
	prism: {
		id: 'prism',
		category: 'patterns',
		labelKey: 'docs.cover.gradient.prism',
		// SVG has no conic-gradient; layer a multi-stop sweep + soft blooms to evoke Prism.
		linear: {
			x1: '0%',
			y1: '20%',
			x2: '100%',
			y2: '80%',
			stops: [
				{ offset: '0%', token: 'pink', opacity: 0.28 },
				{ offset: '22%', token: 'orange', opacity: 0.24 },
				{ offset: '42%', token: 'warning', opacity: 0.2 },
				{ offset: '62%', token: 'teal', opacity: 0.26 },
				{ offset: '82%', token: 'info', opacity: 0.28 },
				{ offset: '100%', token: 'violet', opacity: 0.28 }
			]
		},
		radials: [
			{ cx: '65%', cy: '45%', rx: '55%', ry: '68%', token: 'violet', opacity: 0.22 },
			{ cx: '25%', cy: '75%', rx: '48%', ry: '58%', token: 'pink', opacity: 0.2 }
		]
	},

	// ---------- Minimal & Tonal Solids (4) ----------
	slate: {
		id: 'slate',
		category: 'minimal',
		labelKey: 'docs.cover.gradient.slate',
		linear: {
			x1: '0%',
			y1: '0%',
			x2: '100%',
			y2: '100%',
			stops: [
				{ offset: '0%', token: 'muted', opacity: 1 },
				{ offset: '100%', token: 'secondary', opacity: 1 }
			]
		},
		radials: [{ cx: '80%', cy: '20%', rx: '64%', ry: '60%', token: 'foreground', opacity: 0.12 }]
	},
	linen: {
		id: 'linen',
		category: 'minimal',
		labelKey: 'docs.cover.gradient.linen',
		baseTint: { token: 'muted', opacity: 0.65 },
		linear: {
			x1: '0%',
			y1: '0%',
			x2: '100%',
			y2: '100%',
			stops: [
				{ offset: '0%', token: 'warning', opacity: 0.12 },
				{ offset: '100%', token: 'orange', opacity: 0.12 }
			]
		},
		radials: [{ cx: '22%', cy: '20%', rx: '60%', ry: '58%', token: 'orange', opacity: 0.16 }]
	},
	sage: {
		id: 'sage',
		category: 'minimal',
		labelKey: 'docs.cover.gradient.sage',
		baseTint: { token: 'muted', opacity: 0.65 },
		linear: {
			x1: '0%',
			y1: '0%',
			x2: '100%',
			y2: '100%',
			stops: [
				{ offset: '0%', token: 'success', opacity: 0.12 },
				{ offset: '100%', token: 'teal', opacity: 0.12 }
			]
		},
		radials: [{ cx: '75%', cy: '78%', rx: '62%', ry: '58%', token: 'success', opacity: 0.16 }]
	},
	midnight: {
		id: 'midnight',
		category: 'minimal',
		labelKey: 'docs.cover.gradient.midnight',
		baseTint: { token: 'secondary', opacity: 0.9 },
		linear: {
			x1: '0%',
			y1: '0%',
			x2: '100%',
			y2: '100%',
			stops: [
				{ offset: '0%', token: 'foreground', opacity: 0.22 },
				{ offset: '100%', token: 'info', opacity: 0.22 }
			]
		},
		radials: [
			{ cx: '72%', cy: '18%', rx: '66%', ry: '62%', token: 'violet', opacity: 0.32 },
			{ cx: '20%', cy: '85%', rx: '56%', ry: '58%', token: 'info', opacity: 0.26 }
		]
	}
}

const COVER_PRESET_ID_SET = new Set<string>(DOC_COVER_GRADIENTS)

export function isMobileCoverPresetId(value: string | null | undefined): value is DocCoverGradient {
	if (!value) return false
	return COVER_PRESET_ID_SET.has(value)
}

export function getMobileCoverPreset(value: string | null | undefined): MobileCoverPreset | null {
	if (!isMobileCoverPresetId(value)) return null
	return MOBILE_COVER_PRESETS[value]
}

export function clampCoverPositionY(positionY: number | null | undefined): number {
	if (typeof positionY !== 'number' || !Number.isFinite(positionY)) return 50
	return Math.max(0, Math.min(100, positionY))
}

/**
 * Computes the vertical offset percentage for a `180%`-tall gradient layer so
 * `positionY` 0/50/100 matches web's `background-size: 100% 180%; background-position-y`.
 * Repeating patterns stay pinned at `0%` so tiles remain unstretched.
 */
export function resolveCoverLayerOffsetPct(positionY: number | null | undefined, isPattern: boolean): number {
	if (isPattern) return 0
	const clamped = clampCoverPositionY(positionY)
	return clamped === 0 ? 0 : -(clamped * 0.8)
}

export function sanitizeSvgIdPrefix(rawId: string): string {
	return rawId.replace(/[^a-zA-Z0-9_-]/g, '') || 'doc-cover'
}

/**
 * Resolve a cover token to a concrete hex color using active Huriro mobile colors
 * plus `@huriro/design-tokens/rn-theme` for extended semantic hues (`teal`, `violet`, `pink`, `orange`).
 */
export function resolveCoverTokenColor(
	token: MobileCoverToken,
	colors: Pick<
		HuriroMobileColors,
		| 'isDark'
		| 'surface'
		| 'foreground'
		| 'surfaceSecondary'
		| 'accent'
		| 'info'
		| 'success'
		| 'warning'
		| 'danger'
	>
): string {
	const themePalette = colors.isDark ? darkTheme.colors : lightTheme.colors
	switch (token) {
		case 'surface':
			return colors.surface
		case 'foreground':
			return colors.foreground
		case 'muted':
			return themePalette['muted'] ?? colors.surfaceSecondary
		case 'secondary':
			return colors.surfaceSecondary
		case 'primary':
			return colors.accent
		case 'info':
			return colors.info
		case 'success':
			return colors.success
		case 'warning':
			return colors.warning
		case 'danger':
			return colors.danger
		case 'teal':
			return themePalette['teal'] ?? colors.info
		case 'violet':
			return themePalette['violet'] ?? colors.accent
		case 'pink':
			return themePalette['pink'] ?? colors.accent
		case 'orange':
			return themePalette['orange'] ?? colors.warning
	}
}

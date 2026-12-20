import type { HuriroMobileColors } from '../../lib/theme'

const NAMED_SWATCHES: Record<string, { readonly light: string; readonly dark: string }> = {
	accent: { light: '#d91f56', dark: '#f43f5e' },
	primary: { light: '#d91f56', dark: '#f43f5e' },
	info: { light: '#008fd6', dark: '#38bdf8' },
	blue: { light: '#2563eb', dark: '#60a5fa' },
	success: { light: '#25984d', dark: '#34d399' },
	green: { light: '#16a34a', dark: '#4ade80' },
	warning: { light: '#dfa11a', dark: '#fbbf24' },
	amber: { light: '#d97706', dark: '#fbbf24' },
	danger: { light: '#d73431', dark: '#f87171' },
	red: { light: '#dc2626', dark: '#f87171' },
	teal: { light: '#0d9488', dark: '#2dd4bf' },
	violet: { light: '#7c3aed', dark: '#a78bfa' },
	purple: { light: '#9333ea', dark: '#c084fc' },
	pink: { light: '#db2777', dark: '#f472b6' },
	orange: { light: '#ea580c', dark: '#fb923c' },
	gray: { light: '#6b7280', dark: '#9ca3af' },
	slate: { light: '#64748b', dark: '#94a3b8' },
	default: { light: '#64748b', dark: '#94a3b8' }
}

/**
 * Resolves a semantic color token (e.g. `teal`, `violet`, `accent`) or raw hex
 * string into a concrete hex color suitable for status dots and label swatches.
 */
export function resolveSwatchColor(raw: string | null | undefined, colors: HuriroMobileColors): string {
	if (!raw) return colors.muted
	const trimmed = raw.trim()
	if (/^#[0-9a-fA-F]{3,8}$/.test(trimmed)) return trimmed
	const entry = NAMED_SWATCHES[trimmed.toLowerCase()]
	if (entry) return colors.isDark ? entry.dark : entry.light
	return colors.muted
}

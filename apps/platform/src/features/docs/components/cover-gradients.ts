import type { DocCoverGradient } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { COVER_PRESETS, getCoverPreset, getCoverStyle } from '@/components/ui/cover-presets'

export interface CoverGradientOption {
	readonly id: DocCoverGradient
	readonly label: () => string
	readonly background: string
	readonly backgroundColor?: string | undefined
	readonly backgroundSize?: string | undefined
}

export const COVER_GRADIENTS: readonly CoverGradientOption[] = COVER_PRESETS.map((preset) => ({
	id: preset.id,
	label: () => t(preset.labelKey),
	background: preset.background,
	...(preset.backgroundColor ? { backgroundColor: preset.backgroundColor } : {}),
	...(preset.backgroundSize ? { backgroundSize: preset.backgroundSize } : {})
}))

export function getCoverGradient(id: string | null | undefined): CoverGradientOption | null {
	const preset = getCoverPreset(id)
	if (!preset) return null
	return {
		id: preset.id,
		label: () => t(preset.labelKey),
		background: preset.background,
		...(preset.backgroundColor ? { backgroundColor: preset.backgroundColor } : {}),
		...(preset.backgroundSize ? { backgroundSize: preset.backgroundSize } : {})
	}
}

export { getCoverStyle }

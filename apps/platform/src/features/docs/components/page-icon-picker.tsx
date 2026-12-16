import { t } from '@huriro/i18n'
import type { ReactNode } from 'react'
import {
	type IconPickerLabels,
	IconPicker as UiIconPicker,
	IconPickerPanel as UiIconPickerPanel
} from '@/components/ui/icon-picker'

function docsIconPickerLabels(): IconPickerLabels {
	return {
		label: t('docs.icon.picker-label'),
		remove: t('docs.icon.remove'),
		customPlaceholder: t('docs.icon.custom-placeholder'),
		save: t('common.save')
	}
}

export interface PageIconPickerProps {
	readonly icon: string | null
	readonly disabled?: boolean | undefined
	readonly onSelect: (icon: string | null) => void
	readonly trigger: ReactNode
}

export interface PageIconPickerPanelProps {
	readonly icon: string | null
	readonly onSelect: (icon: string | null) => void
}

/** Page-scoped wrapper around the shared icon picker with docs catalog labels. */
export function PageIconPickerPanel({ icon, onSelect }: PageIconPickerPanelProps) {
	return <UiIconPickerPanel icon={icon} labels={docsIconPickerLabels()} onSelect={onSelect} />
}

export function PageIconPicker({ icon, disabled = false, onSelect, trigger }: PageIconPickerProps) {
	return (
		<UiIconPicker
			icon={icon}
			disabled={disabled}
			labels={docsIconPickerLabels()}
			onSelect={onSelect}
			trigger={trigger}
			contentClassName="rounded-xl border-border/90 bg-popover/98 p-3 shadow-(--shadow-3) backdrop-blur-md"
		/>
	)
}

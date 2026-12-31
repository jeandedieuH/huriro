import { mt } from '@huriro/i18n/marketing'
import { useEffect, useState } from 'react'

export function PaletteShortcut({ showHint = false }: { readonly showHint?: boolean }) {
	const [shortcut, setShortcut] = useState('Ctrl K')

	// Keep the prerender and initial client render identical.
	useEffect(() => {
		if (/Mac|iPhone|iPad/.test(navigator.platform)) setShortcut('⌘K')
	}, [])

	return showHint ? mt('final-cta.palette-hint', { shortcut }) : <kbd className="font-sans">{shortcut}</kbd>
}

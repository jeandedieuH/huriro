import { lazy, Suspense, useEffect, useState } from 'react'
import { useUiStore } from '@/stores/ui-store'

// Code-split: the palette ships outside the initial bundle (§8.2). This tiny
// eager mount owns the ⌘K/Ctrl+K listener; the heavy chunk loads on first use.
const LazyPalette = lazy(() =>
	import('@/components/command-palette/site-command-palette').then((m) => ({ default: m.SiteCommandPalette }))
)

/** Warm the chunk on hover/focus of the ⌘K chip so first open feels instant. */
export function preloadPalette() {
	void import('@/components/command-palette/site-command-palette')
}

export function PaletteMount() {
	const open = useUiStore((s) => s.paletteOpen)
	const setOpen = useUiStore((s) => s.setPaletteOpen)
	const [everOpened, setEverOpened] = useState(false)

	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
				event.preventDefault()
				setOpen(!useUiStore.getState().paletteOpen)
			}
		}
		window.addEventListener('keydown', onKeyDown)
		return () => window.removeEventListener('keydown', onKeyDown)
	}, [setOpen])

	useEffect(() => {
		if (open) setEverOpened(true)
	}, [open])

	if (!everOpened) return null
	return (
		<Suspense fallback={null}>
			<LazyPalette />
		</Suspense>
	)
}

import { useEffect, useRef } from 'react'

/**
 * IntersectionObserver fallback for `.reveal` — browsers without CSS
 * animation-timeline: view() get the same fade+rise via .reveal-in.
 * Where @supports matches, CSS owns the animation and this is a no-op.
 * Elements animate ONCE (§4.7).
 */
export function useRevealFallback<T extends HTMLElement>() {
	const ref = useRef<T>(null)
	useEffect(() => {
		const el = ref.current
		if (!el) return
		if (CSS.supports?.('animation-timeline: view()')) return
		if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
			el.classList.add('reveal-in')
			return
		}
		const observer = new IntersectionObserver(
			(entries) => {
				for (const entry of entries) {
					if (!entry.isIntersecting) continue
					entry.target.classList.add('reveal-in')
					observer.unobserve(entry.target)
				}
			},
			{ rootMargin: '0px 0px -10% 0px' }
		)
		observer.observe(el)
		return () => observer.disconnect()
	}, [])
	return ref
}

/** Observes every .reveal descendant of a container — one hook per section. */
export function useRevealContainer<T extends HTMLElement>() {
	const ref = useRef<T>(null)
	useEffect(() => {
		const root = ref.current
		if (!root) return
		if (CSS.supports?.('animation-timeline: view()')) return
		if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
			for (const el of root.querySelectorAll('.reveal')) el.classList.add('reveal-in')
			return
		}
		const observer = new IntersectionObserver(
			(entries) => {
				for (const entry of entries) {
					if (!entry.isIntersecting) continue
					entry.target.classList.add('reveal-in')
					observer.unobserve(entry.target)
				}
			},
			{ rootMargin: '0px 0px -10% 0px' }
		)
		for (const el of root.querySelectorAll('.reveal')) observer.observe(el)
		return () => observer.disconnect()
	}, [])
	return ref
}

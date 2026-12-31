import '@testing-library/jest-dom/vitest'
import { configure } from '@testing-library/react'
import { expect } from 'vitest'
import { axe } from 'vitest-axe'

// Vitest 5's jsdom compat shim wraps URL.createObjectURL and throws while
// reading jsdom Blob bytes ("Vitest cannot read the bytes of a jsdom Blob").
// Component tests only need an opaque URL, so provide a deterministic stub.
if (typeof URL !== 'undefined') {
	let objectUrlSequence = 0
	URL.createObjectURL = () => {
		objectUrlSequence += 1
		return `blob:huriro-test-${objectUrlSequence}`
	}
	URL.revokeObjectURL = () => undefined
}

// Full-suite runs spawn one worker per test file; under that CPU contention the
// 1s default async timeout flakes on boot+render flows that pass in isolation.
// 10s keeps waits correctness-driven while tolerating slow parallel workers.
configure({ asyncUtilTimeout: 10_000 })

// jsdom lacks ResizeObserver and pointer-capture APIs required by Radix Select/Checkbox.
if (typeof globalThis.ResizeObserver === 'undefined') {
	globalThis.ResizeObserver = class ResizeObserver {
		observe() {}
		unobserve() {}
		disconnect() {}
	}
}
if (typeof HTMLElement !== 'undefined' && !HTMLElement.prototype.hasPointerCapture) {
	HTMLElement.prototype.hasPointerCapture = () => false
}
if (typeof Element !== 'undefined' && !Element.prototype.scrollIntoView) {
	Element.prototype.scrollIntoView = () => undefined
}

// jsdom has no SVG layout engine. Mermaid only needs deterministic box geometry
// in component tests, so a zero-size box is enough to exercise the upstream renderer.
if (typeof SVGElement !== 'undefined') {
	const svgPrototype = SVGElement.prototype as unknown as { getBBox?: () => DOMRect }
	if (!svgPrototype.getBBox) {
		svgPrototype.getBBox = () =>
			({ x: 0, y: 0, width: 0, height: 0, top: 0, right: 0, bottom: 0, left: 0 }) as DOMRect
	}
}
// jsdom implements no geometry on Range, but ProseMirror's scrollToSelection
// reads getClientRects/getBoundingClientRect when editor commands scroll.
if (typeof Range !== 'undefined' && !Range.prototype.getClientRects) {
	Range.prototype.getClientRects = () => [] as unknown as DOMRectList
	Range.prototype.getBoundingClientRect = () =>
		({ x: 0, y: 0, top: 0, right: 0, bottom: 0, left: 0, width: 0, height: 0 }) as DOMRect
}
// Do not stub document.elementFromPoint globally: returning null makes
// axe-core's elementsFromPoint polyfill return [] and breaks modal detection
// (causing false-positive aria-hidden-focus violations on open Radix dialogs).
// Stub it locally in tests that click inside read-only ProseMirror views.

/** vitest-axe's matcher d.ts is type-only; assert violations directly instead. */
export async function expectNoViolations(container: Element) {
	const results = await axe(container)
	expect(results.violations).toEqual([])
	return results
}

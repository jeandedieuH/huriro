export type ByteRangeResult =
	| { readonly kind: 'none' }
	| { readonly kind: 'unsatisfiable' }
	| { readonly kind: 'partial'; readonly start: number; readonly end: number }

/** Parse a single HTTP `Range: bytes=...` header against a known byte length (RFC 9110). */
export function parseByteRange(rangeHeader: string | null, totalLength: number): ByteRangeResult {
	if (!rangeHeader) return { kind: 'none' }
	const trimmed = rangeHeader.trim()
	if (!trimmed.toLowerCase().startsWith('bytes=')) return { kind: 'none' }

	const spec = trimmed.slice(6).trim()
	// Multi-range requests fall back to full 200 payload rather than multipart encoding.
	if (!spec || spec.includes(',')) return { kind: 'none' }
	if (totalLength <= 0) return { kind: 'unsatisfiable' }

	const match = /^(\d*)-(\d*)$/.exec(spec)
	if (!match) return { kind: 'unsatisfiable' }

	const startStr = match[1] ?? ''
	const endStr = match[2] ?? ''
	if (!startStr && !endStr) return { kind: 'unsatisfiable' }

	// Suffix byte-range: bytes=-N
	if (!startStr) {
		const suffix = Number.parseInt(endStr, 10)
		if (!Number.isFinite(suffix) || suffix <= 0) return { kind: 'unsatisfiable' }
		const start = Math.max(0, totalLength - suffix)
		return { kind: 'partial', start, end: totalLength - 1 }
	}

	const start = Number.parseInt(startStr, 10)
	if (!Number.isFinite(start) || start < 0 || start >= totalLength) {
		return { kind: 'unsatisfiable' }
	}

	if (!endStr) {
		return { kind: 'partial', start, end: totalLength - 1 }
	}

	const rawEnd = Number.parseInt(endStr, 10)
	if (!Number.isFinite(rawEnd) || rawEnd < start) {
		return { kind: 'unsatisfiable' }
	}

	return { kind: 'partial', start, end: Math.min(rawEnd, totalLength - 1) }
}

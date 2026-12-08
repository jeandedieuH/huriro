import type { BoardOp } from '@huriro/contracts'
import {
	applyBoardOps,
	countBoardElements,
	createEmptyBoardState,
	getStickyPaletteEntry,
	listBoardElements,
	STICKY_PALETTE_TOKENS
} from '@huriro/whiteboard'
import * as Y from 'yjs'

export type MobileBoardTool = 'select' | 'pan' | 'sticky' | 'pen' | 'highlighter' | 'comment' | 'react'

export const MOBILE_BOARD_LOCAL_ORIGIN = 'mobile:board-dom'

export function encodeBytesToBase64(bytes: Uint8Array): string {
	let bin = ''
	for (let i = 0; i < bytes.byteLength; i++) {
		bin += String.fromCharCode(bytes[i] ?? 0)
	}
	return btoa(bin)
}

export function decodeBase64ToBytes(b64: string): Uint8Array {
	if (!b64) return new Uint8Array()
	const bin = atob(b64)
	const out = new Uint8Array(bin.length)
	for (let i = 0; i < bin.length; i++) {
		out[i] = bin.charCodeAt(i)
	}
	return out
}

export function clampMobileZoom(zoom: number): number {
	return Math.max(0.2, Math.min(4, zoom))
}

export function resolveStickyColors(
	token: string,
	dark: boolean
): { readonly fill: string; readonly text: string; readonly stroke: string } {
	const entry = getStickyPaletteEntry(token)
	return {
		fill: dark ? entry.darkBg : entry.lightBg,
		text: dark ? entry.darkText : entry.lightText,
		stroke: entry.border
	}
}

/**
 * Hydrates a Y.Doc from a base64 update snapshot (initializing an empty board if empty).
 */
export function hydrateBoardYDoc(doc: Y.Doc, stateBase64?: string | null): void {
	if (stateBase64 && stateBase64.length > 0) {
		const bytes = decodeBase64ToBytes(stateBase64)
		if (bytes.byteLength > 0) {
			Y.applyUpdate(doc, bytes)
			if (countBoardElements(doc) >= 0) return
		}
	}
	if (listBoardElements(doc).length === 0) {
		const empty = createEmptyBoardState()
		Y.applyUpdate(doc, empty.state)
	}
}

export function applyRemoteBoardOps(doc: Y.Doc, ops: readonly BoardOp[], origin = 'mobile:remote'): void {
	applyBoardOps(doc, ops, origin)
}

export const MOBILE_STICKY_COLORS: readonly string[] = STICKY_PALETTE_TOKENS.map((p) => p.token)
export const MOBILE_DEFAULT_STICKY_COLOR = 'sticky-yellow'
export const MOBILE_PEN_COLORS = ['#111827', '#2563eb', '#dc2626', '#16a34a', '#7c3aed', '#d97706'] as const
export const MOBILE_HIGHLIGHTER_COLORS = ['#fde047', '#86efac', '#93c5fd', '#f9a8d4'] as const
export const MOBILE_QUICK_REACTIONS = ['👍', '🎉', '❤️', '🔥', '👀'] as const

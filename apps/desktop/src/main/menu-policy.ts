/**
 * Pure spellcheck locale resolution and context menu builder
 * (desktop-app-plan.md §3.2). Electron-free for unit testing.
 */

export function resolveSpellcheckLanguages(locale: string, availableLanguages: readonly string[]): string[] {
	const trimmed = locale.trim()
	if (!trimmed || availableLanguages.length === 0) return []

	const lower = trimmed.toLowerCase()
	const exact = availableLanguages.find((lang) => lang.toLowerCase() === lower)
	if (exact) return [exact]

	const base = lower.split('-', 1)[0] ?? lower
	if (!base) return []

	const preferred = base === 'en' ? 'en-us' : base === 'fr' ? 'fr-fr' : `${base}-${base}`
	const preferredMatch = availableLanguages.find((lang) => lang.toLowerCase() === preferred)
	if (preferredMatch) return [preferredMatch]

	const prefixMatch = availableLanguages.find(
		(lang) => lang.toLowerCase() === base || lang.toLowerCase().startsWith(`${base}-`)
	)
	return prefixMatch ? [prefixMatch] : []
}

function isAllowedExternalLink(rawUrl: string): boolean {
	try {
		const parsed = new URL(rawUrl)
		return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:'
	} catch {
		return false
	}
}

export type ContextMenuItemSpec =
	| { readonly kind: 'separator' }
	| { readonly kind: 'replace-misspelling'; readonly label: string }
	| { readonly kind: 'role'; readonly role: 'cut' | 'copy' | 'paste' | 'selectAll' }
	| { readonly kind: 'copy-link'; readonly label: string; readonly url: string }
	| { readonly kind: 'open-link'; readonly label: string; readonly url: string }

export interface ContextMenuParamsInput {
	readonly selectionText: string
	readonly isEditable: boolean
	readonly misspelledWord: string
	readonly dictionarySuggestions: readonly string[]
	readonly linkURL: string
	readonly editFlags: {
		readonly canCut: boolean
		readonly canCopy: boolean
		readonly canPaste: boolean
		readonly canSelectAll: boolean
	}
}

export function buildContextMenuSpec(params: ContextMenuParamsInput): ContextMenuItemSpec[] {
	const items: ContextMenuItemSpec[] = []

	if (params.isEditable && params.misspelledWord && params.dictionarySuggestions.length > 0) {
		for (const suggestion of params.dictionarySuggestions.slice(0, 5)) {
			items.push({ kind: 'replace-misspelling', label: suggestion })
		}
		items.push({ kind: 'separator' })
	}

	const hasSelection = params.selectionText.trim().length > 0
	if (params.isEditable || hasSelection) {
		if (params.isEditable && params.editFlags.canCut) items.push({ kind: 'role', role: 'cut' })
		if (params.editFlags.canCopy) items.push({ kind: 'role', role: 'copy' })
		if (params.isEditable && params.editFlags.canPaste) items.push({ kind: 'role', role: 'paste' })
		if (params.editFlags.canSelectAll) items.push({ kind: 'role', role: 'selectAll' })
	}

	if (params.linkURL && isAllowedExternalLink(params.linkURL)) {
		if (items.length > 0 && items.at(-1)?.kind !== 'separator') {
			items.push({ kind: 'separator' })
		}
		items.push({ kind: 'copy-link', label: 'Copy Link', url: params.linkURL })
		items.push({ kind: 'open-link', label: 'Open Link in Browser', url: params.linkURL })
	}

	while (items.at(-1)?.kind === 'separator') items.pop()
	return items
}

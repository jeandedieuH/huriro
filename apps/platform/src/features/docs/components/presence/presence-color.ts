const PRESENCE_PALETTE = [
	'#2563eb',
	'#7c3aed',
	'#db2777',
	'#dc2626',
	'#d97706',
	'#059669',
	'#0891b2',
	'#4f46e5',
	'#9333ea',
	'#e11d48',
	'#0d9488',
	'#ea580c'
] as const

/**
 * Deterministic per-user cursor/avatar 6-digit hex color so every collaborator
 * sees the same color for the same person. TipTap CollaborationCaret requires
 * `#rrggbb` hex values (non-hex values are coerced to transparent).
 */
export function colorForUser(userId: string): string {
	let hash = 0
	for (let i = 0; i < userId.length; i += 1) hash = (hash * 31 + userId.charCodeAt(i)) >>> 0
	return PRESENCE_PALETTE[hash % PRESENCE_PALETTE.length] ?? '#2563eb'
}

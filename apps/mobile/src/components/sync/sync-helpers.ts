/**
 * Formats any conflicting field value into a concise human-readable string
 * for side-by-side comparison cards.
 */
export function formatConflictFieldValue(value: unknown): string {
	if (value === null || value === undefined) return 'Empty'
	if (typeof value === 'boolean') return value ? 'Yes' : 'No'
	if (typeof value === 'string') return value.trim() ? value : 'Empty'
	if (typeof value === 'number') return String(value)
	if (Array.isArray(value)) return value.length > 0 ? value.map(String).join(', ') : 'Empty list'
	try {
		return JSON.stringify(value)
	} catch {
		return String(value)
	}
}

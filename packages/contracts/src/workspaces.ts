/**
 * Workspace wire contract. The slug format is enforced server-side in
 * `CreateWorkspaceBody` (`^[a-z0-9][a-z0-9-]*$`, 2–48 chars); clients derive a
 * candidate from the display name with `slugifyWorkspaceName` so both apps
 * share one derivation rule instead of drifting copies.
 */
import { Type } from 'typebox'

export const WorkspaceSlugPattern = '^[a-z0-9][a-z0-9-]*$'

export const WorkspaceSlug = Type.String({
	minLength: 2,
	maxLength: 48,
	pattern: WorkspaceSlugPattern
})

/** Convert a workspace display name into a valid URL slug candidate. */
export function slugifyWorkspaceName(name: string): string {
	return name
		.toLowerCase()
		.trim()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 48)
}

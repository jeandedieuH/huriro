/**
 * Canonical task web links (§3.6). ONE producer for every surface (search,
 * chat, mail, notifications, assistant, imports) so a task URL is never
 * shaped two ways across the product.
 *
 * Readable keys (ENG-123) get the nested project path; opaque refs (uuid or
 * anything non-key) get the flat fallback with a query param. The workspace
 * id always rides along so a receiver can refuse or switch before resolving.
 */
import { type Static, Type } from 'typebox'

const KEY_PATTERN = /^[A-Z][A-Z0-9]{1,9}-\d+$/

export function isTaskKey(ref: string): boolean {
	return KEY_PATTERN.test(ref)
}

export function taskWebHref(workspaceId: string, ref: string): string {
	const ws = encodeURIComponent(workspaceId)
	const encoded = encodeURIComponent(ref)
	if (isTaskKey(ref)) {
		const projectKey = ref.slice(0, ref.lastIndexOf('-'))
		return `/projects/${encodeURIComponent(projectKey)}/tasks/${encoded}?workspace=${ws}`
	}
	return `/tasks?task=${encoded}&workspace=${ws}`
}

export const TaskDeepLink = Type.Object({
	workspaceId: Type.Union([Type.String(), Type.Null()]),
	ref: Type.String(),
	kind: Type.Union([Type.Literal('key'), Type.Literal('id'), Type.Literal('opaque')]),
	canonicalPath: Type.Union([Type.Literal('project'), Type.Literal('flat')])
})
export type TaskDeepLink = Static<typeof TaskDeepLink>

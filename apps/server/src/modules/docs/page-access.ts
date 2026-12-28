/**
 * Shared Docs page authorization, slug validation, and size guard helpers.
 * Extracted into a leaf module so sub-services never introduce circular imports
 * with `service.ts`.
 */
import type { DocPageDto } from '@huriro/contracts'
import { isAcceptableClientId, type Queryable } from '@huriro/db'
import {
	type AclLevel,
	aclSatisfies,
	type ActorContext as DomainActor,
	requiredAclLevel
} from '@huriro/domain'
import { DOCUMENT_SIZE_MAX_BYTES, DOCUMENT_SIZE_WARN_BYTES } from '@huriro/editor'
import { authorizeChannelCanvasAction } from '../../api/channel-access'
import { HttpError } from '../../api/error'
import { log } from '../../api/observability'
import { resolveResourceAcl } from '../tenancy'
import { authorizeDocPage, canActorDocPage, isAdminDocBypass } from './policy'
import { docSlugExists, getDocPageById } from './repo'
import { getTeamspaceById, getTeamspaceMemberRole } from './repo-wiki'

export function assertValidClientId(id: string | undefined, label: string): void {
	if (id !== undefined && !isAcceptableClientId(id)) {
		throw new HttpError(
			422,
			'validation_failed',
			`Invalid client-supplied ${label}: must be UUIDv7 within ±24h window`
		)
	}
}

export function throwStaleVersion(
	entityLabel: string,
	currentVersion: number,
	yourVersion: number,
	currentEntity: Record<string, unknown>,
	changedFields?: string[]
): never {
	throw new HttpError(409, 'stale_version', `${entityLabel} changed since you loaded it`, undefined, {
		currentVersion,
		yourVersion,
		currentEntity,
		...(changedFields ? { changedFields } : {})
	})
}

const PLACEHOLDER_DOC_SLUG_RE =
	/^(?:untitled(?:-(?:board|page|subpage))?(?:-(?:[0-9a-f]{6,8}|[0-9]+))?|(?:doc|board|sub)-(?:[0-9a-f]{6,8}|[0-9]{10,}))$/

/**
 * Matches auto-generated slugs assigned before a page has a real title
 * (web `buildUniqueSlug`, mobile timestamp slugs, or fallback `untitled`).
 */
export function isPlaceholderDocSlug(slug: string): boolean {
	return PLACEHOLDER_DOC_SLUG_RE.test(slug)
}

export function slugifyDocTitle(title: string): string {
	const slug = title
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 100)
		.replace(/-+$/g, '')
	return slug.length > 0 ? slug : 'untitled'
}

export async function ensureUniqueDocSlug(
	tx: Queryable,
	workspaceId: string,
	requestedSlug: string | undefined,
	title: string,
	pageId: string
): Promise<string> {
	if (requestedSlug !== undefined) {
		const conflict = await docSlugExists(tx, workspaceId, requestedSlug, pageId)
		if (conflict) {
			throw new HttpError(409, 'conflict', `Document slug "${requestedSlug}" is already in use`)
		}
		return requestedSlug
	}
	const base = slugifyDocTitle(title)
	if (!(await docSlugExists(tx, workspaceId, base, pageId))) {
		return base
	}
	for (let i = 2; i <= 20; i++) {
		const candidate = `${base.slice(0, 96)}-${i}`
		if (!(await docSlugExists(tx, workspaceId, candidate, pageId))) {
			return candidate
		}
	}
	return `${base.slice(0, 90)}-${pageId.slice(0, 8)}`
}

export function assertWithinMaxDocSize(bytes: Uint8Array): void {
	if (bytes.byteLength > DOCUMENT_SIZE_MAX_BYTES) {
		throw new HttpError(413, 'doc_too_large', `Document size (${bytes.byteLength} bytes) exceeds 10 MB limit`)
	}
	if (bytes.byteLength > DOCUMENT_SIZE_WARN_BYTES) {
		log.warn({ byteSize: bytes.byteLength }, 'document exceeds 2 MB soft size threshold')
	}
}

function teamspaceRoleToAcl(role: 'owner' | 'member' | 'viewer' | null): AclLevel | null {
	if (role === 'owner') return 'manage'
	if (role === 'member') return 'write'
	if (role === 'viewer') return 'read'
	return null
}

function higherAcl(a: AclLevel | null, b: AclLevel | null): AclLevel | null {
	if (!a) return b
	if (!b) return a
	return aclSatisfies(a, b) ? a : b
}

/**
 * Teamspaces are a container boundary around their page tree. Open teamspaces
 * give workspace members read access by default, while edit access requires
 * membership or an explicit write grant. Closed/private teamspaces start from
 * no non-member access; private teamspaces require container access before page
 * ACLs may elevate it.
 */
export async function assertTeamspaceContentAccessIfApplicable(
	tx: Queryable,
	actor: DomainActor,
	page: DocPageDto,
	explicitPageAcl: AclLevel | null,
	action: 'doc.read' | 'doc.comment' | 'doc.write' | 'doc.share' | 'doc.verify' | 'doc.publish'
): Promise<{ readonly isTeamspaceScoped: boolean; readonly effectiveAcl: AclLevel | null }> {
	if (!page.teamspaceId) return { isTeamspaceScoped: false, effectiveAcl: null }
	if (isAdminDocBypass(actor)) return { isTeamspaceScoped: false, effectiveAcl: null }

	const teamspace = await getTeamspaceById(tx, actor.workspaceId, page.teamspaceId)
	if (!teamspace) return { isTeamspaceScoped: false, effectiveAcl: null }

	const [memberRole, tsAcl] = await Promise.all([
		getTeamspaceMemberRole(tx, actor.workspaceId, teamspace.id, actor.userId),
		resolveResourceAcl(tx, {
			workspaceId: actor.workspaceId,
			resourceType: 'teamspace',
			resourceId: teamspace.id,
			userId: actor.userId
		})
	])
	const containerAcl = higherAcl(teamspaceRoleToAcl(memberRole), tsAcl)
	if (teamspace.visibility === 'private' && containerAcl === null) {
		throw new HttpError(403, 'resource_private', 'Private teamspace document access denied')
	}

	// Open means readable and joinable, not implicitly editable. Explicit page
	// ACLs can intentionally elevate access in open/closed teamspaces; in private
	// teamspaces they can elevate an existing member but cannot admit outsiders.
	const defaultAcl = teamspace.visibility === 'open' ? ('read' as const) : null
	const effectiveAcl = higherAcl(higherAcl(defaultAcl, containerAcl), explicitPageAcl)
	const required = requiredAclLevel(action)
	if (effectiveAcl === null || !aclSatisfies(effectiveAcl, required)) {
		throw new HttpError(403, 'resource_private', 'Restricted teamspace document access denied')
	}
	return { isTeamspaceScoped: true, effectiveAcl }
}

export async function authorizeWorkspaceDocAction(
	tx: Queryable,
	actor: DomainActor,
	action: 'doc.read' | 'doc.write'
): Promise<void> {
	await authorizeDocPage(tx, actor, action, { id: actor.workspaceId, visibility: 'workspace' }, null)
}

export async function authorizeLoadedDocPage(
	tx: Queryable,
	actor: DomainActor,
	page: DocPageDto,
	action: 'doc.read' | 'doc.comment' | 'doc.write' | 'doc.share' | 'doc.verify' | 'doc.publish'
): Promise<{
	readonly page: DocPageDto
	readonly canWrite: boolean
	readonly canComment: boolean
	readonly canShare: boolean
	readonly canVerify: boolean
	readonly canPublish: boolean
}> {
	if (page.archivedAt !== null) {
		throw new HttpError(404, 'not_found', 'Document page not found')
	}
	if (page.canvasChannelId) {
		const canvasAccess = await authorizeChannelCanvasAction(tx, actor, page.canvasChannelId, action, {
			isLocked: page.isLocked ?? false
		})
		return {
			page,
			canWrite: canvasAccess.canWrite,
			canComment: canvasAccess.canWrite,
			canShare: false,
			canVerify: canvasAccess.canVerify,
			canPublish: false
		}
	}
	const acl = await resolveResourceAcl(tx, {
		workspaceId: actor.workspaceId,
		resourceType: 'doc_page',
		resourceId: page.id,
		userId: actor.userId
	})
	const teamspaceAccess = await assertTeamspaceContentAccessIfApplicable(tx, actor, page, acl, action)
	await authorizeDocPage(tx, actor, action, page, acl)

	// Inside a teamspace, workspace-wide page visibility no longer
	// decides capabilities on its own: the teamspace role/ACL is the container
	// permission, with deliberate page ACLs able to elevate access.
	const canPerform = (
		capability: 'doc.comment' | 'doc.write' | 'doc.share' | 'doc.verify' | 'doc.publish'
	): boolean => {
		if (!canActorDocPage(actor, capability, page, acl)) return false
		if (!teamspaceAccess.isTeamspaceScoped) return true
		return (
			teamspaceAccess.effectiveAcl !== null &&
			aclSatisfies(teamspaceAccess.effectiveAcl, requiredAclLevel(capability))
		)
	}
	const canWriteAcl = canPerform('doc.write')
	return {
		page,
		canWrite: canWriteAcl && !(page.isLocked ?? false),
		canComment: canPerform('doc.comment'),
		canShare: canPerform('doc.share'),
		canVerify: canPerform('doc.verify'),
		canPublish: canPerform('doc.publish')
	}
}

export async function requireDocPageAccess(
	tx: Queryable,
	actor: DomainActor,
	pageId: string,
	action: 'doc.read' | 'doc.comment' | 'doc.write' | 'doc.share' | 'doc.verify' | 'doc.publish'
): Promise<{
	readonly page: DocPageDto
	readonly canWrite: boolean
	readonly canComment: boolean
	readonly canShare: boolean
	readonly canVerify: boolean
	readonly canPublish: boolean
}> {
	const page = await getDocPageById(tx, actor.workspaceId, pageId, actor.userId)
	if (!page || page.archivedAt !== null) {
		throw new HttpError(404, 'not_found', 'Document page not found')
	}
	return authorizeLoadedDocPage(tx, actor, page, action)
}

export function assertPageUnlocked(page: DocPageDto): void {
	if (page.isLocked) {
		throw new HttpError(409, 'doc_locked', 'Document is locked and cannot be edited')
	}
}

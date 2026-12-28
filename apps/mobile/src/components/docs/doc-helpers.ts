import type { DocPageDetailDto, DocPageDto } from '@huriro/contracts'

export {
	buildDocTree,
	type DocTreeNode,
	extractMarkdownHeadings,
	type MarkdownTocHeading,
	type VerificationBadgeMeta,
	verificationBadgeMeta
} from '@huriro/sync-client'

function isNewerTimestamp(nextIso: string, prevIso: string): boolean {
	const nextMs = Date.parse(nextIso)
	const prevMs = Date.parse(prevIso)
	if (Number.isFinite(nextMs) && Number.isFinite(prevMs)) {
		return nextMs > prevMs
	}
	return nextIso > prevIso
}

/**
 * Merges a synced `DocPageDto` replica row into the loaded page detail without
 * replacing `stateBase64`, comments, or suggestions — preventing doc and
 * whiteboard screens from reloading when edits bump `doc_pages.updated_at`.
 */
export function mergeSyncedDocPage(
	prev: DocPageDetailDto | null,
	replicaPage: DocPageDto | null
): DocPageDetailDto | null {
	if (!prev || !replicaPage || prev.page.id !== replicaPage.id || prev.page === replicaPage) {
		return prev
	}
	if (replicaPage.version < prev.page.version) {
		return prev
	}
	if (
		replicaPage.version === prev.page.version &&
		!isNewerTimestamp(replicaPage.updatedAt, prev.page.updatedAt)
	) {
		return prev
	}
	return { ...prev, page: replicaPage }
}

import { normalizeProseMirrorDocument, plainTextToProseMirrorDocument } from '@huriro/editor'
import { HttpError } from '../../api/error'

export interface IssueDescriptionWrite {
	readonly description: unknown | null
	readonly descriptionText: string
}

export interface IssueDescriptionInput {
	readonly description?: unknown | null | undefined
	readonly descriptionText?: string | undefined
}

/**
 * Keep the rich document and searchable plain-text projection coherent.
 * `description` is the rich source of truth when present; text-only clients may
 * still write `descriptionText`, which replaces a rich document with an
 * equivalent plain document rather than leaving the two representations stale.
 */
export function resolveIssueDescriptionWrite(
	input: IssueDescriptionInput,
	current?: IssueDescriptionWrite
): IssueDescriptionWrite {
	if (input.description !== undefined) {
		if (input.description === null) return { description: null, descriptionText: '' }
		const normalized = normalizeProseMirrorDocument(input.description)
		if (!normalized) {
			throw new HttpError(422, 'validation_failed', 'Description must be a valid rich-text document')
		}
		const serializedBytes = new TextEncoder().encode(JSON.stringify(normalized.document)).length
		if (normalized.plainText.length > 50_000 || serializedBytes > 100_000) {
			throw new HttpError(422, 'validation_failed', 'Description is too large')
		}
		return { description: normalized.document, descriptionText: normalized.plainText }
	}

	if (input.descriptionText !== undefined) {
		const descriptionText = input.descriptionText
		return {
			description: current?.description ? plainTextToProseMirrorDocument(descriptionText) : null,
			descriptionText
		}
	}

	return current ?? { description: null, descriptionText: '' }
}

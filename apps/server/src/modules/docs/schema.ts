import { DocExportFormat } from '@huriro/contracts'
import { Type } from 'typebox'

export {
	AddTeamspaceMemberBody,
	BoardOpsBody,
	BoardVoteSessionActionBody,
	BookmarkUnfurlBody,
	CastBoardVoteBody,
	ConvertBoardStickiesBody,
	CreateBoardVoteSessionBody,
	CreateDocCommentBody,
	CreateDocPageBody,
	CreateDocVersionBody,
	CreateSyncedBlockBody,
	CreateTeamspaceBody,
	DecideAllSuggestionsBody,
	DecideDocSuggestionBody,
	DocAppendBody,
	DocButtonTriggerBody,
	DocExportFormat,
	DocImportMarkdownBody,
	DuplicateDocPageBody,
	MoveDocPageBody,
	ProposeDocSuggestionBody,
	ResolveDocCommentBody,
	RestoreDocVersionBody,
	SetDocVerificationBody,
	SplitDocPageBody,
	UpdateDocCommentBody,
	UpdateDocContentBody,
	UpdateDocPageBody,
	UpdateSyncedBlockBody,
	UpdateTeamspaceBody,
	UpsertDocPublicShareBody
} from '@huriro/contracts'

export const PageIdParam = Type.Object({
	id: Type.String({ format: 'uuid' })
})

/** GET /docs/:id only — permits the `<uuid>.md` representation suffix (§13.1b). */
export const PageGetParam = Type.Object({
	id: Type.String({ minLength: 1, maxLength: 163 })
})

export const PageSlugParam = Type.Object({
	slug: Type.String({ minLength: 1, maxLength: 160 })
})

export const ListPagesQuery = Type.Object({
	includeArchived: Type.Optional(Type.Boolean()),
	includeTemplates: Type.Optional(Type.Boolean()),
	parentId: Type.Optional(Type.String({ format: 'uuid' })),
	teamspaceId: Type.Optional(Type.String({ format: 'uuid' }))
})

export const VersionDetailParam = Type.Object({
	id: Type.String({ format: 'uuid' }),
	versionId: Type.String({ format: 'uuid' })
})

export const CommentParam = Type.Object({
	id: Type.String({ format: 'uuid' }),
	commentId: Type.String({ format: 'uuid' })
})

export const BoardVoteSessionParam = Type.Object({
	id: Type.String({ format: 'uuid' }),
	sessionId: Type.String({ format: 'uuid' })
})

export const BoardVoteElementParam = Type.Object({
	id: Type.String({ format: 'uuid' }),
	sessionId: Type.String({ format: 'uuid' }),
	elementId: Type.String({ minLength: 1, maxLength: 128 })
})

export const ExportDocQuery = Type.Object({
	format: Type.Optional(DocExportFormat),
	includeChildren: Type.Optional(Type.Boolean()),
	includeAssets: Type.Optional(Type.Boolean())
})

export const TeamspaceIdParam = Type.Object({
	id: Type.String({ format: 'uuid' })
})

export const TeamspaceMemberParam = Type.Object({
	id: Type.String({ format: 'uuid' }),
	userId: Type.String({ format: 'uuid' })
})

export const SyncedBlockIdParam = Type.Object({
	id: Type.String({ format: 'uuid' })
})

export const SuggestionGroupParam = Type.Object({
	id: Type.String({ format: 'uuid' }),
	groupId: Type.String({ minLength: 1, maxLength: 80 })
})

export const PublicDocParam = Type.Object({
	workspaceSlug: Type.String({ minLength: 1, maxLength: 80 }),
	publicSlug: Type.String({ minLength: 1, maxLength: 163 })
})

export const PublicDocAssetParam = Type.Object({
	workspaceSlug: Type.String({ minLength: 1, maxLength: 80 }),
	publicSlug: Type.String({ minLength: 1, maxLength: 163 }),
	fileId: Type.String({ format: 'uuid' })
})

export const PublicWorkspaceParam = Type.Object({
	workspaceSlug: Type.String({ minLength: 1, maxLength: 80 })
})

export const PublicDocUnlockBody = Type.Object({
	password: Type.String({ minLength: 1, maxLength: 128 })
})

export const OptionalVersionQuery = Type.Object({
	version: Type.Optional(Type.Integer({ minimum: 1 }))
})

export const BoardSvgExportQuery = Type.Object({
	dark: Type.Optional(Type.String()),
	frameId: Type.Optional(Type.String()),
	transparent: Type.Optional(Type.String())
})

export const BoardCardsQuery = Type.Object({
	ids: Type.String({ minLength: 1, maxLength: 12000 })
})

export const UndoStickyConversionBody = Type.Object({
	undoToken: Type.String({ minLength: 20, maxLength: 200_000 })
})

export const BoardPdfHtmlExportQuery = Type.Object({
	dark: Type.Optional(Type.String()),
	autoPrint: Type.Optional(Type.String())
})

export const BoardGhostProposalParam = Type.Object({
	id: Type.String({ format: 'uuid' }),
	proposalId: Type.String({ minLength: 1, maxLength: 128 })
})

export const BoardGhostAcceptQuery = Type.Object({
	appliedLocally: Type.Optional(Type.String())
})

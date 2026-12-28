import { type Static, Type } from 'typebox'

export const DocPageKind = Type.Union([Type.Literal('doc'), Type.Literal('whiteboard')])
export type DocPageKind = Static<typeof DocPageKind>

export const WHITEBOARD_FLAG_KEYS = [
	'whiteboards',
	'whiteboards_meetings',
	'whiteboards_ai',
	'whiteboards_import'
] as const

export const WhiteboardFlagKey = Type.Union([
	Type.Literal('whiteboards'),
	Type.Literal('whiteboards_meetings'),
	Type.Literal('whiteboards_ai'),
	Type.Literal('whiteboards_import')
])
export type WhiteboardFlagKey = Static<typeof WhiteboardFlagKey>

export const BoardBackgroundKind = Type.Union([
	Type.Literal('dots'),
	Type.Literal('grid'),
	Type.Literal('none')
])
export type BoardBackgroundKind = Static<typeof BoardBackgroundKind>

export const BoardElementType = Type.Union([
	Type.Literal('shape'),
	Type.Literal('sticky'),
	Type.Literal('text'),
	Type.Literal('frame'),
	Type.Literal('connector'),
	Type.Literal('stroke'),
	Type.Literal('image'),
	Type.Literal('entity_card'),
	Type.Literal('bookmark'),
	Type.Literal('embed')
])
export type BoardElementType = Static<typeof BoardElementType>

export const BoardShapeKind = Type.Union([
	Type.Literal('rectangle'),
	Type.Literal('rounded'),
	Type.Literal('ellipse'),
	Type.Literal('diamond'),
	Type.Literal('triangle'),
	Type.Literal('hexagon'),
	Type.Literal('parallelogram'),
	Type.Literal('cylinder'),
	Type.Literal('star'),
	Type.Literal('cloud'),
	Type.Literal('arrow-left'),
	Type.Literal('arrow-right'),
	Type.Literal('speech')
])
export type BoardShapeKind = Static<typeof BoardShapeKind>

export const BoardStickySize = Type.Union([Type.Literal('s'), Type.Literal('m'), Type.Literal('l')])
export type BoardStickySize = Static<typeof BoardStickySize>

export const BoardConnectorRoute = Type.Union([
	Type.Literal('straight'),
	Type.Literal('elbow'),
	Type.Literal('curve')
])
export type BoardConnectorRoute = Static<typeof BoardConnectorRoute>

export const BoardArrowhead = Type.Union([
	Type.Literal('none'),
	Type.Literal('arrow'),
	Type.Literal('triangle'),
	Type.Literal('dot'),
	Type.Literal('diamond')
])
export type BoardArrowhead = Static<typeof BoardArrowhead>

export const BoardStrokeTool = Type.Union([Type.Literal('pen'), Type.Literal('highlighter')])
export type BoardStrokeTool = Static<typeof BoardStrokeTool>

export const BoardElementStyle = Type.Object({
	fill: Type.Optional(Type.String({ maxLength: 64 })),
	stroke: Type.Optional(Type.String({ maxLength: 64 })),
	strokeWidth: Type.Optional(Type.Number({ minimum: 0, maximum: 64 })),
	opacity: Type.Optional(Type.Number({ minimum: 0, maximum: 1 })),
	fontSize: Type.Optional(Type.Number({ minimum: 8, maximum: 200 })),
	textColor: Type.Optional(Type.String({ maxLength: 64 })),
	textAlign: Type.Optional(Type.Union([Type.Literal('left'), Type.Literal('center'), Type.Literal('right')]))
})
export type BoardElementStyle = Static<typeof BoardElementStyle>

export const BoardConnectorPointEnd = Type.Object({
	x: Type.Number(),
	y: Type.Number()
})
export type BoardConnectorPointEnd = Static<typeof BoardConnectorPointEnd>

export const BoardConnectorBoundEnd = Type.Object({
	elementId: Type.String({ minLength: 1, maxLength: 128 }),
	anchor: Type.Object({
		x: Type.Number({ minimum: 0, maximum: 1 }),
		y: Type.Number({ minimum: 0, maximum: 1 })
	}),
	gap: Type.Optional(Type.Number({ minimum: 0, maximum: 64 }))
})
export type BoardConnectorBoundEnd = Static<typeof BoardConnectorBoundEnd>

export const BoardConnectorEnd = Type.Union([BoardConnectorBoundEnd, BoardConnectorPointEnd])
export type BoardConnectorEnd = Static<typeof BoardConnectorEnd>

export const BoardMetaDto = Type.Object({
	schemaVersion: Type.Integer({ minimum: 1 }),
	background: BoardBackgroundKind,
	gridSize: Type.Number({ minimum: 4, maximum: 256 }),
	defaultStyle: Type.Optional(BoardElementStyle),
	createdFromTemplate: Type.Optional(Type.String({ maxLength: 128 }))
})
export type BoardMetaDto = Static<typeof BoardMetaDto>

const BoardElementCommonProps = {
	id: Type.String({ minLength: 1, maxLength: 128 }),
	x: Type.Number(),
	y: Type.Number(),
	w: Type.Number({ minimum: 0 }),
	h: Type.Number({ minimum: 0 }),
	rotation: Type.Number(),
	z: Type.String({ minLength: 1, maxLength: 128 }),
	parentId: Type.Union([Type.String({ minLength: 1, maxLength: 128 }), Type.Null()]),
	groupIds: Type.Array(Type.String({ minLength: 1, maxLength: 128 })),
	locked: Type.Boolean(),
	style: BoardElementStyle,
	createdBy: Type.String({ maxLength: 128 }),
	createdAt: Type.Number()
}

export const BoardShapeElementDto = Type.Object({
	...BoardElementCommonProps,
	type: Type.Literal('shape'),
	shape: BoardShapeKind
})
export type BoardShapeElementDto = Static<typeof BoardShapeElementDto>

export const BoardStickyElementDto = Type.Object({
	...BoardElementCommonProps,
	type: Type.Literal('sticky'),
	colorToken: Type.String({ minLength: 1, maxLength: 64 }),
	sizePreset: BoardStickySize,
	author: Type.Optional(Type.String({ maxLength: 128 }))
})
export type BoardStickyElementDto = Static<typeof BoardStickyElementDto>

export const BoardTextElementDto = Type.Object({
	...BoardElementCommonProps,
	type: Type.Literal('text'),
	autoWidth: Type.Boolean()
})
export type BoardTextElementDto = Static<typeof BoardTextElementDto>

export const BoardFrameElementDto = Type.Object({
	...BoardElementCommonProps,
	type: Type.Literal('frame'),
	title: Type.String({ maxLength: 200 }),
	clipChildren: Type.Boolean()
})
export type BoardFrameElementDto = Static<typeof BoardFrameElementDto>

export const BoardConnectorElementDto = Type.Object({
	...BoardElementCommonProps,
	type: Type.Literal('connector'),
	start: BoardConnectorEnd,
	end: BoardConnectorEnd,
	route: BoardConnectorRoute,
	startArrow: BoardArrowhead,
	endArrow: BoardArrowhead
})
export type BoardConnectorElementDto = Static<typeof BoardConnectorElementDto>

export const BoardStrokeElementDto = Type.Object({
	...BoardElementCommonProps,
	type: Type.Literal('stroke'),
	tool: BoardStrokeTool,
	color: Type.String({ minLength: 1, maxLength: 64 }),
	width: Type.Number({ minimum: 1, maximum: 64 }),
	/** Base64-encoded delta-quantized stroke points for wire/JSON transport (stored as Uint8Array in Y.Doc). */
	pointsBase64: Type.String()
})
export type BoardStrokeElementDto = Static<typeof BoardStrokeElementDto>

export const BoardImageElementDto = Type.Object({
	...BoardElementCommonProps,
	type: Type.Literal('image'),
	fileId: Type.String({ format: 'uuid' }),
	naturalWidth: Type.Number({ minimum: 1 }),
	naturalHeight: Type.Number({ minimum: 1 }),
	crop: Type.Optional(
		Type.Object({
			x: Type.Number(),
			y: Type.Number(),
			w: Type.Number({ minimum: 0 }),
			h: Type.Number({ minimum: 0 })
		})
	)
})
export type BoardImageElementDto = Static<typeof BoardImageElementDto>

export const BoardEntityCardElementDto = Type.Object({
	...BoardElementCommonProps,
	type: Type.Literal('entity_card'),
	entityType: Type.String({ minLength: 1, maxLength: 64 }),
	entityId: Type.String({ format: 'uuid' })
})
export type BoardEntityCardElementDto = Static<typeof BoardEntityCardElementDto>

export const BoardBookmarkElementDto = Type.Object({
	...BoardElementCommonProps,
	type: Type.Literal('bookmark'),
	url: Type.String({ minLength: 1, maxLength: 2048 })
})
export type BoardBookmarkElementDto = Static<typeof BoardBookmarkElementDto>

export const BoardEmbedElementDto = Type.Object({
	...BoardElementCommonProps,
	type: Type.Literal('embed'),
	pageId: Type.String({ format: 'uuid' })
})
export type BoardEmbedElementDto = Static<typeof BoardEmbedElementDto>

export const BoardElementDto = Type.Union([
	BoardShapeElementDto,
	BoardStickyElementDto,
	BoardTextElementDto,
	BoardFrameElementDto,
	BoardConnectorElementDto,
	BoardStrokeElementDto,
	BoardImageElementDto,
	BoardEntityCardElementDto,
	BoardBookmarkElementDto,
	BoardEmbedElementDto
])
export type BoardElementDto = Static<typeof BoardElementDto>

export const BoardCommentAnchorKind = Type.Union([Type.Literal('text'), Type.Literal('board')])
export type BoardCommentAnchorKind = Static<typeof BoardCommentAnchorKind>

export const BoardOp = Type.Union([
	Type.Object({
		op: Type.Literal('create'),
		element: Type.Record(Type.String(), Type.Unknown()),
		text: Type.Optional(Type.String({ maxLength: 20_000 }))
	}),
	Type.Object({
		op: Type.Literal('update'),
		id: Type.String({ minLength: 1, maxLength: 128 }),
		patch: Type.Record(Type.String(), Type.Unknown()),
		text: Type.Optional(Type.String({ maxLength: 20_000 }))
	}),
	Type.Object({
		op: Type.Literal('delete'),
		ids: Type.Array(Type.String({ minLength: 1, maxLength: 128 }), { minItems: 1, maxItems: 1000 })
	}),
	Type.Object({
		op: Type.Literal('move'),
		moves: Type.Array(
			Type.Object({
				id: Type.String({ minLength: 1, maxLength: 128 }),
				x: Type.Number(),
				y: Type.Number(),
				parentId: Type.Optional(Type.Union([Type.String({ minLength: 1, maxLength: 128 }), Type.Null()]))
			}),
			{ minItems: 1, maxItems: 1000 }
		)
	}),
	Type.Object({
		op: Type.Literal('reorder'),
		id: Type.String({ minLength: 1, maxLength: 128 }),
		beforeId: Type.Optional(Type.Union([Type.String({ minLength: 1, maxLength: 128 }), Type.Null()])),
		afterId: Type.Optional(Type.Union([Type.String({ minLength: 1, maxLength: 128 }), Type.Null()]))
	}),
	Type.Object({
		op: Type.Literal('group'),
		ids: Type.Array(Type.String({ minLength: 1, maxLength: 128 }), { minItems: 2, maxItems: 1000 }),
		groupId: Type.Optional(Type.String({ minLength: 1, maxLength: 128 }))
	}),
	Type.Object({
		op: Type.Literal('ungroup'),
		ids: Type.Array(Type.String({ minLength: 1, maxLength: 128 }), { minItems: 1, maxItems: 1000 })
	}),
	Type.Object({
		op: Type.Literal('set_meta'),
		patch: Type.Partial(BoardMetaDto)
	})
])
export type BoardOp = Static<typeof BoardOp>

export const CreateWhiteboardBody = Type.Object({
	id: Type.Optional(Type.String({ format: 'uuid' })),
	parentId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	teamspaceId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	title: Type.String({ minLength: 1, maxLength: 200 }),
	slug: Type.Optional(Type.String({ pattern: '^[a-z0-9][a-z0-9-]{0,118}[a-z0-9]$|^[a-z0-9]$' })),
	icon: Type.Optional(Type.Union([Type.String({ maxLength: 32 }), Type.Null()])),
	visibility: Type.Optional(Type.Union([Type.Literal('workspace'), Type.Literal('private')])),
	background: Type.Optional(BoardBackgroundKind),
	templateId: Type.Optional(Type.String({ minLength: 1, maxLength: 100 })),
	includeSampleContent: Type.Optional(Type.Boolean()),
	position: Type.Optional(Type.String({ minLength: 1, maxLength: 64 }))
})
export type CreateWhiteboardBody = Static<typeof CreateWhiteboardBody>

export const BoardLiveTransform = Type.Object({
	x: Type.Number(),
	y: Type.Number(),
	w: Type.Optional(Type.Number()),
	h: Type.Optional(Type.Number()),
	rotation: Type.Optional(Type.Number())
})
export type BoardLiveTransform = Static<typeof BoardLiveTransform>

export const BoardAwarenessState = Type.Object({
	user: Type.Object({
		id: Type.String(),
		name: Type.String(),
		color: Type.String()
	}),
	cursor: Type.Union([
		Type.Object({
			x: Type.Number(),
			y: Type.Number()
		}),
		Type.Null()
	]),
	selection: Type.Array(Type.String()),
	viewport: Type.Object({
		x: Type.Number(),
		y: Type.Number(),
		zoom: Type.Number(),
		width: Type.Optional(Type.Number({ minimum: 1 })),
		height: Type.Optional(Type.Number({ minimum: 1 }))
	}),
	tool: Type.String(),
	liveTransforms: Type.Optional(Type.Record(Type.String(), BoardLiveTransform)),
	liveStroke: Type.Optional(
		Type.Object({
			tool: BoardStrokeTool,
			color: Type.String(),
			width: Type.Number(),
			points: Type.Array(Type.Tuple([Type.Number(), Type.Number(), Type.Number()]))
		})
	),
	laser: Type.Optional(Type.Array(Type.Tuple([Type.Number(), Type.Number()]))),
	reaction: Type.Optional(
		Type.Object({
			emoji: Type.String({ minLength: 1, maxLength: 16 }),
			x: Type.Number(),
			y: Type.Number(),
			at: Type.Number()
		})
	),
	editingElementId: Type.Optional(Type.Union([Type.String(), Type.Null()]))
})
export type BoardAwarenessState = Static<typeof BoardAwarenessState>

// ---- W3 integration contracts (whiteboard-plan sec. 5.2, sec. 8) ----

export const BoardEntityRef = Type.Object({
	entityType: Type.String({ minLength: 1, maxLength: 64 }),
	entityId: Type.String({ format: 'uuid' })
})
export type BoardEntityRef = Static<typeof BoardEntityRef>

export const BoardCardDto = Type.Object({
	entityType: Type.String({ minLength: 1, maxLength: 64 }),
	entityId: Type.String({ format: 'uuid' }),
	visible: Type.Boolean(),
	title: Type.Optional(Type.Union([Type.String(), Type.Null()])),
	subtitle: Type.Optional(Type.Union([Type.String(), Type.Null()])),
	status: Type.Optional(
		Type.Object({
			kind: Type.String(),
			label: Type.String()
		})
	),
	deepLink: Type.Optional(Type.Union([Type.String(), Type.Null()])),
	updatedAt: Type.Optional(Type.Union([Type.String(), Type.Null()]))
})
export type BoardCardDto = Static<typeof BoardCardDto>

export const BoardCardsResponse = Type.Object({
	data: Type.Array(BoardCardDto)
})
export type BoardCardsResponse = Static<typeof BoardCardsResponse>

export const BoardOpsBody = Type.Object({
	ops: Type.Array(BoardOp, { minItems: 1, maxItems: 1000 }),
	clientOpId: Type.Optional(Type.String({ minLength: 1, maxLength: 128 }))
})
export type BoardOpsBody = Static<typeof BoardOpsBody>

export const ConvertBoardStickiesBody = Type.Object({
	elementIds: Type.Array(Type.String({ minLength: 1, maxLength: 128 }), { minItems: 1, maxItems: 200 }),
	projectId: Type.String({ format: 'uuid' }),
	statusId: Type.Optional(Type.String({ format: 'uuid' })),
	priority: Type.Optional(Type.Integer({ minimum: 0, maximum: 4 })),
	assigneeId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	undoable: Type.Optional(Type.Boolean())
})
export type ConvertBoardStickiesBody = Static<typeof ConvertBoardStickiesBody>

export const ConvertedBoardStickyDto = Type.Object({
	elementId: Type.String(),
	taskId: Type.String({ format: 'uuid' }),
	identifier: Type.String(),
	title: Type.String()
})
export type ConvertedBoardStickyDto = Static<typeof ConvertedBoardStickyDto>

export const ConvertBoardStickiesResponse = Type.Object({
	converted: Type.Array(ConvertedBoardStickyDto),
	taskIds: Type.Array(Type.String({ format: 'uuid' })),
	undoToken: Type.String(),
	undoWindowMs: Type.Integer({ minimum: 0 })
})
export type ConvertBoardStickiesResponse = Static<typeof ConvertBoardStickiesResponse>

// ---- W4 facilitation contracts (whiteboard-plan sec. 18) ----

export const BoardVoteSessionStatus = Type.Union([
	Type.Literal('open'),
	Type.Literal('revealed'),
	Type.Literal('closed')
])
export type BoardVoteSessionStatus = Static<typeof BoardVoteSessionStatus>

export const BoardVoteDto = Type.Object({
	elementId: Type.String({ minLength: 1, maxLength: 128 }),
	voterId: Type.String({ format: 'uuid' }),
	createdAt: Type.String()
})
export type BoardVoteDto = Static<typeof BoardVoteDto>

export const BoardVoteResultDto = Type.Object({
	elementId: Type.String({ minLength: 1, maxLength: 128 }),
	voteCount: Type.Integer({ minimum: 0 }),
	/** Null when the session is anonymous; otherwise voter ids are revealed only after reveal. */
	voterIds: Type.Union([Type.Array(Type.String({ format: 'uuid' })), Type.Null()])
})
export type BoardVoteResultDto = Static<typeof BoardVoteResultDto>

export const BoardVoteSessionDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	pageId: Type.String({ format: 'uuid' }),
	title: Type.String(),
	votesPerUser: Type.Integer({ minimum: 1, maximum: 100 }),
	anonymous: Type.Boolean(),
	status: BoardVoteSessionStatus,
	frameElementId: Type.Union([Type.String(), Type.Null()]),
	createdBy: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	createdAt: Type.String(),
	revealedAt: Type.Union([Type.String(), Type.Null()]),
	closedAt: Type.Union([Type.String(), Type.Null()]),
	myVotes: Type.Array(BoardVoteDto),
	results: Type.Array(BoardVoteResultDto),
	totalVotes: Type.Integer({ minimum: 0 }),
	voterCount: Type.Integer({ minimum: 0 })
})
export type BoardVoteSessionDto = Static<typeof BoardVoteSessionDto>

export const BoardVoteSessionsResponse = Type.Object({
	data: Type.Array(BoardVoteSessionDto)
})
export type BoardVoteSessionsResponse = Static<typeof BoardVoteSessionsResponse>

export const CreateBoardVoteSessionBody = Type.Object({
	title: Type.String({ minLength: 1, maxLength: 200 }),
	votesPerUser: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
	anonymous: Type.Optional(Type.Boolean()),
	frameElementId: Type.Optional(Type.Union([Type.String({ minLength: 1, maxLength: 128 }), Type.Null()]))
})
export type CreateBoardVoteSessionBody = Static<typeof CreateBoardVoteSessionBody>

export const CastBoardVoteBody = Type.Object({
	elementId: Type.String({ minLength: 1, maxLength: 128 })
})
export type CastBoardVoteBody = Static<typeof CastBoardVoteBody>

export const BoardVoteSessionActionBody = Type.Object({
	action: Type.Union([Type.Literal('reveal'), Type.Literal('close')])
})
export type BoardVoteSessionActionBody = Static<typeof BoardVoteSessionActionBody>

// ---- W5 AI, ghost proposals, PDF export & importers (whiteboard-plan sec. 10, 11, 18) ----

export const BoardGhostProposalKind = Type.Union([
	Type.Literal('generate_diagram'),
	Type.Literal('cluster_stickies'),
	Type.Literal('propose')
])
export type BoardGhostProposalKind = Static<typeof BoardGhostProposalKind>

export const BoardGhostProposalDto = Type.Object({
	id: Type.String({ minLength: 1, maxLength: 128 }),
	kind: BoardGhostProposalKind,
	summary: Type.String({ minLength: 1, maxLength: 500 }),
	ops: Type.Array(BoardOp, { maxItems: 1000 }),
	createdBy: Type.String({ maxLength: 128 }),
	createdAt: Type.Number(),
	prompt: Type.Optional(Type.String({ maxLength: 2000 }))
})
export type BoardGhostProposalDto = Static<typeof BoardGhostProposalDto>

export const BoardAiGenerateBody = Type.Object({
	pageId: Type.String({ format: 'uuid' }),
	prompt: Type.String({ minLength: 1, maxLength: 2000 }),
	offsetX: Type.Optional(Type.Number()),
	offsetY: Type.Optional(Type.Number())
})
export type BoardAiGenerateBody = Static<typeof BoardAiGenerateBody>

export const BoardAiClusterBody = Type.Object({
	pageId: Type.String({ format: 'uuid' }),
	elementIds: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 128 }), { maxItems: 200 }))
})
export type BoardAiClusterBody = Static<typeof BoardAiClusterBody>

export const BoardAiSummarizeBody = Type.Object({
	pageId: Type.String({ format: 'uuid' }),
	elementIds: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 128 }), { maxItems: 500 })),
	frameId: Type.Optional(Type.String({ minLength: 1, maxLength: 128 }))
})
export type BoardAiSummarizeBody = Static<typeof BoardAiSummarizeBody>

export const BoardAiProposalResponse = Type.Object({
	pageId: Type.String({ format: 'uuid' }),
	proposal: BoardGhostProposalDto,
	model: Type.String(),
	cached: Type.Boolean()
})
export type BoardAiProposalResponse = Static<typeof BoardAiProposalResponse>

export const BoardAiSummarizeResponse = Type.Object({
	pageId: Type.String({ format: 'uuid' }),
	summary: Type.String(),
	model: Type.String(),
	cached: Type.Boolean(),
	elementCount: Type.Integer({ minimum: 0 })
})
export type BoardAiSummarizeResponse = Static<typeof BoardAiSummarizeResponse>

export const BoardPdfHtmlExportQuery = Type.Object({
	dark: Type.Optional(Type.String()),
	autoPrint: Type.Optional(Type.String())
})
export type BoardPdfHtmlExportQuery = Static<typeof BoardPdfHtmlExportQuery>

export const ExcalidrawImportPayload = Type.Object({
	title: Type.Optional(Type.String({ minLength: 1, maxLength: 200 })),
	type: Type.Optional(Type.Union([Type.Literal('excalidraw'), Type.Literal('excalidrawlib')])),
	elements: Type.Optional(Type.Array(Type.Record(Type.String(), Type.Unknown()))),
	libraryItems: Type.Optional(Type.Array(Type.Record(Type.String(), Type.Unknown()))),
	files: Type.Optional(Type.Record(Type.String(), Type.Record(Type.String(), Type.Unknown()))),
	appState: Type.Optional(Type.Record(Type.String(), Type.Unknown()))
})
export type ExcalidrawImportPayload = Static<typeof ExcalidrawImportPayload>

export const MiroImportPayload = Type.Object({
	boardId: Type.Optional(Type.String({ minLength: 1, maxLength: 128 })),
	title: Type.Optional(Type.String({ minLength: 1, maxLength: 200 })),
	items: Type.Optional(Type.Array(Type.Record(Type.String(), Type.Unknown()))),
	connectors: Type.Optional(Type.Array(Type.Record(Type.String(), Type.Unknown())))
})
export type MiroImportPayload = Static<typeof MiroImportPayload>

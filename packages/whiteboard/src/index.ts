export {
	type AnchorMatch,
	type ConnectorPathResult,
	computeArrowheadPolygon,
	computeConnectorPath,
	type ElementAnchor,
	findNearestAnchor,
	getElementAnchors
} from './connectors/routing'
export {
	BOARD_MAX_ELEMENTS,
	BOARD_SCHEMA_VERSION,
	BOARD_SIZE_MAX_BYTES,
	BOARD_SIZE_WARN_BYTES,
	BOARD_THUMBNAIL_MAX_BYTES,
	DEFAULT_GRID_SIZE,
	getStickyPaletteEntry,
	STICKY_PALETTE_TOKENS,
	STICKY_SIZE_PRESETS,
	type StickyPaletteEntry
} from './constants'
export {
	type ExcalidrawConvertResult,
	excalidrawToBoard,
	type ImportedEmbeddedImage,
	type ImportedRemoteItemRef
} from './convert/excalidraw'
export { type BoardMarkdownOutlineOptions, boardToMarkdownOutline } from './convert/markdown'
export {
	isMermaidText,
	type MermaidToBoardOptions,
	type MermaidToBoardResult,
	mermaidToBoardOps
} from './convert/mermaid'
export { type ImportedRemoteImageUrl, type MiroConvertResult, miroToBoard } from './convert/miro'
export { type BoardToPdfHtmlOptions, boardToPdfHtml } from './convert/pdf-html'
export { type BoardToSvgOptions, boardToSvg, renderBoardThumbnailSvg } from './convert/svg'
export {
	type Aabb,
	getElementBounds,
	getSelectionBounds,
	isBoundConnectorEnd,
	isPointInElement,
	type Point,
	type Rect,
	rectsIntersect,
	rectToAabb,
	resolveConnectorEndPoint,
	segmentIntersectsElement
} from './geometry/bounds'
export { hitTestMarquee, hitTestPoint, hitTestSegment } from './geometry/hit-test'
export { sortElementsInReadingOrder } from './geometry/order'
export { getShapeGeometry, type ShapeGeometry } from './geometry/shapes'
export {
	computeSnappedPosition,
	type SnapGuide,
	type SnapOptions,
	type SnapResult
} from './geometry/snapping'
export { BoardSpatialIndex } from './geometry/spatial-index'
export {
	type ComputeResizedBoxOptions,
	computeResizedBox,
	computeRotationAngle,
	getTransformHandlePositions,
	hitTestTransformHandle,
	type ResizeCorner,
	simplifyStrokePoints,
	type TransformHandle,
	toLocalPoint,
	toWorldPoint
} from './geometry/transform'
export {
	alignElements,
	applyBoardOps,
	type BoardAlignment,
	bringForward,
	bringToFront,
	type CreateBoardElementInput,
	collectDragTargetIds,
	convertStickyToEntityCard,
	createElement,
	deleteElements,
	diffBoardElementsToOps,
	distributeElements,
	duplicateElements,
	findEnclosingFrame,
	getGroupMemberIds,
	groupElements,
	isElementEffectivelyLocked,
	moveElements,
	reorderElement,
	repairBoardInvariants,
	replaceBoardContent,
	resizeElementsGroup,
	restoreEntityCardToSticky,
	sendBackward,
	sendToBack,
	setBoardMeta,
	toggleElementsLock,
	toggleFrameLock,
	ungroupElements,
	updateElement
} from './ops/mutations'
export {
	BOARD_ELEMENTS_KEY,
	BOARD_GHOST_KEY,
	BOARD_META_KEY,
	BOARD_SESSION_KEY,
	BOARD_TEXT_FIELD,
	type BoardElement,
	type BoardInitOptions,
	countBoardElements,
	createEmptyBoardState,
	createEmptyBoardYDoc,
	getBoardElementsMap,
	getBoardGhostMap,
	getBoardMetaMap,
	getBoardSessionMap,
	getElementTextFragment,
	getStrokeElementPoints,
	isBoardYDoc,
	listBoardElements,
	readBoardElement,
	readBoardMeta,
	TEXT_BEARING_TYPES,
	upgradeBoard
} from './schema/board-doc'
export {
	acceptGhostProposal,
	applyBoardProposalOps,
	BOARD_GHOST_MAX_ELEMENTS,
	type BoardGhostProposal,
	type BoardOpsInput,
	type BoardOpsPreviewState,
	type BoardOpsProposalLike,
	discardGhostProposal,
	type GhostPreviewState,
	listGhostProposals,
	previewBoardOps,
	previewGhostProposalElements,
	type ValidatedProposalResult,
	validateAndClampProposalOps,
	writeGhostProposal
} from './schema/ghost'
export {
	type BoardSummonState,
	type BoardTimerState,
	type BoardViewportState,
	boardTimerRemainingMs,
	clearBoardSummon,
	clearBoardTimer,
	pauseBoardTimer,
	projectViewportForViewer,
	readBoardSummon,
	readBoardTimer,
	resumeBoardTimer,
	startBoardTimer,
	writeBoardSummon
} from './schema/session'
export {
	computeStrokeBounds,
	computeStrokeOutline,
	decodeStrokePoints,
	encodeStrokePoints,
	type StrokeOutlineOptions,
	type StrokePoint
} from './strokes/codec'
export {
	type ApplyBoardTemplateOptions,
	applyBoardTemplate,
	type BoardTemplateCategory,
	type BoardTemplateDef,
	type BoardTemplateElementSpec,
	BUILTIN_BOARD_TEMPLATES,
	computeNonOverlappingTemplateOffset,
	getBuiltinBoardTemplate,
	renderBoardTemplatePreviewSvg
} from './templates/index'
export {
	BOARD_TEXT_SYNC_ORIGIN,
	createBoardMiniExtensions,
	type ExtractedBoardText,
	extractBoardText,
	getElementPlainText,
	setXmlFragmentPlainText,
	xmlFragmentToPlainText
} from './text/extract'

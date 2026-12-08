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
export { type BoardToSvgOptions, boardToSvg, renderBoardThumbnailSvg } from './convert/svg'
export {
	type Aabb,
	getElementBounds,
	isBoundConnectorEnd,
	isPointInElement,
	type Point,
	type Rect,
	rectsIntersect,
	rectToAabb,
	resolveConnectorEndPoint
} from './geometry/bounds'
export { hitTestMarquee, hitTestPoint } from './geometry/hit-test'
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
	applyBoardOps,
	bringForward,
	bringToFront,
	type CreateBoardElementInput,
	convertStickyToEntityCard,
	createElement,
	deleteElements,
	findEnclosingFrame,
	getGroupMemberIds,
	groupElements,
	isElementEffectivelyLocked,
	moveElements,
	reorderElement,
	repairBoardInvariants,
	replaceBoardContent,
	restoreEntityCardToSticky,
	sendBackward,
	sendToBack,
	setBoardMeta,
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
	type BoardSummonState,
	type BoardTimerState,
	boardTimerRemainingMs,
	clearBoardSummon,
	clearBoardTimer,
	pauseBoardTimer,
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
	applyBoardTemplate,
	type BoardTemplateDef,
	type BoardTemplateElementSpec,
	BUILTIN_BOARD_TEMPLATES,
	getBuiltinBoardTemplate
} from './templates/index'
export {
	createBoardMiniExtensions,
	type ExtractedBoardText,
	extractBoardText,
	getElementPlainText,
	setXmlFragmentPlainText,
	xmlFragmentToPlainText
} from './text/extract'

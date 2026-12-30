// @huriro/editor public surface (§10).
// Re-exported so web surfaces (e.g. slash suggestion) can suppress popups on
// remote-collab transactions without taking a direct dependency.
export { isChangeOrigin } from '@tiptap/extension-collaboration'
export {
	type EncodedAnchor,
	encodeProseMirrorAnchor,
	encodeTextAnchor,
	type ResolvedAnchor,
	resolveProseMirrorAnchor,
	resolveTextAnchor
} from './anchors'
export { type DocxExportOptions, proseMirrorJsonToDocxParts } from './docx'
export {
	BlockIdExtension,
	BlockStyleExtension,
	BookmarkCardExtension,
	type ButtonBlockActionKind,
	ButtonBlockExtension,
	type ButtonBlockTone,
	CalloutExtension,
	type CalloutTone,
	ColumnExtension,
	ColumnsExtension,
	type ColumnsLabels,
	CommentAnchorMark,
	EmbedExtension,
	type EmbedKind,
	EntityMentionExtension,
	HuriroTableCell,
	HuriroTableHeader,
	isSuggestionModeEnabled,
	LinkedViewBlockExtension,
	MAX_COLUMNS,
	MathBlockExtension,
	MathInlineExtension,
	MermaidBlockExtension,
	type MermaidViewMode,
	MIN_COLUMN_WIDTH_PCT,
	MIN_COLUMNS,
	normalizeColumnWidths,
	ReferenceBlockExtension,
	type ReferenceEntityType,
	SEMANTIC_TONES,
	type SemanticTone,
	type SuggestionAuthorType,
	SuggestionDeleteMark,
	SuggestionInsertMark,
	type SuggestionMarkAttrs,
	SuggestionModeExtension,
	type SuggestionModeStorage,
	SyncedBlockExtension,
	TABLE_CELL_TONES,
	type TableCellTone,
	TableUpgradesExtension,
	TocBlockExtension,
	ToggleExtension,
	ToggleHeadingExtension,
	WhiteboardEmbedExtension
} from './extensions'
export {
	type HtmlDocFontStyle,
	proseMirrorJsonToSafeHtml,
	type RenderHeadingItem,
	type ResolvedEntityLabel,
	type ResolvedLinkedView,
	type ResolvedWhiteboardEmbed,
	renderStandaloneHtmlDocument,
	type SafeHtmlRenderOptions
} from './html'
export {
	type DocVersionDiffHunk,
	diffVersionText,
	type MarkdownSerializeOptions,
	markdownToProseMirrorJson,
	markdownToYDocUpdate,
	type ProseMirrorMarkJson,
	type ProseMirrorNodeJson,
	proseMirrorJsonToMarkdown,
	ydocToMarkdown
} from './markdown'
export {
	createRandomId,
	type RandomIdCryptoLike,
	type RandomIdGlobalLike
} from './random-id'
export {
	type NormalizedProseMirrorDocument,
	normalizeProseMirrorDocument,
	plainTextToProseMirrorDocument,
	proseMirrorJsonToPlainText
} from './richtext'
export { isSafeUrl, sanitizeHtml, sanitizeProseMirrorJson } from './sanitize'
export {
	BOARD_TEXT_SYNC_ORIGIN,
	type BoardMiniExtensionsOptions,
	createBoardMiniExtensions,
	createHeadlessProseMirrorSchema,
	createHuriroExtensions,
	DOCUMENT_SIZE_MAX_BYTES,
	DOCUMENT_SIZE_WARN_BYTES,
	HuriroCodeBlockExtension,
	type HuriroExtensionsOptions
} from './schema'
export {
	applyAllSuggestionsDecisionToYDoc,
	applySuggestionDecisionToYDoc,
	type ExtractedSuggestionSummary,
	extractSuggestionsFromYDoc,
	flattenOrphanedSuggestions,
	type ProposeSuggestionInput,
	proposeSuggestionOnYDoc
} from './suggestions'
export {
	BLANK_DOC_TEMPLATE,
	BUILTIN_DOC_TEMPLATES,
	type BuiltDocDocument,
	CHANNEL_CANVAS_TEMPLATES,
	type ChannelCanvasTemplate,
	type DocPreviewBlockKind,
	type DocTemplate,
	type DocTemplateBuildOptions,
	type DocTemplateCategory,
	type DocTemplateCoverGradient,
	type DocTemplateEmbedRefs,
	type DocTemplateFontStyle,
	getBuiltinDocTemplate,
	getChannelCanvasTemplate,
	type TemplateMarkJson,
	type TemplateNodeJson
} from './templates'
export {
	appendProseMirrorNodesToYDoc,
	createEmptyYDocState,
	type DocBlockSnippet,
	type DocHeading,
	type DocMention,
	type DocReferencedLink,
	type ExtractedDocumentContent,
	extractDocumentContent,
	extractPersonHandleMentions,
	prosemirrorJsonToYDoc,
	replaceYDocContent,
	ydocToProseMirrorJson
} from './yjs-utils'

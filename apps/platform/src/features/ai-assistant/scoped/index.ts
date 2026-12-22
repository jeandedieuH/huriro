export { CitationList, type CitationListProps } from './components/citation-list'
export { FollowupComposer, type FollowupComposerProps } from './components/followup-composer'
export { ScopeChips, type ScopeChipsProps, type ScopedAiChip } from './components/scope-chips'
export {
	ScopedAiActionMenu,
	type ScopedAiActionMenuItem,
	type ScopedAiActionMenuProps
} from './components/scoped-ai-action-menu'
export { ScopedAiFrame, type ScopedAiFrameProps } from './components/scoped-ai-frame'
export {
	ScopedAiMarkdown,
	type ScopedAiMarkdownProps
} from './components/scoped-ai-markdown'
export {
	ScopedAiProposalEditor,
	type ScopedAiProposalEditorProps
} from './components/scoped-ai-proposal-editor'
export {
	SCOPED_AI_MAX_REFERENCES,
	ScopedAiSourcePicker,
	type ScopedAiSourcePickerProps
} from './components/scoped-ai-source-picker'
export {
	clearAllScopedAiSessions,
	clearScopedAiSession,
	clearScopedAiSessionsForWorkspace,
	resetScopedAiSession,
	SCOPED_AI_MAX_FOLLOW_UPS,
	SCOPED_AI_MAX_SESSIONS,
	type ScopedAiBuildRequestInput,
	type ScopedAiRunApi,
	type ScopedAiRunArgs,
	type ScopedAiSessionState,
	type ScopedAiSessionStatus,
	type ScopedAiTurn,
	stopScopedAiSession,
	type UseScopedAiSessionOptions,
	type UseScopedAiSessionResult,
	useScopedAiSession
} from './scoped-ai-session'
export {
	buildScopedAiSessionKey,
	normalizeScopedAiReferences,
	type ScopedAiModule,
	type ScopedAiSessionKeyItem,
	type ScopedAiSessionKeyParts,
	stableScopedJson
} from './session-key'
export {
	type AiUnavailableReason,
	type SharedScopedAiAvailabilityState,
	scopedAiUnavailableDescription,
	sharedScopedAiUnavailableReason,
	useSharedScopedAiAvailability
} from './use-scoped-ai-availability'

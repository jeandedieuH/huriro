type ChatComposerInserter = (text: string) => void

// Memory-only composer registry. Generated text is handed directly to the
// mounted composer and is never mirrored into persistent UI or replica state.
const composerInserters = new Map<string, ChatComposerInserter>()

export function registerChatComposerInserter(
	composerKey: string,
	inserter: ChatComposerInserter
): () => void {
	composerInserters.set(composerKey, inserter)
	return () => {
		if (composerInserters.get(composerKey) === inserter) composerInserters.delete(composerKey)
	}
}

/** Returns false when the target composer is not mounted; callers must not treat that as a send or retry. */
export function insertTextIntoChatComposer(composerKey: string, text: string): boolean {
	const inserter = composerInserters.get(composerKey)
	if (!inserter) return false
	inserter(text)
	return true
}

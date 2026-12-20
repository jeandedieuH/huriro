/**
 * Pure stylesheet injected into hosted Huriro `WebContentsView`s and pop-out windows
 * so desktop scrollbar polish and outer viewport containment work even against
 * older self-hosted servers that have not upgraded their web bundle yet.
 *
 * Kept Electron-free so unit tests run cleanly under `bun test src`.
 */
export const HOSTED_SCROLLBAR_CSS = `
html,
body {
	overscroll-behavior: none;
}

/* Contain absolute descendants (sr-only, Radix hidden selects) inside the app shell. */
body > div.h-dvh.overflow-hidden {
	position: relative;
}

/* Sleek floating pill scrollbars for Chromium/Electron (no classic Windows arrow buttons). */
*::-webkit-scrollbar {
	width: 10px;
	height: 10px;
}

*::-webkit-scrollbar-button {
	display: none;
	width: 0;
	height: 0;
}

*::-webkit-scrollbar-track,
*::-webkit-scrollbar-corner {
	background: transparent;
}

*::-webkit-scrollbar-thumb {
	background-color: color-mix(in oklch, var(--muted-foreground, rgb(120 120 130)) 18%, transparent);
	background-clip: content-box;
	border: 3px solid transparent;
	border-radius: 9999px;
	min-height: 36px;
	min-width: 36px;
}

*:hover::-webkit-scrollbar-thumb {
	background-color: color-mix(in oklch, var(--muted-foreground, rgb(120 120 130)) 34%, transparent);
}

*::-webkit-scrollbar-thumb:hover {
	background-color: color-mix(in oklch, var(--muted-foreground, rgb(120 120 130)) 52%, transparent);
	border-width: 2px;
}

*::-webkit-scrollbar-thumb:active {
	background-color: color-mix(in oklch, var(--muted-foreground, rgb(120 120 130)) 68%, transparent);
	border-width: 2px;
}

@media (prefers-contrast: more) {
	*::-webkit-scrollbar-thumb {
		background-color: color-mix(in oklch, var(--foreground, rgb(38 38 42)) 65%, transparent);
	}
	*:hover::-webkit-scrollbar-thumb,
	*::-webkit-scrollbar-thumb:hover,
	*::-webkit-scrollbar-thumb:active {
		background-color: color-mix(in oklch, var(--foreground, rgb(38 38 42)) 85%, transparent);
	}
}

/* Guard standard scrollbar properties so Chromium keeps rendering ::-webkit-scrollbar* rules. */
@supports not selector(::-webkit-scrollbar) {
	* {
		scrollbar-width: thin;
		scrollbar-color: color-mix(in oklch, var(--muted-foreground, rgb(120 120 130)) 30%, transparent) transparent;
	}
}
`

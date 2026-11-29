/**
 * Theme bootstrap: sets `.dark` before first paint so there is no flash of the
 * wrong theme. Inlined verbatim into the document head and allowlisted in the
 * CSP by sha256 — `bun run check:theme-hash` fails when this string and the
 * hash in public/_headers drift apart.
 */
export const themeBootstrapScript = `(function(){try{var t=localStorage.getItem('huriro-theme');var d=t==='dark'||((!t||t==='system')&&window.matchMedia('(prefers-color-scheme: dark)').matches);if(d)document.documentElement.classList.add('dark')}catch(e){}})()`

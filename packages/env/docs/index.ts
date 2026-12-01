/**
 * Documentation site environment (§7.5): public URLs only — docs are a static,
 * cookie-free public tier, so no secret can ever live in this module.
 */
import { createEnv } from '@t3-oss/env-core'
import { z } from 'zod'

export const docsSchemas = {
	VITE_SITE_URL: z
		.url()
		.default('https://docs.huriro.app')
		.describe(
			'Canonical documentation origin — used for canonical URLs, OG tags, search indexes, and the sitemap'
		),
	VITE_MARKETING_URL: z.url().default('https://huriro.app').describe('Marketing site origin'),
	VITE_PLATFORM_URL: z
		.url()
		.default('https://platform.huriro.app')
		.describe('Huriro Cloud web app origin used by product deep links'),
	VITE_REPO_URL: z.url().default('https://github.com/jeandedieuH/huriro').describe('Public source repository')
}

/** Pass `import.meta.env` from the app — keeps this module runtime-agnostic. */
export function createDocsEnv(runtimeEnv: Record<string, string | boolean | number | undefined>) {
	return createEnv({
		clientPrefix: 'VITE_',
		client: docsSchemas,
		runtimeEnv,
		emptyStringAsUndefined: true,
		skipValidation: !!runtimeEnv['SKIP_ENV_VALIDATION']
	})
}

export type DocsEnv = ReturnType<typeof createDocsEnv>

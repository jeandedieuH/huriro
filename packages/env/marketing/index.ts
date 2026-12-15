/**
 * Marketing site environment (§7.5): public URLs only — the marketing site is
 * a static, cookie-free public tier (§22) so no secret can ever live here.
 * Defaults point at production; preview deploys override to staging.
 */
import { createEnv } from '@t3-oss/env-core'
import { z } from 'zod'

export const marketingSchemas = {
	VITE_SITE_URL: z
		.url()
		.default('https://huriro.xyz')
		.describe('Canonical marketing origin — used for canonical URLs, OG tags, and the sitemap'),
	VITE_PLATFORM_URL: z
		.url()
		.default('https://app.huriro.xyz')
		.describe('Huriro Cloud web app origin — all sign-up/sign-in CTAs point here'),
	VITE_DOCS_URL: z.url().default('https://docs.huriro.xyz').describe('Docs site origin'),
	VITE_GET_URL: z
		.url()
		.default('https://get.huriro.xyz')
		.describe('Self-host install origin serving compose.yml'),
	VITE_REPO_URL: z
		.url()
		.default('https://github.com/jeandedieuH/huriro')
		.describe('Public source repository'),
	VITE_CONTACT_EMAIL: z
		.email()
		.default('support@huriro.xyz')
		.describe('Cloud support contact address (email + phone support channel)'),
	VITE_PRIVACY_EMAIL: z
		.email()
		.default('support@prestigetech.dev')
		.describe('Privacy, data protection, and legal contact email address'),
	VITE_OPENPANEL_SCRIPT_URL: z
		.url()
		.optional()
		.describe('Self-hosted OpenPanel tracker script URL; unset disables analytics'),
	VITE_OPENPANEL_API_URL: z
		.url()
		.optional()
		.describe('Self-hosted OpenPanel API origin; required for analytics'),
	VITE_OPENPANEL_CLIENT_ID: z
		.string()
		.min(1)
		.optional()
		.describe('OpenPanel client id for the marketing site; required for analytics')
}

/** Pass `import.meta.env` from the app — keeps this module runtime-agnostic. */
export function createMarketingEnv(runtimeEnv: Record<string, string | boolean | number | undefined>) {
	return createEnv({
		clientPrefix: 'VITE_',
		client: marketingSchemas,
		runtimeEnv,
		emptyStringAsUndefined: true,
		skipValidation: !!runtimeEnv['SKIP_ENV_VALIDATION']
	})
}

export type MarketingEnv = ReturnType<typeof createMarketingEnv>

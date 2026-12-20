/**
 * Electron desktop shell environment contract (§7.5, ADR-0044).
 *
 * `.describe()` always goes LAST on each schema — `renderEnvExample` reads it
 * for generated `.env.example` comments.
 */
import { createEnv } from '@t3-oss/env-core'
import { z } from 'zod'

export const desktopSchemas = {
	HURIRO_DESKTOP_DEFAULT_SERVER_URL: z
		.url()
		.default('https://app.huriro.xyz')
		.describe('Default Huriro server origin loaded on first launch (Cloud or self-hosted)'),
	HURIRO_DESKTOP_DEV_SERVER_URL: z
		.url()
		.optional()
		.describe(
			'Local platform dev server override when running apps/desktop in development (e.g. http://127.0.0.1:3000)'
		),
	HURIRO_DESKTOP_UPDATE_URL: z
		.url()
		.optional()
		.describe(
			'Optional static update feed base URL (S3/R2/GitHub Releases); unset disables remote update checks in dev'
		),
	HURIRO_DESKTOP_CHANNEL: z
		.enum(['stable', 'beta'])
		.default('stable')
		.describe('Release update channel: stable | beta')
}

/** Pass `process.env` from the Electron main process (or tests). */
export function createDesktopEnv(runtimeEnv: Record<string, string | undefined>) {
	return createEnv({
		server: desktopSchemas,
		runtimeEnv,
		emptyStringAsUndefined: true,
		skipValidation: !!runtimeEnv['SKIP_ENV_VALIDATION']
	})
}

export type DesktopEnv = ReturnType<typeof createDesktopEnv>

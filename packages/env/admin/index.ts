/**
 * Cloud internal admin SPA environment (§7.5, ADR-0041): Vite `VITE_*` vars
 * statically inlined at build time. Every var is optional — unset means
 * same-origin `/api` proxy (dev :3300 → :3001 or ingress).
 */
import { createEnv } from '@t3-oss/env-core'
import { z } from 'zod'

export const adminSchemas = {
	VITE_API_URL: z
		.url()
		.optional()
		.describe('API origin override for apps/admin; unset = same-origin `/api` (dev proxy / ingress)'),
	VITE_ADMIN_ENV_LABEL: z
		.string()
		.min(1)
		.default('HURIRO CLOUD ADMIN')
		.describe('Unmistakable environment pill shown in the admin console top bar')
}

/** Pass `import.meta.env` from `apps/admin` — keeps this module runtime-agnostic. */
export function createAdminEnv(runtimeEnv: Record<string, string | boolean | number | undefined>) {
	return createEnv({
		clientPrefix: 'VITE_',
		client: adminSchemas,
		runtimeEnv,
		emptyStringAsUndefined: true,
		skipValidation: !!runtimeEnv['SKIP_ENV_VALIDATION']
	})
}

export type AdminEnv = ReturnType<typeof createAdminEnv>

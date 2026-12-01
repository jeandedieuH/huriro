import { createDocsEnv } from '@huriro/env/docs'

// Validated public env (URLs only — no secrets can exist on the docs tier).
export const env = createDocsEnv(import.meta.env)

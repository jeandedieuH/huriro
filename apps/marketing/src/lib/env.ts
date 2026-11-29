import { createMarketingEnv } from '@huriro/env/marketing'

// Validated public env (URLs only — no secrets can exist on the marketing tier).
export const env = createMarketingEnv(import.meta.env)

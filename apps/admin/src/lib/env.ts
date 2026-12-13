import { createAdminEnv } from '@huriro/env/admin'

export const adminEnv = createAdminEnv(import.meta.env)
export const API_BASE = adminEnv.VITE_API_URL ? adminEnv.VITE_API_URL.replace(/\/+$/, '') : ''

/**
 * Site-wide constants. Proper nouns (product/brand names) and literal shell
 * commands stay as constants in code — prose goes through the marketing
 * i18n catalog (mt()).
 */

// The real self-host install path (docs/plan/19-infrastructure-delivery.md):
// fetch the compose file, run the one-time init wizard, start the stack.
export const INSTALL_COMMAND =
	'curl -fsSL https://get.huriro.xyz/compose.yml -o compose.yml && docker compose run --rm huriro init && docker compose up -d'

export const PRODUCT_NAME = 'Huriro'

export const LEGAL_ENTITY = 'Prestige Tech Ltd'
export const LEGAL_COUNTRY = 'Rwanda'
export const LEGAL_EFFECTIVE_DATE = '2026-12-15'
export const LEGAL_VERSION = '1.0'

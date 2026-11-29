/**
 * Marketing catalog instance (§17.8) — a SEPARATE Lingui i18n instance from the
 * app catalog so the two never mix: apps/marketing uses `mt()` + this instance's
 * `<I18nProvider>`, the product app uses `t()` + the root instance.
 */
import { setupI18n } from '@lingui/core'
import { compileMessage } from '@lingui/message-utils/compileMessage'
import { type MarketingMessageId, marketingEn } from '../locales/marketing/en'
import { marketingPseudo } from '../locales/marketing/pseudo'

export type { MarketingMessageId }

export const marketingLocales = { en: 'English', pseudo: 'Pseudo (test)' } as const
export type MarketingLocale = keyof typeof marketingLocales

// pseudo is a development/test locale only — vite statically replaces
// import.meta.env.DEV in production builds, so the generated pseudo catalog
// (as large as the real one) is tree-shaken out of client bundles instead of
// doubling the text cost. In non-vite runtimes (bun test) it stays available.
const isDev = typeof import.meta.env === 'undefined' || import.meta.env?.DEV !== false
const marketingCatalogs: Record<MarketingLocale, Record<string, string>> = {
	en: marketingEn,
	pseudo: isDev ? marketingPseudo : marketingEn
}

export const marketingI18n = setupI18n()

// same production-compiler rationale as the app catalog (see index.ts)
marketingI18n.setMessagesCompiler(compileMessage)

export function activateMarketingI18n(locale: MarketingLocale = 'en') {
	marketingI18n.load(locale, marketingCatalogs[locale])
	marketingI18n.activate(locale)
}

/** Typed mt() — message ids are compile-checked against the marketing en catalog. */
export function mt(id: MarketingMessageId, values?: Record<string, string | number>) {
	return marketingI18n._(id, values)
}

import type { MarketingMessageId } from '@huriro/i18n/marketing'
import { Cloud, Globe, Server } from 'lucide-react'
import type { LegalTocItem } from '@/components/sections/legal/legal-shell'
import type { LegalSummaryCard } from '@/components/sections/legal/legal-summary-cards'
import type { LegalTableRow } from '@/components/sections/legal/legal-table'

export const PRIVACY_SUMMARY_CARDS: readonly LegalSummaryCard[] = [
	{
		key: 'public',
		icon: Globe,
		titleId: 'legal.privacy.card1.title',
		badgeId: 'legal.privacy.card1.badge',
		bodyId: 'legal.privacy.card1.body'
	},
	{
		key: 'selfhost',
		icon: Server,
		titleId: 'legal.privacy.card2.title',
		badgeId: 'legal.privacy.card2.badge',
		bodyId: 'legal.privacy.card2.body'
	},
	{
		key: 'cloud',
		icon: Cloud,
		titleId: 'legal.privacy.card3.title',
		badgeId: 'legal.privacy.card3.badge',
		bodyId: 'legal.privacy.card3.body'
	}
]

export const PRIVACY_TOC: readonly LegalTocItem[] = [
	{ id: 'roles', labelId: 'legal.privacy.toc.roles' },
	{ id: 'data', labelId: 'legal.privacy.toc.data' },
	{ id: 'isolation', labelId: 'legal.privacy.toc.isolation' },
	{ id: 'ai', labelId: 'legal.privacy.toc.ai' },
	{ id: 'subprocessors', labelId: 'legal.privacy.toc.subprocessors' },
	{ id: 'retention', labelId: 'legal.privacy.toc.retention' },
	{ id: 'cookies', labelId: 'legal.privacy.toc.cookies' },
	{ id: 'rights', labelId: 'legal.privacy.toc.rights' },
	{ id: 'transfers', labelId: 'legal.privacy.toc.transfers' }
]

export const CLASSIFICATION_HEADERS: readonly MarketingMessageId[] = [
	'legal.privacy.data.col.tier',
	'legal.privacy.data.col.examples',
	'legal.privacy.data.col.handling'
]

export const CLASSIFICATION_ROWS: readonly LegalTableRow[] = [
	{
		key: 'restricted',
		cells: [
			'legal.privacy.data.row1.tier',
			'legal.privacy.data.row1.examples',
			'legal.privacy.data.row1.handling'
		]
	},
	{
		key: 'confidential',
		cells: [
			'legal.privacy.data.row2.tier',
			'legal.privacy.data.row2.examples',
			'legal.privacy.data.row2.handling'
		]
	},
	{
		key: 'internal',
		cells: [
			'legal.privacy.data.row3.tier',
			'legal.privacy.data.row3.examples',
			'legal.privacy.data.row3.handling'
		]
	},
	{
		key: 'public',
		cells: [
			'legal.privacy.data.row4.tier',
			'legal.privacy.data.row4.examples',
			'legal.privacy.data.row4.handling'
		]
	}
]

export const SUBPROCESSOR_HEADERS: readonly MarketingMessageId[] = [
	'legal.privacy.sub.col.vendor',
	'legal.privacy.sub.col.purpose',
	'legal.privacy.sub.col.scope',
	'legal.privacy.sub.col.region'
]

export const SUBPROCESSOR_ROWS: readonly LegalTableRow[] = [
	{
		key: 'hetzner',
		cells: [
			'legal.privacy.sub.hetzner.vendor',
			'legal.privacy.sub.hetzner.purpose',
			'legal.privacy.sub.hetzner.scope',
			'legal.privacy.sub.hetzner.region'
		]
	},
	{
		key: 'cloudflare-r2',
		cells: [
			'legal.privacy.sub.r2.vendor',
			'legal.privacy.sub.r2.purpose',
			'legal.privacy.sub.r2.scope',
			'legal.privacy.sub.r2.region'
		]
	},
	{
		key: 'emailit',
		cells: [
			'legal.privacy.sub.emailit.vendor',
			'legal.privacy.sub.emailit.purpose',
			'legal.privacy.sub.emailit.scope',
			'legal.privacy.sub.emailit.region'
		]
	},
	{
		key: 'polar',
		cells: [
			'legal.privacy.sub.polar.vendor',
			'legal.privacy.sub.polar.purpose',
			'legal.privacy.sub.polar.scope',
			'legal.privacy.sub.polar.region'
		]
	},
	{
		key: 'flutterwave',
		cells: [
			'legal.privacy.sub.flw.vendor',
			'legal.privacy.sub.flw.purpose',
			'legal.privacy.sub.flw.scope',
			'legal.privacy.sub.flw.region'
		]
	},
	{
		key: 'getstream',
		cells: [
			'legal.privacy.sub.stream.vendor',
			'legal.privacy.sub.stream.purpose',
			'legal.privacy.sub.stream.scope',
			'legal.privacy.sub.stream.region'
		]
	},
	{
		key: 'vercel-ai-gateway',
		cells: [
			'legal.privacy.sub.vercel.vendor',
			'legal.privacy.sub.vercel.purpose',
			'legal.privacy.sub.vercel.scope',
			'legal.privacy.sub.vercel.region'
		]
	}
]

export const RETENTION_HEADERS: readonly MarketingMessageId[] = [
	'legal.privacy.ret.col.category',
	'legal.privacy.ret.col.window',
	'legal.privacy.ret.col.notes'
]

export const RETENTION_ROWS: readonly LegalTableRow[] = [
	{
		key: 'mail',
		cells: ['legal.privacy.ret.mail.cat', 'legal.privacy.ret.mail.win', 'legal.privacy.ret.mail.notes']
	},
	{
		key: 'chat',
		cells: ['legal.privacy.ret.chat.cat', 'legal.privacy.ret.chat.win', 'legal.privacy.ret.chat.notes']
	},
	{
		key: 'audit',
		cells: ['legal.privacy.ret.audit.cat', 'legal.privacy.ret.audit.win', 'legal.privacy.ret.audit.notes']
	},
	{
		key: 'applog',
		cells: ['legal.privacy.ret.applog.cat', 'legal.privacy.ret.applog.win', 'legal.privacy.ret.applog.notes']
	},
	{
		key: 'backups',
		cells: [
			'legal.privacy.ret.backups.cat',
			'legal.privacy.ret.backups.win',
			'legal.privacy.ret.backups.notes'
		]
	}
]

export const COOKIES_HEADERS: readonly MarketingMessageId[] = [
	'legal.privacy.cookies.col.surface',
	'legal.privacy.cookies.col.cookies',
	'legal.privacy.cookies.col.local'
]

export const COOKIES_ROWS: readonly LegalTableRow[] = [
	{
		key: 'marketing-docs',
		cells: [
			'legal.privacy.cookies.row1.surface',
			'legal.privacy.cookies.row1.cookies',
			'legal.privacy.cookies.row1.local'
		]
	},
	{
		key: 'cloud-app',
		cells: [
			'legal.privacy.cookies.row2.surface',
			'legal.privacy.cookies.row2.cookies',
			'legal.privacy.cookies.row2.local'
		]
	},
	{
		key: 'mobile-app',
		cells: [
			'legal.privacy.cookies.row3.surface',
			'legal.privacy.cookies.row3.cookies',
			'legal.privacy.cookies.row3.local'
		]
	}
]

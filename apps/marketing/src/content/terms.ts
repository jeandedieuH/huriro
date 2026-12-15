import { CreditCard, FileCode2, ShieldCheck } from 'lucide-react'
import type { LegalTocItem } from '@/components/sections/legal/legal-shell'
import type { LegalSummaryCard } from '@/components/sections/legal/legal-summary-cards'

export const TERMS_SUMMARY_CARDS: readonly LegalSummaryCard[] = [
	{
		key: 'open-source',
		icon: FileCode2,
		titleId: 'legal.terms.card1.title',
		badgeId: 'legal.terms.card1.badge',
		bodyId: 'legal.terms.card1.body'
	},
	{
		key: 'billing',
		icon: CreditCard,
		titleId: 'legal.terms.card2.title',
		badgeId: 'legal.terms.card2.badge',
		bodyId: 'legal.terms.card2.body'
	},
	{
		key: 'ownership',
		icon: ShieldCheck,
		titleId: 'legal.terms.card3.title',
		badgeId: 'legal.terms.card3.badge',
		bodyId: 'legal.terms.card3.body'
	}
]

export const TERMS_TOC: readonly LegalTocItem[] = [
	{ id: 'scope', labelId: 'legal.terms.toc.scope' },
	{ id: 'accounts', labelId: 'legal.terms.toc.accounts' },
	{ id: 'plans', labelId: 'legal.terms.toc.plans' },
	{ id: 'acceptable-use', labelId: 'legal.terms.toc.use' },
	{ id: 'content', labelId: 'legal.terms.toc.content' },
	{ id: 'availability', labelId: 'legal.terms.toc.availability' },
	{ id: 'liability', labelId: 'legal.terms.toc.liability' },
	{ id: 'governing-law', labelId: 'legal.terms.toc.law' }
]

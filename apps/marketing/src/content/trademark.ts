import { Award, CheckCircle2, ShieldAlert } from 'lucide-react'
import type { LegalTocItem } from '@/components/sections/legal/legal-shell'
import type { LegalSummaryCard } from '@/components/sections/legal/legal-summary-cards'

export const TRADEMARK_SUMMARY_CARDS: readonly LegalSummaryCard[] = [
	{
		key: 'marks',
		icon: Award,
		titleId: 'legal.trademark.card1.title',
		badgeId: 'legal.trademark.card1.badge',
		bodyId: 'legal.trademark.card1.body'
	},
	{
		key: 'permitted',
		icon: CheckCircle2,
		titleId: 'legal.trademark.card2.title',
		badgeId: 'legal.trademark.card2.badge',
		bodyId: 'legal.trademark.card2.body'
	},
	{
		key: 'endorsement',
		icon: ShieldAlert,
		titleId: 'legal.trademark.card3.title',
		badgeId: 'legal.trademark.card3.badge',
		bodyId: 'legal.trademark.card3.body'
	}
]

export const TRADEMARK_TOC: readonly LegalTocItem[] = [
	{ id: 'marks', labelId: 'legal.trademark.toc.marks' },
	{ id: 'open-source-boundary', labelId: 'legal.trademark.toc.boundary' },
	{ id: 'permitted', labelId: 'legal.trademark.toc.permitted' },
	{ id: 'restricted', labelId: 'legal.trademark.toc.restricted' },
	{ id: 'attribution', labelId: 'legal.trademark.toc.attribution' },
	{ id: 'contact', labelId: 'legal.trademark.toc.contact' }
]

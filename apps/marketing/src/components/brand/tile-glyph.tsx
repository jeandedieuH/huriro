import { cn } from '@/lib/utils'
import { type PillarKey, TileMark } from './tile-mark'

/** Small pillar-aware bullet glyph for capability lists and eyebrows (§4.1). */
export function TileGlyph({
	pillar,
	className
}: {
	readonly pillar: PillarKey
	readonly className?: string
}) {
	return <TileMark size={14} activePillar={pillar} className={cn('inline-block', className)} />
}

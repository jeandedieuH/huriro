import { t } from '@huriro/i18n'
import { useId, useMemo } from 'react'
import { StyleSheet, View } from 'react-native'
import Svg, {
	Circle,
	Defs,
	Line,
	LinearGradient,
	Path,
	Pattern,
	RadialGradient,
	Rect,
	Stop
} from 'react-native-svg'
import { useHuriroColors } from '../../lib/theme'
import {
	getMobileCoverPreset,
	type MobileCoverPatternSpec,
	type MobileCoverToken,
	resolveCoverLayerOffsetPct,
	resolveCoverTokenColor,
	sanitizeSvgIdPrefix
} from './cover-presets'

export interface DocCoverBannerProps {
	readonly coverGradient: string | null | undefined
	readonly coverPositionY?: number | null | undefined
	/** Slightly shorter banner height while editing so more document text fits above the keyboard. */
	readonly compact?: boolean | undefined
}

const TOPO_PRIMARY_RADII = [22, 42, 62, 82, 102, 122] as const
const TOPO_SECONDARY_RADII = [24, 48, 72, 96, 120] as const

function CoverPatternDefs({
	idPrefix,
	pattern,
	resolveColor
}: {
	readonly idPrefix: string
	readonly pattern: MobileCoverPatternSpec
	readonly resolveColor: (token: MobileCoverToken) => string
}) {
	const patternId = `${idPrefix}-pattern`
	switch (pattern.kind) {
		case 'blueprint': {
			const stroke = resolveColor(pattern.lineToken)
			return (
				<Pattern id={patternId} width={28} height={28} patternUnits="userSpaceOnUse">
					<Line
						x1={0}
						y1={0}
						x2={0}
						y2={28}
						stroke={stroke}
						strokeOpacity={pattern.lineOpacity}
						strokeWidth={1}
					/>
					<Line
						x1={0}
						y1={0}
						x2={28}
						y2={0}
						stroke={stroke}
						strokeOpacity={pattern.lineOpacity}
						strokeWidth={1}
					/>
				</Pattern>
			)
		}
		case 'dots': {
			const fill = resolveColor(pattern.dotToken)
			return (
				<Pattern id={patternId} width={20} height={20} patternUnits="userSpaceOnUse">
					<Circle cx={10} cy={10} r={1.5} fill={fill} fillOpacity={pattern.dotOpacity} />
				</Pattern>
			)
		}
		case 'stripes': {
			const stroke = resolveColor(pattern.strokeToken)
			return (
				<Pattern id={patternId} width={16} height={16} patternUnits="userSpaceOnUse">
					<Path
						d="M-4,4 L4,-4 M0,16 L16,0 M12,20 L20,12"
						stroke={stroke}
						strokeOpacity={pattern.strokeOpacity}
						strokeWidth={2}
					/>
				</Pattern>
			)
		}
		case 'mesh': {
			const primaryStroke = resolveColor(pattern.primaryToken)
			const secondaryStroke = resolveColor(pattern.secondaryToken)
			return (
				<Pattern id={patternId} width={24} height={24} patternUnits="userSpaceOnUse">
					<Path
						d="M0,0 L24,24"
						stroke={primaryStroke}
						strokeOpacity={pattern.primaryOpacity}
						strokeWidth={1}
					/>
					<Path
						d="M24,0 L0,24"
						stroke={secondaryStroke}
						strokeOpacity={pattern.secondaryOpacity}
						strokeWidth={1}
					/>
				</Pattern>
			)
		}
		case 'topo':
			return null
	}
}

/**
 * Renders the document's semantic cover preset (`coverGradient`) using `react-native-svg`
 * so mobile matches web's 18 gradients/patterns without introducing a native module rebuild
 * or exposing raw page slugs inside the banner.
 */
export function DocCoverBanner({ coverGradient, coverPositionY = 50, compact = false }: DocCoverBannerProps) {
	const colors = useHuriroColors()
	const rawId = useId()
	const idPrefix = useMemo(() => sanitizeSvgIdPrefix(rawId), [rawId])
	const preset = getMobileCoverPreset(coverGradient)

	if (!preset) return null

	const isPattern = Boolean(preset.pattern)
	const topoPattern = preset.pattern?.kind === 'topo' ? preset.pattern : null
	const offsetPct = resolveCoverLayerOffsetPct(coverPositionY, isPattern)
	const resolveColor = (token: MobileCoverToken) => resolveCoverTokenColor(token, colors)
	const linearId = `${idPrefix}-linear`
	const patternId = `${idPrefix}-pattern`
	const fadeId = `${idPrefix}-fade`

	return (
		<View
			accessible
			accessibilityRole="image"
			accessibilityLabel={t(preset.labelKey)}
			className={compact ? 'h-20 w-full overflow-hidden' : 'h-28 w-full overflow-hidden'}
			style={{
				backgroundColor: colors.surface,
				borderBottomWidth: StyleSheet.hairlineWidth,
				borderBottomColor: colors.border
			}}
		>
			{preset.baseTint ? (
				<View
					pointerEvents="none"
					style={[
						StyleSheet.absoluteFill,
						{
							backgroundColor: resolveColor(preset.baseTint.token),
							opacity: preset.baseTint.opacity
						}
					]}
				/>
			) : null}

			<View
				pointerEvents="none"
				style={
					isPattern
						? StyleSheet.absoluteFill
						: {
								position: 'absolute',
								left: 0,
								right: 0,
								top: `${offsetPct}%`,
								height: '180%'
							}
				}
			>
				<Svg width="100%" height="100%">
					<Defs>
						{preset.linear ? (
							<LinearGradient
								id={linearId}
								x1={preset.linear.x1}
								y1={preset.linear.y1}
								x2={preset.linear.x2}
								y2={preset.linear.y2}
							>
								{preset.linear.stops.map((stop) => (
									<Stop
										key={`${stop.offset}-${stop.token}`}
										offset={stop.offset}
										stopColor={resolveColor(stop.token)}
										stopOpacity={stop.opacity}
									/>
								))}
							</LinearGradient>
						) : null}

						{preset.radials.map((radial, idx) => (
							<RadialGradient
								key={`${radial.token}-${radial.cx}-${radial.cy}`}
								id={`${idPrefix}-radial-${idx}`}
								cx={radial.cx}
								cy={radial.cy}
								rx={radial.rx}
								ry={radial.ry}
							>
								<Stop offset="0%" stopColor={resolveColor(radial.token)} stopOpacity={radial.opacity} />
								<Stop offset="100%" stopColor={resolveColor(radial.token)} stopOpacity={0} />
							</RadialGradient>
						))}

						{preset.pattern ? (
							<CoverPatternDefs idPrefix={idPrefix} pattern={preset.pattern} resolveColor={resolveColor} />
						) : null}
					</Defs>

					{preset.linear ? <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${linearId})`} /> : null}

					{preset.radials.map((radial, idx) => (
						<Rect
							key={`rect-${radial.token}-${radial.cx}-${radial.cy}`}
							x="0"
							y="0"
							width="100%"
							height="100%"
							fill={`url(#${idPrefix}-radial-${idx})`}
						/>
					))}

					{preset.pattern && preset.pattern.kind !== 'topo' ? (
						<Rect x="0" y="0" width="100%" height="100%" fill={`url(#${patternId})`} />
					) : null}

					{topoPattern ? (
						<>
							{TOPO_PRIMARY_RADII.map((r) => (
								<Circle
									key={`p-${r}`}
									cx="18%"
									cy="85%"
									r={r}
									fill="none"
									stroke={resolveColor(topoPattern.primaryToken)}
									strokeOpacity={topoPattern.primaryOpacity}
									strokeWidth={1.2}
								/>
							))}
							{TOPO_SECONDARY_RADII.map((r) => (
								<Circle
									key={`s-${r}`}
									cx="82%"
									cy="20%"
									r={r}
									fill="none"
									stroke={resolveColor(topoPattern.secondaryToken)}
									strokeOpacity={topoPattern.secondaryOpacity}
									strokeWidth={1.2}
								/>
							))}
						</>
					) : null}
				</Svg>
			</View>

			{/* Pinned bottom fade mirrors web's `from-background/45 to-transparent` edge softening. */}
			<View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 40 }}>
				<Svg width="100%" height="100%">
					<Defs>
						<LinearGradient id={fadeId} x1="0%" y1="0%" x2="0%" y2="100%">
							<Stop offset="0%" stopColor={colors.background} stopOpacity={0} />
							<Stop offset="100%" stopColor={colors.background} stopOpacity={0.5} />
						</LinearGradient>
					</Defs>
					<Rect x="0" y="0" width="100%" height="100%" fill={`url(#${fadeId})`} />
				</Svg>
			</View>
		</View>
	)
}

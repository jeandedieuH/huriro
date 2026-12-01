import { AlertTriangle, RefreshCw } from 'lucide-react-native'
import type { ReactNode } from 'react'
import { Pressable, Text, View } from 'react-native'
import { useHuriroColors } from '../../lib/theme'

/**
 * Layout-matched skeleton rows shown only on initial uncached loads (§17.8).
 * Never shows a centered spinner over a blank screen.
 */
export function SkeletonList({ rows = 5 }: { readonly rows?: number }) {
	const colors = useHuriroColors()
	return (
		<View className="gap-3 px-4 py-3" accessibilityLabel="Loading content">
			{Array.from({ length: rows }).map((_, index) => (
				<View
					key={`skeleton-row-${String(index)}`}
					className="rounded-2xl p-4 gap-2.5 border"
					style={{ backgroundColor: colors.surface, borderColor: colors.border }}
				>
					<View className="flex-row items-center justify-between">
						<View className="h-3 w-20 rounded-full" style={{ backgroundColor: colors.surfaceSecondary }} />
						<View className="h-3 w-12 rounded-full" style={{ backgroundColor: colors.surfaceSecondary }} />
					</View>
					<View className="h-4 w-4/5 rounded-full" style={{ backgroundColor: colors.surfaceSecondary }} />
					<View className="h-3 w-3/5 rounded-full" style={{ backgroundColor: colors.surfaceSecondary }} />
				</View>
			))}
		</View>
	)
}

interface EmptyStateViewProps {
	readonly icon?: ReactNode
	readonly title: string
	readonly description: string
	readonly actionLabel?: string
	readonly onAction?: () => void
}

/**
 * Calm, illustration-free empty state inviting the next clear action.
 */
export function EmptyStateView({ icon, title, description, actionLabel, onAction }: EmptyStateViewProps) {
	const colors = useHuriroColors()
	return (
		<View
			className="rounded-2xl p-6 items-center gap-3 border"
			style={{ backgroundColor: colors.surface, borderColor: colors.border }}
		>
			{icon ? (
				<View
					className="h-11 w-11 rounded-2xl items-center justify-center"
					style={{ backgroundColor: colors.surfaceSecondary }}
				>
					{icon}
				</View>
			) : null}
			<View className="items-center gap-1">
				<Text className="text-sm font-semibold text-center" style={{ color: colors.foreground }}>
					{title}
				</Text>
				<Text className="text-xs text-center leading-5" style={{ color: colors.muted }}>
					{description}
				</Text>
			</View>
			{actionLabel && onAction ? (
				<Pressable
					accessibilityRole="button"
					onPress={onAction}
					className="mt-1 rounded-full px-4 py-2.5 min-h-11 items-center justify-center"
					style={{ backgroundColor: colors.accent }}
				>
					<Text className="text-xs font-semibold" style={{ color: colors.accentForeground }}>
						{actionLabel}
					</Text>
				</Pressable>
			) : null}
		</View>
	)
}

interface ErrorStateViewProps {
	readonly title?: string
	readonly message: string
	readonly onRetry?: () => void
}

/**
 * Recoverable inline error card with explicit cause + Retry button.
 */
export function ErrorStateView({ title = 'Could not load content', message, onRetry }: ErrorStateViewProps) {
	const colors = useHuriroColors()
	return (
		<View
			className="rounded-2xl p-4 gap-3 border"
			style={{ backgroundColor: `${colors.danger}0e`, borderColor: `${colors.danger}40` }}
		>
			<View className="flex-row items-start gap-2.5">
				<AlertTriangle size={16} color={colors.danger} />
				<View className="flex-1 gap-0.5">
					<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
						{title}
					</Text>
					<Text className="text-xs leading-4" style={{ color: colors.muted }}>
						{message}
					</Text>
				</View>
			</View>
			{onRetry ? (
				<Pressable
					accessibilityRole="button"
					onPress={onRetry}
					className="self-start flex-row items-center gap-1.5 rounded-full px-3.5 py-2 min-h-11"
					style={{ backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }}
				>
					<RefreshCw size={13} color={colors.foreground} />
					<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
						Retry
					</Text>
				</Pressable>
			) : null}
		</View>
	)
}

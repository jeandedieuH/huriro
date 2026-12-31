import { t } from '@huriro/i18n'
import { useSyncEngine } from '@huriro/sync-client'
import { Camera, Trash2 } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { StyleSheet, Text, TextInput, View } from 'react-native'
import { pickAvatarImage } from '../../lib/attachments'
import { hapticSelection } from '../../lib/haptics'
import { useMobileRuntime } from '../../lib/runtime-context'
import { useHuriroColors } from '../../lib/theme'
import { useMobileAvailabilityStore } from '../../stores/availability-store'
import { useMobileUiStore } from '../../stores/mobile-ui-store'
import { UserAvatar } from '../ui/avatar'
import { AvailabilityActionButton, AvailabilityErrorText } from './availability-ui'

/**
 * Self-service profile photo & display-name editor in Settings > Profile & Availability.
 */
export function ProfilePhotoCard() {
	const colors = useHuriroColors()
	const engine = useSyncEngine()
	const { runtime } = useMobileRuntime()
	const session = useMobileUiStore((s) => s.session)
	const isPreview = useMobileUiStore((s) => s.isPreview)
	const setSession = useMobileUiStore((s) => s.setSession)
	const myAvailability = useMobileAvailabilityStore((s) => s.myAvailability)
	const setMyAvailability = useMobileAvailabilityStore((s) => s.setMyAvailability)

	const currentName = myAvailability?.displayName ?? session?.displayName ?? 'User'
	const currentAvatar = myAvailability?.avatarUrl ?? session?.avatarUrl ?? null

	const [displayName, setDisplayName] = useState(currentName)
	const [busy, setBusy] = useState(false)
	const [feedback, setFeedback] = useState<string | null>(null)
	const [error, setError] = useState<string | null>(null)

	useEffect(() => {
		setDisplayName(currentName)
	}, [currentName])

	async function applyLocalProfile(next: {
		readonly displayName: string
		readonly avatarUrl: string | null
	}) {
		if (session) {
			setSession(
				{
					...session,
					displayName: next.displayName,
					avatarUrl: next.avatarUrl
				},
				isPreview
			)
		}
		if (myAvailability) {
			const updated = {
				...myAvailability,
				displayName: next.displayName,
				avatarUrl: next.avatarUrl
			}
			setMyAvailability(updated)
			await engine.syncUserAvailabilityRow(updated).catch(() => {})
		}
	}

	async function handlePickPhoto() {
		if (!runtime) return
		void hapticSelection()
		setError(null)
		setFeedback(null)
		try {
			const picked = await pickAvatarImage()
			if (!picked) return
			setBusy(true)
			if (runtime.isPreview) {
				await applyLocalProfile({ displayName: currentName, avatarUrl: picked.uri })
			} else {
				const updated = await runtime.api.uploadMyAvatar(picked.bytes, picked.contentType)
				await applyLocalProfile(updated)
			}
			setFeedback(t('settings.profile.photo-updated'))
		} catch (err) {
			setError(err instanceof Error ? err.message : t('settings.profile.upload-failed'))
		} finally {
			setBusy(false)
		}
	}

	async function handleRemovePhoto() {
		if (!runtime) return
		void hapticSelection()
		setBusy(true)
		setError(null)
		setFeedback(null)
		try {
			if (runtime.isPreview) {
				await applyLocalProfile({ displayName: currentName, avatarUrl: null })
			} else {
				const updated = await runtime.api.deleteMyAvatar()
				await applyLocalProfile(updated)
			}
			setFeedback(t('settings.profile.photo-removed'))
		} catch (err) {
			setError(err instanceof Error ? err.message : t('settings.profile.upload-failed'))
		} finally {
			setBusy(false)
		}
	}

	async function handleSaveName() {
		const trimmed = displayName.trim()
		if (!runtime || !trimmed) return
		void hapticSelection()
		setBusy(true)
		setError(null)
		setFeedback(null)
		try {
			if (runtime.isPreview) {
				await applyLocalProfile({ displayName: trimmed, avatarUrl: currentAvatar })
			} else {
				const updated = await runtime.api.updateMyProfile({ displayName: trimmed })
				await applyLocalProfile(updated)
			}
			setFeedback(t('settings.profile.name-updated'))
		} catch (err) {
			setError(err instanceof Error ? err.message : t('settings.profile.name-failed'))
		} finally {
			setBusy(false)
		}
	}

	const nameDirty = displayName.trim().length > 0 && displayName.trim() !== currentName

	return (
		<View
			className="rounded-2xl p-4 gap-4"
			style={{
				backgroundColor: colors.surface,
				borderWidth: StyleSheet.hairlineWidth,
				borderColor: colors.border
			}}
		>
			<View className="gap-1">
				<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
					{t('settings.profile.card-title')}
				</Text>
				<Text className="text-xs" style={{ color: colors.muted }}>
					{t('settings.profile.photo-hint')}
				</Text>
			</View>

			<View className="flex-row items-center gap-3.5">
				<UserAvatar name={currentName} avatarUrl={currentAvatar} size={56} />
				<View className="flex-1 gap-2">
					<View className="flex-row flex-wrap gap-2">
						<AvailabilityActionButton
							label={currentAvatar ? t('settings.profile.change') : t('settings.profile.upload')}
							variant="secondary"
							disabled={busy}
							icon={<Camera size={14} color={colors.foreground} />}
							onPress={() => void handlePickPhoto()}
						/>
						{currentAvatar ? (
							<AvailabilityActionButton
								label={t('settings.profile.remove')}
								variant="secondary"
								disabled={busy}
								icon={<Trash2 size={14} color={colors.danger} />}
								onPress={() => void handleRemovePhoto()}
							/>
						) : null}
					</View>
				</View>
			</View>

			<View
				className="gap-2 pt-3"
				style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }}
			>
				<Text className="text-xs font-medium" style={{ color: colors.foreground }}>
					{t('settings.profile.display-name')}
				</Text>
				<View className="flex-row items-center gap-2">
					<TextInput
						value={displayName}
						onChangeText={setDisplayName}
						maxLength={120}
						placeholder={t('settings.profile.display-name-placeholder')}
						placeholderTextColor={colors.muted}
						className="flex-1 rounded-xl px-3 py-2 text-sm"
						style={{
							color: colors.foreground,
							backgroundColor: colors.surfaceSecondary,
							borderWidth: StyleSheet.hairlineWidth,
							borderColor: colors.border
						}}
					/>
					<AvailabilityActionButton
						label={t('settings.profile.save-name')}
						disabled={busy || !nameDirty}
						onPress={() => void handleSaveName()}
					/>
				</View>
			</View>

			{feedback ? (
				<Text className="text-xs font-medium" style={{ color: colors.success }}>
					{feedback}
				</Text>
			) : null}
			<AvailabilityErrorText message={error} />
		</View>
	)
}

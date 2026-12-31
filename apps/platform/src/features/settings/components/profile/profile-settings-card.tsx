import { AVATAR_ALLOWED_CONTENT_TYPES, AVATAR_MAX_BYTES } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { Camera, Check, Trash2, User } from 'lucide-react'
import { type ChangeEvent, type FormEvent, useEffect, useRef, useState } from 'react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { resolveAvatarUrl } from '@/lib/avatar-url'
import { useWorkspace } from '@/lib/workspace'
import { SettingsCard, SettingsCardBody, SettingsCardHeader, SettingsNotice } from '../settings-primitives'

const ACCEPTED_MIME_SET = new Set<string>(AVATAR_ALLOWED_CONTENT_TYPES)
const ACCEPT_ATTR = AVATAR_ALLOWED_CONTENT_TYPES.join(',')

function getInitials(name: string): string {
	const cleaned = name
		.replace(/\s*\(.*?\)\s*/g, '')
		.trim()
		.split(/\s+/)
		.filter(Boolean)
	if (cleaned.length >= 2) {
		return `${cleaned[0]?.[0] ?? ''}${cleaned[1]?.[0] ?? ''}`.toUpperCase()
	}
	return (cleaned[0] ?? 'U').slice(0, 2).toUpperCase()
}

/**
 * Self-service profile & avatar editor inside Settings > Personal.
 * Supports uploading a raster photo (PNG/JPEG/WebP/GIF up to 5 MB), removing
 * an existing photo back to initials, and updating the user's display name.
 */
export function ProfileSettingsCard() {
	const { api, engine, currentUserId, userDisplayName, userAvatarUrl, updateUserProfile } = useWorkspace()
	const fileInputRef = useRef<HTMLInputElement | null>(null)
	const [displayName, setDisplayName] = useState(userDisplayName)
	const [uploading, setUploading] = useState(false)
	const [removing, setRemoving] = useState(false)
	const [savingName, setSavingName] = useState(false)
	const [notice, setNotice] = useState<{ readonly tone: 'success' | 'danger'; readonly text: string } | null>(
		null
	)

	useEffect(() => {
		setDisplayName(userDisplayName)
	}, [userDisplayName])

	const resolvedAvatar = resolveAvatarUrl(userAvatarUrl)
	const canManageAvatar = Boolean(api.uploadMyAvatar && api.deleteMyAvatar)
	const canEditName = Boolean(api.updateMyProfile)

	/** Keep the local availability replica in sync so chat/cards reflect changes immediately. */
	async function syncReplicaProfile(next: {
		readonly displayName: string
		readonly avatarUrl: string | null
	}) {
		updateUserProfile({ displayName: next.displayName, avatarUrl: next.avatarUrl })
		const existing = engine.collections.userAvailability.get(currentUserId)
		if (existing) {
			await engine
				.syncUserAvailabilityRow({
					...existing,
					displayName: next.displayName,
					avatarUrl: next.avatarUrl
				})
				.catch(() => {})
		}
	}

	async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
		const file = event.target.files?.[0]
		// Reset input value so selecting the same file again still triggers onChange.
		event.target.value = ''
		if (!file || !api.uploadMyAvatar) return

		if (file.type && !ACCEPTED_MIME_SET.has(file.type.toLowerCase())) {
			setNotice({ tone: 'danger', text: t('settings.profile.invalid-type') })
			return
		}
		if (file.size > AVATAR_MAX_BYTES) {
			setNotice({ tone: 'danger', text: t('settings.profile.too-large') })
			return
		}

		setUploading(true)
		setNotice(null)
		try {
			const updated = await api.uploadMyAvatar(file, file.type || undefined)
			await syncReplicaProfile(updated)
			setNotice({ tone: 'success', text: t('settings.profile.photo-updated') })
		} catch (err) {
			setNotice({
				tone: 'danger',
				text: err instanceof Error ? err.message : t('settings.profile.upload-failed')
			})
		} finally {
			setUploading(false)
		}
	}

	async function handleRemovePhoto() {
		if (!api.deleteMyAvatar) return
		setRemoving(true)
		setNotice(null)
		try {
			const updated = await api.deleteMyAvatar()
			await syncReplicaProfile(updated)
			setNotice({ tone: 'success', text: t('settings.profile.photo-removed') })
		} catch (err) {
			setNotice({
				tone: 'danger',
				text: err instanceof Error ? err.message : t('settings.profile.upload-failed')
			})
		} finally {
			setRemoving(false)
		}
	}

	async function handleSaveDisplayName(event: FormEvent) {
		event.preventDefault()
		const trimmed = displayName.trim()
		if (!trimmed || !api.updateMyProfile) return
		setSavingName(true)
		setNotice(null)
		try {
			const updated = await api.updateMyProfile({ displayName: trimmed })
			await syncReplicaProfile(updated)
			setNotice({ tone: 'success', text: t('settings.profile.name-updated') })
		} catch (err) {
			setNotice({
				tone: 'danger',
				text: err instanceof Error ? err.message : t('settings.profile.name-failed')
			})
		} finally {
			setSavingName(false)
		}
	}

	const busy = uploading || removing || savingName
	const nameDirty = displayName.trim().length > 0 && displayName.trim() !== userDisplayName

	return (
		<SettingsCard labelledBy="profile-settings-heading">
			<SettingsCardHeader
				headingId="profile-settings-heading"
				icon={<User className="size-4" />}
				title={t('settings.profile.card-title')}
				description={t('settings.profile.card-desc')}
			/>
			<SettingsCardBody className="space-y-5">
				{notice ? (
					<SettingsNotice tone={notice.tone} onDismiss={() => setNotice(null)}>
						{notice.text}
					</SettingsNotice>
				) : null}

				<div className="flex flex-wrap items-center gap-4">
					<Avatar className="size-16 border border-border shadow-(--shadow-1)">
						{resolvedAvatar ? <AvatarImage src={resolvedAvatar} alt={userDisplayName} /> : null}
						<AvatarFallback className="text-base font-semibold">
							{getInitials(userDisplayName)}
						</AvatarFallback>
					</Avatar>

					<div className="min-w-0 flex-1 space-y-2">
						<div>
							<p className="text-sm font-medium text-foreground">{t('settings.profile.photo-label')}</p>
							<p className="text-xs text-muted-foreground">{t('settings.profile.photo-hint')}</p>
						</div>

						{canManageAvatar ? (
							<div className="flex flex-wrap items-center gap-2">
								<input
									ref={fileInputRef}
									type="file"
									accept={ACCEPT_ATTR}
									aria-label={t('settings.profile.photo-label')}
									className="sr-only"
									onChange={(ev) => void handleFileChange(ev)}
								/>
								<Button
									type="button"
									size="sm"
									tone="outline"
									disabled={busy}
									onClick={() => fileInputRef.current?.click()}
								>
									<Camera className="size-3.5" aria-hidden />
									<span>
										{uploading
											? t('settings.profile.uploading')
											: resolvedAvatar
												? t('settings.profile.change')
												: t('settings.profile.upload')}
									</span>
								</Button>
								{resolvedAvatar ? (
									<Button
										type="button"
										size="sm"
										tone="ghost"
										disabled={busy}
										onClick={() => void handleRemovePhoto()}
									>
										<Trash2 className="size-3.5" aria-hidden />
										<span>{removing ? t('settings.profile.removing') : t('settings.profile.remove')}</span>
									</Button>
								) : null}
							</div>
						) : null}
					</div>
				</div>

				{canEditName ? (
					<form
						onSubmit={(ev) => void handleSaveDisplayName(ev)}
						className="flex flex-wrap items-end gap-2.5 border-t border-border/70 pt-4"
					>
						<div className="min-w-48 flex-1 space-y-1.5">
							<label htmlFor="profile-display-name" className="block text-xs font-medium text-foreground">
								{t('settings.profile.display-name')}
							</label>
							<Input
								id="profile-display-name"
								value={displayName}
								maxLength={120}
								placeholder={t('settings.profile.display-name-placeholder')}
								onChange={(ev) => setDisplayName(ev.target.value)}
							/>
						</div>
						<Button type="submit" size="sm" disabled={busy || !nameDirty}>
							<Check className="size-3.5" aria-hidden />
							<span>{savingName ? t('settings.profile.saving') : t('settings.profile.save-name')}</span>
						</Button>
					</form>
				) : null}
			</SettingsCardBody>
		</SettingsCard>
	)
}

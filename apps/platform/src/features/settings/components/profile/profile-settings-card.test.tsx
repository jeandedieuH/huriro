import { activateI18n } from '@huriro/i18n'
import { SyncProvider } from '@huriro/sync-client'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createPreviewWorkspace } from '@/lib/preview-workspace'
import { WorkspaceProvider } from '@/lib/workspace'
import { ProfileSettingsCard } from './profile-settings-card'

describe('ProfileSettingsCard', () => {
	beforeAll(async () => {
		await activateI18n('en')
	})

	afterEach(() => {
		cleanup()
	})

	it('uploads a valid PNG photo, removes it back to initials, and updates display name', async () => {
		const boot = await createPreviewWorkspace()
		const uploadSpy = vi.fn(async () => ({
			id: boot.currentUserId,
			email: 'hagen@huriro.local',
			displayName: boot.userDisplayName,
			avatarUrl: `/api/v1/users/${boot.currentUserId}/avatar/0190a0b1-0000-7000-8000-000000000099.png`
		}))
		const deleteSpy = vi.fn(async () => ({
			id: boot.currentUserId,
			email: 'hagen@huriro.local',
			displayName: boot.userDisplayName,
			avatarUrl: null
		}))
		const updateNameSpy = vi.fn(async (body: { readonly displayName?: string }) => ({
			id: boot.currentUserId,
			email: 'hagen@huriro.local',
			displayName: body.displayName ?? boot.userDisplayName,
			avatarUrl: null
		}))

		try {
			render(
				<WorkspaceProvider
					boot={{
						...boot,
						api: {
							...boot.api,
							uploadMyAvatar: uploadSpy,
							deleteMyAvatar: deleteSpy,
							updateMyProfile: updateNameSpy
						}
					}}
				>
					<SyncProvider engine={boot.engine}>
						<ProfileSettingsCard />
					</SyncProvider>
				</WorkspaceProvider>
			)

			expect(screen.getByRole('button', { name: /Upload photo/i })).toBeInTheDocument()
			expect(screen.queryByRole('button', { name: /Remove photo/i })).toBeNull()

			const input = screen.getByLabelText('Profile photo') as HTMLInputElement
			const pngFile = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'avatar.png', {
				type: 'image/png'
			})
			fireEvent.change(input, { target: { files: [pngFile] } })

			await waitFor(() => {
				expect(uploadSpy).toHaveBeenCalledTimes(1)
				expect(screen.getByText('Profile photo updated.')).toBeInTheDocument()
			})
			expect(screen.getByRole('button', { name: /Change photo/i })).toBeInTheDocument()
			expect(screen.getByRole('button', { name: /Remove photo/i })).toBeInTheDocument()
			expect(boot.engine.collections.userAvailability.get(boot.currentUserId)?.avatarUrl).toContain(
				'/api/v1/users/'
			)

			// Remove photo resets back to initials
			fireEvent.click(screen.getByRole('button', { name: /Remove photo/i }))
			await waitFor(() => {
				expect(deleteSpy).toHaveBeenCalledTimes(1)
				expect(screen.getByText('Profile photo removed.')).toBeInTheDocument()
			})
			expect(screen.queryByRole('button', { name: /Remove photo/i })).toBeNull()

			// Update display name
			const nameInput = screen.getByLabelText('Display name')
			fireEvent.change(nameInput, { target: { value: 'Hagen K.' } })
			fireEvent.click(screen.getByRole('button', { name: /Save name/i }))
			await waitFor(() => {
				expect(updateNameSpy).toHaveBeenCalledWith({ displayName: 'Hagen K.' })
				expect(screen.getByText('Display name updated.')).toBeInTheDocument()
			})
		} finally {
			boot.engine.dispose()
		}
	})

	it('rejects unsupported file types before calling the server', async () => {
		const boot = await createPreviewWorkspace()
		const uploadSpy = vi.fn()
		try {
			render(
				<WorkspaceProvider
					boot={{
						...boot,
						api: { ...boot.api, uploadMyAvatar: uploadSpy }
					}}
				>
					<SyncProvider engine={boot.engine}>
						<ProfileSettingsCard />
					</SyncProvider>
				</WorkspaceProvider>
			)

			const input = screen.getByLabelText('Profile photo') as HTMLInputElement
			const svgFile = new File(['<svg></svg>'], 'bad.svg', { type: 'image/svg+xml' })
			fireEvent.change(input, { target: { files: [svgFile] } })

			expect(await screen.findByText('Choose a PNG, JPEG, WebP, or GIF image.')).toBeInTheDocument()
			expect(uploadSpy).not.toHaveBeenCalled()
		} finally {
			boot.engine.dispose()
		}
	})
})

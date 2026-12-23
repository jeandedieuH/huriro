import type { MeetingJoinTokenDto } from '@huriro/contracts'
import { activateI18n, t } from '@huriro/i18n'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { FullStageShell } from './stream-call-full-stage'
import { StreamCallRuntime } from './stream-call-runtime'

activateI18n('en')

const previewJoin: MeetingJoinTokenDto = {
	meetingId: '01950000-0000-7000-8000-000000001010',
	provider: 'getstream',
	apiKey: 'preview-key',
	callType: 'huriro_video',
	callId: 'preview-call',
	callCid: 'huriro_video:preview-call',
	token: 'preview-token',
	userId: '01950000-0000-7000-8000-000000001011',
	userName: 'Ada Lovelace',
	expiresAt: new Date(Date.now() + 900_000).toISOString(),
	expiresIn: 900,
	tier: 'video',
	capabilities: {
		callType: 'huriro_video',
		allowAudio: true,
		allowCamera: true,
		allowScreenShare: true,
		allowExternalGuests: true,
		maxCameraHeight: 720,
		maxScreenShareHeight: 1080
	}
}

function PreviewRuntime({ initiallyMinimized = false }: { readonly initiallyMinimized?: boolean }) {
	const [minimized, setMinimized] = useState(initiallyMinimized)
	return (
		<StreamCallRuntime
			join={previewJoin}
			title="Design review"
			minimized={minimized}
			isHost
			isPreview
			onToggleMinimized={setMinimized}
			onLeave={() => undefined}
		/>
	)
}

function FullStageLayout() {
	return (
		<FullStageShell
			join={previewJoin}
			title="Design review"
			minimized={false}
			isHost
			onToggleMinimized={() => undefined}
			onLeave={() => undefined}
			onEndForAll={() => undefined}
			onMuteAll={() => undefined}
			onToggleLock={() => undefined}
			onSendChat={() => undefined}
			chatMessages={[]}
			boardPanel={<div className="min-h-64 rounded-xl border border-border bg-card" />}
			call={undefined}
			isMuted={false}
			isCameraOn
			isSharing={false}
			micPending={false}
			cameraPending={false}
			sharePending={false}
			microphones={[
				{ deviceId: 'mic-1', label: 'MacBook Pro Microphone' },
				{ deviceId: 'mic-2', label: 'Studio USB Mic' }
			]}
			selectedMicrophoneId="mic-1"
			speakers={[
				{ deviceId: 'spk-1', label: 'MacBook Pro Speakers' },
				{ deviceId: 'spk-2', label: 'AirPods Pro' }
			]}
			selectedSpeakerId="spk-1"
			speakerSelectionSupported
			cameras={[
				{ deviceId: 'cam-1', label: 'FaceTime HD Camera' },
				{ deviceId: 'cam-2', label: 'Desk Webcam 4K' }
			]}
			selectedCameraId="cam-1"
			participantCount={3}
			callingStateLabel={t('meetings.status.live')}
			audioBlocked={false}
			deviceError={null}
			onToggleMic={() => undefined}
			onToggleCamera={() => undefined}
			onToggleScreenShare={() => undefined}
			onSelectMicrophone={() => undefined}
			onSelectCamera={() => undefined}
			onSelectSpeaker={() => undefined}
			onResumeAudio={() => undefined}
			stageContent={
				<div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
					{['AL', 'RR', 'HA'].map((initials) => (
						<div
							key={initials}
							className="flex aspect-video items-center justify-center rounded-xl border border-border bg-muted/40"
						>
							<div className="flex size-14 items-center justify-center rounded-full bg-secondary font-semibold text-secondary-foreground">
								{initials}
							</div>
						</div>
					))}
				</div>
			}
		/>
	)
}

const meta: Meta<typeof PreviewRuntime> = {
	title: 'Meetings/Stream Call Runtime',
	component: PreviewRuntime,
	parameters: { layout: 'fullscreen' }
}
export default meta
type Story = StoryObj<typeof PreviewRuntime>

export const OfflinePreviewExpanded: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		await expect(canvas.getByText('Offline preview')).toBeInTheDocument()
		await userEvent.click(canvas.getByRole('button', { name: 'Minimize' }))
		await expect(canvas.getByRole('button', { name: 'Expand meeting' })).toBeInTheDocument()
	}
}

export const OfflinePreviewMinimized: Story = {
	args: { initiallyMinimized: true },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		await userEvent.click(canvas.getByRole('button', { name: 'Expand meeting' }))
		await expect(
			canvas.getByText('No media devices or Stream connection are used in preview mode.')
		).toBeInTheDocument()
	}
}

export const ConnectedFullStageLayout: Story = {
	render: () => <FullStageLayout />
}

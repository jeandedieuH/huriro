import { t } from '@huriro/i18n'
import { Check, ChevronUp, Mic, Video, Volume2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'

export interface CallMediaDeviceOption {
	readonly deviceId: string
	readonly label: string
}

export interface AudioDeviceMenuProps {
	readonly microphones: readonly CallMediaDeviceOption[]
	readonly selectedMicrophoneId: string | undefined
	readonly speakers: readonly CallMediaDeviceOption[]
	readonly selectedSpeakerId: string | undefined
	readonly speakerSelectionSupported: boolean
	readonly tone: 'destructive' | 'outline'
	readonly disabled?: boolean | undefined
	readonly onSelectMicrophone: (deviceId: string | undefined) => void
	readonly onSelectSpeaker: (deviceId: string) => void
}

export interface CameraDeviceMenuProps {
	readonly cameras: readonly CallMediaDeviceOption[]
	readonly selectedCameraId: string | undefined
	readonly tone: 'default' | 'outline'
	readonly disabled?: boolean | undefined
	readonly onSelectCamera: (deviceId: string | undefined) => void
}

function fallbackLabelForKind(kind: 'microphone' | 'speaker' | 'camera', index: number): string {
	switch (kind) {
		case 'microphone':
			return t('meetings.device.microphone-fallback', { index })
		case 'speaker':
			return t('meetings.device.speaker-fallback', { index })
		case 'camera':
			return t('meetings.device.camera-fallback', { index })
	}
}

/** Deduplicate and label browser `MediaDeviceInfo` lists without relying on Stream SDK imports. */
export function normalizeCallDevices(
	devices: readonly MediaDeviceInfo[],
	kind: 'microphone' | 'speaker' | 'camera'
): CallMediaDeviceOption[] {
	const seen = new Set<string>()
	const normalized: CallMediaDeviceOption[] = []

	for (const device of devices) {
		const deviceId = device.deviceId.trim()
		if (!deviceId || seen.has(deviceId)) continue
		seen.add(deviceId)
		const trimmedLabel = device.label.trim()
		normalized.push({
			deviceId,
			label: trimmedLabel || fallbackLabelForKind(kind, normalized.length + 1)
		})
	}

	return normalized
}

interface DeviceOptionListProps {
	readonly devices: readonly CallMediaDeviceOption[]
	readonly selectedId: string | undefined
	readonly onSelectDefault: () => void
	readonly onSelectDevice: (deviceId: string) => void
}

function DeviceOptionList({ devices, selectedId, onSelectDefault, onSelectDevice }: DeviceOptionListProps) {
	if (devices.length === 0) {
		return <DropdownMenuItem disabled>{t('meetings.device.none-found')}</DropdownMenuItem>
	}

	const hasExplicitDefault = devices.some((device) => device.deviceId === 'default')
	const isDefaultSelected = !selectedId || !devices.some((device) => device.deviceId === selectedId)

	return (
		<>
			{hasExplicitDefault ? null : (
				<DropdownMenuItem onSelect={onSelectDefault}>
					{isDefaultSelected ? (
						<Check className="size-3.5 shrink-0" aria-hidden />
					) : (
						<span className="size-3.5 shrink-0" aria-hidden />
					)}
					<span className="min-w-0 flex-1 truncate">{t('meetings.device.system-default')}</span>
				</DropdownMenuItem>
			)}
			{devices.map((device) => {
				const isSelected = device.deviceId === selectedId || (device.deviceId === 'default' && !selectedId)
				return (
					<DropdownMenuItem key={device.deviceId} onSelect={() => onSelectDevice(device.deviceId)}>
						{isSelected ? (
							<Check className="size-3.5 shrink-0" aria-hidden />
						) : (
							<span className="size-3.5 shrink-0" aria-hidden />
						)}
						<span className="min-w-0 flex-1 truncate">{device.label}</span>
					</DropdownMenuItem>
				)
			})}
		</>
	)
}

/** Split-button dropdown for switching microphone input and (when supported) speaker output. */
export function AudioDeviceMenu({
	microphones,
	selectedMicrophoneId,
	speakers,
	selectedSpeakerId,
	speakerSelectionSupported,
	tone,
	disabled,
	onSelectMicrophone,
	onSelectSpeaker
}: AudioDeviceMenuProps) {
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button
					type="button"
					size="sm"
					tone={tone}
					disabled={disabled}
					aria-label={t('meetings.device.select-audio')}
					className="rounded-l-none border-l-0 px-1.5"
				>
					<ChevronUp className="size-3.5" aria-hidden />
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent side="top" align="start" className="max-h-72 w-64 overflow-y-auto">
				<DropdownMenuLabel className="flex items-center gap-1.5">
					<Mic className="size-3.5 shrink-0" aria-hidden />
					<span>{t('meetings.device.microphone')}</span>
				</DropdownMenuLabel>
				<DeviceOptionList
					devices={microphones}
					selectedId={selectedMicrophoneId}
					onSelectDefault={() => onSelectMicrophone(undefined)}
					onSelectDevice={(deviceId) => onSelectMicrophone(deviceId)}
				/>
				{speakerSelectionSupported ? (
					<>
						<DropdownMenuSeparator />
						<DropdownMenuLabel className="flex items-center gap-1.5">
							<Volume2 className="size-3.5 shrink-0" aria-hidden />
							<span>{t('meetings.device.speaker')}</span>
						</DropdownMenuLabel>
						<DeviceOptionList
							devices={speakers}
							selectedId={selectedSpeakerId}
							onSelectDefault={() => onSelectSpeaker('')}
							onSelectDevice={(deviceId) => onSelectSpeaker(deviceId)}
						/>
					</>
				) : null}
			</DropdownMenuContent>
		</DropdownMenu>
	)
}

/** Split-button dropdown for switching the active camera input device. */
export function CameraDeviceMenu({
	cameras,
	selectedCameraId,
	tone,
	disabled,
	onSelectCamera
}: CameraDeviceMenuProps) {
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button
					type="button"
					size="sm"
					tone={tone}
					disabled={disabled}
					aria-label={t('meetings.device.select-camera')}
					className="rounded-l-none border-l-0 px-1.5"
				>
					<ChevronUp className="size-3.5" aria-hidden />
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent side="top" align="start" className="max-h-72 w-64 overflow-y-auto">
				<DropdownMenuLabel className="flex items-center gap-1.5">
					<Video className="size-3.5 shrink-0" aria-hidden />
					<span>{t('meetings.device.camera')}</span>
				</DropdownMenuLabel>
				<DeviceOptionList
					devices={cameras}
					selectedId={selectedCameraId}
					onSelectDefault={() => onSelectCamera(undefined)}
					onSelectDevice={(deviceId) => onSelectCamera(deviceId)}
				/>
			</DropdownMenuContent>
		</DropdownMenu>
	)
}

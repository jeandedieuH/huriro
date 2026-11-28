import { t } from '@huriro/i18n'
import { Camera, Mic } from 'lucide-react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import { DEFAULT_DEVICE_VALUE, type MediaDeviceOption } from './media-clip-utils'

export interface ClipDeviceControlsProps {
	readonly showCamera: boolean
	readonly cameras: readonly MediaDeviceOption[]
	readonly microphones: readonly MediaDeviceOption[]
	readonly selectedVideoDeviceId: string
	readonly selectedAudioDeviceId: string
	readonly disabled: boolean
	readonly compact?: boolean | undefined
	readonly onSelectCamera: (deviceId: string) => void
	readonly onSelectMicrophone: (deviceId: string) => void
}

interface DeviceSelectRowProps {
	readonly label: string
	readonly icon: 'camera' | 'microphone'
	readonly options: readonly MediaDeviceOption[]
	readonly value: string
	readonly disabled: boolean
	readonly compact?: boolean | undefined
	readonly onValueChange: (deviceId: string) => void
}

function DeviceSelectRow({
	label,
	icon,
	options,
	value,
	disabled,
	compact,
	onValueChange
}: DeviceSelectRowProps) {
	const validIds = new Set(options.map((opt) => opt.deviceId))
	const hasExplicitDefault = options.some((opt) => opt.deviceId === 'default')
	const showDefaultItem = options.length === 0 || value === DEFAULT_DEVICE_VALUE || !hasExplicitDefault
	const effectiveValue = validIds.has(value)
		? value
		: showDefaultItem
			? DEFAULT_DEVICE_VALUE
			: (options[0]?.deviceId ?? DEFAULT_DEVICE_VALUE)

	return (
		<div className={cn('flex items-center gap-2', compact ? 'min-w-0 flex-1' : 'min-w-0')}>
			<Select value={effectiveValue} disabled={disabled} onValueChange={onValueChange}>
				<SelectTrigger
					aria-label={label}
					className={cn(
						'bg-background text-xs',
						compact ? 'h-8 rounded-lg px-2.5' : 'h-8.5 rounded-lg px-2.5'
					)}
				>
					<div className="flex min-w-0 flex-1 items-center gap-2 text-start">
						{icon === 'camera' ? (
							<Camera className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
						) : (
							<Mic className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
						)}
						<span className="min-w-0 truncate">
							<SelectValue placeholder={t('chat.clip.device-default')} />
						</span>
					</div>
				</SelectTrigger>
				<SelectContent>
					{showDefaultItem ? (
						<SelectItem value={DEFAULT_DEVICE_VALUE}>{t('chat.clip.device-default')}</SelectItem>
					) : null}
					{options.map((device) => (
						<SelectItem key={device.deviceId} value={device.deviceId}>
							{device.label}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
		</div>
	)
}

/** Accessible Camera & Microphone selector bar shared between video and audio clip recorders. */
export function ClipDeviceControls({
	showCamera,
	cameras,
	microphones,
	selectedVideoDeviceId,
	selectedAudioDeviceId,
	disabled,
	compact,
	onSelectCamera,
	onSelectMicrophone
}: ClipDeviceControlsProps) {
	if (!showCamera) {
		return (
			<div className="w-full sm:max-w-72">
				<DeviceSelectRow
					label={t('chat.clip.microphone-label')}
					icon="microphone"
					options={microphones}
					value={selectedAudioDeviceId}
					disabled={disabled}
					compact={compact}
					onValueChange={onSelectMicrophone}
				/>
			</div>
		)
	}

	return (
		<div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
			<DeviceSelectRow
				label={t('chat.clip.camera-label')}
				icon="camera"
				options={cameras}
				value={selectedVideoDeviceId}
				disabled={disabled}
				onValueChange={onSelectCamera}
			/>
			<DeviceSelectRow
				label={t('chat.clip.microphone-label')}
				icon="microphone"
				options={microphones}
				value={selectedAudioDeviceId}
				disabled={disabled}
				onValueChange={onSelectMicrophone}
			/>
		</div>
	)
}

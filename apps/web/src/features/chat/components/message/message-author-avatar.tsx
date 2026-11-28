import type { UserAvailabilityDto } from '@huriro/contracts'
import { Bot } from 'lucide-react'
import { AvailabilityDot, UserAvailabilityCard } from '@/features/availability'
import { cn } from '@/lib/utils'
import { getAuthorAvatarTone, getAuthorInitials } from './message-utils'

export interface MessageAuthorAvatarProps {
	readonly authorId: string
	readonly authorName: string
	readonly authorType: 'user' | 'agent'
	readonly availability?: UserAvailabilityDto | null | undefined
	readonly presenceOnline?: boolean | undefined
}

/** Squircle author avatar with live availability dot and interactive profile card for users. */
export function MessageAuthorAvatar({
	authorId,
	authorName,
	authorType,
	availability,
	presenceOnline = false
}: MessageAuthorAvatarProps) {
	if (authorType === 'agent') {
		return (
			<div
				aria-hidden
				className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary ring-1 ring-inset ring-primary/25"
			>
				<Bot className="size-4" />
			</div>
		)
	}

	const avatarInner = (
		<>
			<span
				className={cn(
					'flex size-9 items-center justify-center rounded-xl text-xs font-semibold tracking-tight ring-1 ring-inset select-none',
					getAuthorAvatarTone(authorId)
				)}
			>
				{getAuthorInitials(authorName)}
			</span>
			{availability ? (
				<AvailabilityDot
					state={availability.effectiveState}
					size="sm"
					className="absolute -end-0.5 -bottom-0.5"
				/>
			) : presenceOnline ? (
				<span
					aria-hidden
					className="absolute -end-0.5 -bottom-0.5 size-2.5 rounded-full bg-success ring-2 ring-background"
				/>
			) : null}
		</>
	)

	if (!availability) {
		return <div className="relative inline-flex shrink-0">{avatarInner}</div>
	}

	// Native <button> trigger ensures accessible keyboard activation inside Radix PopoverTrigger.
	return (
		<UserAvailabilityCard availability={availability}>
			<button
				type="button"
				aria-label={authorName}
				className="relative inline-flex shrink-0 cursor-pointer rounded-xl transition-transform duration-(--motion-duration-fast) hover:scale-[1.03]"
			>
				{avatarInner}
			</button>
		</UserAvailabilityCard>
	)
}

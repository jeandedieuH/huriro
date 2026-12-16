import { t } from '@huriro/i18n'
import { ChevronDown, Sparkles } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'

export interface ScopedAiActionMenuItem {
	readonly id: string
	readonly label: string
	readonly description?: string
	readonly icon?: ReactNode
	readonly disabled?: boolean
	readonly onSelect: () => void
}

export interface ScopedAiActionMenuProps {
	readonly items: readonly ScopedAiActionMenuItem[]
	readonly triggerLabel?: string
	readonly disabled?: boolean
	readonly tone?: 'outline' | 'ghost'
	readonly className?: string
	readonly align?: 'start' | 'center' | 'end'
}

/** Verb-local compact action trigger — intentionally a menu, not another permanent rail. */
export function ScopedAiActionMenu({
	items,
	triggerLabel,
	disabled,
	tone = 'outline',
	className,
	align = 'end'
}: ScopedAiActionMenuProps) {
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button
					type="button"
					tone={tone}
					size="sm"
					disabled={disabled}
					aria-label={triggerLabel ?? t('ai.scoped.action-menu')}
					className={cn(
						'min-h-11 gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
						className
					)}
				>
					<Sparkles aria-hidden="true" />
					<span>{triggerLabel ?? t('ai.scoped.action-menu')}</span>
					<ChevronDown aria-hidden="true" />
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align={align} className="w-72">
				<DropdownMenuLabel>{t('ai.scoped.action-menu.hint')}</DropdownMenuLabel>
				<DropdownMenuSeparator />
				{items.map((item) => (
					<DropdownMenuItem
						key={item.id}
						disabled={item.disabled}
						onSelect={() => item.onSelect()}
						className="min-h-11 cursor-pointer items-start py-2"
					>
						{item.icon ? <span className="mt-0.5 shrink-0 [&_svg]:size-4">{item.icon}</span> : null}
						<span className="min-w-0 flex-1">
							<span className="block text-sm font-medium">{item.label}</span>
							{item.description ? (
								<span className="mt-0.5 block text-xs text-muted-foreground">{item.description}</span>
							) : null}
						</span>
					</DropdownMenuItem>
				))}
			</DropdownMenuContent>
		</DropdownMenu>
	)
}

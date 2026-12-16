import type { AiScopedLinkedReference, DocPageDto, TaskDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { type HuriroSyncEngine, useCollectionItems, useOptionalSyncEngine } from '@huriro/sync-client'
import { Plus, Search } from 'lucide-react'
import { useId, useMemo, useRef, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { ScopeChips } from './scope-chips'

export const SCOPED_AI_MAX_REFERENCES = 5

export interface ScopedAiSourcePickerProps {
	readonly value: readonly AiScopedLinkedReference[]
	readonly onChange: (references: AiScopedLinkedReference[]) => void
	readonly maxReferences?: number
	readonly disabled?: boolean
	readonly tone?: 'outline' | 'ghost'
	readonly compact?: boolean
	readonly triggerClassName?: string
	readonly className?: string
}

interface SourceCandidate {
	readonly reference: AiScopedLinkedReference
	readonly label: string
	readonly detail: string
}

function referenceKey(reference: AiScopedLinkedReference): string {
	return `${reference.entityType}:${reference.entityId}`
}

function taskCandidate(task: TaskDto): SourceCandidate {
	return {
		reference: { entityType: 'task', entityId: task.id },
		label: `${task.identifier} — ${task.title}`,
		detail: task.identifier
	}
}

function docCandidate(page: DocPageDto): SourceCandidate {
	return {
		reference: { entityType: 'doc_page', entityId: page.id },
		label: page.title,
		detail: page.slug
	}
}

function fallbackLabel(reference: AiScopedLinkedReference): string {
	const typeLabel =
		reference.entityType === 'task' ? t('ai.scoped.sources.type.task') : t('ai.scoped.sources.type.doc-page')
	return `${typeLabel} ${reference.entityId.slice(0, 8)}`
}

function ScopedAiSourcePickerInner({
	engine,
	value,
	onChange,
	maxReferences = SCOPED_AI_MAX_REFERENCES,
	disabled,
	tone = 'outline',
	compact = false,
	triggerClassName,
	className
}: ScopedAiSourcePickerProps & { readonly engine: HuriroSyncEngine }) {
	const tasks = useCollectionItems(engine.collections.tasks)
	const docPages = useCollectionItems(engine.collections.docPages)
	const [open, setOpen] = useState(false)
	const [query, setQuery] = useState('')
	const inputRef = useRef<HTMLInputElement>(null)
	const searchInputId = useId()
	const searchLabelId = useId()
	const selectedKeys = useMemo(() => new Set(value.map(referenceKey)), [value])
	const atCap = value.length >= maxReferences

	const candidates = useMemo(() => {
		const normalizedQuery = query.trim().toLocaleLowerCase()
		const all: SourceCandidate[] = [
			...tasks.filter((task) => !task.deletedAt).map(taskCandidate),
			...docPages.filter((page) => !page.archivedAt && page.pageKind !== 'whiteboard').map(docCandidate)
		]
		const filtered = normalizedQuery
			? all.filter((candidate) =>
					`${candidate.label} ${candidate.detail}`.toLocaleLowerCase().includes(normalizedQuery)
				)
			: all
		return filtered.sort((a, b) => a.label.localeCompare(b.label)).slice(0, 30)
	}, [docPages, query, tasks])

	const chips = value.map((reference) => {
		const known =
			reference.entityType === 'task'
				? tasks.find((task) => task.id === reference.entityId)
				: docPages.find((page) => page.id === reference.entityId)
		const label = known
			? reference.entityType === 'task'
				? `${(known as TaskDto).identifier} — ${(known as TaskDto).title}`
				: (known as DocPageDto).title
			: fallbackLabel(reference)
		return {
			id: referenceKey(reference),
			label,
			onRemove: disabled
				? undefined
				: () => onChange(value.filter((item) => referenceKey(item) !== referenceKey(reference)))
		}
	})

	function addReference(candidate: SourceCandidate) {
		if (disabled || atCap || selectedKeys.has(referenceKey(candidate.reference))) return
		// References are part of the scoped key. Consumers freeze this array at
		// action invocation; picker edits afterwards prepare the next invocation only.
		onChange([...value, candidate.reference])
		setQuery('')
		inputRef.current?.focus()
	}

	return (
		<div className={cn(compact ? 'flex flex-wrap items-center gap-1.5 space-y-0' : 'space-y-2', className)}>
			<ScopeChips chips={chips} {...(compact ? {} : { label: t('ai.scoped.sources.explicit') })} />
			<Popover open={open} onOpenChange={setOpen}>
				<PopoverTrigger asChild>
					<Button
						type="button"
						tone={tone}
						size="sm"
						disabled={disabled || atCap}
						className={cn(
							'min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
							triggerClassName
						)}
					>
						<Plus aria-hidden="true" />
						{t('ai.scoped.sources.add')}
					</Button>
				</PopoverTrigger>
				<PopoverContent align="start" aria-labelledby={searchLabelId} className="w-80 space-y-2">
					<div className="space-y-1.5">
						<label
							id={searchLabelId}
							htmlFor={searchInputId}
							className="text-xs font-medium text-muted-foreground"
						>
							{t('ai.scoped.sources.search-label')}
						</label>
						<div className="relative">
							<Search
								className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
								aria-hidden="true"
							/>
							<Input
								id={searchInputId}
								ref={inputRef}
								value={query}
								onChange={(event) => setQuery(event.target.value)}
								placeholder={t('ai.scoped.sources.search-placeholder')}
								className="min-h-11 pl-8"
							/>
						</div>
					</div>
					{atCap ? (
						<p className="text-xs text-muted-foreground">
							{t('ai.scoped.sources.max', { count: maxReferences })}
						</p>
					) : null}
					{candidates.length === 0 ? (
						<p className="rounded-md border border-dashed border-border p-3 text-sm text-muted-foreground">
							{t('ai.scoped.sources.empty')}
						</p>
					) : (
						<ul className="max-h-72 space-y-1 overflow-auto">
							{candidates.map((candidate) => {
								const selected = selectedKeys.has(referenceKey(candidate.reference))
								return (
									<li key={referenceKey(candidate.reference)}>
										<button
											type="button"
											disabled={selected || atCap}
											onClick={() => addReference(candidate)}
											className={cn(
												'flex min-h-11 w-full items-center justify-between gap-2 rounded-md px-2 py-2 text-left text-sm',
												'transition-colors duration-(--motion-duration-fast) hover:bg-accent hover:text-accent-foreground',
												'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50'
											)}
										>
											<span className="min-w-0">
												<span className="block truncate font-medium">{candidate.label}</span>
												<span className="block truncate text-xs text-muted-foreground">
													{candidate.detail}
												</span>
											</span>
											<Badge tone="outline" className="shrink-0">
												{candidate.reference.entityType === 'task'
													? t('ai.scoped.sources.type.task')
													: t('ai.scoped.sources.type.doc-page')}
											</Badge>
										</button>
									</li>
								)
							})}
						</ul>
					)}
				</PopoverContent>
			</Popover>
		</div>
	)
}

/**
 * Local-only explicit source picker backed by the already-replicated task/doc
 * collections. It performs no server search and never widens scope implicitly.
 */
export function ScopedAiSourcePicker(props: ScopedAiSourcePickerProps) {
	const engine = useOptionalSyncEngine()
	if (!engine) {
		return (
			<div
				className={cn(
					props.compact ? 'flex flex-wrap items-center gap-1.5 space-y-0' : 'space-y-2',
					props.className
				)}
			>
				<ScopeChips
					chips={props.value.map((reference) => ({
						id: referenceKey(reference),
						label: fallbackLabel(reference)
					}))}
					{...(props.compact ? {} : { label: t('ai.scoped.sources.explicit') })}
				/>
				<Button
					type="button"
					tone={props.tone ?? 'outline'}
					size="sm"
					disabled
					className={cn('min-h-11', props.triggerClassName)}
				>
					<Plus aria-hidden="true" />
					{t('ai.scoped.sources.add')}
				</Button>
			</div>
		)
	}
	return <ScopedAiSourcePickerInner {...props} engine={engine} />
}

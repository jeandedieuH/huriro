import { t } from '@huriro/i18n'
import type { Editor } from '@tiptap/react'
import {
	Bold,
	Code,
	Heading2,
	Italic,
	List,
	ListOrdered,
	ListTodo,
	type LucideIcon,
	Quote,
	SquareCode,
	Strikethrough,
	Underline
} from 'lucide-react'
import type { KeyboardEvent } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export interface RichTextToolbarProps {
	readonly editor: Editor
	readonly controlsId?: string | undefined
}

interface ToolbarAction {
	readonly id: string
	readonly label: string
	readonly icon: LucideIcon
	readonly pressed: boolean
	readonly run: () => void
}

/**
 * Fixed compact toolbar for task descriptions. Buttons keep selection in the
 * editor and expose one roving tab stop, matching the toolbar keyboard pattern.
 */
export function RichTextToolbar({ editor, controlsId }: RichTextToolbarProps) {
	const toolbarRef = useRef<HTMLDivElement>(null)
	const [activeIndex, setActiveIndex] = useState(0)
	const [, setTransactionVersion] = useState(0)

	// TipTap mutates the Editor instance in place; subscribing to transactions is
	// what keeps aria-pressed/visual toggle state in sync with the selection.
	useEffect(() => {
		const rerender = () => setTransactionVersion((version) => version + 1)
		editor.on('transaction', rerender)
		return () => {
			editor.off('transaction', rerender)
		}
	}, [editor])

	const groups: readonly (readonly ToolbarAction[])[] = [
		[
			{
				id: 'bold',
				label: t('tasks.richtext.bold'),
				icon: Bold,
				pressed: editor.isActive('bold'),
				run: () => editor.chain().focus().toggleBold().run()
			},
			{
				id: 'italic',
				label: t('tasks.richtext.italic'),
				icon: Italic,
				pressed: editor.isActive('italic'),
				run: () => editor.chain().focus().toggleItalic().run()
			},
			{
				id: 'underline',
				label: t('tasks.richtext.underline'),
				icon: Underline,
				pressed: editor.isActive('underline'),
				run: () => editor.chain().focus().toggleUnderline().run()
			},
			{
				id: 'strike',
				label: t('tasks.richtext.strike'),
				icon: Strikethrough,
				pressed: editor.isActive('strike'),
				run: () => editor.chain().focus().toggleStrike().run()
			},
			{
				id: 'inline-code',
				label: t('tasks.richtext.inline-code'),
				icon: Code,
				pressed: editor.isActive('code'),
				run: () => editor.chain().focus().toggleCode().run()
			}
		],
		[
			{
				id: 'heading',
				label: t('tasks.richtext.heading'),
				icon: Heading2,
				pressed: editor.isActive('heading', { level: 2 }),
				run: () => editor.chain().focus().toggleHeading({ level: 2 }).run()
			},
			{
				id: 'bullet-list',
				label: t('tasks.richtext.bullet-list'),
				icon: List,
				pressed: editor.isActive('bulletList'),
				run: () => editor.chain().focus().toggleBulletList().run()
			},
			{
				id: 'ordered-list',
				label: t('tasks.richtext.ordered-list'),
				icon: ListOrdered,
				pressed: editor.isActive('orderedList'),
				run: () => editor.chain().focus().toggleOrderedList().run()
			},
			{
				id: 'task-list',
				label: t('tasks.richtext.task-list'),
				icon: ListTodo,
				pressed: editor.isActive('taskList'),
				run: () => editor.chain().focus().toggleTaskList().run()
			},
			{
				id: 'quote',
				label: t('tasks.richtext.quote'),
				icon: Quote,
				pressed: editor.isActive('blockquote'),
				run: () => editor.chain().focus().toggleBlockquote().run()
			},
			{
				id: 'code-block',
				label: t('tasks.richtext.code-block'),
				icon: SquareCode,
				pressed: editor.isActive('codeBlock'),
				run: () => editor.chain().focus().toggleCodeBlock().run()
			}
		]
	]
	const actions = groups.flat()

	const focusItem = (index: number) => {
		const items = Array.from(
			toolbarRef.current?.querySelectorAll<HTMLButtonElement>('button[data-toolbar-item]') ?? []
		)
		items[index]?.focus()
	}

	const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
		const rtl = toolbarRef.current ? getComputedStyle(toolbarRef.current).direction === 'rtl' : false
		const forwardKey = rtl ? 'ArrowLeft' : 'ArrowRight'
		const backwardKey = rtl ? 'ArrowRight' : 'ArrowLeft'
		let nextIndex: number | null = null
		if (event.key === forwardKey) nextIndex = (activeIndex + 1) % actions.length
		if (event.key === backwardKey) nextIndex = (activeIndex - 1 + actions.length) % actions.length
		if (event.key === 'Home') nextIndex = 0
		if (event.key === 'End') nextIndex = actions.length - 1
		if (nextIndex === null) return
		event.preventDefault()
		setActiveIndex(nextIndex)
		focusItem(nextIndex)
	}

	let actionIndex = -1
	return (
		<div
			ref={toolbarRef}
			role="toolbar"
			aria-label={t('tasks.richtext.toolbar')}
			aria-controls={controlsId}
			className="flex flex-wrap items-center gap-0.5 rounded-t-md border border-b-0 border-input bg-muted/40 px-1.5 py-1"
			onKeyDown={handleKeyDown}
			{...({ focusgroup: 'toolbar wrap' } as Record<string, string>)}
		>
			{groups.map((group, groupIndex) => (
				// biome-ignore lint/a11y/useSemanticElements: the ARIA toolbar pattern requires named role="group" containers here.
				<div
					key={groupIndex === 0 ? 'text-style' : 'blocks'}
					role="group"
					className="flex items-center gap-0.5"
					aria-label={t(groupIndex === 0 ? 'tasks.richtext.style-group' : 'tasks.richtext.blocks-group')}
				>
					{groupIndex > 0 ? (
						// biome-ignore lint/a11y/useSemanticElements: vertical toolbar separators require role="separator"; hr is horizontal-only.
						<span
							role="separator"
							aria-orientation="vertical"
							className="mx-1 h-5 w-px border-l border-border"
						/>
					) : null}
					{group.map((action) => {
						actionIndex += 1
						const itemIndex = actionIndex
						const Icon = action.icon
						return (
							<Button
								key={action.id}
								type="button"
								tone="ghost"
								size="icon"
								data-toolbar-item
								tabIndex={itemIndex === activeIndex ? 0 : -1}
								aria-label={action.label}
								aria-pressed={action.pressed}
								title={action.label}
								className={cn(
									'size-7 rounded-sm text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring',
									action.pressed && 'bg-accent text-accent-foreground shadow-xs'
								)}
								onFocus={() => setActiveIndex(itemIndex)}
								onMouseDown={(event) => event.preventDefault()}
								onClick={action.run}
							>
								<Icon className="size-3.5" aria-hidden />
							</Button>
						)
					})}
				</div>
			))}
		</div>
	)
}

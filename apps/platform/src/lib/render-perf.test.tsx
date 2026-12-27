/**
 * Render-cost probe for the two heaviest lists. Prints timings (`RENDER_PERF=1`)
 * so before/after runs can be compared; jsdom timings are relative, not absolute.
 */

import { appendFileSync } from 'node:fs'
import type { ChatMessageDto, TaskDto, UserAvailabilityDto } from '@huriro/contracts'
import { activateI18n } from '@huriro/i18n'
import { SyncProvider } from '@huriro/sync-client'
import { act, render } from '@testing-library/react'
import { describe, it } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useAvailabilityStore } from '@/features/availability/store/availability-store'
import { MessageList } from '@/features/chat/components/message-list'
import { TaskListView } from '@/features/tasks/components/task-list-view'
import { createPreviewWorkspace } from '@/lib/sync-bootstrap'
import { WorkspaceProvider } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'

activateI18n('en')

const noop = async () => {}

/** vitest intercepts console output, so results go straight to a file. */
function report(line: string) {
	appendFileSync(
		process.env['RENDER_PERF_OUT'] ?? 'render-perf.txt',
		`${line}
`
	)
}

function timed(fn: () => void): number {
	const started = performance.now()
	act(fn)
	return +(performance.now() - started).toFixed(1)
}

describe.runIf(process.env['RENDER_PERF'] === '1')('render cost', () => {
	it('tasks: 1,000-row list', async () => {
		const boot = await createPreviewWorkspace()
		const seed = boot.engine.collections.tasks.toArray[0] as TaskDto
		const tasks = Array.from({ length: 1000 }, (_, i) => ({
			...seed,
			id: `perf-${i}`,
			identifier: `PERF-${i}`,
			position: `a${String(i).padStart(5, '0')}`,
			parentId: null
		}))
		const statusesById = new Map(boot.engine.collections.projectStatuses.toArray.map((s) => [s.id, s]))
		const membersById = new Map()
		const view = (rows: readonly TaskDto[], pending: ReadonlySet<string>) => (
			<WorkspaceProvider boot={boot}>
				<SyncProvider engine={boot.engine}>
					<TaskListView
						tasks={rows}
						statusesById={statusesById}
						membersById={membersById}
						pendingEntityIds={pending}
						hasActiveFilters={false}
					/>
				</SyncProvider>
			</WorkspaceProvider>
		)
		const mountStart = performance.now()
		const { rerender, unmount } = render(view(tasks, new Set()))
		const mountMs = +(performance.now() - mountStart).toFixed(1)
		const editMs = timed(() =>
			rerender(
				view(
					tasks.map((x, i) => (i === 3 ? { ...x, title: 'edited' } : x)),
					new Set(['perf-3'])
				)
			)
		)
		const focusMs = timed(() => useUiStore.setState({ focusedTaskId: 'perf-10' }))
		report(`RENDER tasks mount=${mountMs} oneEdit=${editMs} moveFocus=${focusMs}`)
		unmount()
		boot.engine.dispose()
	}, 120_000)

	it('chat: 100 messages, 100 members', async () => {
		const boot = await createPreviewWorkspace()
		const day = [{ start: '09:00', end: '17:00' }]
		const base = boot.engine.collections.userAvailability.toArray[0] as UserAvailabilityDto
		boot.engine.collections.userAvailabilityManaged.upsertMany(
			Array.from({ length: 100 }, (_, i) => ({
				...base,
				id: `m-${i}`,
				userId: `m-${i}`,
				manualState: 'auto',
				timezone: 'Africa/Kigali',
				workingHours: {
					enabled: true,
					timezone: 'Africa/Kigali',
					days: { mon: day, tue: day, wed: day, thu: day, fri: day, sat: [], sun: [] }
				}
			})) as unknown as UserAvailabilityDto[],
			{ force: true }
		)
		const channelId = (await boot.api.listChannels())[0]?.id ?? ''
		const seed = (await boot.api.listMessages(channelId)).data[0] as ChatMessageDto
		const messages = Array.from({ length: 100 }, (_, i) => ({
			...seed,
			id: `msg-${i}`,
			authorId: `m-${i}`,
			authorType: 'user' as const,
			channelSeq: i + 1
		}))
		const mountStart = performance.now()
		const { unmount } = render(
			<TooltipProvider>
				<WorkspaceProvider boot={boot}>
					<SyncProvider engine={boot.engine}>
						<MessageList
							messages={messages}
							currentUserId={boot.currentUserId}
							onReply={noop}
							onEdit={noop}
							onDelete={noop}
							onToggleReaction={noop}
						/>
					</SyncProvider>
				</WorkspaceProvider>
			</TooltipProvider>
		)
		const mountMs = +(performance.now() - mountStart).toFixed(1)
		const presenceMs = timed(() =>
			useAvailabilityStore.getState().setPresence([{ userId: 'm-1', status: 'online', lastSeenAt: 1 }])
		)
		report(`RENDER chat mount=${mountMs} onePresenceTick=${presenceMs}`)
		unmount()
		boot.engine.dispose()
	}, 240_000)
})

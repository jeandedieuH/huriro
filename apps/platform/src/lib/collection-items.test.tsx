import type { ProjectDto } from '@huriro/contracts'
import { HuriroSyncEngine, useCollectionItem, useCollectionItems } from '@huriro/sync-client'
import { act, render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it } from 'vitest'

const WS_ID = '0190a0b1-9a9a-7000-8000-000000000001'
const USER_ID = '0190a0b1-9a9a-7000-8000-000000000002'

function row(id: string): ProjectDto {
	return { id } as ProjectDto
}

function makeEngine(): HuriroSyncEngine {
	return new HuriroSyncEngine({ workspaceId: WS_ID, currentUserId: USER_ID })
}

interface CollectionItemsListenerProps {
	readonly collection: HuriroSyncEngine['collections']['projects']
	readonly onItems: (items: readonly ProjectDto[]) => void
}

function CollectionItemsListener({ collection, onItems }: CollectionItemsListenerProps): ReactNode {
	onItems(useCollectionItems(collection))
	return null
}

function RenderWriteProbe({ write }: { readonly write: () => void }): ReactNode {
	write()
	return null
}

describe('useCollectionItems shared collection store', () => {
	it('gives N hooks the same array reference over exactly one collection subscription and unsubscribes at zero', () => {
		const engine = makeEngine()
		const collection = engine.collections.projects
		const originalSubscribe = collection.subscribeChanges.bind(collection)
		let activeSubscriptions = 0
		collection.subscribeChanges = ((listener, opts) => {
			activeSubscriptions += 1
			const sub = originalSubscribe(listener, opts)
			return {
				unsubscribe: () => {
					activeSubscriptions -= 1
					sub.unsubscribe()
				}
			}
		}) as typeof collection.subscribeChanges

		const seen: Array<readonly ProjectDto[]> = []
		const onItems = (items: readonly ProjectDto[]) => {
			seen.push(items)
		}

		const view = render(
			<>
				<CollectionItemsListener collection={collection} onItems={onItems} />
				<CollectionItemsListener collection={collection} onItems={onItems} />
			</>
		)
		expect(activeSubscriptions).toBe(1)
		expect(seen.length).toBeGreaterThanOrEqual(2)
		expect(seen[0]).toBe(seen[1])

		view.unmount()
		expect(activeSubscriptions).toBe(0)
		engine.dispose()
	})

	it('preserves unchanged row identity, reflects deletes, and does not lose writes between render and subscribe', () => {
		const engine = makeEngine()
		const collection = engine.collections.projects
		const a = row('a')
		const b = row('b')
		engine.collections.projectsManaged.upsertMany([a, b])

		let latest: readonly ProjectDto[] = []
		let wroteDuringRender = false
		const writeOnce = () => {
			// Deliberately mutate after the listener's render snapshot but before the
			// passive-effect subscription; the first subscribe must refresh its snapshot.
			if (wroteDuringRender) return
			wroteDuringRender = true
			engine.collections.projectsManaged.upsertMany([row('c')])
		}

		render(
			<>
				<CollectionItemsListener
					collection={collection}
					onItems={(items) => {
						latest = items
					}}
				/>
				<RenderWriteProbe write={writeOnce} />
			</>
		)
		expect(latest.map((item) => item.id)).toEqual(['a', 'b', 'c'])
		const beforeUpdate = latest

		act(() => {
			engine.collections.projectsManaged.upsertMany([{ ...a, title: 'changed' } as ProjectDto])
		})
		expect(latest).not.toBe(beforeUpdate)
		expect(latest.find((item) => item.id === 'b')).toBe(beforeUpdate.find((item) => item.id === 'b'))

		act(() => {
			engine.collections.projectsManaged.deleteMany(['a'])
		})
		expect(latest.map((item) => item.id)).toEqual(['b', 'c'])
		engine.dispose()
	})
})

interface CollectionItemListenerProps {
	readonly collection: HuriroSyncEngine['collections']['projects']
	readonly id: string
	readonly onRow: (row: ProjectDto | null) => void
}

function CollectionItemListener({ collection, id, onRow }: CollectionItemListenerProps): ReactNode {
	onRow(useCollectionItem<ProjectDto>(collection, id))
	return null
}

describe('useCollectionItem row identity', () => {
	// Regression: collection.get() re-enriches rows through a cache that is not
	// identity-stable for a live subscribed collection. Multiple row consumers of
	// one collection used to trigger "Maximum update depth exceeded" on mount.
	it('mounts many row consumers without looping and keeps row identity stable', () => {
		const engine = makeEngine()
		const collection = engine.collections.projects
		const ids = Array.from({ length: 12 }, (_, i) => 'row-' + i)
		engine.collections.projectsManaged.upsertMany(ids.map((id) => row(id)))

		const seenByKey = new Map<string, Array<ProjectDto | null>>()
		render(
			<>
				{ids.map((id) => (
					<CollectionItemListener
						key={id}
						collection={collection}
						id={id}
						onRow={(r) => {
							seenByKey.set(id, [...(seenByKey.get(id) ?? []), r])
						}}
					/>
				))}
			</>
		)

		for (const [key, seen] of seenByKey) {
			expect(seen.length).toBeGreaterThanOrEqual(1)
			const first = seen[0]
			expect(first?.id).toBe(key)
			for (const snap of seen) expect(snap).toBe(first)
		}
		engine.dispose()
	})
})

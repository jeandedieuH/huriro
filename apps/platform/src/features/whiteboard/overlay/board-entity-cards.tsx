import type { BoardCardDto } from '@huriro/contracts'
import { taskWebHref } from '@huriro/contracts/task-links'
import { t } from '@huriro/i18n'
import { useCollectionItems, useSyncEngine, useSyncInvalidation } from '@huriro/sync-client'
import type { BoardElement } from '@huriro/whiteboard'
import { ExternalLink, LockKeyhole } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { navigateToChat, navigateToDestination, navigateToDoc, navigateToMail } from '@/lib/navigation'
import type { TaskApiBridge } from '@/lib/sync-bootstrap'
import { cn } from '@/lib/utils'
import { useUiStore } from '@/stores/ui-store'
import type { BoardCamera } from '../stores/use-board-store'

type EntityCardElement = Extract<BoardElement, { type: 'entity_card' }>

function refKey(entityType: string, entityId: string): string {
	return `${entityType}:${entityId}`
}

function openCardLink(card: BoardCardDto): void {
	if (card.entityType === 'doc_page') {
		if (card.deepLink?.startsWith('/chat')) {
			const url = new URL(card.deepLink, window.location.origin)
			const rawView = url.searchParams.get('view')
			const view =
				rawView === 'canvas' || rawView === 'board' || rawView === 'split' || rawView === 'messages'
					? rawView
					: undefined
			navigateToChat(url.searchParams.get('channel') ?? undefined, undefined, view)
			return
		}
		const slug = card.deepLink?.startsWith('/docs/')
			? card.deepLink.slice('/docs/'.length).split(/[?#]/)[0]
			: null
		navigateToDoc(slug || card.entityId)
		return
	}
	if (card.entityType === 'task') {
		navigateToDestination('tasks')
		useUiStore.getState().selectTask(card.entityId, true)
		return
	}
	if (card.entityType === 'chat_message' && card.deepLink) {
		const url = new URL(card.deepLink, window.location.origin)
		navigateToChat(url.searchParams.get('channel') ?? undefined, card.entityId)
		return
	}
	if (card.entityType === 'mail_conversation') {
		navigateToMail(card.entityId)
	}
}

export interface BoardEntityCardsOverlayProps {
	readonly elements: readonly BoardElement[]
	readonly camera: BoardCamera
	readonly api: TaskApiBridge
	readonly pageId: string
}

/**
 * Viewer-scoped live entity-card layer. The CRDT stores only entity references;
 * titles/statuses are batch-resolved per viewer and intentionally collapse to a
 * private chip when the target is not visible to them.
 */
export function BoardEntityCardsOverlay({ elements, camera, api, pageId }: BoardEntityCardsOverlayProps) {
	const engine = useSyncEngine()
	const tasks = useCollectionItems(engine.collections.tasks)
	const projectStatuses = useCollectionItems(engine.collections.projectStatuses)
	const docs = useCollectionItems(engine.collections.docPages)
	const [serverCards, setServerCards] = useState<ReadonlyMap<string, BoardCardDto>>(new Map())
	const [refreshSeq, setRefreshSeq] = useState(0)

	const cards = useMemo(
		() =>
			elements
				.filter((el): el is EntityCardElement => el.type === 'entity_card')
				// `issue` is the pre-0041 persisted spelling; read it as `task`.
				.map((el) => (el.entityType === 'issue' ? { ...el, entityType: 'task' } : el)),
		[elements]
	)
	const refs = useMemo(() => {
		const seen = new Set<string>()
		const out: { entityType: string; entityId: string }[] = []
		for (const el of cards) {
			const key = refKey(el.entityType, el.entityId)
			if (seen.has(key)) continue
			seen.add(key)
			out.push({ entityType: el.entityType, entityId: el.entityId })
		}
		return out
	}, [cards])
	const refsKey = refs
		.map((r) => refKey(r.entityType, r.entityId))
		.sort()
		.join(',')
	const hasExternalCards = useMemo(
		() => refs.some((r) => r.entityType !== 'task' && r.entityType !== 'doc_page'),
		[refs]
	)

	useSyncInvalidation(
		(change) =>
			hasExternalCards &&
			(change.entity === 'mail_conversation' ||
				change.entity === 'chat_channel' ||
				change.entity === 'chat_message'),
		() => setRefreshSeq((seq) => seq + 1)
	)

	useEffect(() => {
		void refreshSeq
		if (!api.getBoardCards || refsKey.length === 0) {
			setServerCards(new Map())
			return
		}
		const requestRefs = refsKey
			.split(',')
			.filter(Boolean)
			.map((part) => {
				const sep = part.indexOf(':')
				return { entityType: part.slice(0, sep), entityId: part.slice(sep + 1) }
			})
		let cancelled = false
		void api
			.getBoardCards(pageId, requestRefs)
			.then((rows) => {
				if (!cancelled)
					setServerCards(new Map(rows.map((row) => [refKey(row.entityType, row.entityId), row])))
			})
			.catch(() => {
				if (!cancelled) setServerCards(new Map())
			})
		return () => {
			cancelled = true
		}
		// refsKey is the stable representation of refs; including refs itself would re-run every render.
	}, [api, pageId, refsKey, refreshSeq])

	const resolved = useMemo(() => {
		const statusesById = new Map(projectStatuses.map((s) => [s.id, s]))
		const map = new Map<string, BoardCardDto>()
		for (const ref of refs) {
			const key = refKey(ref.entityType, ref.entityId)
			let local: BoardCardDto | null = null
			if (ref.entityType === 'task') {
				const task = tasks.find((i) => i.id === ref.entityId)
				if (task) {
					const status = statusesById.get(task.statusId)
					local = {
						...ref,
						visible: true,
						title: task.title,
						subtitle: task.identifier,
						...(status ? { status: { kind: status.category, label: status.name } } : {}),
						deepLink: taskWebHref(engine.workspaceId, task.identifier),
						updatedAt: task.updatedAt
					}
				}
			} else if (ref.entityType === 'doc_page') {
				const doc = docs.find((d) => d.id === ref.entityId)
				if (doc) {
					local = {
						...ref,
						visible: true,
						title: doc.title,
						subtitle: doc.path,
						deepLink: `/docs/${doc.slug}`,
						updatedAt: doc.updatedAt
					}
				}
			}
			const server = serverCards.get(key)
			if (server && local) {
				// Replica rows are live; keep server-side assignee/extra metadata while
				// letting title/subtitle/status/deep-link update immediately on sync deltas.
				const mergedStatus = local.status ?? server.status
				map.set(key, {
					...server,
					title: local.title ?? null,
					subtitle: local.subtitle ?? null,
					...(mergedStatus ? { status: mergedStatus } : {}),
					deepLink: local.deepLink ?? null,
					updatedAt: local.updatedAt ?? null
				})
			} else {
				map.set(key, local ?? server ?? { ...ref, visible: false })
			}
		}
		return map
	}, [docs, projectStatuses, tasks, refs, serverCards, engine.workspaceId])

	if (cards.length === 0) return null

	return (
		<>
			{cards.map((el) => {
				const card = resolved.get(refKey(el.entityType, el.entityId)) ?? {
					entityType: el.entityType,
					entityId: el.entityId,
					visible: false
				}
				const sx = el.x * camera.zoom + camera.x
				const sy = el.y * camera.zoom + camera.y
				const sw = el.w * camera.zoom
				const sh = el.h * camera.zoom
				const visible = card.visible && card.title
				return (
					<div
						key={el.id}
						data-entity-card-id={el.id}
						className="pointer-events-none absolute z-10 overflow-hidden rounded-lg border border-border/90 bg-card text-card-foreground shadow-sm"
						style={{
							left: sx,
							top: sy,
							width: sw,
							height: sh,
							transform: el.rotation !== 0 ? `rotate(${el.rotation}deg)` : undefined
						}}
					>
						<div className="flex h-full flex-col p-2" style={{ fontSize: Math.max(9, 12 * camera.zoom) }}>
							<div className="flex min-w-0 items-start gap-1.5">
								<span
									className={cn(
										'min-w-0 flex-1 truncate font-medium leading-tight',
										visible ? 'text-foreground' : 'text-muted-foreground'
									)}
								>
									{visible ? card.title : t('whiteboard.card.private')}
								</span>
								{visible && card.deepLink ? (
									<button
										type="button"
										aria-label={t('whiteboard.card.open')}
										className="pointer-events-auto -m-0.5 rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
										onPointerDown={(ev) => ev.stopPropagation()}
										onClick={(ev) => {
											ev.stopPropagation()
											openCardLink(card)
										}}
									>
										<ExternalLink
											style={{
												width: Math.max(10, 13 * camera.zoom),
												height: Math.max(10, 13 * camera.zoom)
											}}
										/>
									</button>
								) : (
									<LockKeyhole
										aria-hidden
										className="shrink-0 text-muted-foreground"
										style={{ width: Math.max(10, 13 * camera.zoom), height: Math.max(10, 13 * camera.zoom) }}
									/>
								)}
							</div>
							{visible ? (
								<div className="mt-auto flex min-w-0 items-center gap-1 truncate text-muted-foreground">
									{card.status ? (
										<span className="rounded bg-accent px-1 py-px">{card.status.label}</span>
									) : null}
									<span className="truncate">{card.subtitle ?? card.entityType}</span>
								</div>
							) : null}
						</div>
					</div>
				)
			})}
		</>
	)
}

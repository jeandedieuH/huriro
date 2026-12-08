/**
 * Configurable multi-editor WebSocket soak runner (Gate G2 + whiteboard W4):
 *
 *   bun run soak:collab --editors=10 --duration-ms=1800000
 *   bun run soak:collab --mode=board --editors=50 --viewers=200 --duration-ms=1800000
 *   bun run soak:collab --editors=10 --duration-ms=4000
 */
import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider'
import { rebalanceKeys } from '@huriro/domain'
import { extractDocumentContent } from '@huriro/editor'
import { aMembership, aUser, getTestDb } from '@huriro/test-utils'
import { createElement, getElementPlainText, listBoardElements, readBoardMeta } from '@huriro/whiteboard'
import * as Y from 'yjs'
import { apiRequest, createIntegrationServer, seedM1Fixture } from '../src/integration/test-harness'
import { createCollabRuntime, startRealtime } from '../src/realtime'

type SoakMode = 'doc' | 'board'
type SoakRole = 'editor' | 'viewer'

interface SoakClient {
	readonly idx: number
	readonly role: SoakRole
	readonly userId: string
	readonly ydoc: Y.Doc
	readonly provider: HocuspocusProvider
	readonly wsProvider: HocuspocusProviderWebsocket
}

function parseArg(name: string, fallback: number): number {
	const prefix = `--${name}=`
	const match = process.argv.slice(2).find((a) => a.startsWith(prefix))
	if (!match) return fallback
	const parsed = Number(match.slice(prefix.length))
	return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

function parseStringArg(name: string, fallback: string): string {
	const prefix = `--${name}=`
	const match = process.argv.slice(2).find((a) => a.startsWith(prefix))
	return match ? match.slice(prefix.length) : fallback
}

if (process.argv.includes('--help')) {
	console.log(
		'Usage: bun run soak:collab [--mode=doc|board] [--editors=10] [--viewers=0] [--duration-ms=1800000] [--edit-interval-ms=250]'
	)
	process.exit(0)
}

function stateVectorKey(ydoc: Y.Doc): string {
	return Buffer.from(Y.encodeStateVector(ydoc)).toString('base64')
}

function canonicalizeValue(value: unknown): unknown {
	if (Array.isArray(value)) {
		return value.map((item) => canonicalizeValue(item))
	}
	if (value && typeof value === 'object') {
		const proto = Object.getPrototypeOf(value)
		if (proto === Object.prototype || proto === null) {
			const record = value as Record<string, unknown>
			const sorted: Record<string, unknown> = {}
			for (const key of Object.keys(record).sort()) {
				sorted[key] = canonicalizeValue(record[key])
			}
			return sorted
		}
	}
	return value
}

/**
 * Canonical logical snapshot used for convergence and persistence comparison.
 * Board text lives in per-element XmlFragments, so listBoardElements alone is not sufficient.
 */
function canonicalState(ydoc: Y.Doc, mode: SoakMode): string {
	if (mode === 'doc') return extractDocumentContent(ydoc).plainText
	return JSON.stringify(
		canonicalizeValue({
			meta: readBoardMeta(ydoc),
			elements: listBoardElements(ydoc).map((element) => ({
				...(element.type === 'stroke' ? { ...element, points: Array.from(element.points) } : element),
				text: getElementPlainText(ydoc, element.id)
			}))
		})
	)
}

function buildDivergenceDiagnostics(opts: {
	readonly mode: SoakMode
	readonly stateVectorEqual: boolean
	readonly persistedDoc: Y.Doc
	readonly clientDoc: Y.Doc
	readonly persistedCanonical: string
	readonly clientCanonical: string
	readonly markers: readonly string[]
}): Record<string, unknown> {
	const missingMarkers = opts.markers.filter((marker) => !opts.persistedCanonical.includes(marker))
	if (opts.mode === 'board') {
		const persistedEls = listBoardElements(opts.persistedDoc)
		const clientEls = listBoardElements(opts.clientDoc)
		const persistedById = new Map(
			persistedEls.map((el) => [
				el.id,
				JSON.stringify(
					canonicalizeValue({
						...(el.type === 'stroke' ? { ...el, points: Array.from(el.points) } : el),
						text: getElementPlainText(opts.persistedDoc, el.id)
					})
				)
			])
		)
		let firstDiffElementId: string | null = null
		for (const el of clientEls) {
			const clientJson = JSON.stringify(
				canonicalizeValue({
					...(el.type === 'stroke' ? { ...el, points: Array.from(el.points) } : el),
					text: getElementPlainText(opts.clientDoc, el.id)
				})
			)
			if (persistedById.get(el.id) !== clientJson) {
				firstDiffElementId = el.id
				break
			}
		}
		if (!firstDiffElementId) {
			for (const el of persistedEls) {
				if (!clientEls.some((c) => c.id === el.id)) {
					firstDiffElementId = el.id
					break
				}
			}
		}
		return {
			mode: opts.mode,
			stateVectorEqual: opts.stateVectorEqual,
			canonicalEqual: opts.persistedCanonical === opts.clientCanonical,
			persistedElementCount: persistedEls.length,
			clientElementCount: clientEls.length,
			missingMarkerCount: missingMarkers.length,
			missingMarkerSample: missingMarkers.slice(0, 5),
			firstDiffElementId
		}
	}
	let firstDiffIdx = -1
	const minLen = Math.min(opts.persistedCanonical.length, opts.clientCanonical.length)
	for (let i = 0; i < minLen; i++) {
		if (opts.persistedCanonical[i] !== opts.clientCanonical[i]) {
			firstDiffIdx = i
			break
		}
	}
	if (firstDiffIdx === -1 && opts.persistedCanonical.length !== opts.clientCanonical.length) {
		firstDiffIdx = minLen
	}
	return {
		mode: opts.mode,
		stateVectorEqual: opts.stateVectorEqual,
		canonicalEqual: opts.persistedCanonical === opts.clientCanonical,
		persistedLength: opts.persistedCanonical.length,
		clientLength: opts.clientCanonical.length,
		missingMarkerCount: missingMarkers.length,
		missingMarkerSample: missingMarkers.slice(0, 5),
		firstDiffIdx
	}
}

async function connectClient(opts: {
	readonly idx: number
	readonly role: SoakRole
	readonly userId: string
	readonly port: number
	readonly documentName: string
	readonly ticket: string
	readonly refreshTicket: () => Promise<string>
	readonly isShuttingDown: () => boolean
}): Promise<SoakClient> {
	const ydoc = new Y.Doc()
	const wsProvider = new HocuspocusProviderWebsocket({
		url: `ws://127.0.0.1:${opts.port}/collab`,
		WebSocketPolyfill: WebSocket,
		maxAttempts: 3,
		delay: 150,
		minDelay: 150,
		onClose: () => {
			if (opts.isShuttingDown()) {
				wsProvider.stopConnectionAttempt()
				wsProvider.disconnect()
			}
		}
	})
	let resolveSync: (() => void) | null = null
	let rejectSync: ((err: Error) => void) | null = null
	const synced = new Promise<void>((resolve, reject) => {
		resolveSync = resolve
		rejectSync = reject
	})
	const syncTimer = setTimeout(() => {
		rejectSync?.(new Error(`sync timed out for ${opts.role} ${opts.idx}`))
	}, 10_000)
	let initialTicket: string | null = opts.ticket
	const provider = new HocuspocusProvider({
		websocketProvider: wsProvider,
		name: opts.documentName,
		document: ydoc,
		// Tickets are single-use, so every reconnect must mint a fresh one exactly
		// like the production client does instead of replaying the initial secret.
		token: async () => {
			if (initialTicket) {
				const ticket = initialTicket
				initialTicket = null
				return ticket
			}
			if (opts.isShuttingDown()) {
				throw new Error('soak_shutting_down')
			}
			return opts.refreshTicket()
		},
		onSynced: () => {
			clearTimeout(syncTimer)
			resolveSync?.()
		},
		onAuthenticationFailed: () => {
			clearTimeout(syncTimer)
			rejectSync?.(new Error(`authentication failed for ${opts.role} ${opts.idx}`))
		}
	})
	provider.attach()
	try {
		await synced
	} catch (err) {
		provider.destroy()
		wsProvider.destroy()
		throw err
	}
	return {
		idx: opts.idx,
		role: opts.role,
		userId: opts.userId,
		ydoc,
		provider,
		wsProvider
	}
}

async function main() {
	const modeArg = parseStringArg('mode', 'doc')
	if (modeArg !== 'doc' && modeArg !== 'board') {
		console.error(`Invalid --mode=${modeArg}; expected doc or board`)
		process.exit(1)
	}
	const mode: SoakMode = modeArg
	const editorCount = parseArg('editors', 10)
	const viewerCount = parseArg('viewers', 0)
	const durationMs = parseArg('duration-ms', 30 * 60 * 1000)
	const editIntervalMs = parseArg('edit-interval-ms', 250)

	const db = await getTestDb()
	if (!db) {
		console.error('Database unavailable: set DATABASE_URL or HURIRO_TESTCONTAINERS=1')
		process.exit(1)
	}

	const secret = 'soak-collab-secret'
	const collab = createCollabRuntime({
		sql: db.app,
		ticketSecret: secret,
		debounceMs: 250,
		maxDebounceMs: 1000
	})
	const { app, auth, pubsub } = createIntegrationServer(db, {
		collabBridge: collab.bridge,
		collabTicketSecret: secret
	})
	const rt = startRealtime({ port: 0, sql: db.app, auth, pubsub, collab })

	const clients: SoakClient[] = []
	let shuttingDown = false
	const baselineHeapUsedMb = Math.round(process.memoryUsage().heapUsed / (1024 * 1024))

	try {
		const fixture = await seedM1Fixture(db.owner)
		const pageRes = await apiRequest(app, {
			method: 'POST',
			path: mode === 'board' ? '/api/v1/docs/whiteboards' : '/api/v1/docs',
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId,
			body:
				mode === 'board'
					? { title: 'Soak Test Board', visibility: 'workspace' }
					: { title: 'Soak Test Document', visibility: 'workspace', markdown: '# Soak start' }
		})
		if (pageRes.status !== 201) {
			throw new Error(`Failed to create soak ${mode}: ${pageRes.status}`)
		}
		const pageId = String(pageRes.json['id'])
		const roleRows = await db.owner<{ key: string; id: string }[]>`
			SELECT key, id FROM roles
			WHERE workspace_id = ${fixture.workspaceId} AND key IN ('member', 'guest')
		`
		const memberRoleId = roleRows.find((row) => row.key === 'member')?.id
		const guestRoleId = roleRows.find((row) => row.key === 'guest')?.id
		if (!memberRoleId || !guestRoleId) throw new Error('Failed to resolve member/guest roles for soak actors')

		// The W4 target is concurrent people, not repeated sockets for four fixture
		// users. Reuse the four pre-seeded members, then add enough distinct member
		// and guest principals to make every editor/viewer connection a unique user.
		const editorIds = [fixture.ownerId, fixture.adminId, fixture.memberAId, fixture.memberBId]
		while (editorIds.length < editorCount) {
			const user = await aUser(db.owner, { displayName: `Soak editor ${editorIds.length}` })
			await aMembership(db.owner, { workspaceId: fixture.workspaceId, userId: user.id, roleId: memberRoleId })
			editorIds.push(user.id)
		}
		const viewerIds = [fixture.guestId]
		while (viewerIds.length < viewerCount) {
			const user = await aUser(db.owner, { displayName: `Soak viewer ${viewerIds.length}` })
			await aMembership(db.owner, { workspaceId: fixture.workspaceId, userId: user.id, roleId: guestRoleId })
			viewerIds.push(user.id)
		}

		if (viewerCount > 0) {
			const aclRes = await apiRequest(app, {
				method: 'POST',
				path: '/api/v1/acl',
				workspaceId: fixture.workspaceId,
				userId: fixture.ownerId,
				body: {
					resourceType: 'doc_page',
					resourceId: pageId,
					principalType: 'role',
					principalId: guestRoleId,
					permission: 'read'
				}
			})
			if (aclRes.status !== 200) {
				throw new Error(`Failed to grant read-only viewer ACL: ${aclRes.status}`)
			}
		}

		for (let i = 0; i < editorCount + viewerCount; i++) {
			const role: SoakRole = i < editorCount ? 'editor' : 'viewer'
			const userId = role === 'viewer' ? viewerIds[i - editorCount] : editorIds[i]
			if (!userId) throw new Error(`Missing soak principal for ${role} ${i}`)
			const tRes = await apiRequest(app, {
				method: 'POST',
				path: `/api/v1/docs/${pageId}/collab-ticket`,
				workspaceId: fixture.workspaceId,
				userId
			})
			if (tRes.status !== 200) throw new Error(`Ticket issue failed for ${role} ${i}: ${tRes.status}`)
			const expectedPermission = role === 'editor' ? 'write' : 'read'
			if (tRes.json['permission'] !== expectedPermission) {
				throw new Error(`Ticket permission mismatch for ${role} ${i}: expected ${expectedPermission}`)
			}
			clients.push(
				await connectClient({
					idx: i,
					role,
					userId,
					port: rt.port,
					documentName: String(tRes.json['documentName']),
					ticket: String(tRes.json['ticket']),
					refreshTicket: async () => {
						const refreshed = await apiRequest(app, {
							method: 'POST',
							path: `/api/v1/docs/${pageId}/collab-ticket`,
							workspaceId: fixture.workspaceId,
							userId
						})
						if (refreshed.status !== 200)
							throw new Error(`Ticket refresh failed for ${role} ${i}: ${refreshed.status}`)
						return String(refreshed.json['ticket'])
					},
					isShuttingDown: () => shuttingDown
				})
			)
		}

		const markers: string[] = []
		const endAt = Date.now() + durationMs
		let tick = 0
		const editors = clients.filter((client) => client.role === 'editor')
		// Pre-allocated z keys make concurrent board appends deterministic instead of
		// depending on each replica's local fractional-index view.
		const zKeys = mode === 'board' ? rebalanceKeys(Math.ceil(durationMs / editIntervalMs) + 2) : []
		while (Date.now() < endAt) {
			const c = editors[tick % editors.length]
			if (c) {
				const marker = `SOAK_E${c.idx}_T${tick}`
				markers.push(marker)
				if (mode === 'board') {
					const zKey = zKeys[tick]
					createElement(
						c.ydoc,
						{
							id: `soak-${tick}`,
							type: 'sticky',
							x: (tick % 40) * 220,
							y: Math.floor(tick / 40) * 180,
							w: 200,
							h: 160,
							...(zKey ? { z: zKey } : {}),
							text: marker,
							createdBy: c.userId
						},
						`soak:${c.idx}`
					)
				} else {
					c.ydoc.transact(() => {
						const el = new Y.XmlElement('paragraph')
						el.setAttribute('blockId', `soak_${tick}`)
						el.insert(0, [new Y.XmlText(marker)])
						c.ydoc.getXmlFragment('default').push([el])
					}, `soak:${c.idx}`)
				}
			}
			tick += 1
			await new Promise((r) => setTimeout(r, editIntervalMs))
		}

		// State vectors are the cheap high-frequency convergence check: equality means
		// every replica has exactly the same Yjs operation set. Canonical logical state
		// is only serialized after that point because it is much larger at scale.
		const convDeadline = Date.now() + 15_000
		let converged = false
		while (Date.now() < convDeadline) {
			const referenceVector = stateVectorKey(clients[0]?.ydoc ?? new Y.Doc())
			if (clients.every((client) => stateVectorKey(client.ydoc) === referenceVector)) {
				// Equal Yjs state vectors mean the exact same operation set on every
				// replica; serializing a multi-megabyte canonical board 250 times would
				// only measure the harness, so marker completeness is checked once.
				const referenceState = canonicalState(clients[0]?.ydoc ?? new Y.Doc(), mode)
				if (markers.every((marker) => referenceState.includes(marker))) {
					converged = true
					break
				}
			}
			await new Promise((r) => setTimeout(r, 100))
		}
		if (!converged) {
			throw new Error('Soak test finished without full peer convergence')
		}

		// Flush cleanly and compare the canonical PostgreSQL doc_state, not just text.
		shuttingDown = true
		await rt.stop()
		const finalDetail = await apiRequest(app, {
			path: `/api/v1/docs/${pageId}`,
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId
		})
		if (finalDetail.status !== 200) {
			throw new Error(`Failed to fetch persisted document detail: ${finalDetail.status}`)
		}
		const stateBase64 = String(finalDetail.json['stateBase64'] ?? '')
		if (!stateBase64) throw new Error('Persisted document detail did not include stateBase64')
		const clientRefDoc = clients[0]?.ydoc
		if (!clientRefDoc) throw new Error('Missing reference client Y.Doc')
		const persistedDoc = new Y.Doc()
		try {
			Y.applyUpdate(persistedDoc, Uint8Array.from(Buffer.from(stateBase64, 'base64')))
			const persistedCanonical = canonicalState(persistedDoc, mode)
			const stateVectorEqual = stateVectorKey(persistedDoc) === stateVectorKey(clientRefDoc)
			const clientRefCanonical = canonicalState(clientRefDoc, mode)
			if (!stateVectorEqual || persistedCanonical !== clientRefCanonical) {
				const diagnostics = buildDivergenceDiagnostics({
					mode,
					stateVectorEqual,
					persistedDoc,
					clientDoc: clientRefDoc,
					persistedCanonical,
					clientCanonical: clientRefCanonical,
					markers
				})
				throw new Error(`PostgreSQL doc_state diverged from converged Y.Doc: ${JSON.stringify(diagnostics)}`)
			}
		} finally {
			persistedDoc.destroy()
		}

		const heapUsedMb = Math.round(process.memoryUsage().heapUsed / (1024 * 1024))
		console.log(
			JSON.stringify({
				status: 'ok',
				mode,
				editors: editorCount,
				viewers: viewerCount,
				durationMs,
				editsApplied: markers.length,
				converged: true,
				baselineHeapUsedMb,
				heapUsedMb,
				heapDeltaMb: heapUsedMb - baselineHeapUsedMb
			})
		)
	} finally {
		shuttingDown = true
		for (const c of clients) {
			c.provider.destroy()
			c.wsProvider.destroy()
		}
		await rt.stop()
		await pubsub.close()
		await db.stop()
	}
}

void main()

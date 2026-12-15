import type {
	AsanaImportPayload,
	BoardOp,
	ExcalidrawImportPayload,
	ImportDryRunBody,
	ImportDryRunPreviewDto,
	ImportExecuteBody,
	ImportJobDto,
	ImportRedirectResponse,
	MiroImportPayload,
	PlaneImportPayload
} from '@huriro/contracts'
import { taskWebHref } from '@huriro/contracts'
import { type Queryable, uuid7 } from '@huriro/db'
import type { ActorContext } from '@huriro/domain'
import { appendChange, appendChanges } from '../../api/changelog'
import type { DnsResolver } from '../../api/egress'
import { HttpError } from '../../api/error'
import { ensureChannelForImport, importChatMessage } from '../chat'
import {
	type CollabDirectBridge,
	createDocPage,
	createWhiteboardPage,
	getDocPageForRedirect,
	writeBoardOps
} from '../docs'
import { type BlobStorage, ingestInboundAttachmentFile, MemoryBlobStorage } from '../files'
import {
	createTask,
	createTaskComment,
	ensureLabelForImport,
	ensureProjectForImport,
	getTaskByIdForRedirect
} from '../tasks'
import { listWorkspaceMembers } from '../tenancy'
import { IMPORTS_EVENTS } from './events'
import { normalizeExcalidrawImport } from './excalidraw'
import { dryRunExtendedImport, executeExtendedImport } from './extended-import'
import { fetchGithubRepoPayload, normalizeGithubPayload } from './github'
import { fetchJiraProjectPayload, normalizeJiraPayload } from './jira'
import { fetchLinearTeamPayload, type NormalizedImportDataset, normalizeLinearPayload } from './linear'
import { normalizeMarkdownPayload } from './markdown'
import {
	decryptMiroToken,
	encryptMiroToken,
	fetchMiroBoardPayload,
	fetchMiroImageBytes,
	normalizeMiroImport
} from './miro'
import { type NormalizedDocImportPage, normalizeNotionPayload } from './notion'
import { authorizeImportRun } from './policy'
import {
	findMappedRemoteIds,
	findMappingByRemoteIdentifier,
	getImportJobById,
	insertImportJobRow,
	insertImportMapping,
	listImportJobsForWorkspace,
	markImportJobCompleted,
	scrubImportJobConfigSecrets
} from './repo'
import { normalizeSlackPayload } from './slack'

export interface ImportServiceDeps {
	readonly rootSecret?: string | undefined
	readonly blobStorage?: BlobStorage | undefined
	readonly egressFetch?: typeof fetch | undefined
	readonly egressResolver?: DnsResolver | undefined
	readonly collabBridge?: CollabDirectBridge | undefined
}

async function assertWhiteboardImportFlagEnabled(tx: Queryable): Promise<void> {
	const disabledEnv = (process.env['HURIRO_DISABLE_FLAGS'] ?? '')
		.split(',')
		.map((s) => s.trim())
		.filter(Boolean)
	if (disabledEnv.includes('whiteboards') || disabledEnv.includes('whiteboards_import')) {
		throw new HttpError(403, 'forbidden', 'Feature "whiteboards_import" is disabled')
	}
	const rows = await tx<{ key: string; enabled: boolean }[]>`
		SELECT key, enabled
		FROM feature_flags
		WHERE key IN ('whiteboards', 'whiteboards_import')
	`
	const byKey = new Map(rows.map((r) => [r.key, r.enabled]))
	if (byKey.get('whiteboards') === false || byKey.get('whiteboards_import') === false) {
		throw new HttpError(403, 'forbidden', 'Feature "whiteboards_import" is disabled')
	}
}

function replaceImageElementFileIds(
	ops: readonly BoardOp[],
	elementFileMap: ReadonlyMap<string, string>
): BoardOp[] {
	if (elementFileMap.size === 0) return [...ops]
	return ops.map((op) => {
		if (op.op !== 'create') return op
		const elId = typeof op.element['id'] === 'string' ? op.element['id'] : ''
		const nextFileId = elementFileMap.get(elId)
		if (!nextFileId) return op
		return {
			...op,
			element: {
				...op.element,
				fileId: nextFileId
			}
		}
	})
}

interface NormalizedDocImportDataset {
	readonly source: 'notion' | 'markdown'
	readonly rootTitle: string | null
	readonly pages: NormalizedDocImportPage[]
}

function resolveDocDataset(input: {
	readonly source: 'notion' | 'markdown'
	readonly notion?: ImportDryRunBody['notion'] | undefined
	readonly markdown?: ImportDryRunBody['markdown'] | undefined
}): NormalizedDocImportDataset {
	if (input.source === 'notion') {
		if (!input.notion) {
			throw new HttpError(422, 'validation_failed', 'Provide notion payload')
		}
		const normalized = normalizeNotionPayload(input.notion)
		return { source: 'notion', rootTitle: normalized.rootTitle, pages: normalized.pages }
	}
	if (!input.markdown) {
		throw new HttpError(422, 'validation_failed', 'Provide markdown payload')
	}
	const normalized = normalizeMarkdownPayload(input.markdown)
	return { source: 'markdown', rootTitle: normalized.rootTitle, pages: normalized.pages }
}

async function resolveNormalizedDataset(input: {
	readonly source: 'linear' | 'github' | 'jira'
	readonly linear?: ImportDryRunBody['linear'] | undefined
	readonly github?: ImportDryRunBody['github'] | undefined
	readonly jira?: ImportDryRunBody['jira'] | undefined
	readonly apiToken?: string | undefined
	readonly teamKey?: string | undefined
	readonly repo?: string | undefined
	readonly jiraBaseUrl?: string | undefined
	readonly jiraProjectKey?: string | undefined
	readonly jiraEmail?: string | undefined
}): Promise<NormalizedImportDataset> {
	if (input.source === 'linear') {
		if (input.linear) return normalizeLinearPayload(input.linear)
		if (input.apiToken && input.teamKey) {
			const payload = await fetchLinearTeamPayload(input.apiToken, input.teamKey)
			return normalizeLinearPayload(payload)
		}
		throw new HttpError(422, 'validation_failed', 'Provide either linear payload or apiToken + teamKey')
	}

	if (input.source === 'jira') {
		if (input.jira) return normalizeJiraPayload(input.jira)
		if (input.jiraBaseUrl && input.jiraEmail && input.apiToken && input.jiraProjectKey) {
			const payload = await fetchJiraProjectPayload({
				jiraBaseUrl: input.jiraBaseUrl,
				jiraEmail: input.jiraEmail,
				apiToken: input.apiToken,
				jiraProjectKey: input.jiraProjectKey
			})
			return normalizeJiraPayload(payload)
		}
		throw new HttpError(
			422,
			'validation_failed',
			'Provide either jira payload (CSV/JSON) or jiraBaseUrl + jiraEmail + apiToken + jiraProjectKey'
		)
	}

	if (input.github) return normalizeGithubPayload(input.github)
	if (input.apiToken && input.repo) {
		const payload = await fetchGithubRepoPayload(input.apiToken, input.repo)
		return normalizeGithubPayload(payload)
	}
	throw new HttpError(422, 'validation_failed', 'Provide either github payload or apiToken + repo')
}

export async function dryRunImport(
	tx: Queryable,
	actor: ActorContext,
	body: ImportDryRunBody,
	deps: ImportServiceDeps = {}
): Promise<ImportDryRunPreviewDto> {
	authorizeImportRun(actor)

	if (body.source === 'plane' || body.source === 'asana') {
		const payload = body.source === 'plane' ? body.plane : body.asana
		if (!payload) {
			throw new HttpError(422, 'validation_failed', `Provide ${body.source} payload`)
		}
		return dryRunExtendedImport(tx, actor, body, body.source, payload)
	}

	if (body.source === 'excalidraw' || body.source === 'miro') {
		await assertWhiteboardImportFlagEnabled(tx)
		const jobId = uuid7()
		const existingBoards = await findMappedRemoteIds(tx, actor.workspaceId, body.source, 'board')
		const existingItems = await findMappedRemoteIds(tx, actor.workspaceId, body.source, 'item')

		if (body.source === 'excalidraw') {
			if (!body.excalidraw) {
				throw new HttpError(422, 'validation_failed', 'Provide excalidraw payload')
			}
			const normalized = normalizeExcalidrawImport(body.excalidraw, { createdBy: actor.principalId })
			const boardRemoteId = `excalidraw:${normalized.title}`
			let skippedExisting = existingBoards.has(boardRemoteId) ? 1 : 0
			for (const item of normalized.remoteItems) {
				if (existingItems.has(item.remoteId)) skippedExisting++
			}
			const previewPayload = {
				source: 'excalidraw' as const,
				projectKey: 'BOARD',
				projectName: normalized.title,
				counts: {
					tasks: 0,
					comments: 0,
					labels: 0,
					skippedExisting,
					boards: 1,
					elements: normalized.ops.length,
					images: normalized.decodedImages.length,
					unsupported: normalized.unsupported.length
				},
				userMappings: [] as { remoteIdentifier: string; matchedUserId: string | null }[],
				unmappedFields: normalized.unsupported
			}
			const job = await insertImportJobRow(tx, {
				id: jobId,
				workspaceId: actor.workspaceId,
				source: 'excalidraw',
				status: 'dry_run',
				targetProjectId: null,
				createdBy: actor.userId,
				config: { source: 'excalidraw', excalidraw: body.excalidraw },
				preview: previewPayload
			})
			await tx`
				INSERT INTO outbox (workspace_id, aggregate, aggregate_id, event_type, payload)
				VALUES (
					${actor.workspaceId},
					'import_job',
					${job.id},
					${IMPORTS_EVENTS.DryRunCreated},
					${tx.json({ jobId: job.id, source: 'excalidraw', counts: previewPayload.counts } as never)}
				)
			`
			return { jobId: job.id, ...previewPayload }
		}

		// source === 'miro'
		let miroPayload: MiroImportPayload | undefined = body.miro
		if (!miroPayload) {
			if (!body.miroBoardId || !body.miroToken) {
				throw new HttpError(422, 'validation_failed', 'Provide miro payload or miroBoardId + miroToken')
			}
			miroPayload = await fetchMiroBoardPayload(body.miroBoardId, body.miroToken, {
				fetcher: deps.egressFetch,
				resolver: deps.egressResolver
			})
		}
		const normalized = normalizeMiroImport(miroPayload, { createdBy: actor.principalId })
		const boardRemoteId = miroPayload.boardId ?? body.miroBoardId ?? `miro:${normalized.title}`
		let skippedExisting = existingBoards.has(boardRemoteId) ? 1 : 0
		for (const item of normalized.remoteItems) {
			if (existingItems.has(item.remoteId)) skippedExisting++
		}
		const previewPayload = {
			source: 'miro' as const,
			projectKey: 'BOARD',
			projectName: normalized.title,
			counts: {
				tasks: 0,
				comments: 0,
				labels: 0,
				skippedExisting,
				boards: 1,
				elements: normalized.ops.length,
				images: normalized.remoteImages.length,
				unsupported: normalized.unsupported.length
			},
			userMappings: [] as { remoteIdentifier: string; matchedUserId: string | null }[],
			unmappedFields: normalized.unsupported
		}
		const rootSecret = deps.rootSecret ?? 'huriro-dev-envelope-secret-do-not-use-in-prod-0000'
		const safeConfig: Record<string, unknown> = {
			source: 'miro',
			miroBoardId: boardRemoteId,
			miro: miroPayload,
			...(body.miroToken ? { miroTokenEnc: encryptMiroToken(rootSecret, jobId, body.miroToken) } : {})
		}
		const job = await insertImportJobRow(tx, {
			id: jobId,
			workspaceId: actor.workspaceId,
			source: 'miro',
			status: 'dry_run',
			targetProjectId: null,
			createdBy: actor.userId,
			config: safeConfig,
			preview: previewPayload
		})
		await tx`
			INSERT INTO outbox (workspace_id, aggregate, aggregate_id, event_type, payload)
			VALUES (
				${actor.workspaceId},
				'import_job',
				${job.id},
				${IMPORTS_EVENTS.DryRunCreated},
				${tx.json({ jobId: job.id, source: 'miro', counts: previewPayload.counts } as never)}
			)
		`
		return { jobId: job.id, ...previewPayload }
	}

	if (body.source === 'notion' || body.source === 'markdown') {
		const docDataset = resolveDocDataset({
			source: body.source,
			notion: body.notion,
			markdown: body.markdown
		})
		const existingPages = await findMappedRemoteIds(tx, actor.workspaceId, docDataset.source, 'doc_page')
		let skippedExisting = 0
		for (const p of docDataset.pages) {
			if (existingPages.has(p.remoteId)) skippedExisting++
		}
		const projectName =
			docDataset.rootTitle ?? (docDataset.source === 'notion' ? 'Notion Import' : 'Markdown Import')
		const safeConfig: Record<string, unknown> = {
			source: docDataset.source,
			...(docDataset.source === 'notion' ? { notion: body.notion } : { markdown: body.markdown })
		}
		const previewPayload = {
			source: docDataset.source,
			projectKey: 'DOCS',
			projectName,
			counts: {
				tasks: 0,
				comments: 0,
				labels: 0,
				skippedExisting,
				pages: docDataset.pages.length
			},
			userMappings: [] as { remoteIdentifier: string; matchedUserId: string | null }[],
			unmappedFields: [] as string[]
		}
		const job = await insertImportJobRow(tx, {
			workspaceId: actor.workspaceId,
			source: docDataset.source,
			status: 'dry_run',
			targetProjectId: null,
			createdBy: actor.userId,
			config: safeConfig,
			preview: previewPayload
		})
		await tx`
			INSERT INTO outbox (workspace_id, aggregate, aggregate_id, event_type, payload)
			VALUES (
				${actor.workspaceId},
				'import_job',
				${job.id},
				${IMPORTS_EVENTS.DryRunCreated},
				${tx.json({ jobId: job.id, source: docDataset.source, counts: previewPayload.counts } as never)}
			)
		`
		return { jobId: job.id, ...previewPayload }
	}

	if (body.source === 'slack') {
		if (!body.slack) {
			throw new HttpError(422, 'validation_failed', 'Provide slack payload')
		}
		const slackDataset = normalizeSlackPayload(body.slack)
		const members = await listWorkspaceMembers(tx, actor.workspaceId)
		const memberByEmail = new Map(members.map((m) => [m.email.toLowerCase(), m.userId]))
		const existingChannels = await findMappedRemoteIds(tx, actor.workspaceId, 'slack', 'channel')
		const existingMessages = await findMappedRemoteIds(tx, actor.workspaceId, 'slack', 'message')

		let skippedExisting = 0
		for (const ch of slackDataset.channels) {
			if (existingChannels.has(ch.remoteId)) skippedExisting++
			for (const m of ch.messages) {
				if (existingMessages.has(m.remoteId)) skippedExisting++
			}
		}

		const userMappings = slackDataset.emails.map((email) => ({
			remoteIdentifier: email,
			matchedUserId: memberByEmail.get(email) ?? null
		}))

		const previewPayload = {
			source: 'slack' as const,
			projectKey: 'CHAT',
			projectName: 'Slack Workspace Import',
			counts: {
				tasks: 0,
				comments: 0,
				labels: 0,
				skippedExisting,
				channels: slackDataset.channels.length,
				messages: slackDataset.totalMessages,
				threads: slackDataset.totalThreads
			},
			userMappings,
			unmappedFields: [] as string[]
		}

		const job = await insertImportJobRow(tx, {
			workspaceId: actor.workspaceId,
			source: 'slack',
			status: 'dry_run',
			targetProjectId: null,
			createdBy: actor.userId,
			config: { source: 'slack', slack: body.slack },
			preview: previewPayload
		})

		await tx`
			INSERT INTO outbox (workspace_id, aggregate, aggregate_id, event_type, payload)
			VALUES (
				${actor.workspaceId},
				'import_job',
				${job.id},
				${IMPORTS_EVENTS.DryRunCreated},
				${tx.json({ jobId: job.id, source: 'slack', counts: previewPayload.counts } as never)}
			)
		`
		return { jobId: job.id, ...previewPayload }
	}

	const dataset = await resolveNormalizedDataset({
		source: body.source,
		linear: body.linear,
		github: body.github,
		jira: body.jira,
		apiToken: body.apiToken,
		teamKey: body.teamKey,
		repo: body.repo,
		jiraBaseUrl: body.jiraBaseUrl,
		jiraProjectKey: body.jiraProjectKey,
		jiraEmail: body.jiraEmail
	})

	const members = await listWorkspaceMembers(tx, actor.workspaceId)
	const memberByEmail = new Map(members.map((m) => [m.email.toLowerCase(), m.userId]))
	const existingTasks = await findMappedRemoteIds(tx, actor.workspaceId, dataset.source, 'task')

	let commentCount = 0
	let skippedExisting = 0
	const labelSet = new Set<string>()
	const userMap = new Map<string, string | null>()

	for (const task of dataset.tasks) {
		if (existingTasks.has(task.remoteId)) skippedExisting++
		commentCount += task.comments.length
		for (const l of task.labels) labelSet.add(l)
		if (task.assigneeEmail && !userMap.has(task.assigneeEmail)) {
			userMap.set(task.assigneeEmail, memberByEmail.get(task.assigneeEmail) ?? null)
		}
	}

	const userMappings = [...userMap.entries()].map(([remoteIdentifier, matchedUserId]) => ({
		remoteIdentifier,
		matchedUserId
	}))

	// Never persist apiToken in config (§4.2).
	const safeConfig: Record<string, unknown> = {
		source: dataset.source,
		projectKey: dataset.projectKey,
		projectName: dataset.projectName,
		...(dataset.source === 'linear'
			? {
					linear: body.linear ?? {
						projectKey: dataset.projectKey,
						projectName: dataset.projectName,
						tasks: []
					}
				}
			: dataset.source === 'jira'
				? {
						jira: body.jira ?? {
							projectKey: dataset.projectKey,
							projectName: dataset.projectName,
							tasks: []
						}
					}
				: {
						github: body.github ?? {
							repo: body.repo ?? dataset.projectName,
							projectKey: dataset.projectKey,
							projectName: dataset.projectName,
							tasks: []
						}
					})
	}

	const previewPayload = {
		source: dataset.source,
		projectKey: dataset.projectKey,
		projectName: dataset.projectName,
		counts: {
			tasks: dataset.tasks.length,
			comments: commentCount,
			labels: labelSet.size,
			skippedExisting
		},
		userMappings,
		unmappedFields: [...dataset.unmappedFields]
	}

	const job = await insertImportJobRow(tx, {
		workspaceId: actor.workspaceId,
		source: dataset.source,
		status: 'dry_run',
		targetProjectId: body.targetProjectId ?? null,
		createdBy: actor.userId,
		config: safeConfig,
		preview: previewPayload
	})

	await tx`
		INSERT INTO outbox (workspace_id, aggregate, aggregate_id, event_type, payload)
		VALUES (
			${actor.workspaceId},
			'import_job',
			${job.id},
			${IMPORTS_EVENTS.DryRunCreated},
			${tx.json({ jobId: job.id, source: dataset.source, counts: previewPayload.counts } as never)}
		)
	`

	return { jobId: job.id, ...previewPayload }
}

export async function executeImport(
	tx: Queryable,
	actor: ActorContext,
	body: ImportExecuteBody,
	deps: ImportServiceDeps = {}
): Promise<{ readonly job: ImportJobDto; readonly cursor: number }> {
	authorizeImportRun(actor)

	let existingJob: (ImportJobDto & { config: Record<string, unknown> }) | null = null
	if (body.jobId) {
		existingJob = await getImportJobById(tx, actor.workspaceId, body.jobId)
		if (!existingJob) throw new HttpError(404, 'not_found', 'Import job not found')
	}

	const source = body.source ?? existingJob?.source
	if (!source) throw new HttpError(422, 'validation_failed', 'Import source is required')

	if (source === 'plane' || source === 'asana') {
		const payload =
			source === 'plane'
				? (body.plane ?? (existingJob?.config['plane'] as PlaneImportPayload | undefined))
				: (body.asana ?? (existingJob?.config['asana'] as AsanaImportPayload | undefined))
		if (!payload) {
			throw new HttpError(422, 'validation_failed', `Provide ${source} payload or a dry-run jobId`)
		}
		return executeExtendedImport(
			tx,
			actor,
			body,
			existingJob as (ImportJobDto & { readonly config: Record<string, unknown> }) | null,
			source,
			payload
		)
	}

	if (source === 'excalidraw' || source === 'miro') {
		await assertWhiteboardImportFlagEnabled(tx)
		const storage = deps.blobStorage ?? new MemoryBlobStorage()
		const rootSecret = deps.rootSecret ?? 'huriro-dev-envelope-secret-do-not-use-in-prod-0000'
		const existingBoards = await findMappedRemoteIds(tx, actor.workspaceId, source, 'board')
		const existingItems = await findMappedRemoteIds(tx, actor.workspaceId, source, 'item')

		if (source === 'excalidraw') {
			const excalidrawInput =
				body.excalidraw ?? (existingJob?.config['excalidraw'] as ExcalidrawImportPayload | undefined)
			if (!excalidrawInput) {
				throw new HttpError(422, 'validation_failed', 'Provide excalidraw payload')
			}
			const normalized = normalizeExcalidrawImport(excalidrawInput, { createdBy: actor.principalId })
			const boardRemoteId = `excalidraw:${normalized.title}`
			const job =
				existingJob ??
				(await insertImportJobRow(tx, {
					workspaceId: actor.workspaceId,
					source: 'excalidraw',
					status: 'running',
					targetProjectId: null,
					createdBy: actor.userId,
					config: { source: 'excalidraw', title: normalized.title },
					preview: { elements: normalized.ops.length }
				}))

			let boardPageId = existingBoards.get(boardRemoteId)
			let createdBoard = false
			let latestCursor = 0
			if (!boardPageId) {
				const created = await createWhiteboardPage(tx, actor, {
					parentId: body.targetParentPageId ?? null,
					title: normalized.title
				})
				boardPageId = created.data.id
				latestCursor = Math.max(latestCursor, created.cursor)
				createdBoard = true
				await insertImportMapping(tx, {
					workspaceId: actor.workspaceId,
					importJobId: job.id,
					source: 'excalidraw',
					remoteType: 'board',
					remoteId: boardRemoteId,
					remoteIdentifier: normalized.title,
					remoteUrl: null,
					localType: 'doc_page',
					localId: boardPageId
				})
			}

			const elementFileMap = new Map<string, string>()
			let uploadedImages = 0
			for (const img of normalized.decodedImages) {
				const file = await ingestInboundAttachmentFile(
					tx,
					{
						workspaceId: actor.workspaceId,
						uploadedBy: actor.userId,
						filename: img.filename,
						declaredContentType: img.contentType,
						bytes: img.bytes
					},
					storage
				)
				elementFileMap.set(img.localElementId, file.id)
				uploadedImages++
			}

			const mappedItemSet = new Set(existingItems.keys())
			const idByEl = new Set(
				normalized.remoteItems
					.filter((item) => !mappedItemSet.has(item.remoteId))
					.map((item) => item.localElementId)
			)
			const opsWithFiles = replaceImageElementFileIds(normalized.ops, elementFileMap).filter((op) => {
				if (op.op !== 'create') return true
				const id = typeof op.element['id'] === 'string' ? op.element['id'] : ''
				return idByEl.has(id)
			})
			let importedElements = 0
			const skippedElements = normalized.remoteItems.length - idByEl.size
			if (opsWithFiles.length > 0) {
				const applied = await writeBoardOps(tx, actor, boardPageId, opsWithFiles, {
					origin: 'huriro:import:excalidraw',
					collabBridge: deps.collabBridge
				})
				latestCursor = Math.max(latestCursor, applied.cursor)
				importedElements = opsWithFiles.length
				for (const item of normalized.remoteItems) {
					if (!idByEl.has(item.localElementId)) continue
					await insertImportMapping(tx, {
						workspaceId: actor.workspaceId,
						importJobId: job.id,
						source: 'excalidraw',
						remoteType: 'item',
						remoteId: item.remoteId,
						remoteIdentifier: null,
						remoteUrl: null,
						localType: 'whiteboard_element',
						localId: boardPageId
					})
				}
			}

			const report = {
				boardPageId,
				createdBoard,
				importedElements,
				skippedElements,
				uploadedImages,
				unsupported: normalized.unsupported
			}
			const completed = await markImportJobCompleted(tx, {
				workspaceId: actor.workspaceId,
				jobId: job.id,
				targetProjectId: null,
				report
			})
			await tx`
				INSERT INTO outbox (workspace_id, aggregate, aggregate_id, event_type, payload)
				VALUES (
					${actor.workspaceId},
					'import_job',
					${completed.id},
					${IMPORTS_EVENTS.Completed},
					${tx.json(report as never)}
				)
			`
			await tx`
				INSERT INTO audit_log (workspace_id, actor_type, actor_id, action, target_type, target_id, metadata)
				VALUES (
					${actor.workspaceId},
					${actor.kind === 'agent' ? 'agent' : 'user'},
					${actor.principalId},
					'import.execute',
					'import_job',
					${completed.id},
					${tx.json({ source: 'excalidraw', boardPageId, importedElements, skippedElements } as never)}
				)
			`
			const cursor = latestCursor > 0 ? latestCursor : await appendChanges(tx, actor.workspaceId, [])
			return { job: completed, cursor }
		}

		// source === 'miro'
		const jobId = existingJob?.id ?? uuid7()
		const encToken =
			typeof existingJob?.config['miroTokenEnc'] === 'string' ? existingJob.config['miroTokenEnc'] : undefined
		const miroToken = body.miroToken ?? (encToken ? decryptMiroToken(rootSecret, jobId, encToken) : undefined)
		const miroBoardId =
			body.miroBoardId ??
			(typeof existingJob?.config['miroBoardId'] === 'string' ? existingJob.config['miroBoardId'] : undefined)

		let miroInput = body.miro ?? (existingJob?.config['miro'] as MiroImportPayload | undefined)
		if (!miroInput) {
			if (!miroBoardId || !miroToken) {
				throw new HttpError(422, 'validation_failed', 'Provide miro payload or miroBoardId + miroToken')
			}
			miroInput = await fetchMiroBoardPayload(miroBoardId, miroToken, {
				fetcher: deps.egressFetch,
				resolver: deps.egressResolver
			})
		}

		const normalized = normalizeMiroImport(miroInput, { createdBy: actor.principalId })
		const boardRemoteId = miroInput.boardId ?? miroBoardId ?? `miro:${normalized.title}`
		const job =
			existingJob ??
			(await insertImportJobRow(tx, {
				id: jobId,
				workspaceId: actor.workspaceId,
				source: 'miro',
				status: 'running',
				targetProjectId: null,
				createdBy: actor.userId,
				config: { source: 'miro', miroBoardId: boardRemoteId },
				preview: { elements: normalized.ops.length }
			}))

		try {
			let boardPageId = existingBoards.get(boardRemoteId)
			let createdBoard = false
			let latestCursor = 0
			if (!boardPageId) {
				const created = await createWhiteboardPage(tx, actor, {
					parentId: body.targetParentPageId ?? null,
					title: normalized.title
				})
				boardPageId = created.data.id
				latestCursor = Math.max(latestCursor, created.cursor)
				createdBoard = true
				await insertImportMapping(tx, {
					workspaceId: actor.workspaceId,
					importJobId: job.id,
					source: 'miro',
					remoteType: 'board',
					remoteId: boardRemoteId,
					remoteIdentifier: boardRemoteId,
					remoteUrl: null,
					localType: 'doc_page',
					localId: boardPageId
				})
			}

			const elementFileMap = new Map<string, string>()
			let uploadedImages = 0
			for (const img of normalized.remoteImages) {
				const fetched = await fetchMiroImageBytes(img.url, miroToken, {
					fetcher: deps.egressFetch,
					resolver: deps.egressResolver
				})
				if (!fetched) continue
				const ext = fetched.contentType.split('/')[1] ?? 'png'
				const file = await ingestInboundAttachmentFile(
					tx,
					{
						workspaceId: actor.workspaceId,
						uploadedBy: actor.userId,
						filename: `miro-${img.remoteItemId.slice(0, 12)}.${ext}`,
						declaredContentType: fetched.contentType,
						bytes: fetched.bytes
					},
					storage
				)
				elementFileMap.set(img.localElementId, file.id)
				uploadedImages++
			}

			const mappedItemSet = new Set(existingItems.keys())
			const idByEl = new Set(
				normalized.remoteItems
					.filter((item) => !mappedItemSet.has(item.remoteId))
					.map((item) => item.localElementId)
			)
			const opsWithFiles = replaceImageElementFileIds(normalized.ops, elementFileMap).filter((op) => {
				if (op.op !== 'create') return true
				const id = typeof op.element['id'] === 'string' ? op.element['id'] : ''
				return idByEl.has(id)
			})
			let importedElements = 0
			const skippedElements = normalized.remoteItems.length - idByEl.size
			if (opsWithFiles.length > 0) {
				const applied = await writeBoardOps(tx, actor, boardPageId, opsWithFiles, {
					origin: 'huriro:import:miro',
					collabBridge: deps.collabBridge
				})
				latestCursor = Math.max(latestCursor, applied.cursor)
				importedElements = opsWithFiles.length
				for (const item of normalized.remoteItems) {
					if (!idByEl.has(item.localElementId)) continue
					await insertImportMapping(tx, {
						workspaceId: actor.workspaceId,
						importJobId: job.id,
						source: 'miro',
						remoteType: 'item',
						remoteId: item.remoteId,
						remoteIdentifier: null,
						remoteUrl: null,
						localType: 'whiteboard_element',
						localId: boardPageId
					})
				}
			}

			const report = {
				boardPageId,
				createdBoard,
				importedElements,
				skippedElements,
				uploadedImages,
				unsupported: normalized.unsupported
			}
			const completed = await markImportJobCompleted(tx, {
				workspaceId: actor.workspaceId,
				jobId: job.id,
				targetProjectId: null,
				report
			})
			await tx`
				INSERT INTO outbox (workspace_id, aggregate, aggregate_id, event_type, payload)
				VALUES (
					${actor.workspaceId},
					'import_job',
					${completed.id},
					${IMPORTS_EVENTS.Completed},
					${tx.json(report as never)}
				)
			`
			await tx`
				INSERT INTO audit_log (workspace_id, actor_type, actor_id, action, target_type, target_id, metadata)
				VALUES (
					${actor.workspaceId},
					${actor.kind === 'agent' ? 'agent' : 'user'},
					${actor.principalId},
					'import.execute',
					'import_job',
					${completed.id},
					${tx.json({ source: 'miro', boardPageId, importedElements, skippedElements } as never)}
				)
			`
			const cursor = latestCursor > 0 ? latestCursor : await appendChanges(tx, actor.workspaceId, [])
			return { job: completed, cursor }
		} finally {
			// Delete encrypted Miro token as soon as the job finishes (§11, §14).
			await scrubImportJobConfigSecrets(tx, actor.workspaceId, job.id)
		}
	}

	if (source === 'notion' || source === 'markdown') {
		const notionInput =
			body.notion ?? (existingJob?.config['notion'] as ImportDryRunBody['notion'] | undefined)
		const markdownInput =
			body.markdown ?? (existingJob?.config['markdown'] as ImportDryRunBody['markdown'] | undefined)
		const docDataset = resolveDocDataset({
			source,
			notion: notionInput,
			markdown: markdownInput
		})

		const job =
			existingJob ??
			(await insertImportJobRow(tx, {
				workspaceId: actor.workspaceId,
				source,
				status: 'running',
				targetProjectId: null,
				createdBy: actor.userId,
				config: { source, rootTitle: docDataset.rootTitle },
				preview: { pages: docDataset.pages.length }
			}))

		const existingPages = await findMappedRemoteIds(tx, actor.workspaceId, source, 'doc_page')
		let rootPageId: string | null = body.targetParentPageId ?? null
		if (docDataset.rootTitle) {
			const rootKey = `root:${docDataset.rootTitle}`
			const mappedRoot = existingPages.get(rootKey)
			if (mappedRoot) {
				rootPageId = mappedRoot
			} else {
				const rootCreated = await createDocPage(tx, actor, {
					parentId: rootPageId,
					title: docDataset.rootTitle
				})
				rootPageId = rootCreated.data.id
				existingPages.set(rootKey, rootPageId)
				await insertImportMapping(tx, {
					workspaceId: actor.workspaceId,
					importJobId: job.id,
					source,
					remoteType: 'doc_page',
					remoteId: rootKey,
					remoteIdentifier: rootKey,
					remoteUrl: null,
					localType: 'doc_page',
					localId: rootPageId
				})
			}
		}

		const createdByRemotePath = new Map<string, string>()
		let importedPages = 0
		let skippedPages = 0
		const redirects: { remoteIdentifier: string; slug: string; pageId: string }[] = []
		let latestCursor = 0

		for (const p of docDataset.pages) {
			const existingLocalId = existingPages.get(p.remoteId)
			if (existingLocalId) {
				createdByRemotePath.set(p.remotePath, existingLocalId)
				skippedPages++
				continue
			}

			const parentId = (p.parentRemotePath ? createdByRemotePath.get(p.parentRemotePath) : null) ?? rootPageId
			const created = await createDocPage(tx, actor, {
				parentId,
				title: p.title,
				...(p.markdown.trim().length > 0 ? { markdown: p.markdown } : {})
			})
			createdByRemotePath.set(p.remotePath, created.data.id)
			existingPages.set(p.remoteId, created.data.id)
			importedPages++
			latestCursor = Math.max(latestCursor, created.cursor)
			redirects.push({
				remoteIdentifier: p.remoteIdentifier,
				slug: created.data.slug,
				pageId: created.data.id
			})

			await insertImportMapping(tx, {
				workspaceId: actor.workspaceId,
				importJobId: job.id,
				source,
				remoteType: 'doc_page',
				remoteId: p.remoteId,
				remoteIdentifier: p.remoteIdentifier,
				remoteUrl: null,
				localType: 'doc_page',
				localId: created.data.id
			})
		}

		const report = {
			importedPages,
			skippedPages,
			rootPageId,
			redirects
		}

		const completed = await markImportJobCompleted(tx, {
			workspaceId: actor.workspaceId,
			jobId: job.id,
			targetProjectId: null,
			report
		})

		await tx`
			INSERT INTO outbox (workspace_id, aggregate, aggregate_id, event_type, payload)
			VALUES (
				${actor.workspaceId},
				'import_job',
				${completed.id},
				${IMPORTS_EVENTS.Completed},
				${tx.json(report as never)}
			)
		`

		await tx`
			INSERT INTO audit_log (workspace_id, actor_type, actor_id, action, target_type, target_id, metadata)
			VALUES (
				${actor.workspaceId},
				${actor.kind === 'agent' ? 'agent' : 'user'},
				${actor.principalId},
				'import.execute',
				'import_job',
				${completed.id},
				${tx.json({ source, importedPages, skippedPages } as never)}
			)
		`

		const cursor = latestCursor > 0 ? latestCursor : await appendChanges(tx, actor.workspaceId, [])
		return { job: completed, cursor }
	}

	if (source === 'slack') {
		const slackInput = body.slack ?? (existingJob?.config['slack'] as ImportDryRunBody['slack'] | undefined)
		if (!slackInput) {
			throw new HttpError(422, 'validation_failed', 'Provide slack payload')
		}
		const slackDataset = normalizeSlackPayload(slackInput)
		const job =
			existingJob ??
			(await insertImportJobRow(tx, {
				workspaceId: actor.workspaceId,
				source: 'slack',
				status: 'running',
				targetProjectId: null,
				createdBy: actor.userId,
				config: { source: 'slack' },
				preview: { channels: slackDataset.channels.length, messages: slackDataset.totalMessages }
			}))

		const members = await listWorkspaceMembers(tx, actor.workspaceId)
		const memberByEmail = new Map(members.map((m) => [m.email.toLowerCase(), m.userId]))
		const existingChannels = await findMappedRemoteIds(tx, actor.workspaceId, 'slack', 'channel')
		const existingMessages = await findMappedRemoteIds(tx, actor.workspaceId, 'slack', 'message')

		let importedChannels = 0
		let skippedChannels = 0
		let importedMessages = 0
		let skippedMessages = 0

		for (const ch of slackDataset.channels) {
			let localChannelId = existingChannels.get(ch.remoteId)
			if (localChannelId) {
				skippedChannels++
			} else {
				const ensured = await ensureChannelForImport(tx, actor, {
					name: ch.slug,
					kind: ch.kind,
					topic: ch.topic
				})
				localChannelId = ensured.id
				existingChannels.set(ch.remoteId, localChannelId)
				importedChannels++
				await insertImportMapping(tx, {
					workspaceId: actor.workspaceId,
					importJobId: job.id,
					source: 'slack',
					remoteType: 'channel',
					remoteId: ch.remoteId,
					remoteIdentifier: `#${ch.slug}`,
					remoteUrl: null,
					localType: 'chat_channel',
					localId: localChannelId
				})
			}

			const localMsgByTs = new Map<string, string>()
			for (const msg of ch.messages) {
				const mappedMsgId = existingMessages.get(msg.remoteId)
				if (mappedMsgId) {
					localMsgByTs.set(msg.ts, mappedMsgId)
					skippedMessages++
					continue
				}

				const threadParentId = msg.threadTs
					? (localMsgByTs.get(msg.threadTs) ?? existingMessages.get(`${ch.remoteId}:${msg.threadTs}`))
					: undefined

				const authorId =
					(msg.authorEmail ? memberByEmail.get(msg.authorEmail) : undefined) ?? actor.principalId
				const reactions = msg.reactions.map((rx) => ({
					emoji: rx.emoji,
					userIds: rx.authorEmails
						.map((e) => memberByEmail.get(e))
						.filter((uid): uid is string => typeof uid === 'string')
				}))

				const createdMsg = await importChatMessage(tx, actor, {
					channelId: localChannelId,
					authorId,
					bodyText: msg.bodyText,
					...(threadParentId ? { threadParentId } : {}),
					...(reactions.length > 0 ? { reactions } : {})
				})
				localMsgByTs.set(msg.ts, createdMsg.id)
				existingMessages.set(msg.remoteId, createdMsg.id)
				importedMessages++
				await insertImportMapping(tx, {
					workspaceId: actor.workspaceId,
					importJobId: job.id,
					source: 'slack',
					remoteType: 'message',
					remoteId: msg.remoteId,
					remoteIdentifier: msg.remoteIdentifier,
					remoteUrl: null,
					localType: 'chat_message',
					localId: createdMsg.id
				})
			}
		}

		const report = {
			importedChannels,
			skippedChannels,
			importedMessages,
			skippedMessages
		}
		const completed = await markImportJobCompleted(tx, {
			workspaceId: actor.workspaceId,
			jobId: job.id,
			targetProjectId: null,
			report
		})
		await tx`
			INSERT INTO outbox (workspace_id, aggregate, aggregate_id, event_type, payload)
			VALUES (
				${actor.workspaceId},
				'import_job',
				${completed.id},
				${IMPORTS_EVENTS.Completed},
				${tx.json(report as never)}
			)
		`
		await tx`
			INSERT INTO audit_log (workspace_id, actor_type, actor_id, action, target_type, target_id, metadata)
			VALUES (
				${actor.workspaceId},
				${actor.kind === 'agent' ? 'agent' : 'user'},
				${actor.principalId},
				'import.execute',
				'import_job',
				${completed.id},
				${tx.json({ source: 'slack', ...report } as never)}
			)
		`
		const cursor = await appendChanges(tx, actor.workspaceId, [])
		return { job: completed, cursor }
	}

	const linearInput = body.linear ?? (existingJob?.config['linear'] as ImportDryRunBody['linear'] | undefined)
	const githubInput = body.github ?? (existingJob?.config['github'] as ImportDryRunBody['github'] | undefined)
	const jiraInput = body.jira ?? (existingJob?.config['jira'] as ImportDryRunBody['jira'] | undefined)

	const dataset = await resolveNormalizedDataset({
		source,
		linear: linearInput,
		github: githubInput,
		jira: jiraInput,
		apiToken: body.apiToken,
		teamKey: body.teamKey,
		repo: body.repo,
		jiraBaseUrl: body.jiraBaseUrl,
		jiraProjectKey: body.jiraProjectKey,
		jiraEmail: body.jiraEmail
	})

	const job =
		existingJob ??
		(await insertImportJobRow(tx, {
			workspaceId: actor.workspaceId,
			source,
			status: 'running',
			targetProjectId: body.targetProjectId ?? null,
			createdBy: actor.userId,
			config: { source, projectKey: dataset.projectKey, projectName: dataset.projectName },
			preview: { tasks: dataset.tasks.length }
		}))

	const { project, statuses } = await ensureProjectForImport(tx, actor, {
		targetProjectId: body.targetProjectId ?? job.targetProjectId ?? undefined,
		key: dataset.projectKey,
		name: dataset.projectName
	})

	const statusByCategory = new Map(statuses.map((s) => [s.category, s.id]))
	const statusByName = new Map(statuses.map((s) => [s.name.toLowerCase(), s.id]))
	const defaultStatusId = statuses.find((s) => s.isDefault)?.id ?? statuses[0]?.id
	if (!defaultStatusId) {
		throw new HttpError(422, 'validation_failed', 'Target project has no statuses')
	}

	const members = await listWorkspaceMembers(tx, actor.workspaceId)
	const memberByEmail = new Map(members.map((m) => [m.email.toLowerCase(), m.userId]))
	const existingTasks = await findMappedRemoteIds(tx, actor.workspaceId, source, 'task')
	const existingComments = await findMappedRemoteIds(tx, actor.workspaceId, source, 'comment')

	const labelIdCache = new Map<string, string>()
	let importedTasks = 0
	let skippedTasks = 0
	let importedComments = 0
	const redirects: { remoteIdentifier: string; localIdentifier: string; taskId: string }[] = []

	for (const task of dataset.tasks) {
		let localTaskId = existingTasks.get(task.remoteId)
		if (localTaskId) {
			skippedTasks++
		} else {
			const labelIds: string[] = []
			for (const lblName of task.labels) {
				let lblId = labelIdCache.get(lblName.toLowerCase())
				if (!lblId) {
					const ensured = await ensureLabelForImport(tx, actor, lblName)
					lblId = ensured.id
					labelIdCache.set(lblName.toLowerCase(), lblId)
				}
				labelIds.push(lblId)
			}

			const statusId =
				(task.statusName ? statusByName.get(task.statusName.toLowerCase()) : undefined) ??
				statusByCategory.get(task.statusCategory) ??
				defaultStatusId
			const assigneeId = task.assigneeEmail ? (memberByEmail.get(task.assigneeEmail) ?? null) : null

			const created = await createTask(
				tx,
				actor,
				{
					projectId: project.id,
					title: task.title,
					descriptionText: task.descriptionText,
					statusId,
					priority: task.priority,
					...(assigneeId ? { assigneeType: 'user' as const, assigneeId } : {}),
					labelIds
				},
				{ skipChangeLog: true, source: 'import' } // Coarse sync grant emitted once below (§9.2).
			)
			localTaskId = created.data.id
			existingTasks.set(task.remoteId, localTaskId)
			importedTasks++
			redirects.push({
				remoteIdentifier: task.remoteIdentifier,
				localIdentifier: created.data.identifier,
				taskId: created.data.id
			})

			await insertImportMapping(tx, {
				workspaceId: actor.workspaceId,
				importJobId: job.id,
				source,
				remoteType: 'task',
				remoteId: task.remoteId,
				remoteIdentifier: task.remoteIdentifier,
				remoteUrl: task.remoteUrl,
				localType: 'task',
				localId: localTaskId
			})
		}

		for (const comment of task.comments) {
			if (existingComments.has(comment.remoteId)) continue
			const createdComment = await createTaskComment(
				tx,
				actor,
				localTaskId,
				{ bodyText: comment.bodyText },
				{ skipChangeLog: true }
			)
			existingComments.set(comment.remoteId, createdComment.data.id)
			importedComments++
			await insertImportMapping(tx, {
				workspaceId: actor.workspaceId,
				importJobId: job.id,
				source,
				remoteType: 'comment',
				remoteId: comment.remoteId,
				remoteIdentifier: null,
				remoteUrl: null,
				localType: 'task_comment',
				localId: createdComment.data.id
			})
		}
	}

	const report = {
		projectId: project.id,
		projectKey: project.key,
		importedTasks,
		skippedTasks,
		importedComments,
		redirects
	}

	const completed = await markImportJobCompleted(tx, {
		workspaceId: actor.workspaceId,
		jobId: job.id,
		targetProjectId: project.id,
		report
	})

	await tx`
		INSERT INTO outbox (workspace_id, aggregate, aggregate_id, event_type, payload)
		VALUES (
			${actor.workspaceId},
			'import_job',
			${completed.id},
			${IMPORTS_EVENTS.Completed},
			${tx.json(report as never)}
		)
	`

	await tx`
		INSERT INTO audit_log (workspace_id, actor_type, actor_id, action, target_type, target_id, metadata)
		VALUES (
			${actor.workspaceId},
			${actor.kind === 'agent' ? 'agent' : 'user'},
			${actor.principalId},
			'import.execute',
			'import_job',
			${completed.id},
			${tx.json({ source, projectId: project.id, importedTasks, skippedTasks } as never)}
		)
	`

	// §9.2: bulk imports emit ONE coarse grant event so clients pull a scoped snapshot.
	const cursor = await appendChange(tx, actor.workspaceId, {
		entityType: 'project',
		entityId: project.id,
		action: 'grant',
		scope: [`project:${project.id}`],
		payload: {
			resourceType: 'project',
			resourceId: project.id,
			importJobId: completed.id
		},
		actorId: actor.principalId
	})

	return { job: completed, cursor }
}

export async function listImportJobs(tx: Queryable, actor: ActorContext): Promise<ImportJobDto[]> {
	authorizeImportRun(actor)
	return listImportJobsForWorkspace(tx, actor.workspaceId)
}

export async function getImportJob(tx: Queryable, actor: ActorContext, jobId: string): Promise<ImportJobDto> {
	authorizeImportRun(actor)
	const job = await getImportJobById(tx, actor.workspaceId, jobId)
	if (!job) throw new HttpError(404, 'not_found', 'Import job not found')
	return job
}

export async function resolveImportRedirect(
	tx: Queryable,
	actor: ActorContext,
	remoteIdentifier: string
): Promise<ImportRedirectResponse> {
	if (actor.membership !== 'active') {
		throw new HttpError(403, 'not_workspace_member', 'Active workspace membership is required')
	}
	const mapping = await findMappingByRemoteIdentifier(tx, actor.workspaceId, remoteIdentifier)
	if (!mapping) {
		throw new HttpError(404, 'not_found', `No imported mapping found for "${remoteIdentifier}"`)
	}
	if (mapping.localType === 'doc_page') {
		const docPage = await getDocPageForRedirect(tx, actor.workspaceId, mapping.localId)
		const slug = docPage?.slug ?? null
		return {
			remoteIdentifier: mapping.remoteIdentifier,
			localType: mapping.localType,
			localId: mapping.localId,
			identifier: slug,
			deepLink: slug ? `/docs/${slug}` : '/docs'
		}
	}
	if (mapping.localType === 'chat_channel') {
		return {
			remoteIdentifier: mapping.remoteIdentifier,
			localType: mapping.localType,
			localId: mapping.localId,
			identifier: mapping.remoteIdentifier,
			deepLink: `/chat?channel=${mapping.localId}`
		}
	}
	if (mapping.localType === 'chat_message') {
		return {
			remoteIdentifier: mapping.remoteIdentifier,
			localType: mapping.localType,
			localId: mapping.localId,
			identifier: mapping.remoteIdentifier,
			deepLink: `/chat?message=${mapping.localId}`
		}
	}
	const task =
		mapping.localType === 'task' ? await getTaskByIdForRedirect(tx, actor.workspaceId, mapping.localId) : null
	const identifier = task?.identifier ?? null
	return {
		remoteIdentifier: mapping.remoteIdentifier,
		localType: mapping.localType,
		localId: mapping.localId,
		identifier,
		deepLink: taskWebHref(actor.workspaceId, identifier ?? mapping.localId)
	}
}

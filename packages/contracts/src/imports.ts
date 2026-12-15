import { type Static, Type } from 'typebox'
import { ExcalidrawImportPayload, MiroImportPayload } from './whiteboard'

export const ImportSource = Type.Union([
	Type.Literal('linear'),
	Type.Literal('github'),
	Type.Literal('notion'),
	Type.Literal('markdown'),
	Type.Literal('slack'),
	Type.Literal('jira'),
	Type.Literal('excalidraw'),
	Type.Literal('miro'),
	Type.Literal('plane'),
	Type.Literal('asana')
])
export type ImportSource = Static<typeof ImportSource>

export const ImportJobStatus = Type.Union([
	Type.Literal('dry_run'),
	Type.Literal('pending'),
	Type.Literal('running'),
	Type.Literal('completed'),
	Type.Literal('failed'),
	Type.Literal('cancelled')
])
export type ImportJobStatus = Static<typeof ImportJobStatus>

export const LinearImportTask = Type.Object({
	id: Type.String({ minLength: 1 }),
	identifier: Type.String({ minLength: 1 }),
	title: Type.String({ minLength: 1 }),
	description: Type.Optional(Type.String()),
	stateName: Type.Optional(Type.String()),
	stateType: Type.Optional(Type.String()),
	priority: Type.Optional(Type.Integer({ minimum: 0, maximum: 4 })),
	assigneeEmail: Type.Optional(Type.String()),
	labels: Type.Optional(Type.Array(Type.String())),
	url: Type.Optional(Type.String()),
	comments: Type.Optional(
		Type.Array(
			Type.Object({
				id: Type.String({ minLength: 1 }),
				body: Type.String(),
				authorEmail: Type.Optional(Type.String())
			})
		)
	)
})

export const LinearImportPayload = Type.Object({
	projectKey: Type.String({ pattern: '^[A-Z][A-Z0-9]{1,9}$' }),
	projectName: Type.String({ minLength: 1, maxLength: 120 }),
	tasks: Type.Array(LinearImportTask)
})
export type LinearImportPayload = Static<typeof LinearImportPayload>

export const GithubImportTask = Type.Object({
	id: Type.Union([Type.String({ minLength: 1 }), Type.Integer()]),
	number: Type.Integer({ minimum: 1 }),
	title: Type.String({ minLength: 1 }),
	body: Type.Optional(Type.Union([Type.String(), Type.Null()])),
	state: Type.Union([Type.Literal('open'), Type.Literal('closed')]),
	assigneeLogin: Type.Optional(Type.Union([Type.String(), Type.Null()])),
	assigneeEmail: Type.Optional(Type.Union([Type.String(), Type.Null()])),
	labels: Type.Optional(Type.Array(Type.String())),
	htmlUrl: Type.Optional(Type.String()),
	comments: Type.Optional(
		Type.Array(
			Type.Object({
				id: Type.Union([Type.String({ minLength: 1 }), Type.Integer()]),
				body: Type.String(),
				authorEmail: Type.Optional(Type.String())
			})
		)
	)
})

export const GithubImportPayload = Type.Object({
	repo: Type.String({ minLength: 1 }),
	projectKey: Type.String({ pattern: '^[A-Z][A-Z0-9]{1,9}$' }),
	projectName: Type.String({ minLength: 1, maxLength: 120 }),
	tasks: Type.Array(GithubImportTask)
})
export type GithubImportPayload = Static<typeof GithubImportPayload>

export const NotionImportPage = Type.Object({
	remotePath: Type.String({ minLength: 1 }),
	title: Type.Optional(Type.String()),
	markdown: Type.String(),
	parentRemotePath: Type.Optional(Type.Union([Type.String(), Type.Null()])),
	notionId: Type.Optional(Type.String())
})

export const NotionImportPayload = Type.Object({
	rootTitle: Type.Optional(Type.String({ minLength: 1, maxLength: 200 })),
	pages: Type.Array(NotionImportPage)
})
export type NotionImportPayload = Static<typeof NotionImportPayload>

export const MarkdownImportFile = Type.Object({
	path: Type.String({ minLength: 1 }),
	title: Type.Optional(Type.String()),
	markdown: Type.String()
})

export const MarkdownImportPayload = Type.Object({
	rootTitle: Type.Optional(Type.String({ minLength: 1, maxLength: 200 })),
	files: Type.Array(MarkdownImportFile)
})
export type MarkdownImportPayload = Static<typeof MarkdownImportPayload>

export const JiraImportTask = Type.Object({
	id: Type.Optional(Type.String({ minLength: 1 })),
	key: Type.String({ minLength: 1 }),
	summary: Type.String({ minLength: 1 }),
	description: Type.Optional(Type.String()),
	status: Type.Optional(Type.String()),
	priority: Type.Optional(Type.String()),
	assigneeEmail: Type.Optional(Type.String()),
	labels: Type.Optional(Type.Array(Type.String())),
	url: Type.Optional(Type.String()),
	comments: Type.Optional(
		Type.Array(
			Type.Object({
				id: Type.Optional(Type.String()),
				body: Type.String(),
				authorEmail: Type.Optional(Type.String())
			})
		)
	)
})

export const JiraImportPayload = Type.Object({
	projectKey: Type.String({ pattern: '^[A-Z][A-Z0-9]{1,9}$' }),
	projectName: Type.String({ minLength: 1, maxLength: 120 }),
	csv: Type.Optional(Type.String()),
	tasks: Type.Optional(Type.Array(JiraImportTask))
})
export type JiraImportPayload = Static<typeof JiraImportPayload>

export const SlackImportUser = Type.Object({
	id: Type.String({ minLength: 1 }),
	name: Type.Optional(Type.String()),
	realName: Type.Optional(Type.String()),
	email: Type.Optional(Type.String())
})

export const SlackImportChannel = Type.Object({
	id: Type.String({ minLength: 1 }),
	name: Type.String({ minLength: 1 }),
	isPrivate: Type.Optional(Type.Boolean()),
	topic: Type.Optional(Type.String())
})

export const SlackImportMessage = Type.Object({
	ts: Type.String({ minLength: 1 }),
	user: Type.Optional(Type.String()),
	text: Type.String(),
	threadTs: Type.Optional(Type.String()),
	reactions: Type.Optional(
		Type.Array(
			Type.Object({
				name: Type.String({ minLength: 1 }),
				users: Type.Array(Type.String())
			})
		)
	)
})

export const SlackImportPayload = Type.Object({
	users: Type.Optional(Type.Array(SlackImportUser)),
	channels: Type.Array(SlackImportChannel),
	messagesByChannel: Type.Record(Type.String(), Type.Array(SlackImportMessage))
})
export type SlackImportPayload = Static<typeof SlackImportPayload>

// ---------- T4.8 Plane & Asana importers ----------

const ImportStateGroup = Type.Union([
	Type.Literal('backlog'),
	Type.Literal('unstarted'),
	Type.Literal('started'),
	Type.Literal('completed'),
	Type.Literal('cancelled')
])

export const PlaneImportProject = Type.Object({
	id: Type.String({ minLength: 1 }),
	key: Type.String({ pattern: '^[A-Z][A-Z0-9]{1,9}$' }),
	name: Type.String({ minLength: 1, maxLength: 160 }),
	description: Type.Optional(Type.String({ maxLength: 20000 })),
	states: Type.Optional(
		Type.Array(
			Type.Object({
				id: Type.String({ minLength: 1 }),
				name: Type.String({ minLength: 1 }),
				group: ImportStateGroup,
				color: Type.Optional(Type.String({ maxLength: 32 }))
			})
		)
	),
	labels: Type.Optional(
		Type.Array(
			Type.Object({
				id: Type.String({ minLength: 1 }),
				name: Type.String({ minLength: 1 }),
				color: Type.Optional(Type.String({ maxLength: 32 }))
			})
		)
	),
	cycles: Type.Optional(
		Type.Array(
			Type.Object({
				id: Type.String({ minLength: 1 }),
				name: Type.String({ minLength: 1 }),
				startDate: Type.Optional(Type.Union([Type.String(), Type.Null()])),
				endDate: Type.Optional(Type.Union([Type.String(), Type.Null()])),
				status: Type.Optional(
					Type.Union([Type.Literal('planned'), Type.Literal('active'), Type.Literal('completed')])
				)
			})
		)
	),
	modules: Type.Optional(
		Type.Array(
			Type.Object({
				id: Type.String({ minLength: 1 }),
				name: Type.String({ minLength: 1 }),
				description: Type.Optional(Type.String()),
				status: Type.Optional(Type.String()),
				leadEmail: Type.Optional(Type.String()),
				startDate: Type.Optional(Type.Union([Type.String(), Type.Null()])),
				endDate: Type.Optional(Type.Union([Type.String(), Type.Null()]))
			})
		)
	),
	pages: Type.Optional(
		Type.Array(
			Type.Object({
				id: Type.String({ minLength: 1 }),
				title: Type.String({ minLength: 1 }),
				markdown: Type.Optional(Type.String()),
				parentPageId: Type.Optional(Type.Union([Type.String(), Type.Null()]))
			})
		)
	),
	relations: Type.Optional(
		Type.Array(
			Type.Object({
				id: Type.String({ minLength: 1 }),
				sourceIssueId: Type.String({ minLength: 1 }),
				targetIssueId: Type.String({ minLength: 1 }),
				kind: Type.Union([Type.Literal('blocks'), Type.Literal('relates_to'), Type.Literal('duplicates')])
			})
		)
	),
	issues: Type.Array(
		Type.Object({
			id: Type.String({ minLength: 1 }),
			identifier: Type.Optional(Type.String({ minLength: 1 })),
			title: Type.String({ minLength: 1 }),
			description: Type.Optional(Type.String()),
			stateId: Type.Optional(Type.String()),
			stateName: Type.Optional(Type.String()),
			priority: Type.Optional(Type.Integer({ minimum: 0, maximum: 4 })),
			assigneeEmail: Type.Optional(Type.String()),
			assigneeEmails: Type.Optional(Type.Array(Type.String(), { maxItems: 20 })),
			labelIds: Type.Optional(Type.Array(Type.String())),
			labels: Type.Optional(Type.Array(Type.String())),
			parentId: Type.Optional(Type.Union([Type.String(), Type.Null()])),
			cycleId: Type.Optional(Type.Union([Type.String(), Type.Null()])),
			moduleIds: Type.Optional(Type.Array(Type.String())),
			startDate: Type.Optional(Type.Union([Type.String(), Type.Null()])),
			dueDate: Type.Optional(Type.Union([Type.String(), Type.Null()])),
			estimate: Type.Optional(Type.Union([Type.Number(), Type.Null()])),
			url: Type.Optional(Type.String()),
			comments: Type.Optional(
				Type.Array(
					Type.Object({
						id: Type.String({ minLength: 1 }),
						body: Type.String(),
						authorEmail: Type.Optional(Type.String()),
						createdAt: Type.Optional(Type.String())
					})
				)
			)
		})
	)
})

export const PlaneImportPayload = Type.Object({
	workspaceName: Type.Optional(Type.String({ maxLength: 160 })),
	sourceFormat: Type.Optional(Type.String({ maxLength: 80 })),
	projects: Type.Array(PlaneImportProject, { minItems: 1, maxItems: 50 })
})
export type PlaneImportPayload = Static<typeof PlaneImportPayload>

export const AsanaImportProject = Type.Object({
	gid: Type.String({ minLength: 1 }),
	name: Type.String({ minLength: 1, maxLength: 160 }),
	notes: Type.Optional(Type.String()),
	sections: Type.Optional(
		Type.Array(
			Type.Object({
				gid: Type.String({ minLength: 1 }),
				name: Type.String({ minLength: 1 }),
				category: Type.Optional(ImportStateGroup)
			})
		)
	),
	tags: Type.Optional(
		Type.Array(
			Type.Object({
				gid: Type.String({ minLength: 1 }),
				name: Type.String({ minLength: 1 }),
				color: Type.Optional(Type.String({ maxLength: 32 }))
			})
		)
	),
	pages: Type.Optional(
		Type.Array(
			Type.Object({
				gid: Type.String({ minLength: 1 }),
				title: Type.String({ minLength: 1 }),
				notes: Type.Optional(Type.String()),
				parentGid: Type.Optional(Type.Union([Type.String(), Type.Null()]))
			})
		)
	),
	tasks: Type.Array(
		Type.Object({
			gid: Type.String({ minLength: 1 }),
			name: Type.String({ minLength: 1 }),
			notes: Type.Optional(Type.String()),
			completed: Type.Optional(Type.Boolean()),
			completedAt: Type.Optional(Type.Union([Type.String(), Type.Null()])),
			assigneeEmail: Type.Optional(Type.String()),
			assigneeGids: Type.Optional(Type.Array(Type.String(), { maxItems: 20 })),
			tagGids: Type.Optional(Type.Array(Type.String())),
			tags: Type.Optional(Type.Array(Type.String())),
			sectionGid: Type.Optional(Type.Union([Type.String(), Type.Null()])),
			parentGid: Type.Optional(Type.Union([Type.String(), Type.Null()])),
			startOn: Type.Optional(Type.Union([Type.String(), Type.Null()])),
			dueOn: Type.Optional(Type.Union([Type.String(), Type.Null()])),
			estimate: Type.Optional(Type.Union([Type.Number(), Type.Null()])),
			description: Type.Optional(Type.String()),
			permalinkUrl: Type.Optional(Type.String()),
			comments: Type.Optional(
				Type.Array(
					Type.Object({
						gid: Type.String({ minLength: 1 }),
						text: Type.String(),
						authorEmail: Type.Optional(Type.String()),
						createdAt: Type.Optional(Type.String())
					})
				)
			)
		})
	),
	dependencies: Type.Optional(
		Type.Array(
			Type.Object({
				gid: Type.String({ minLength: 1 }),
				blockingGid: Type.String({ minLength: 1 }),
				blockedGid: Type.String({ minLength: 1 }),
				kind: Type.Optional(
					Type.Union([Type.Literal('blocks'), Type.Literal('relates_to'), Type.Literal('duplicates')])
				)
			})
		)
	)
})

export const AsanaImportPayload = Type.Object({
	workspaceName: Type.Optional(Type.String({ maxLength: 160 })),
	users: Type.Optional(
		Type.Array(
			Type.Object({
				gid: Type.String({ minLength: 1 }),
				name: Type.Optional(Type.String()),
				email: Type.Optional(Type.String())
			})
		)
	),
	projects: Type.Array(AsanaImportProject, { minItems: 1, maxItems: 50 })
})
export type AsanaImportPayload = Static<typeof AsanaImportPayload>

export const ImportDryRunBody = Type.Object({
	source: ImportSource,
	targetProjectId: Type.Optional(Type.String({ format: 'uuid' })),
	targetParentPageId: Type.Optional(Type.String({ format: 'uuid' })),
	linear: Type.Optional(LinearImportPayload),
	github: Type.Optional(GithubImportPayload),
	notion: Type.Optional(NotionImportPayload),
	markdown: Type.Optional(MarkdownImportPayload),
	slack: Type.Optional(SlackImportPayload),
	jira: Type.Optional(JiraImportPayload),
	excalidraw: Type.Optional(ExcalidrawImportPayload),
	miro: Type.Optional(MiroImportPayload),
	plane: Type.Optional(PlaneImportPayload),
	asana: Type.Optional(AsanaImportPayload),
	/** Optional live API parameters — tokens are used transiently and never persisted (§4.2). */
	apiToken: Type.Optional(Type.String()),
	teamKey: Type.Optional(Type.String()),
	repo: Type.Optional(Type.String()),
	jiraBaseUrl: Type.Optional(Type.String()),
	jiraProjectKey: Type.Optional(Type.String()),
	jiraEmail: Type.Optional(Type.String()),
	miroBoardId: Type.Optional(Type.String({ minLength: 1, maxLength: 128 })),
	miroToken: Type.Optional(Type.String({ minLength: 1, maxLength: 1000 }))
})
export type ImportDryRunBody = Static<typeof ImportDryRunBody>

export const ImportDryRunPreviewDto = Type.Object({
	jobId: Type.String({ format: 'uuid' }),
	source: ImportSource,
	projectKey: Type.String(),
	projectName: Type.String(),
	counts: Type.Object({
		tasks: Type.Integer(),
		comments: Type.Integer(),
		labels: Type.Integer(),
		skippedExisting: Type.Integer(),
		pages: Type.Optional(Type.Integer()),
		channels: Type.Optional(Type.Integer()),
		messages: Type.Optional(Type.Integer()),
		threads: Type.Optional(Type.Integer()),
		boards: Type.Optional(Type.Integer()),
		elements: Type.Optional(Type.Integer()),
		images: Type.Optional(Type.Integer()),
		projects: Type.Optional(Type.Integer()),
		states: Type.Optional(Type.Integer()),
		cycles: Type.Optional(Type.Integer()),
		modules: Type.Optional(Type.Integer()),
		parents: Type.Optional(Type.Integer()),
		relations: Type.Optional(Type.Integer()),
		unsupported: Type.Optional(Type.Integer())
	}),
	userMappings: Type.Array(
		Type.Object({
			remoteIdentifier: Type.String(),
			matchedUserId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()])
		})
	),
	unmappedFields: Type.Array(Type.String()),
	conflicts: Type.Optional(
		Type.Array(
			Type.Object({
				kind: Type.String(),
				remoteId: Type.String(),
				detail: Type.String()
			})
		)
	),
	limits: Type.Optional(
		Type.Object({
			maxTasksPerJob: Type.Integer(),
			maxTotalItemsPerJob: Type.Integer(),
			maxFileBytes: Type.Integer()
		})
	)
})
export type ImportDryRunPreviewDto = Static<typeof ImportDryRunPreviewDto>

export const ImportExecuteBody = Type.Object({
	jobId: Type.Optional(Type.String({ format: 'uuid' })),
	source: Type.Optional(ImportSource),
	targetProjectId: Type.Optional(Type.String({ format: 'uuid' })),
	targetParentPageId: Type.Optional(Type.String({ format: 'uuid' })),
	linear: Type.Optional(LinearImportPayload),
	github: Type.Optional(GithubImportPayload),
	notion: Type.Optional(NotionImportPayload),
	markdown: Type.Optional(MarkdownImportPayload),
	slack: Type.Optional(SlackImportPayload),
	jira: Type.Optional(JiraImportPayload),
	excalidraw: Type.Optional(ExcalidrawImportPayload),
	miro: Type.Optional(MiroImportPayload),
	plane: Type.Optional(PlaneImportPayload),
	asana: Type.Optional(AsanaImportPayload),
	apiToken: Type.Optional(Type.String()),
	teamKey: Type.Optional(Type.String()),
	repo: Type.Optional(Type.String()),
	jiraBaseUrl: Type.Optional(Type.String()),
	jiraProjectKey: Type.Optional(Type.String()),
	jiraEmail: Type.Optional(Type.String()),
	miroBoardId: Type.Optional(Type.String({ minLength: 1, maxLength: 128 })),
	miroToken: Type.Optional(Type.String({ minLength: 1, maxLength: 1000 }))
})
export type ImportExecuteBody = Static<typeof ImportExecuteBody>

export const ImportJobDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	workspaceId: Type.String({ format: 'uuid' }),
	source: ImportSource,
	status: ImportJobStatus,
	targetProjectId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	preview: Type.Record(Type.String(), Type.Unknown()),
	report: Type.Record(Type.String(), Type.Unknown()),
	manifest: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
	createdAt: Type.String(),
	updatedAt: Type.String(),
	completedAt: Type.Union([Type.String(), Type.Null()]),
	version: Type.Integer()
})
export type ImportJobDto = Static<typeof ImportJobDto>

export const ImportRedirectResponse = Type.Object({
	remoteIdentifier: Type.String(),
	localType: Type.String(),
	localId: Type.String({ format: 'uuid' }),
	identifier: Type.Union([Type.String(), Type.Null()]),
	deepLink: Type.String()
})
export type ImportRedirectResponse = Static<typeof ImportRedirectResponse>

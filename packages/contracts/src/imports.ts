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
	Type.Literal('miro')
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

export const LinearImportIssue = Type.Object({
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
	issues: Type.Array(LinearImportIssue)
})
export type LinearImportPayload = Static<typeof LinearImportPayload>

export const GithubImportIssue = Type.Object({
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
	issues: Type.Array(GithubImportIssue)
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

export const JiraImportIssue = Type.Object({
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
	issues: Type.Optional(Type.Array(JiraImportIssue))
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
		issues: Type.Integer(),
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
		unsupported: Type.Optional(Type.Integer())
	}),
	userMappings: Type.Array(
		Type.Object({
			remoteIdentifier: Type.String(),
			matchedUserId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()])
		})
	),
	unmappedFields: Type.Array(Type.String())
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

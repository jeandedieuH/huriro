import { type Static, Type } from 'typebox'

export const WorkspaceExportStatus = Type.Union([
	Type.Literal('pending'),
	Type.Literal('processing'),
	Type.Literal('completed'),
	Type.Literal('failed')
])
export type WorkspaceExportStatus = Static<typeof WorkspaceExportStatus>

export const WorkspaceExportScopeType = Type.Union([
	Type.Literal('workspace'),
	Type.Literal('teamspace'),
	Type.Literal('mail_inbox')
])
export type WorkspaceExportScopeType = Static<typeof WorkspaceExportScopeType>

export const WorkspaceExportFormat = Type.Union([
	Type.Literal('json'),
	Type.Literal('csv'),
	Type.Literal('eml')
])
export type WorkspaceExportFormat = Static<typeof WorkspaceExportFormat>

export const CreateWorkspaceExportBody = Type.Object({
	scopeType: Type.Optional(WorkspaceExportScopeType),
	scopeId: Type.Optional(Type.String({ format: 'uuid' })),
	format: Type.Optional(WorkspaceExportFormat)
})
export type CreateWorkspaceExportBody = Static<typeof CreateWorkspaceExportBody>

export const WorkspaceExportDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	workspaceId: Type.String({ format: 'uuid' }),
	requestedBy: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	scopeType: WorkspaceExportScopeType,
	scopeId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	format: WorkspaceExportFormat,
	status: WorkspaceExportStatus,
	byteSize: Type.Integer({ minimum: 0 }),
	manifest: Type.Record(Type.String(), Type.Unknown()),
	expiresAt: Type.Union([Type.String(), Type.Null()]),
	errorDetail: Type.Union([Type.String(), Type.Null()]),
	createdAt: Type.String(),
	updatedAt: Type.String()
})
export type WorkspaceExportDto = Static<typeof WorkspaceExportDto>

export const WorkspaceExportListResponse = Type.Object({
	data: Type.Array(WorkspaceExportDto)
})
export type WorkspaceExportListResponse = Static<typeof WorkspaceExportListResponse>

export const RetentionHoldScopeType = Type.Union([
	Type.Literal('workspace'),
	Type.Literal('teamspace'),
	Type.Literal('mail_inbox'),
	Type.Literal('chat_channel')
])
export type RetentionHoldScopeType = Static<typeof RetentionHoldScopeType>

export const RetentionHoldDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	workspaceId: Type.String({ format: 'uuid' }),
	name: Type.String(),
	reason: Type.String(),
	scopeType: RetentionHoldScopeType,
	scopeId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	active: Type.Boolean(),
	createdBy: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	releasedBy: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	releasedAt: Type.Union([Type.String(), Type.Null()]),
	createdAt: Type.String(),
	updatedAt: Type.String()
})
export type RetentionHoldDto = Static<typeof RetentionHoldDto>

export const CreateRetentionHoldBody = Type.Object({
	name: Type.String({ minLength: 1, maxLength: 160 }),
	reason: Type.Optional(Type.String({ maxLength: 2000 })),
	scopeType: RetentionHoldScopeType,
	scopeId: Type.Optional(Type.String({ format: 'uuid' }))
})
export type CreateRetentionHoldBody = Static<typeof CreateRetentionHoldBody>

export const EraseAccountBody = Type.Object({
	confirmEmail: Type.String({ minLength: 3, maxLength: 320 })
})
export type EraseAccountBody = Static<typeof EraseAccountBody>

export const EraseAccountResponse = Type.Object({
	erased: Type.Literal(true),
	userId: Type.String({ format: 'uuid' }),
	revokedWorkspaceIds: Type.Array(Type.String({ format: 'uuid' }))
})
export type EraseAccountResponse = Static<typeof EraseAccountResponse>

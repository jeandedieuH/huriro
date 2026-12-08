import { CreateWorkspaceExportBody } from '@huriro/contracts'
import { Type } from 'typebox'

export { CreateRetentionHoldBody, CreateWorkspaceExportBody, EraseAccountBody } from '@huriro/contracts'

// Every export field is optional, so an empty POST body is a valid workspace-export request.
export const OptionalCreateWorkspaceExportBody = Type.Optional(CreateWorkspaceExportBody)

export const ExportIdParam = Type.Object({
	id: Type.String({ format: 'uuid' })
})

export const HoldIdParam = Type.Object({
	id: Type.String({ format: 'uuid' })
})

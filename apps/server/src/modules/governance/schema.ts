import { Type } from 'typebox'

export { CreateRetentionHoldBody, CreateWorkspaceExportBody, EraseAccountBody } from '@huriro/contracts'

export const ExportIdParam = Type.Object({
	id: Type.String({ format: 'uuid' })
})

export const HoldIdParam = Type.Object({
	id: Type.String({ format: 'uuid' })
})

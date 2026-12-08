import { Type } from 'typebox'

export {
	CreateGithubInstallationBody,
	CreateTaskGithubLinkBody,
	UpdateGithubInstallationBody
} from '@huriro/contracts'

export const InstallationIdParam = Type.Object({
	id: Type.String({ format: 'uuid' })
})

export const LinkIdParam = Type.Object({
	id: Type.String({ format: 'uuid' })
})

export const TaskIdParam = Type.Object({
	taskId: Type.String({ format: 'uuid' })
})

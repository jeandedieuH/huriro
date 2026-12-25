import type { DocDatabaseRowDto, MailConversationDto, ProjectDto, TaskDto } from '@huriro/contracts'
import { createContext, useContext } from 'react'
import type { TaskApiBridge, WorkspaceMemberSummary } from '@/lib/api-bridge'

export interface DatabaseWorkspaceContextValue {
	readonly allRows: readonly DocDatabaseRowDto[]
	readonly tasks: readonly TaskDto[]
	readonly projects: readonly ProjectDto[]
	readonly mailConversations: readonly MailConversationDto[]
	readonly members: readonly WorkspaceMemberSummary[]
	readonly uploadFile: TaskApiBridge['uploadFile'] | null
	readonly onUploadError?: ((message: string | undefined) => void) | undefined
}

const DatabaseWorkspaceContext = createContext<DatabaseWorkspaceContextValue>({
	allRows: [],
	tasks: [],
	projects: [],
	mailConversations: [],
	members: [],
	uploadFile: null
})

export const DatabaseWorkspaceContextProvider = DatabaseWorkspaceContext.Provider

/** Cell editors use the workspace context for relation targets and people so
 * individual virtualized rows do not each need to hydrate a server scope. */
export function useDatabaseWorkspaceContext() {
	return useContext(DatabaseWorkspaceContext)
}

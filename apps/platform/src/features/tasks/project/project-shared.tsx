import type { PlanningHealth, ProjectAccessDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from 'react'
import type { TaskApiBridge, WorkspaceMemberSummary } from '@/lib/sync-bootstrap'

/**
 * Effective project capabilities for the rendered project subtree. `null` means
 * the component is rendered outside a project shell (stories/tests): callers
 * treat that as writable, while the shell always supplies a concrete value
 * (capabilities while loading are deny-by-default).
 */
const ProjectAccessContext = createContext<ProjectAccessDto | null>(null)

export function ProjectAccessProvider({
	value,
	children
}: {
	readonly value: ProjectAccessDto | null
	readonly children: ReactNode
}) {
	return <ProjectAccessContext.Provider value={value}>{children}</ProjectAccessContext.Provider>
}

export function useProjectAccessContext(): ProjectAccessDto | null {
	return useContext(ProjectAccessContext)
}

/** Read-only for guests/viewers once the shell knows capabilities; open outside a shell. */
export function useProjectCanWrite(): boolean {
	const access = useProjectAccessContext()
	return access === null ? true : access.canWrite
}

export interface ProjectAccessState {
	readonly loading: boolean
	readonly access: ProjectAccessDto | null
	readonly error: string | null
	readonly reload: () => Promise<void>
}

/**
 * Server-resolved capabilities for the current actor/project pair. Never
 * derived from the workspace role on the client (lead/assignee are not grants).
 */
export function useProjectAccess(api: TaskApiBridge, projectId: string | null): ProjectAccessState {
	const [loading, setLoading] = useState(true)
	const [access, setAccess] = useState<ProjectAccessDto | null>(null)
	const [error, setError] = useState<string | null>(null)
	const reload = useCallback(async () => {
		if (!projectId) {
			setAccess(null)
			setLoading(false)
			return
		}
		setLoading(true)
		setError(null)
		try {
			const next = await api.getProjectAccess(projectId)
			setAccess(next)
		} catch (err) {
			setAccess(null)
			setError(err instanceof Error ? err.message : t('error.title'))
		} finally {
			setLoading(false)
		}
	}, [api, projectId])
	useEffect(() => {
		void reload()
	}, [reload])
	return { loading, access, error, reload }
}

export function useWorkspaceMembers(api: TaskApiBridge): {
	readonly members: WorkspaceMemberSummary[]
	readonly reload: () => Promise<void>
} {
	const [members, setMembers] = useState<WorkspaceMemberSummary[]>([])
	const reload = useCallback(async () => {
		try {
			setMembers(await api.listMembers())
		} catch {
			// Member list is auxiliary for names/lead pickers; failures degrade gracefully.
		}
	}, [api])
	useEffect(() => {
		void reload()
	}, [reload])
	return { members, reload }
}

export function memberDisplayName(
	members: readonly WorkspaceMemberSummary[],
	userId: string | null | undefined,
	fallbackLabel: string
): string {
	if (!userId) return t('projects.member-unassigned')
	const member = members.find((m) => m.userId === userId)
	if (!member) return fallbackLabel
	return member.displayName || member.email
}

export function healthTone(
	health: PlanningHealth | null
): 'success' | 'warning' | 'danger' | 'info' | 'outline' {
	if (health === 'on_track' || health === 'completed') return health === 'completed' ? 'info' : 'success'
	if (health === 'at_risk') return 'warning'
	if (health === 'off_track') return 'danger'
	return 'outline'
}

export function formatShortDateTime(iso: string): string {
	const ms = Date.parse(iso)
	if (Number.isNaN(ms)) return iso
	return new Date(ms).toLocaleString()
}

export function formatShortDate(iso: string | null | undefined): string {
	if (!iso) return t('projects.unscheduled')
	return iso.slice(0, 10)
}

export const PROJECT_COVER_OPTIONS = ['sunrise', 'ocean', 'forest', 'slate', 'plum'] as const
export type ProjectCoverOption = (typeof PROJECT_COVER_OPTIONS)[number]

export function coverClass(cover: string | null | undefined): string {
	switch (cover) {
		case 'sunrise':
			return 'bg-gradient-to-r from-(--warning)/25 via-(--danger)/15 to-transparent'
		case 'ocean':
			return 'bg-gradient-to-r from-(--info)/25 via-(--primary)/15 to-transparent'
		case 'forest':
			return 'bg-gradient-to-r from-(--success)/25 via-(--info)/10 to-transparent'
		case 'plum':
			return 'bg-gradient-to-r from-(--primary)/25 via-(--chart-5,var(--primary))/15 to-transparent'
		case 'slate':
			return 'bg-gradient-to-r from-muted via-accent to-transparent'
		default:
			return ''
	}
}

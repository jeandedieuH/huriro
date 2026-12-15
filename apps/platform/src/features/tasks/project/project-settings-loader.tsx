import type { ProjectDto } from '@huriro/contracts'
import { useWorkspace } from '@/lib/workspace'
import { ProjectSettingsPage, type ProjectSettingsSection } from './project-settings'
import { useProjectAccess } from './project-shared'

export function ProjectSettingsLoader({
	project,
	initialSection
}: {
	readonly project: ProjectDto
	readonly initialSection: ProjectSettingsSection
}) {
	const { api } = useWorkspace()
	const { access, loading } = useProjectAccess(api, project.id)
	if (loading && !access) {
		return <p className="p-6 text-sm text-muted-foreground">Loading project access…</p>
	}
	return (
		<ProjectSettingsPage
			project={project}
			initialSection={initialSection}
			canManage={access?.canManage === true}
			canWrite={access?.canWrite === true}
		/>
	)
}

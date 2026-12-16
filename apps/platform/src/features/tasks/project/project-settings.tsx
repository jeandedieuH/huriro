import type { LabelDto, ProjectDto, ProjectStatusDto, UpdateProjectBody } from '@huriro/contracts'
import { comparePositions, generateKeyBetween, type ProjectFeatureKey } from '@huriro/domain'
import { t } from '@huriro/i18n'
import { useCollectionItems, useSyncEngine, useSyncInvalidation } from '@huriro/sync-client'
import { Archive, ArrowDown, ArrowUp, ChevronDown, Globe, Plus, Smile } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { ColorPicker, type ColorPickerLabels, ColorSwatch } from '@/components/ui/color-picker'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle
} from '@/components/ui/dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { IconPicker } from '@/components/ui/icon-picker'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import type { ResourceAclItemDto } from '@/lib/api-bridge'
import { navigateToProject } from '@/lib/navigation'
import { detectBrowserTimezone, listTimezoneOptions } from '@/lib/timezones'
import { useWorkspace } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'
import {
	formatShortDateTime,
	memberDisplayName,
	PROJECT_COVER_OPTIONS,
	type ProjectCoverOption,
	useWorkspaceMembers
} from './project-shared'

export type ProjectSettingsSection =
	| 'general'
	| 'members'
	| 'features'
	| 'states'
	| 'labels'
	| 'estimates'
	| 'cycles'
	| 'intake'
	| 'archive'

function colorPickerLabels(): ColorPickerLabels {
	return {
		label: t('projects.color.label'),
		options: {
			neutral: t('projects.color.neutral'),
			primary: t('projects.color.primary'),
			info: t('projects.color.info'),
			success: t('projects.color.success'),
			warning: t('projects.color.warning'),
			danger: t('projects.color.danger'),
			teal: t('projects.color.teal'),
			violet: t('projects.color.violet'),
			pink: t('projects.color.pink'),
			orange: t('projects.color.orange')
		}
	}
}

function colorBadgeTone(
	color: string
): 'outline' | 'default' | 'info' | 'success' | 'warning' | 'danger' | 'teal' | 'violet' | 'pink' | 'orange' {
	switch (color) {
		case 'primary':
			return 'default'
		case 'info':
			return 'info'
		case 'success':
			return 'success'
		case 'warning':
			return 'warning'
		case 'danger':
			return 'danger'
		case 'teal':
			return 'teal'
		case 'violet':
			return 'violet'
		case 'pink':
			return 'pink'
		case 'orange':
			return 'orange'
		default:
			return 'outline'
	}
}

function ColorTokenBadge({ color }: { readonly color: string }) {
	const labels = colorPickerLabels()
	return (
		<Badge tone={colorBadgeTone(color)}>
			<ColorSwatch value={color} className="size-2" />
			{labels.options[color] ?? color}
		</Badge>
	)
}

const SECTIONS: readonly ProjectSettingsSection[] = [
	'general',
	'members',
	'features',
	'estimates',
	'states',
	'labels',
	'cycles',
	'intake',
	'archive'
]

export interface ProjectSettingsPageProps {
	readonly project: ProjectDto
	readonly initialSection: ProjectSettingsSection
	readonly canManage: boolean
	readonly canWrite: boolean
}

export function ProjectSettingsPage({
	project,
	initialSection,
	canManage,
	canWrite
}: ProjectSettingsPageProps) {
	const { workspaceId, workspaces } = useWorkspace()
	const workspaceSlug = workspaces.find((w) => w.id === workspaceId)?.slug ?? null
	const [section, setSection] = useState<ProjectSettingsSection>(initialSection)

	useEffect(() => {
		setSection(initialSection)
	}, [initialSection])

	const selectSection = (next: ProjectSettingsSection) => {
		setSection(next)
		navigateToProject(project.key, 'settings', {
			workspaceSlug,
			search: { section: next }
		})
	}

	const managerRequired = !canManage && section !== 'general' && section !== 'states' && section !== 'labels'

	return (
		<div className="flex min-h-full flex-col gap-4 p-6 lg:flex-row">
			<nav
				aria-label={t('projects.settings.nav-label')}
				className="flex shrink-0 flex-row flex-wrap gap-1 lg:w-48 lg:flex-col"
			>
				{SECTIONS.map((item) => (
					<button
						key={item}
						type="button"
						aria-current={section === item ? 'page' : undefined}
						onClick={() => selectSection(item)}
						className={`rounded-md px-3 py-1.5 text-left text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring ${
							section === item
								? 'bg-accent font-medium text-foreground'
								: 'text-muted-foreground hover:bg-accent/50 hover:text-foreground'
						}`}
					>
						{t(`projects.settings.section.${item}` as never)}
					</button>
				))}
			</nav>

			<div className="min-w-0 max-w-3xl flex-1 space-y-4">
				<div>
					<h2 className="text-lg font-semibold">{t(`projects.settings.section.${section}` as never)}</h2>
					<p className="text-xs text-muted-foreground">
						{t(`projects.settings.section-hint.${section}` as never)}
					</p>
				</div>

				{managerRequired ? (
					<EmptyState
						title={t('projects.settings.manager-required-title')}
						hint={t('projects.settings.manager-required-hint')}
					/>
				) : section === 'general' ? (
					<GeneralSection project={project} canManage={canManage} canWrite={canWrite} />
				) : section === 'members' ? (
					<MembersSection project={project} canManage={canManage} />
				) : section === 'features' ? (
					<FeaturesSection project={project} />
				) : section === 'estimates' ? (
					<EstimatesSection project={project} />
				) : section === 'states' ? (
					<StatesSection project={project} canWrite={canWrite || canManage} />
				) : section === 'labels' ? (
					<LabelsSection project={project} canWrite={canWrite || canManage} />
				) : section === 'cycles' ? (
					<CyclesSection project={project} workspaceSlug={workspaceSlug} />
				) : section === 'intake' ? (
					<IntakeSection project={project} workspaceSlug={workspaceSlug} />
				) : (
					<ArchiveSection project={project} workspaceSlug={workspaceSlug} />
				)}
			</div>
		</div>
	)
}

function useProjectPatch(project: ProjectDto) {
	const { api } = useWorkspace()
	const engine = useSyncEngine()
	const [saving, setSaving] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const save = useCallback(
		async (patch: Omit<UpdateProjectBody, 'version'>): Promise<boolean> => {
			setSaving(true)
			setError(null)
			try {
				await api.patchProject(project.id, { ...patch, version: project.version })
				await engine.syncNow().catch(() => {})
				return true
			} catch (err) {
				setError(err instanceof Error ? err.message : t('error.title'))
				return false
			} finally {
				setSaving(false)
			}
		},
		[api, engine, project.id, project.version]
	)
	return { saving, error, setError, save }
}

// ---------- General ----------

function GeneralSection({
	project,
	canManage,
	canWrite
}: {
	readonly project: ProjectDto
	readonly canManage: boolean
	readonly canWrite: boolean
}) {
	const { api } = useWorkspace()
	const pushToast = useUiStore((s) => s.pushToast)
	const { members } = useWorkspaceMembers(api)
	const { saving, error, save } = useProjectPatch(project)
	const [name, setName] = useState(project.name)
	const [description, setDescription] = useState(project.description)
	const [goal, setGoal] = useState(project.goal)
	const [icon, setIcon] = useState(project.icon ?? '')
	const [cover, setCover] = useState<ProjectCoverOption | 'none'>(
		(PROJECT_COVER_OPTIONS as readonly string[]).includes(project.cover ?? '')
			? (project.cover as ProjectCoverOption)
			: 'none'
	)
	const [timezone, setTimezone] = useState(project.timezone?.trim() || 'UTC')
	const [visibility, setVisibility] = useState(project.visibility)
	const [leadUserId, setLeadUserId] = useState(project.leadUserId ?? 'none')
	const timezoneOptions = useMemo(() => listTimezoneOptions(timezone), [timezone])
	const iconPickerLabels = useMemo(
		() => ({
			label: t('projects.icon-picker.label'),
			remove: t('projects.icon-picker.remove'),
			customPlaceholder: t('projects.icon-picker.custom-placeholder'),
			save: t('common.save')
		}),
		[]
	)

	const leadIsUnavailable =
		project.leadUserId !== null && !members.some((m) => m.userId === project.leadUserId)
	const editable = canWrite || canManage

	async function submit(ev: React.FormEvent) {
		ev.preventDefault()
		if (!name.trim()) return
		const ok = await save({
			name: name.trim(),
			description: description.trim(),
			goal: goal.trim(),
			icon: icon.trim() ? icon.trim().slice(0, 32) : null,
			cover: cover === 'none' ? null : cover,
			timezone: timezone.trim() ? timezone.trim() : null,
			leadUserId: leadUserId === 'none' ? null : leadUserId,
			...(canManage ? { visibility } : {})
		})
		if (ok) pushToast({ tone: 'success', title: t('tasks.project.saved') })
	}

	return (
		<form onSubmit={(ev) => void submit(ev)} className="space-y-4">
			<div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
				<div className="space-y-1 sm:col-span-2">
					<label htmlFor="settings-name" className="text-xs font-medium">
						{t('tasks.project.name')}
					</label>
					<Input
						id="settings-name"
						value={name}
						onChange={(ev) => setName(ev.target.value)}
						disabled={!editable}
						maxLength={120}
						required
					/>
				</div>
				<div className="space-y-1">
					<span className="text-xs font-medium">{t('tasks.project.key')}</span>
					<Input value={project.key} disabled readOnly aria-label={t('tasks.project.key')} />
				</div>
			</div>

			<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
				<div className="space-y-1">
					<label htmlFor="settings-icon" className="text-xs font-medium">
						{t('projects.fields.icon')}
					</label>
					<IconPicker
						icon={icon || null}
						disabled={!editable}
						onSelect={(nextIcon) => setIcon(nextIcon ?? '')}
						labels={iconPickerLabels}
						trigger={
							<Button
								id="settings-icon"
								type="button"
								tone="outline"
								disabled={!editable}
								aria-label={t('projects.fields.icon')}
								className="h-9 w-full justify-start gap-2 px-3 font-normal"
							>
								{icon ? (
									<span className="text-base leading-none" aria-hidden>
										{icon}
									</span>
								) : (
									<Smile className="size-4 text-muted-foreground" aria-hidden />
								)}
								<span className="min-w-0 flex-1 truncate text-left text-sm text-muted-foreground">
									{icon ? t('projects.icon-picker.change') : t('projects.icon-picker.placeholder')}
								</span>
								<ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
							</Button>
						}
					/>
				</div>
				<div className="space-y-1">
					<span className="text-xs font-medium">{t('projects.fields.cover')}</span>
					<Select
						value={cover}
						disabled={!editable}
						onValueChange={(v) => setCover(v as ProjectCoverOption | 'none')}
					>
						<SelectTrigger aria-label={t('projects.fields.cover')}>
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							<SelectItem value="none">{t('projects.fields.cover-none')}</SelectItem>
							{PROJECT_COVER_OPTIONS.map((option) => (
								<SelectItem key={option} value={option}>
									{t(`projects.cover.${option}` as never)}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				</div>
			</div>

			<div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
				<div className="space-y-1">
					<span className="text-xs font-medium">{t('projects.fields.lead')}</span>
					<Select value={leadUserId} disabled={!editable} onValueChange={setLeadUserId}>
						<SelectTrigger aria-label={t('projects.fields.lead')}>
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							<SelectItem value="none">{t('projects.member-unassigned')}</SelectItem>
							{leadIsUnavailable && project.leadUserId ? (
								<SelectItem value={project.leadUserId}>{t('projects.member-unavailable')}</SelectItem>
							) : null}
							{members.map((member) => (
								<SelectItem key={member.userId} value={member.userId}>
									{member.displayName || member.email}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
					{leadIsUnavailable ? (
						<p className="text-xs text-warning">{t('projects.fields.lead-unavailable')}</p>
					) : null}
					<p className="text-xs text-muted-foreground">{t('projects.fields.lead-hint')}</p>
				</div>
				<div className="space-y-1">
					<span className="text-xs font-medium">{t('tasks.project.visibility')}</span>
					<Select
						value={visibility}
						disabled={!canManage}
						onValueChange={(v) => setVisibility(v as 'workspace' | 'private')}
					>
						<SelectTrigger aria-label={t('tasks.project.visibility')}>
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							<SelectItem value="workspace">{t('tasks.project.visibility-workspace')}</SelectItem>
							<SelectItem value="private">{t('tasks.project.visibility-private')}</SelectItem>
						</SelectContent>
					</Select>
				</div>
				<div className="space-y-1">
					<label htmlFor="settings-timezone" className="text-xs font-medium">
						{t('projects.fields.timezone')}
					</label>
					<Select value={timezone} disabled={!editable} onValueChange={setTimezone}>
						<SelectTrigger id="settings-timezone" aria-label={t('projects.fields.timezone')}>
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							{timezoneOptions.map((option) => (
								<SelectItem key={option} value={option}>
									{option}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
					<Button
						type="button"
						size="sm"
						tone="outline"
						disabled={!editable}
						className="h-7 gap-1.5 px-2 text-xs"
						onClick={() => setTimezone(detectBrowserTimezone())}
					>
						<Globe className="size-3.5" aria-hidden />
						<span>{t('projects.fields.timezone-use-browser')}</span>
					</Button>
					<p className="text-xs text-muted-foreground">{t('projects.fields.timezone-hint')}</p>
				</div>
			</div>

			<div className="space-y-1">
				<label htmlFor="settings-goal" className="text-xs font-medium">
					{t('projects.fields.goal')}
				</label>
				<Input
					id="settings-goal"
					value={goal}
					onChange={(ev) => setGoal(ev.target.value)}
					disabled={!editable}
					maxLength={2000}
					placeholder={t('projects.fields.goal-placeholder')}
				/>
			</div>

			<div className="space-y-1">
				<label htmlFor="settings-description" className="text-xs font-medium">
					{t('tasks.create.description-label')}
				</label>
				<Textarea
					id="settings-description"
					value={description}
					onChange={(ev) => setDescription(ev.target.value)}
					disabled={!editable}
					rows={3}
				/>
			</div>

			{error ? (
				<p role="alert" className="text-xs text-destructive">
					{error}
				</p>
			) : null}
			{!editable ? (
				<p className="text-xs text-muted-foreground">{t('tasks.project.manage-required')}</p>
			) : null}
			<div className="flex justify-end">
				<Button type="submit" disabled={!editable || !name.trim()} loading={saving}>
					{t('projects.settings.save')}
				</Button>
			</div>
		</form>
	)
}

// ---------- Members ----------

function MembersSection({
	project,
	canManage
}: {
	readonly project: ProjectDto
	readonly canManage: boolean
}) {
	const { api, currentUserId } = useWorkspace()
	const engine = useSyncEngine()
	const pushToast = useUiStore((s) => s.pushToast)
	const { members } = useWorkspaceMembers(api)
	const [acls, setAcls] = useState<readonly ResourceAclItemDto[]>([])
	const [invitations, setInvitations] = useState<
		readonly { id: string; email: string; roleKey: string; roleName: string; expiresAt: string }[]
	>([])
	const [error, setError] = useState<string | null>(null)
	const [busy, setBusy] = useState(false)
	const [inviteEmail, setInviteEmail] = useState('')
	const [inviteRole, setInviteRole] = useState<'admin' | 'member' | 'guest'>('member')
	const [grantUserId, setGrantUserId] = useState('')
	const [grantPermission, setGrantPermission] = useState<'read' | 'comment' | 'write' | 'manage'>('write')

	const currentMember = members.find((m) => m.userId === currentUserId)
	const canInvite = currentMember?.role === 'owner' || currentMember?.role === 'admin'

	const load = useCallback(async () => {
		if (!canManage) return
		try {
			setAcls(await api.listResourceAcls('project', project.id))
		} catch (err) {
			setError(err instanceof Error ? err.message : t('error.title'))
		}
		try {
			if (canInvite && api.listInvitations) setInvitations(await api.listInvitations())
		} catch {
			// Invitation list is admin-only; failures degrade to an empty list.
		}
	}, [api, canInvite, canManage, project.id])

	useEffect(() => {
		void load()
	}, [load])

	useSyncInvalidation(
		(change) => change.entity === 'project',
		() => {
			void load()
		}
	)

	async function syncAfter() {
		await engine.syncNow().catch(() => {})
	}

	async function grant() {
		if (!grantUserId || busy) return
		setBusy(true)
		setError(null)
		try {
			await api.grantResourceAcl({
				resourceType: 'project',
				resourceId: project.id,
				principalType: 'user',
				principalId: grantUserId,
				permission: grantPermission
			})
			await syncAfter()
			await load()
			setGrantUserId('')
			pushToast({ tone: 'success', title: t('projects.members.granted') })
		} catch (err) {
			setError(err instanceof Error ? err.message : t('error.title'))
		} finally {
			setBusy(false)
		}
	}

	async function changePermission(entry: ResourceAclItemDto, next: 'read' | 'comment' | 'write' | 'manage') {
		if (busy || next === entry.permission) return
		setBusy(true)
		setError(null)
		try {
			const created = await api.grantResourceAcl({
				resourceType: 'project',
				resourceId: project.id,
				principalType: entry.principalType,
				principalId: entry.principalId,
				permission: next
			})
			if (created.id !== entry.id) await api.revokeResourceAcl(entry.id)
			await syncAfter()
			await load()
			pushToast({ tone: 'success', title: t('projects.members.updated') })
		} catch (err) {
			setError(err instanceof Error ? err.message : t('error.title'))
			await load()
		} finally {
			setBusy(false)
		}
	}

	async function revoke(entry: ResourceAclItemDto) {
		if (busy) return
		setBusy(true)
		setError(null)
		try {
			await api.revokeResourceAcl(entry.id)
			await syncAfter()
			await load()
			pushToast({ tone: 'success', title: t('projects.members.revoked') })
		} catch (err) {
			setError(err instanceof Error ? err.message : t('error.title'))
			await load()
		} finally {
			setBusy(false)
		}
	}

	async function invite(ev: React.FormEvent) {
		ev.preventDefault()
		if (!inviteEmail.trim() || busy) return
		setBusy(true)
		setError(null)
		try {
			const res = await api.createInvitation({ email: inviteEmail.trim(), role: inviteRole })
			const emailStatus =
				res.emailStatus === 'sent'
					? t('projects.members.invite-sent')
					: res.emailStatus === 'failed'
						? t('projects.members.invite-failed')
						: t('projects.members.invite-not-configured')
			pushToast({
				tone: res.emailStatus === 'sent' ? 'success' : res.emailStatus === 'failed' ? 'danger' : 'default',
				title: res.resent ? t('projects.members.invite-resent') : t('projects.members.invite-created'),
				description: emailStatus
			})
			setInviteEmail('')
			await load()
		} catch (err) {
			setError(err instanceof Error ? err.message : t('error.title'))
		} finally {
			setBusy(false)
		}
	}

	async function revokeInvite(invitationId: string) {
		if (!api.revokeInvitation || busy) return
		setBusy(true)
		try {
			await api.revokeInvitation(invitationId)
			await load()
			pushToast({ tone: 'success', title: t('projects.members.invite-revoked') })
		} catch (err) {
			setError(err instanceof Error ? err.message : t('error.title'))
		} finally {
			setBusy(false)
		}
	}

	const principalLabel = (entry: ResourceAclItemDto) => {
		if (entry.principalType === 'workspace') return t('projects.members.principal-workspace')
		if (entry.principalType === 'role') return t('projects.members.principal-role')
		const member = members.find((m) => m.userId === entry.principalId)
		if (!member) return t('projects.members.unavailable-member')
		return `${member.displayName || member.email} (${member.email})`
	}

	const leadName = memberDisplayName(members, project.leadUserId, t('projects.member-unavailable'))
	const leaderIsDeparted =
		project.leadUserId !== null && !members.some((m) => m.userId === project.leadUserId)

	if (!canManage) {
		return <EmptyState title={t('projects.members.denied-title')} hint={t('projects.members.denied-hint')} />
	}

	return (
		<div className="space-y-5">
			<div className="rounded-lg border border-border bg-muted/30 p-3 text-xs text-muted-foreground">
				{project.visibility === 'workspace'
					? t('projects.members.inherited-workspace')
					: t('projects.members.inherited-private')}
				<div className="mt-1">
					{t('projects.fields.lead-value', { name: leadName })}
					{leaderIsDeparted ? ` · ${t('projects.fields.lead-unavailable')}` : ''} —{' '}
					{t('projects.fields.lead-hint')}
				</div>
			</div>

			{error ? (
				<p
					role="alert"
					className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive"
				>
					{error}
				</p>
			) : null}

			<section aria-label={t('projects.members.explicit-title')} className="space-y-2">
				<h3 className="text-sm font-semibold">{t('projects.members.explicit-title')}</h3>
				{acls.length === 0 ? (
					<p className="text-sm text-muted-foreground">{t('projects.members.no-grants')}</p>
				) : (
					<ul className="divide-y divide-border rounded-lg border border-border">
						{acls.map((entry) => (
							<li key={entry.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
								<span className="min-w-40 flex-1 text-sm">{principalLabel(entry)}</span>
								<Select
									value={entry.permission}
									disabled={busy}
									onValueChange={(v) =>
										void changePermission(entry, v as 'read' | 'comment' | 'write' | 'manage')
									}
								>
									<SelectTrigger
										aria-label={t('projects.members.permission-label')}
										className="h-7 w-32 text-xs"
									>
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										{(['read', 'comment', 'write', 'manage'] as const).map((perm) => (
											<SelectItem key={perm} value={perm}>
												{t(`projects.members.permission.${perm}` as never)}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
								<Button
									type="button"
									size="sm"
									tone="ghost"
									className="h-7 px-2 text-xs text-destructive"
									disabled={busy}
									onClick={() => void revoke(entry)}
								>
									{t('projects.members.revoke')}
								</Button>
							</li>
						))}
					</ul>
				)}
			</section>

			<section aria-label={t('projects.members.grant-title')} className="space-y-2">
				<h3 className="text-sm font-semibold">{t('projects.members.grant-title')}</h3>
				<div className="flex flex-wrap items-end gap-2">
					<div className="min-w-48 flex-1 space-y-1">
						<span className="text-xs font-medium">{t('projects.members.member-label')}</span>
						<Select value={grantUserId} onValueChange={setGrantUserId}>
							<SelectTrigger aria-label={t('projects.members.member-label')} className="h-8 text-xs">
								<SelectValue placeholder={t('projects.members.choose-member')} />
							</SelectTrigger>
							<SelectContent>
								{members
									.filter((m) => m.status !== 'suspended')
									.map((member) => (
										<SelectItem key={member.userId} value={member.userId}>
											{member.displayName || member.email}
										</SelectItem>
									))}
							</SelectContent>
						</Select>
					</div>
					<div className="space-y-1">
						<span className="text-xs font-medium">{t('projects.members.permission-label')}</span>
						<Select
							value={grantPermission}
							onValueChange={(v) => setGrantPermission(v as typeof grantPermission)}
						>
							<SelectTrigger aria-label={t('projects.members.permission-label')} className="h-8 w-32 text-xs">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{(['read', 'comment', 'write', 'manage'] as const).map((perm) => (
									<SelectItem key={perm} value={perm}>
										{t(`projects.members.permission.${perm}` as never)}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>
					<Button type="button" size="sm" disabled={!grantUserId} loading={busy} onClick={() => void grant()}>
						{t('projects.members.grant')}
					</Button>
				</div>
				<p className="text-xs text-muted-foreground">{t('projects.members.last-manager-hint')}</p>
			</section>

			{canInvite ? (
				<section aria-label={t('projects.members.invite-title')} className="space-y-2">
					<h3 className="text-sm font-semibold">{t('projects.members.invite-title')}</h3>
					<form onSubmit={(ev) => void invite(ev)} className="flex flex-wrap items-end gap-2">
						<div className="min-w-48 flex-1 space-y-1">
							<label htmlFor="invite-email" className="text-xs font-medium">
								{t('projects.members.invite-email')}
							</label>
							<Input
								id="invite-email"
								type="email"
								value={inviteEmail}
								onChange={(ev) => setInviteEmail(ev.target.value)}
								className="h-8 text-xs"
								required
							/>
						</div>
						<div className="space-y-1">
							<span className="text-xs font-medium">{t('projects.members.invite-role')}</span>
							<Select value={inviteRole} onValueChange={(v) => setInviteRole(v as typeof inviteRole)}>
								<SelectTrigger aria-label={t('projects.members.invite-role')} className="h-8 w-32 text-xs">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="admin">{t('projects.members.workspace-role.admin')}</SelectItem>
									<SelectItem value="member">{t('projects.members.workspace-role.member')}</SelectItem>
									<SelectItem value="guest">{t('projects.members.workspace-role.guest')}</SelectItem>
								</SelectContent>
							</Select>
						</div>
						<Button type="submit" size="sm" disabled={!inviteEmail.trim()} loading={busy}>
							{t('projects.members.invite-send')}
						</Button>
					</form>
					{invitations.length > 0 ? (
						<ul className="divide-y divide-border rounded-lg border border-border">
							{invitations.map((inv) => (
								<li key={inv.id} className="flex items-center gap-2 px-3 py-2 text-xs">
									<span className="min-w-0 flex-1 truncate">{inv.email}</span>
									<Badge tone="outline">{inv.roleName}</Badge>
									<span className="text-muted-foreground">
										{t('projects.members.invite-expires', { date: formatShortDateTime(inv.expiresAt) })}
									</span>
									<Button
										type="button"
										size="sm"
										tone="ghost"
										className="h-6 px-2 text-xs text-destructive"
										onClick={() => void revokeInvite(inv.id)}
									>
										{t('projects.members.invite-revoke')}
									</Button>
								</li>
							))}
						</ul>
					) : null}
				</section>
			) : null}

			<section aria-label={t('projects.members.directory-title')} className="space-y-2">
				<h3 className="text-sm font-semibold">{t('projects.members.directory-title')}</h3>
				<ul className="divide-y divide-border rounded-lg border border-border">
					{members.map((member) => {
						const explicit = acls.filter((a) => a.principalType === 'user' && a.principalId === member.userId)
						const roleRank = member.role
						const canManageByRole = roleRank === 'owner' || roleRank === 'admin'
						return (
							<li key={member.userId} className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs">
								<span className="min-w-40 flex-1 text-sm">
									{member.displayName || member.email}
									{member.userId === project.leadUserId ? (
										<Badge tone="secondary" className="ml-2">
											{t('projects.members.lead-badge')}
										</Badge>
									) : null}
								</span>
								<Badge tone="outline">{member.role}</Badge>
								{explicit.length > 0 ? (
									<Badge tone="info">
										{t('projects.members.explicit-access', {
											permissions: explicit.map((e) => e.permission).join(', ')
										})}
									</Badge>
								) : project.visibility === 'workspace' ? (
									<Badge tone="outline">{t('projects.members.inherited-badge')}</Badge>
								) : canManageByRole ? (
									<Badge tone="warning">{t('projects.members.admin-bypass-badge')}</Badge>
								) : (
									<Badge tone="outline">{t('projects.members.no-access-badge')}</Badge>
								)}
							</li>
						)
					})}
				</ul>
			</section>
		</div>
	)
}

// ---------- Features ----------

const TOGGLEABLE_FEATURES: readonly {
	readonly key: Exclude<ProjectFeatureKey, 'overview' | 'tasks' | 'modules'>
	readonly label: string
	readonly hint: string
}[] = [
	{ key: 'views', label: 'projects.features.views', hint: 'projects.features.hint-views' },
	{ key: 'pages', label: 'projects.features.pages', hint: 'projects.features.hint-pages' },
	{ key: 'cycles', label: 'projects.features.cycles', hint: 'projects.features.hint-cycles' },
	{ key: 'milestones', label: 'projects.features.milestones', hint: 'projects.features.hint-milestones' },
	{ key: 'updates', label: 'projects.features.updates', hint: 'projects.features.hint-updates' },
	{ key: 'intake', label: 'projects.features.intake', hint: 'projects.features.hint-intake' }
]

function FeaturesSection({ project }: { readonly project: ProjectDto }) {
	const { saving, error, save } = useProjectPatch(project)
	const pushToast = useUiStore((s) => s.pushToast)

	async function toggle(key: (typeof TOGGLEABLE_FEATURES)[number]['key'], next: boolean) {
		const ok = await save({ features: { [key]: next } })
		if (ok) pushToast({ tone: 'success', title: t('projects.features.saved') })
	}

	return (
		<div className="space-y-3">
			<p className="rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
				{t('projects.features.impact-hint')}
			</p>
			<div className="flex flex-wrap gap-2">
				<Badge tone="secondary">{t('projects.nav.overview')}</Badge>
				<Badge tone="secondary">{t('projects.nav.tasks')}</Badge>
				<Badge tone="outline">{t('projects.features.always-on')}</Badge>
			</div>
			{error ? (
				<p role="alert" className="text-xs text-destructive">
					{error}
				</p>
			) : null}
			<ul className="divide-y divide-border rounded-lg border border-border">
				{TOGGLEABLE_FEATURES.map((feature) => {
					const enabled = project.features[feature.key]
					return (
						<li key={feature.key} className="flex items-start gap-3 px-3 py-2.5">
							<Checkbox
								checked={enabled}
								disabled={saving}
								aria-label={t(feature.label as never)}
								onCheckedChange={(checked) => void toggle(feature.key, checked === true)}
							/>
							<div className="min-w-0 flex-1">
								<p className="text-sm font-medium">{t(feature.label as never)}</p>
								<p className="text-xs text-muted-foreground">{t(feature.hint as never)}</p>
							</div>
							<Badge tone={enabled ? 'success' : 'outline'}>
								{enabled ? t('projects.features.on') : t('projects.features.off')}
							</Badge>
						</li>
					)
				})}
			</ul>
		</div>
	)
}

// ---------- Estimates ----------

function EstimatesSection({ project }: { readonly project: ProjectDto }) {
	const { saving, error, save } = useProjectPatch(project)
	const pushToast = useUiStore((s) => s.pushToast)
	const [preset, setPreset] = useState(project.estimatePreset)
	useEffect(() => setPreset(project.estimatePreset), [project.estimatePreset])

	async function submit(ev: React.FormEvent) {
		ev.preventDefault()
		const ok = await save({ estimatePreset: preset })
		if (ok) pushToast({ tone: 'success', title: t('projects.estimate.saved') })
	}

	return (
		<form onSubmit={(ev) => void submit(ev)} className="max-w-lg space-y-3">
			<div className="space-y-1">
				<span className="text-xs font-medium">{t('projects.estimate.preset')}</span>
				<Select value={preset} onValueChange={(v) => setPreset(v as typeof preset)}>
					<SelectTrigger aria-label={t('projects.estimate.preset')} className="w-64">
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						<SelectItem value="numeric">{t('projects.estimate.numeric')}</SelectItem>
						<SelectItem value="points">{t('projects.estimate.points')}</SelectItem>
						<SelectItem value="none">{t('projects.estimate.none')}</SelectItem>
					</SelectContent>
				</Select>
				<p className="text-xs text-muted-foreground">
					{preset === 'points'
						? t('projects.estimate.points-hint')
						: preset === 'none'
							? t('projects.estimate.none-hint')
							: t('projects.estimate.numeric-hint')}
				</p>
				<p className="text-xs text-muted-foreground">{t('projects.estimate.preserve-hint')}</p>
			</div>
			{error ? (
				<p role="alert" className="text-xs text-destructive">
					{error}
				</p>
			) : null}
			<Button type="submit" size="sm" loading={saving}>
				{t('projects.settings.save')}
			</Button>
		</form>
	)
}

// ---------- States ----------

const STATUS_CATEGORIES: readonly ProjectStatusDto['category'][] = [
	'backlog',
	'unstarted',
	'started',
	'completed',
	'cancelled'
]

function StatesSection({ project, canWrite }: { readonly project: ProjectDto; readonly canWrite: boolean }) {
	const { api } = useWorkspace()
	const engine = useSyncEngine()
	const pushToast = useUiStore((s) => s.pushToast)
	const statuses = useCollectionItems(engine.collections.projectStatuses)
	const tasks = useCollectionItems(engine.collections.tasks)
	const [error, setError] = useState<string | null>(null)
	const [busy, setBusy] = useState(false)
	const [editor, setEditor] = useState<{ mode: 'create' | 'edit'; status?: ProjectStatusDto } | null>(null)
	const [retiring, setRetiring] = useState<ProjectStatusDto | null>(null)

	const rows = useMemo(
		() =>
			statuses
				.filter((s) => s.projectId === project.id)
				.sort((a, b) => comparePositions(a.position, b.position)),
		[statuses, project.id]
	)
	const countByStatus = useMemo(() => {
		const map = new Map<string, number>()
		for (const task of tasks) {
			if (task.projectId !== project.id) continue
			map.set(task.statusId, (map.get(task.statusId) ?? 0) + 1)
		}
		return map
	}, [project.id, tasks])

	async function syncAfter() {
		await engine.syncNow().catch(() => {})
	}

	async function reorder(status: ProjectStatusDto, direction: -1 | 1) {
		const idx = rows.findIndex((s) => s.id === status.id)
		const neighbor = rows[idx + direction]
		if (!neighbor) return
		const beforeNeighbor = rows[idx + direction * 2]?.position ?? null
		const newPosition =
			direction < 0
				? generateKeyBetween(beforeNeighbor, neighbor.position)
				: generateKeyBetween(neighbor.position, rows[idx + direction * 2]?.position ?? null)
		setBusy(true)
		try {
			await api.updateProjectStatus(status.id, { position: newPosition, version: status.version })
			await syncAfter()
		} catch (err) {
			const message = err instanceof Error ? err.message : t('error.title')
			setError(message)
			pushToast({ tone: 'danger', title: message })
		} finally {
			setBusy(false)
		}
	}

	return (
		<div className="space-y-3">
			{!canWrite ? (
				<p className="text-xs text-muted-foreground">{t('tasks.project.manage-required')}</p>
			) : null}
			{error ? (
				<p role="alert" className="text-xs text-destructive">
					{error}
				</p>
			) : null}
			<ul className="divide-y divide-border rounded-lg border border-border">
				{rows.map((status, idx) => (
					<li key={status.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
						<div className="min-w-32 flex-1">
							<p className="flex items-center gap-2 text-sm font-medium">
								<ColorSwatch value={status.color} className="size-2.5" />
								{status.name}
								{status.isDefault ? <Badge tone="secondary">{t('projects.states.default')}</Badge> : null}
							</p>
							<p className="text-xs text-muted-foreground">
								{t(`projects.states.category.${status.category}` as never)} ·{' '}
								{t('projects.states.usage', { count: countByStatus.get(status.id) ?? 0 })}
							</p>
						</div>
						<div className="flex items-center gap-1">
							<Button
								type="button"
								size="sm"
								tone="ghost"
								className="h-7 w-7 p-0"
								disabled={!canWrite || busy || idx === 0}
								aria-label={t('projects.states.move-up')}
								onClick={() => void reorder(status, -1)}
							>
								<ArrowUp className="size-3.5" aria-hidden />
							</Button>
							<Button
								type="button"
								size="sm"
								tone="ghost"
								className="h-7 w-7 p-0"
								disabled={!canWrite || busy || idx === rows.length - 1}
								aria-label={t('projects.states.move-down')}
								onClick={() => void reorder(status, 1)}
							>
								<ArrowDown className="size-3.5" aria-hidden />
							</Button>
							<Button
								type="button"
								size="sm"
								tone="outline"
								className="h-7 px-2 text-xs"
								disabled={!canWrite}
								onClick={() => setEditor({ mode: 'edit', status })}
							>
								{t('projects.states.edit')}
							</Button>
							<Button
								type="button"
								size="sm"
								tone="ghost"
								className="h-7 px-2 text-xs text-destructive"
								disabled={!canWrite || rows.length <= 1}
								onClick={() => setRetiring(status)}
							>
								{t('projects.states.retire')}
							</Button>
						</div>
					</li>
				))}
			</ul>
			<Button
				type="button"
				size="sm"
				tone="outline"
				className="gap-1.5"
				disabled={!canWrite}
				onClick={() => setEditor({ mode: 'create' })}
			>
				<Plus className="size-3.5" aria-hidden />
				{t('projects.states.new')}
			</Button>

			<StatusEditorDialog
				state={editor}
				onClose={() => setEditor(null)}
				onSubmit={async (input) => {
					if (editor?.mode === 'edit' && editor.status) {
						await api.updateProjectStatus(editor.status.id, {
							...input,
							version: editor.status.version
						})
						pushToast({ tone: 'success', title: t('projects.states.saved') })
					} else {
						await api.createProjectStatus(project.id, input)
						pushToast({ tone: 'success', title: t('projects.states.created') })
					}
					await syncAfter()
					setEditor(null)
				}}
			/>

			<RetireStatusDialog
				status={retiring}
				candidates={rows}
				inUse={retiring ? (countByStatus.get(retiring.id) ?? 0) : 0}
				onClose={() => setRetiring(null)}
				onSubmit={async (remapToStatusId) => {
					if (!retiring) return
					const res = await api.retireProjectStatus(retiring.id, {
						remapToStatusId: remapToStatusId || null,
						version: retiring.version
					})
					await syncAfter()
					setRetiring(null)
					pushToast({
						tone: 'success',
						title: t('projects.states.retired', { count: res.remappedTaskCount })
					})
				}}
			/>
		</div>
	)
}

function StatusEditorDialog({
	state,
	onClose,
	onSubmit
}: {
	readonly state: { readonly mode: 'create' | 'edit'; readonly status?: ProjectStatusDto } | null
	readonly onClose: () => void
	readonly onSubmit: (input: {
		readonly name: string
		readonly category: ProjectStatusDto['category']
		readonly color: string
		readonly isDefault: boolean
	}) => Promise<void>
}) {
	const editing = state?.mode === 'edit' ? state.status : undefined
	const [name, setName] = useState('')
	const [category, setCategory] = useState<ProjectStatusDto['category']>('unstarted')
	const [color, setColor] = useState('neutral')
	const [isDefault, setIsDefault] = useState(false)
	const [saving, setSaving] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const [initializedFor, setInitializedFor] = useState<string | null>(null)
	const key = state ? (state.status?.id ?? 'new') : null
	if (state && initializedFor !== key) {
		setInitializedFor(key)
		setName(editing?.name ?? '')
		setCategory(editing?.category ?? 'unstarted')
		setColor(editing?.color ?? 'neutral')
		setIsDefault(editing?.isDefault ?? false)
		setError(null)
	}
	if (!state && initializedFor !== null) setInitializedFor(null)

	async function submit(ev: React.FormEvent) {
		ev.preventDefault()
		if (!name.trim() || saving) return
		setSaving(true)
		setError(null)
		try {
			await onSubmit({ name: name.trim(), category, color: color || 'neutral', isDefault })
		} catch (err) {
			setError(err instanceof Error ? err.message : t('error.title'))
		} finally {
			setSaving(false)
		}
	}

	return (
		<Dialog open={state !== null} onOpenChange={(open) => !open && onClose()}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>
						{editing ? t('projects.states.edit-title') : t('projects.states.new-title')}
					</DialogTitle>
					<DialogDescription>{t('projects.states.dialog-description')}</DialogDescription>
				</DialogHeader>
				<form onSubmit={(ev) => void submit(ev)} className="space-y-3">
					<div className="space-y-1">
						<label htmlFor="status-name" className="text-xs font-medium">
							{t('projects.states.name')}
						</label>
						<Input
							id="status-name"
							value={name}
							onChange={(ev) => setName(ev.target.value)}
							maxLength={60}
							required
						/>
					</div>
					<div className="grid grid-cols-2 gap-3">
						<div className="space-y-1">
							<span className="text-xs font-medium">{t('projects.states.category-label')}</span>
							<Select value={category} onValueChange={(v) => setCategory(v as typeof category)}>
								<SelectTrigger aria-label={t('projects.states.category-label')}>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{STATUS_CATEGORIES.map((item) => (
										<SelectItem key={item} value={item}>
											{t(`projects.states.category.${item}` as never)}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
						<div className="space-y-1">
							<label htmlFor="status-color" className="text-xs font-medium">
								{t('projects.states.color')}
							</label>
							<ColorPicker id="status-color" value={color} onSelect={setColor} labels={colorPickerLabels()} />
						</div>
					</div>
					<label htmlFor="status-default" className="flex items-center gap-2 text-sm">
						<Checkbox
							id="status-default"
							checked={isDefault}
							disabled={editing?.isDefault === true}
							onCheckedChange={(checked) => setIsDefault(checked === true)}
						/>
						<span>{t('projects.states.default-hint')}</span>
					</label>
					{editing?.isDefault ? (
						<p className="text-xs text-muted-foreground">{t('projects.states.default-locked')}</p>
					) : null}
					{error ? (
						<p role="alert" className="text-xs text-destructive">
							{error}
						</p>
					) : null}
					<DialogFooter>
						<Button type="button" tone="outline" onClick={onClose}>
							{t('common.cancel')}
						</Button>
						<Button type="submit" disabled={!name.trim()} loading={saving}>
							{editing ? t('projects.states.save') : t('projects.states.create')}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	)
}

function RetireStatusDialog({
	status,
	candidates,
	inUse,
	onClose,
	onSubmit
}: {
	readonly status: ProjectStatusDto | null
	readonly candidates: readonly ProjectStatusDto[]
	readonly inUse: number
	readonly onClose: () => void
	readonly onSubmit: (remapToStatusId: string) => Promise<void>
}) {
	const [remap, setRemap] = useState('')
	const [saving, setSaving] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const [initializedFor, setInitializedFor] = useState<string | null>(null)
	if (status && initializedFor !== status.id) {
		setInitializedFor(status.id)
		setRemap('')
		setError(null)
	}
	if (!status && initializedFor !== null) setInitializedFor(null)
	const others = candidates.filter((s) => s.id !== status?.id)
	const needsRemap = inUse > 0

	async function confirm() {
		if (saving) return
		if (needsRemap && !remap) {
			setError(t('projects.states.remap-required'))
			return
		}
		setSaving(true)
		setError(null)
		try {
			await onSubmit(remap)
		} catch (err) {
			setError(err instanceof Error ? err.message : t('error.title'))
		} finally {
			setSaving(false)
		}
	}

	return (
		<Dialog open={status !== null} onOpenChange={(open) => !open && onClose()}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>{t('projects.states.retire-title', { name: status?.name ?? '' })}</DialogTitle>
					<DialogDescription>
						{needsRemap
							? t('projects.states.retire-in-use-hint', { count: inUse })
							: t('projects.states.retire-unused-hint')}
					</DialogDescription>
				</DialogHeader>
				<div className="space-y-2">
					{needsRemap || others.length > 0 ? (
						<div className="space-y-1">
							<span className="text-xs font-medium">
								{needsRemap ? t('projects.states.remap-to') : t('projects.states.remap-optional')}
							</span>
							<Select value={remap} onValueChange={setRemap}>
								<SelectTrigger aria-label={t('projects.states.remap-to')}>
									<SelectValue placeholder={t('projects.states.remap-placeholder')} />
								</SelectTrigger>
								<SelectContent>
									{others.map((item) => (
										<SelectItem key={item.id} value={item.id}>
											{item.name}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
					) : null}
					{status?.isDefault ? (
						<p className="text-xs text-muted-foreground">{t('projects.states.retire-default-note')}</p>
					) : null}
					{error ? (
						<p role="alert" className="text-xs text-destructive">
							{error}
						</p>
					) : null}
				</div>
				<DialogFooter>
					<Button type="button" tone="outline" onClick={onClose}>
						{t('common.cancel')}
					</Button>
					<Button
						type="button"
						tone="destructive"
						disabled={needsRemap && !remap}
						loading={saving}
						onClick={() => void confirm()}
					>
						{t('projects.states.retire')}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	)
}

// ---------- Labels ----------

function LabelsSection({ project, canWrite }: { readonly project: ProjectDto; readonly canWrite: boolean }) {
	const { api } = useWorkspace()
	const engine = useSyncEngine()
	const pushToast = useUiStore((s) => s.pushToast)
	const labels = useCollectionItems(engine.collections.labels)
	const links = useCollectionItems(engine.collections.projectLabelLinks)
	const tasks = useCollectionItems(engine.collections.tasks)
	const [newName, setNewName] = useState('')
	const [newColor, setNewColor] = useState('neutral')
	const [error, setError] = useState<string | null>(null)
	const [busy, setBusy] = useState(false)
	const [editing, setEditing] = useState<LabelDto | null>(null)
	const [editName, setEditName] = useState('')
	const [editColor, setEditColor] = useState('neutral')
	const [deleting, setDeleting] = useState<LabelDto | null>(null)
	const restricted = project.labelsRestricted
	const linkedIds = useMemo(
		() => new Set(links.filter((l) => l.projectId === project.id).map((l) => l.labelId)),
		[links, project.id]
	)
	const usage = useMemo(() => {
		const map = new Map<string, number>()
		for (const task of tasks) {
			for (const id of task.labelIds) map.set(id, (map.get(id) ?? 0) + 1)
		}
		return map
	}, [tasks])

	async function syncAfter() {
		await engine.syncNow().catch(() => {})
	}

	async function createLabel(ev: React.FormEvent) {
		ev.preventDefault()
		if (!newName.trim() || busy) return
		setBusy(true)
		setError(null)
		try {
			await api.createLabel({ name: newName.trim(), color: newColor || 'neutral' })
			setNewName('')
			await syncAfter()
			pushToast({ tone: 'success', title: t('projects.labels.created') })
		} catch (err) {
			setError(err instanceof Error ? err.message : t('error.title'))
		} finally {
			setBusy(false)
		}
	}

	async function saveLabel() {
		if (!editing || !editName.trim() || busy) return
		setBusy(true)
		setError(null)
		try {
			await api.updateLabel(editing.id, {
				name: editName.trim(),
				color: editColor || 'neutral',
				version: editing.version
			})
			setEditing(null)
			await syncAfter()
			pushToast({ tone: 'success', title: t('projects.labels.saved') })
		} catch (err) {
			setError(err instanceof Error ? err.message : t('error.title'))
		} finally {
			setBusy(false)
		}
	}

	async function deleteLabel() {
		if (!deleting || busy) return
		setBusy(true)
		setError(null)
		try {
			await api.deleteLabel(deleting.id)
			setDeleting(null)
			await syncAfter()
			pushToast({ tone: 'success', title: t('projects.labels.deleted') })
		} catch (err) {
			setError(err instanceof Error ? err.message : t('error.title'))
		} finally {
			setBusy(false)
		}
	}

	async function updateAvailability(nextIds: string[], nextRestricted: boolean) {
		if (busy) return
		setBusy(true)
		setError(null)
		try {
			await api.setProjectLabels(project.id, {
				labelIds: nextIds,
				restricted: nextRestricted
			})
			await syncAfter()
		} catch (err) {
			setError(err instanceof Error ? err.message : t('error.title'))
		} finally {
			setBusy(false)
		}
	}

	return (
		<div className="space-y-5">
			{error ? (
				<p role="alert" className="text-xs text-destructive">
					{error}
				</p>
			) : null}

			<section aria-label={t('projects.labels.workspace-title')} className="space-y-2">
				<h3 className="text-sm font-semibold">{t('projects.labels.workspace-title')}</h3>
				<form onSubmit={(ev) => void createLabel(ev)} className="flex flex-wrap items-end gap-2">
					<div className="min-w-48 flex-1 space-y-1">
						<label htmlFor="label-new-name" className="text-xs font-medium">
							{t('projects.labels.name')}
						</label>
						<Input
							id="label-new-name"
							value={newName}
							onChange={(ev) => setNewName(ev.target.value)}
							className="h-8 text-xs"
							maxLength={60}
							disabled={!canWrite}
						/>
					</div>
					<div className="w-36 space-y-1">
						<label htmlFor="label-new-color" className="text-xs font-medium">
							{t('projects.labels.color')}
						</label>
						<ColorPicker
							id="label-new-color"
							value={newColor}
							onSelect={setNewColor}
							labels={colorPickerLabels()}
							disabled={!canWrite}
							className="h-8 text-xs"
						/>
					</div>
					<Button type="submit" size="sm" disabled={!canWrite || !newName.trim()} loading={busy}>
						{t('projects.labels.create')}
					</Button>
				</form>
				{labels.length === 0 ? (
					<p className="text-sm text-muted-foreground">{t('projects.labels.empty')}</p>
				) : (
					<ul className="divide-y divide-border rounded-lg border border-border">
						{labels.map((label) => (
							<li key={label.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
								<span className="min-w-32 flex-1 truncate">
									{label.name}
									<span className="ml-2 text-xs text-muted-foreground">
										{t('projects.labels.usage', { count: usage.get(label.id) ?? 0 })}
									</span>
								</span>
								<ColorTokenBadge color={label.color} />
								{canWrite ? (
									<>
										<Button
											type="button"
											size="sm"
											tone="ghost"
											className="h-7 px-2 text-xs"
											onClick={() => {
												setEditing(label)
												setEditName(label.name)
												setEditColor(label.color)
											}}
										>
											{t('projects.labels.edit')}
										</Button>
										<Button
											type="button"
											size="sm"
											tone="ghost"
											className="h-7 px-2 text-xs text-destructive"
											onClick={() => setDeleting(label)}
										>
											{t('projects.labels.delete')}
										</Button>
									</>
								) : null}
							</li>
						))}
					</ul>
				)}
			</section>

			<section aria-label={t('projects.labels.availability-title')} className="space-y-2">
				<h3 className="text-sm font-semibold">{t('projects.labels.availability-title')}</h3>
				<label htmlFor="labels-restricted" className="flex items-center gap-2 text-sm">
					<Checkbox
						id="labels-restricted"
						checked={restricted}
						disabled={!canWrite || busy}
						onCheckedChange={(checked) =>
							void updateAvailability(checked === true ? [...linkedIds] : [...linkedIds], checked === true)
						}
					/>
					<span>{t('projects.labels.restrict-toggle')}</span>
				</label>
				<p className="text-xs text-muted-foreground">{t('projects.labels.availability-hint')}</p>
				{restricted ? (
					<ul className="divide-y divide-border rounded-lg border border-border">
						{labels.map((label) => {
							const checked = linkedIds.has(label.id)
							return (
								<li key={label.id} className="flex items-center gap-2 px-3 py-2 text-sm">
									<Checkbox
										checked={checked}
										disabled={!canWrite || busy}
										aria-label={label.name}
										onCheckedChange={(next) => {
											const nextIds = new Set(linkedIds)
											if (next === true) nextIds.add(label.id)
											else nextIds.delete(label.id)
											void updateAvailability([...nextIds], true)
										}}
									/>
									<span className="flex-1">{label.name}</span>
									<ColorTokenBadge color={label.color} />
								</li>
							)
						})}
					</ul>
				) : null}
			</section>

			<Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>{t('projects.labels.edit-title')}</DialogTitle>
					</DialogHeader>
					<form
						onSubmit={(ev) => {
							ev.preventDefault()
							void saveLabel()
						}}
						className="space-y-3"
					>
						<div className="space-y-1">
							<label htmlFor="label-edit-name" className="text-xs font-medium">
								{t('projects.labels.name')}
							</label>
							<Input
								id="label-edit-name"
								value={editName}
								onChange={(ev) => setEditName(ev.target.value)}
								maxLength={60}
								required
							/>
						</div>
						<div className="space-y-1">
							<label htmlFor="label-edit-color" className="text-xs font-medium">
								{t('projects.labels.color')}
							</label>
							<ColorPicker
								id="label-edit-color"
								value={editColor}
								onSelect={setEditColor}
								labels={colorPickerLabels()}
							/>
						</div>
						<DialogFooter>
							<Button type="button" tone="outline" onClick={() => setEditing(null)}>
								{t('common.cancel')}
							</Button>
							<Button type="submit" loading={busy}>
								{t('projects.labels.save')}
							</Button>
						</DialogFooter>
					</form>
				</DialogContent>
			</Dialog>

			<Dialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>{t('projects.labels.delete-title', { name: deleting?.name ?? '' })}</DialogTitle>
						<DialogDescription>
							{t('projects.labels.delete-hint', {
								count: deleting ? (usage.get(deleting.id) ?? 0) : 0
							})}
						</DialogDescription>
					</DialogHeader>
					<DialogFooter>
						<Button type="button" tone="outline" onClick={() => setDeleting(null)}>
							{t('common.cancel')}
						</Button>
						<Button type="button" tone="destructive" loading={busy} onClick={() => void deleteLabel()}>
							{t('projects.labels.delete')}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</div>
	)
}

// ---------- Cycles settings ----------

function CyclesSection({
	project,
	workspaceSlug
}: {
	readonly project: ProjectDto
	readonly workspaceSlug: string | null
}) {
	const { saving, error, save } = useProjectPatch(project)
	const pushToast = useUiStore((s) => s.pushToast)
	const [enabled, setEnabled] = useState(project.features.cycles && project.cycleEnabled)
	const [duration, setDuration] = useState(String(project.cycleDurationDays))
	const [cooldown, setCooldown] = useState(String(project.cycleCooldownDays))
	const [weekday, setWeekday] = useState(String(project.cycleStartWeekday))
	const [rollover, setRollover] = useState(project.cycleAutoRolloverMode)

	useEffect(() => {
		setEnabled(project.features.cycles && project.cycleEnabled)
		setDuration(String(project.cycleDurationDays))
		setCooldown(String(project.cycleCooldownDays))
		setWeekday(String(project.cycleStartWeekday))
		setRollover(project.cycleAutoRolloverMode)
	}, [project])

	async function submit(ev: React.FormEvent) {
		ev.preventDefault()
		const durationDays = Number(duration)
		const cycleCooldownDays = Number(cooldown)
		const cycleStartWeekday = Number(weekday)
		if (!Number.isInteger(durationDays) || durationDays < 1 || durationDays > 90) return
		if (!Number.isInteger(cycleCooldownDays) || cycleCooldownDays < 0 || cycleCooldownDays > 30) return
		const ok = await save({
			features: { cycles: enabled },
			cycleEnabled: enabled,
			cycleDurationDays: durationDays,
			cycleCooldownDays,
			cycleStartWeekday,
			cycleAutoRolloverMode: rollover as typeof project.cycleAutoRolloverMode
		})
		if (ok) pushToast({ tone: 'success', title: t('tasks.project.saved') })
	}

	return (
		<form onSubmit={(ev) => void submit(ev)} className="max-w-lg space-y-4">
			<label htmlFor="cycles-enabled" className="flex items-center gap-2 text-sm font-medium">
				<Checkbox id="cycles-enabled" checked={enabled} onCheckedChange={(c) => setEnabled(c === true)} />
				<span>{t('tasks.project.cycle-enabled')}</span>
			</label>
			<p className="text-xs text-muted-foreground">{t('projects.features.hint-cycles')}</p>
			<div className="grid grid-cols-2 gap-3">
				<div className="space-y-1">
					<label htmlFor="cycle-duration" className="text-xs font-medium">
						{t('tasks.project.cycle-duration')}
					</label>
					<Input
						id="cycle-duration"
						type="number"
						min={1}
						max={90}
						value={duration}
						onChange={(ev) => setDuration(ev.target.value)}
					/>
				</div>
				<div className="space-y-1">
					<label htmlFor="cycle-cooldown" className="text-xs font-medium">
						{t('tasks.project.cycle-cooldown')}
					</label>
					<Input
						id="cycle-cooldown"
						type="number"
						min={0}
						max={30}
						value={cooldown}
						onChange={(ev) => setCooldown(ev.target.value)}
					/>
				</div>
				<div className="space-y-1">
					<span className="text-xs font-medium">{t('tasks.project.cycle-start-weekday')}</span>
					<Select value={weekday} onValueChange={setWeekday}>
						<SelectTrigger aria-label={t('tasks.project.cycle-start-weekday')}>
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							{[0, 1, 2, 3, 4, 5, 6].map((day) => (
								<SelectItem key={day} value={String(day)}>
									{t(`tasks.project.weekday.${day}` as never)}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				</div>
				<div className="space-y-1">
					<span className="text-xs font-medium">{t('tasks.project.cycle-rollover')}</span>
					<Select value={rollover} onValueChange={(v) => setRollover(v as typeof rollover)}>
						<SelectTrigger aria-label={t('tasks.project.cycle-rollover')}>
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							<SelectItem value="next_cycle">{t('tasks.project.cycle-rollover.next_cycle')}</SelectItem>
							<SelectItem value="backlog">{t('tasks.project.cycle-rollover.backlog')}</SelectItem>
							<SelectItem value="none">{t('tasks.project.cycle-rollover.none')}</SelectItem>
						</SelectContent>
					</Select>
				</div>
			</div>
			{error ? (
				<p role="alert" className="text-xs text-destructive">
					{error}
				</p>
			) : null}
			<div className="flex flex-wrap items-center gap-2">
				<Button type="submit" size="sm" loading={saving}>
					{t('projects.settings.save')}
				</Button>
				<Button
					type="button"
					size="sm"
					tone="outline"
					onClick={() => navigateToProject(project.key, 'cycles', { workspaceSlug })}
				>
					{t('projects.cycles.title')}
				</Button>
			</div>
		</form>
	)
}

// ---------- Intake settings ----------

function IntakeSection({
	project,
	workspaceSlug
}: {
	readonly project: ProjectDto
	readonly workspaceSlug: string | null
}) {
	const { saving, error, save } = useProjectPatch(project)
	const pushToast = useUiStore((s) => s.pushToast)
	const enabled = project.features.intake && project.triageEnabled

	async function toggle(next: boolean) {
		const ok = await save({ features: { intake: next }, triageEnabled: next })
		if (ok) pushToast({ tone: 'success', title: t('tasks.project.saved') })
	}

	return (
		<div className="max-w-lg space-y-3">
			<label htmlFor="intake-enabled" className="flex items-center gap-2 text-sm font-medium">
				<Checkbox
					id="intake-enabled"
					checked={enabled}
					disabled={saving}
					onCheckedChange={(checked) => void toggle(checked === true)}
				/>
				<span>{t('tasks.project.triage-enabled')}</span>
			</label>
			<p className="text-xs text-muted-foreground">{t('tasks.project.triage-hint')}</p>
			<p className="text-xs text-muted-foreground">{t('projects.features.hint-intake')}</p>
			{error ? (
				<p role="alert" className="text-xs text-destructive">
					{error}
				</p>
			) : null}
			<Button
				type="button"
				size="sm"
				tone="outline"
				onClick={() => navigateToProject(project.key, 'intake', { workspaceSlug })}
			>
				{t('projects.nav.intake')}
			</Button>
		</div>
	)
}

// ---------- Archive ----------

function ArchiveSection({
	project,
	workspaceSlug
}: {
	readonly project: ProjectDto
	readonly workspaceSlug: string | null
}) {
	const { api } = useWorkspace()
	const engine = useSyncEngine()
	const pushToast = useUiStore((s) => s.pushToast)
	const [confirming, setConfirming] = useState(false)
	const [saving, setSaving] = useState(false)
	const [error, setError] = useState<string | null>(null)

	async function archive() {
		if (saving) return
		setSaving(true)
		setError(null)
		try {
			await api.patchProject(project.id, { archived: true, version: project.version })
			await engine.syncNow().catch(() => {})
			setConfirming(false)
			pushToast({
				tone: 'success',
				title: t('projects.archive.archived-toast', { name: project.name })
			})
			navigateToProject(project.key, 'overview', { workspaceSlug })
		} catch (err) {
			setError(err instanceof Error ? err.message : t('error.title'))
		} finally {
			setSaving(false)
		}
	}

	return (
		<div className="max-w-lg space-y-3">
			<div className="rounded-lg border border-border bg-muted/30 p-3 text-xs text-muted-foreground">
				<p>{t('projects.archive.settings-hint')}</p>
				<p className="mt-1">{t('projects.archive.distinct-from-trash')}</p>
			</div>
			{error ? (
				<p role="alert" className="text-xs text-destructive">
					{error}
				</p>
			) : null}
			<Button type="button" tone="destructive" className="gap-1.5" onClick={() => setConfirming(true)}>
				<Archive className="size-3.5" aria-hidden />
				{t('projects.archive.archive-button')}
			</Button>

			<Dialog open={confirming} onOpenChange={setConfirming}>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>{t('projects.archive.confirm-title', { name: project.name })}</DialogTitle>
						<DialogDescription>{t('projects.archive.confirm-hint')}</DialogDescription>
					</DialogHeader>
					<DialogFooter>
						<Button type="button" tone="outline" onClick={() => setConfirming(false)}>
							{t('common.cancel')}
						</Button>
						<Button type="button" tone="destructive" loading={saving} onClick={() => void archive()}>
							{t('projects.archive.archive-button')}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</div>
	)
}

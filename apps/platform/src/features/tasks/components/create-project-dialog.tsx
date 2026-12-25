import type { CreateProjectBody, ProjectEstimatePreset, ProjectFeaturesPatch } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { ChevronDown, Smile } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { CoverPicker } from '@/components/ui/cover-picker'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle
} from '@/components/ui/dialog'
import { IconPicker } from '@/components/ui/icon-picker'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import type { WorkspaceMemberSummary } from '@/lib/sync-bootstrap'
import { useUiStore } from '@/stores/ui-store'
import type { ProjectCoverOption } from '../project/project-shared'
import {
	DEFAULT_PROJECT_WORKFLOW_POLICY,
	ProjectWorkflowFields,
	type ProjectWorkflowPolicy
} from './project-workflow-fields'

const PROJECT_KEY_RE = /^[A-Z][A-Z0-9]{1,9}$/

type OptionalFeatureKey = 'views' | 'pages' | 'milestones' | 'updates'
const OPTIONAL_FEATURES: readonly OptionalFeatureKey[] = ['views', 'pages', 'milestones', 'updates']

export interface CreateProjectDialogProps {
	readonly onSubmit: (input: Omit<CreateProjectBody, 'id' | 'position'>) => Promise<void>
	readonly members?: readonly WorkspaceMemberSummary[]
}

export function CreateProjectDialog({ onSubmit, members = [] }: CreateProjectDialogProps) {
	const open = useUiStore((s) => s.createProjectOpen)
	const setOpen = useUiStore((s) => s.setCreateProjectOpen)
	const pushToast = useUiStore((s) => s.pushToast)

	const [step, setStep] = useState<1 | 2>(1)
	const [key, setKey] = useState('')
	const [name, setName] = useState('')
	const [visibility, setVisibility] = useState<'workspace' | 'private'>('workspace')
	const [description, setDescription] = useState('')
	const [goal, setGoal] = useState('')
	const [icon, setIcon] = useState('')
	const [cover, setCover] = useState<ProjectCoverOption | 'none'>('none')
	const [leadUserId, setLeadUserId] = useState<string>('none')
	const [estimatePreset, setEstimatePreset] = useState<ProjectEstimatePreset>('numeric')
	const [workflow, setWorkflow] = useState<ProjectWorkflowPolicy>(DEFAULT_PROJECT_WORKFLOW_POLICY)
	const [features, setFeatures] = useState<Record<string, boolean>>({
		views: true,
		pages: true,
		cycles: false,
		milestones: false,
		updates: false,
		intake: false
	})
	const [submitting, setSubmitting] = useState(false)
	const [keyTouched, setKeyTouched] = useState(false)

	const cleanKey = key.trim().toUpperCase()
	const isKeyValid = PROJECT_KEY_RE.test(cleanKey)
	const showKeyError = (keyTouched || cleanKey.length > 0) && cleanKey.length > 0 && !isKeyValid

	function resetForm() {
		setStep(1)
		setKey('')
		setKeyTouched(false)
		setName('')
		setDescription('')
		setGoal('')
		setIcon('')
		setCover('none')
		setLeadUserId('none')
		setVisibility('workspace')
		setEstimatePreset('numeric')
		setWorkflow(DEFAULT_PROJECT_WORKFLOW_POLICY)
		setFeatures({
			views: true,
			pages: true,
			cycles: false,
			milestones: false,
			updates: false,
			intake: false
		})
	}

	async function handleSubmit(ev: React.FormEvent) {
		ev.preventDefault()
		if (step === 1) {
			setKeyTouched(true)
			if (isKeyValid && name.trim()) setStep(2)
			return
		}
		setKeyTouched(true)
		if (!isKeyValid || !name.trim() || submitting) return
		setSubmitting(true)
		try {
			const cyclesOn = workflow.cycleEnabled || features['cycles'] === true
			const intakeOn = workflow.triageEnabled || features['intake'] === true
			const featurePatch: ProjectFeaturesPatch = {
				overview: true,
				tasks: true,
				views: features['views'] !== false,
				pages: features['pages'] !== false,
				cycles: cyclesOn,
				modules: false,
				milestones: features['milestones'] === true,
				updates: features['updates'] === true,
				intake: intakeOn
			}
			await onSubmit({
				key: cleanKey,
				name: name.trim(),
				visibility,
				description: description.trim(),
				goal: goal.trim(),
				icon: icon.trim() ? icon.trim().slice(0, 32) : null,
				cover: cover === 'none' ? null : cover,
				leadUserId: leadUserId === 'none' ? null : leadUserId,
				estimatePreset,
				triageEnabled: featurePatch.intake === true,
				cycleEnabled: featurePatch.cycles === true,
				features: featurePatch,
				...(featurePatch.cycles
					? {
							cycleDurationDays: workflow.cycleDurationDays,
							cycleCooldownDays: workflow.cycleCooldownDays,
							cycleAutoRolloverMode: workflow.cycleAutoRolloverMode,
							cycleStartWeekday: workflow.cycleStartWeekday
						}
					: {})
			})
			resetForm()
			setOpen(false)
		} catch (err) {
			pushToast({
				tone: 'danger',
				title: err instanceof Error ? err.message : t('error.title')
			})
		} finally {
			setSubmitting(false)
		}
	}

	return (
		<Dialog
			open={open}
			onOpenChange={(next) => {
				if (!next) resetForm()
				setOpen(next)
			}}
		>
			<DialogContent className="max-h-[85vh] overflow-y-auto">
				<DialogHeader>
					<DialogTitle>{t('tasks.new-project')}</DialogTitle>
					<DialogDescription>{t('projects.create.description')}</DialogDescription>
				</DialogHeader>
				<div className="flex items-center gap-2 text-xs text-muted-foreground" aria-live="polite">
					<Badge tone={step === 1 ? 'default' : 'outline'}>{t('projects.create.step-basics')}</Badge>
					<Badge tone={step === 2 ? 'default' : 'outline'}>{t('projects.create.step-tools')}</Badge>
				</div>

				<form onSubmit={(ev) => void handleSubmit(ev)} className="space-y-4">
					{step === 1 ? (
						<>
							<div className="grid grid-cols-3 gap-3">
								<div className="space-y-1">
									<label htmlFor="create-proj-key" className="text-xs font-medium">
										{t('tasks.project.key')}
									</label>
									<Input
										id="create-proj-key"
										value={key}
										onChange={(ev) => setKey(ev.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
										onBlur={() => setKeyTouched(true)}
										placeholder={t('tasks.project.key-placeholder')}
										minLength={2}
										maxLength={10}
										pattern="^[A-Z][A-Z0-9]{1,9}$"
										aria-invalid={showKeyError}
										required
									/>
								</div>
								<div className="col-span-2 space-y-1">
									<label htmlFor="create-proj-name" className="text-xs font-medium">
										{t('tasks.project.name')}
									</label>
									<Input
										id="create-proj-name"
										value={name}
										onChange={(ev) => setName(ev.target.value)}
										placeholder={t('tasks.project.name-placeholder')}
										required
									/>
								</div>
							</div>
							<p className={showKeyError ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>
								{t('tasks.project.key-hint')}
							</p>

							<div className="grid grid-cols-2 gap-3">
								<div className="space-y-1">
									<label htmlFor="create-proj-icon" className="text-xs font-medium">
										{t('projects.fields.icon')}
									</label>
									<IconPicker
										icon={icon || null}
										onSelect={(nextIcon) => setIcon(nextIcon ?? '')}
										labels={{
											label: t('projects.icon-picker.label'),
											remove: t('projects.icon-picker.remove'),
											customPlaceholder: t('projects.icon-picker.custom-placeholder'),
											save: t('common.save')
										}}
										trigger={
											<Button
												id="create-proj-icon"
												type="button"
												tone="outline"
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
									<span className="text-xs font-medium">{t('projects.fields.lead')}</span>
									<Select value={leadUserId} onValueChange={setLeadUserId}>
										<SelectTrigger aria-label={t('projects.fields.lead')}>
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="none">{t('projects.member-unassigned')}</SelectItem>
											{members.map((member) => (
												<SelectItem key={member.userId} value={member.userId}>
													{member.displayName || member.email}
												</SelectItem>
											))}
										</SelectContent>
									</Select>
								</div>
							</div>

							<div className="grid grid-cols-2 gap-3">
								<div className="space-y-1">
									<span className="text-xs font-medium">{t('tasks.project.visibility')}</span>
									<Select
										value={visibility}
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
									<span className="text-xs font-medium">{t('projects.fields.cover')}</span>
									<CoverPicker
										value={cover === 'none' ? null : cover}
										ariaLabel={t('projects.fields.cover')}
										labels={{
											label: t('projects.fields.cover'),
											remove: t('docs.cover.remove'),
											none: t('projects.fields.cover-none')
										}}
										onSelect={(nextCover) => setCover(nextCover ?? 'none')}
									/>
								</div>
							</div>

							<div className="space-y-1">
								<label htmlFor="create-proj-goal" className="text-xs font-medium">
									{t('projects.fields.goal')}
								</label>
								<Input
									id="create-proj-goal"
									value={goal}
									onChange={(ev) => setGoal(ev.target.value)}
									placeholder={t('projects.fields.goal-placeholder')}
									maxLength={2000}
								/>
							</div>

							<div className="space-y-1">
								<label htmlFor="create-proj-desc" className="text-xs font-medium">
									{t('tasks.create.description-label')}
								</label>
								<Textarea
									id="create-proj-desc"
									value={description}
									onChange={(ev) => setDescription(ev.target.value)}
									rows={2}
								/>
							</div>
						</>
					) : (
						<>
							<fieldset className="space-y-2">
								<legend className="text-xs font-medium">{t('projects.features.title')}</legend>
								<p className="text-xs text-muted-foreground">{t('projects.features.hint')}</p>
								<div className="flex flex-wrap gap-3">
									<Badge tone="secondary">{t('projects.nav.overview')}</Badge>
									<Badge tone="secondary">{t('projects.nav.tasks')}</Badge>
								</div>
								{OPTIONAL_FEATURES.map((feature) => (
									<label
										key={feature}
										htmlFor={`create-proj-feature-${feature}`}
										className="flex items-center gap-2 text-sm"
									>
										<Checkbox
											id={`create-proj-feature-${feature}`}
											checked={features[feature] === true}
											onCheckedChange={(checked) =>
												setFeatures((prev) => ({ ...prev, [feature]: checked === true }))
											}
										/>
										<span>{t(`projects.features.${feature}` as never)}</span>
									</label>
								))}
							</fieldset>

							<div className="space-y-1">
								<span className="text-xs font-medium">{t('projects.estimate.preset')}</span>
								<Select
									value={estimatePreset}
									onValueChange={(v) => setEstimatePreset(v as ProjectEstimatePreset)}
								>
									<SelectTrigger aria-label={t('projects.estimate.preset')}>
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="numeric">{t('projects.estimate.numeric')}</SelectItem>
										<SelectItem value="points">{t('projects.estimate.points')}</SelectItem>
										<SelectItem value="none">{t('projects.estimate.none')}</SelectItem>
									</SelectContent>
								</Select>
							</div>

							<div className="space-y-2 rounded-lg border border-border p-3">
								<label
									htmlFor="create-proj-cycle-enabled"
									className="flex items-center gap-2 text-sm font-medium"
								>
									<Checkbox
										id="create-proj-cycle-enabled"
										checked={workflow.cycleEnabled}
										onCheckedChange={(checked) =>
											setWorkflow((prev) => ({ ...prev, cycleEnabled: checked === true }))
										}
									/>
									{t('tasks.project.cycle-enabled')}
								</label>
								{workflow.cycleEnabled ? (
									<ProjectWorkflowFields
										idPrefix="create-proj"
										value={workflow}
										onChange={(patch) => setWorkflow((prev) => ({ ...prev, ...patch }))}
									/>
								) : (
									<p className="text-xs text-muted-foreground">{t('tasks.project.cycle-hint')}</p>
								)}
							</div>

							<div className="space-y-2 rounded-lg border border-border p-3">
								<label
									htmlFor="create-proj-triage-enabled"
									className="flex items-center gap-2 text-sm font-medium"
								>
									<Checkbox
										id="create-proj-triage-enabled"
										checked={workflow.triageEnabled}
										onCheckedChange={(checked) =>
											setWorkflow((prev) => ({ ...prev, triageEnabled: checked === true }))
										}
									/>
									{t('tasks.project.triage-enabled')}
								</label>
								<p className="text-xs text-muted-foreground">{t('tasks.project.triage-hint')}</p>
							</div>
						</>
					)}

					<DialogFooter>
						{step === 1 ? (
							<>
								<Button type="button" tone="outline" onClick={() => setOpen(false)}>
									{t('common.cancel')}
								</Button>
								<Button type="submit" disabled={!isKeyValid || !name.trim()}>
									{t('projects.create.next')}
								</Button>
							</>
						) : (
							<>
								<Button type="button" tone="outline" onClick={() => setStep(1)}>
									{t('projects.create.back')}
								</Button>
								<Button type="submit" disabled={!isKeyValid || !name.trim()} loading={submitting}>
									{t('tasks.project.submit')}
								</Button>
							</>
						)}
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	)
}

import type {
	AdminAiChatModelDto,
	AdminAiEmbeddingModelDto,
	AdminAiEmbeddingSwitchDto,
	AdminAiModelsDto
} from '@huriro/contracts'
import { canPlatformAdmin } from '@huriro/domain'
import { Badge } from '@huriro/ui/badge'
import { Button } from '@huriro/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@huriro/ui/card'
import { Checkbox } from '@huriro/ui/checkbox'
import { Input } from '@huriro/ui/input'
import { Skeleton } from '@huriro/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@huriro/ui/table'
import { Textarea } from '@huriro/ui/textarea'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Cpu, Plus, Save, Trash2, Zap } from 'lucide-react'
import { useState } from 'react'
import { ConfirmActionDialog } from '@/components/security/confirm-action-dialog'
import { AdminApiError, adminApi } from '@/lib/api'
import { formatDateTime, formatNumber } from '@/lib/format'
import { useAdminPosture } from '@/lib/use-posture'
import { useAdminUiStore } from '@/stores/admin-ui-store'

type Tier = 'fast' | 'balanced' | 'deep'

type ConfirmTarget =
	| {
			readonly kind: 'chat'
			readonly tier: Tier
			readonly gatewayModelId: string
			readonly label: string
			readonly description: string
			readonly estimatedUsdMicrosPer1kChars: number
			readonly active: boolean
	  }
	| {
			readonly kind: 'embedding-add'
			readonly id: string
			readonly provider: string
			readonly dimensions: number
	  }
	| {
			readonly kind: 'embedding-update'
			readonly id: string
			readonly provider: string
			readonly dimensions: number
	  }
	| { readonly kind: 'embedding-delete'; readonly id: string }
	| { readonly kind: 'embedding-activate'; readonly id: string }
	| null

function ChatTierCard({
	model,
	canWrite,
	onRequestSave
}: {
	readonly model: AdminAiChatModelDto
	readonly canWrite: boolean
	readonly onRequestSave: (target: ConfirmTarget) => void
}) {
	const [gatewayModelId, setGatewayModelId] = useState(model.gatewayModelId)
	const [label, setLabel] = useState(model.label)
	const [description, setDescription] = useState(model.description)
	const [estimate, setEstimate] = useState(String(model.estimatedUsdMicrosPer1kChars))
	const [active, setActive] = useState(model.active)

	const parsedEstimate = Number.parseInt(estimate, 10)
	const estimateValid = Number.isFinite(parsedEstimate) && parsedEstimate > 0
	const valid = gatewayModelId.trim().length > 2 && label.trim().length > 0 && estimateValid

	return (
		<Card className={!model.active ? 'border-border/60 bg-muted/20' : undefined}>
			<CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0 pb-2">
				<div className="space-y-1">
					<div className="flex items-center gap-2">
						<CardTitle className="font-mono text-sm uppercase">{model.tier}</CardTitle>
						<Badge tone={model.active ? 'success' : 'secondary'}>
							{model.active ? 'ACTIVE' : 'INACTIVE'}
						</Badge>
					</div>
					<CardDescription>
						{model.updatedBy ? `Updated by ${model.updatedBy.slice(0, 8)} · ` : ''}
						{formatDateTime(model.updatedAt)}
					</CardDescription>
				</div>
				<Cpu className="size-4 shrink-0 text-primary" aria-hidden />
			</CardHeader>
			<CardContent className="space-y-3">
				<div className="space-y-1">
					<label htmlFor={`chat-model-${model.tier}`} className="text-xs font-medium text-muted-foreground">
						Gateway model ID
					</label>
					<Input
						id={`chat-model-${model.tier}`}
						value={gatewayModelId}
						onChange={(e) => setGatewayModelId(e.target.value)}
						disabled={!canWrite}
						placeholder="provider/model"
						className="font-mono text-xs"
					/>
				</div>
				<div className="grid gap-3 sm:grid-cols-2">
					<div className="space-y-1">
						<label htmlFor={`chat-label-${model.tier}`} className="text-xs font-medium text-muted-foreground">
							Display label
						</label>
						<Input
							id={`chat-label-${model.tier}`}
							value={label}
							onChange={(e) => setLabel(e.target.value)}
							disabled={!canWrite}
							maxLength={80}
						/>
					</div>
					<div className="space-y-1">
						<label
							htmlFor={`chat-estimate-${model.tier}`}
							className="text-xs font-medium text-muted-foreground"
						>
							Est. USD micros / 1k chars
						</label>
						<Input
							id={`chat-estimate-${model.tier}`}
							type="number"
							min={1}
							value={estimate}
							onChange={(e) => setEstimate(e.target.value)}
							disabled={!canWrite}
							invalid={!estimateValid}
						/>
					</div>
				</div>
				<div className="space-y-1">
					<label
						htmlFor={`chat-description-${model.tier}`}
						className="text-xs font-medium text-muted-foreground"
					>
						Description
					</label>
					<Textarea
						id={`chat-description-${model.tier}`}
						value={description}
						onChange={(e) => setDescription(e.target.value)}
						disabled={!canWrite}
						maxLength={400}
						rows={2}
					/>
				</div>
				{canWrite ? (
					<div className="flex flex-wrap items-center justify-between gap-2">
						<label htmlFor={`chat-active-${model.tier}`} className="flex items-center gap-2 text-xs">
							<Checkbox
								id={`chat-active-${model.tier}`}
								checked={active}
								onCheckedChange={(checked) => setActive(checked === true)}
							/>
							Active (available to workspaces)
						</label>
						<Button
							size="sm"
							disabled={!valid}
							onClick={() =>
								onRequestSave({
									kind: 'chat',
									tier: model.tier,
									gatewayModelId: gatewayModelId.trim(),
									label: label.trim(),
									description: description.trim(),
									estimatedUsdMicrosPer1kChars: parsedEstimate,
									active
								})
							}
						>
							<Save className="size-3.5" aria-hidden />
							Save {model.tier}
						</Button>
					</div>
				) : null}
			</CardContent>
		</Card>
	)
}

function BackfillProgressCard({ embeddingSwitch }: { readonly embeddingSwitch: AdminAiEmbeddingSwitchDto }) {
	const { counts, status } = embeddingSwitch
	const pct =
		counts.total > 0 ? Math.round((counts.complete / counts.total) * 100) : status === 'complete' ? 100 : 0
	return (
		<Card>
			<CardHeader className="pb-2">
				<div className="flex items-center justify-between gap-2">
					<CardTitle className="text-sm">Latest Embedding Switch</CardTitle>
					<Badge tone={status === 'complete' ? 'success' : status === 'running' ? 'warning' : 'secondary'}>
						{status.toUpperCase()}
					</Badge>
				</div>
				<CardDescription>
					<span className="font-mono">{embeddingSwitch.fromModelId}</span> →{' '}
					<span className="font-mono">{embeddingSwitch.toModelId}</span> · started{' '}
					{formatDateTime(embeddingSwitch.createdAt)}
				</CardDescription>
			</CardHeader>
			<CardContent className="space-y-3 text-xs">
				<div
					className="h-2 w-full overflow-hidden rounded-full bg-muted"
					role="progressbar"
					aria-valuemin={0}
					aria-valuemax={100}
					aria-valuenow={pct}
					aria-label="Embedding backfill progress"
				>
					<div className="h-full bg-primary transition-[width]" style={{ width: `${pct}%` }} />
				</div>
				<div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
					{(
						[
							['Pending', counts.pending],
							['In progress', counts.inProgress],
							['Complete', counts.complete],
							['Failed', counts.failed],
							['Cancelled', counts.cancelled],
							['Total', counts.total]
						] as const
					).map(([label, value]) => (
						<div key={label} className="rounded-md border border-border px-2 py-1.5">
							<p className="text-muted-foreground">{label}</p>
							<p className="tnum text-sm font-semibold">{formatNumber(value)}</p>
						</div>
					))}
				</div>
				{status === 'running' ? (
					<p className="text-muted-foreground">
						Workspaces keep searching their previous embedding model until their own backfill completes.
					</p>
				) : null}
				{embeddingSwitch.failedWorkspaces.length > 0 ? (
					<div className="space-y-1.5">
						<p className="flex items-center gap-1.5 font-medium text-destructive">
							<AlertTriangle className="size-3.5" aria-hidden />
							Failed workspaces (still on previous search model)
						</p>
						<div className="space-y-1">
							{embeddingSwitch.failedWorkspaces.map((w) => (
								<div
									key={w.workspaceId}
									className="rounded-md border border-destructive/30 bg-destructive/5 p-2"
								>
									<p className="font-mono">
										{w.workspaceSlug ?? w.workspaceId} · attempts {w.attempts}
									</p>
									{w.lastError ? <p className="text-destructive">{w.lastError}</p> : null}
								</div>
							))}
						</div>
					</div>
				) : null}
			</CardContent>
		</Card>
	)
}

export default function AiModelsPage() {
	const { data: posture } = useAdminPosture()
	const role = posture?.role
	const canWrite = canPlatformAdmin(role, 'ai.write')
	const queryClient = useQueryClient()
	const pushToast = useAdminUiStore((s) => s.pushToast)

	const modelsQuery = useQuery({
		queryKey: ['admin', 'ai', 'models'],
		queryFn: () => adminApi.getAiModels(),
		refetchInterval: (query) => {
			const data = query.state.data as AdminAiModelsDto | undefined
			return data?.embeddingSwitch?.status === 'running' ? 10_000 : false
		}
	})

	const [confirm, setConfirm] = useState<ConfirmTarget>(null)
	const [pending, setPending] = useState(false)
	const [error, setError] = useState<string | null>(null)

	const [newEmbeddingId, setNewEmbeddingId] = useState('')
	const [newEmbeddingProvider, setNewEmbeddingProvider] = useState('')
	const [newEmbeddingDimensions, setNewEmbeddingDimensions] = useState('')
	const [editingId, setEditingId] = useState<string | null>(null)
	const [editProvider, setEditProvider] = useState('')
	const [editDimensions, setEditDimensions] = useState('')

	const data = modelsQuery.data
	const addDims = Number.parseInt(newEmbeddingDimensions, 10)
	const addValid =
		newEmbeddingId.trim().length >= 3 &&
		newEmbeddingProvider.trim().length >= 1 &&
		Number.isFinite(addDims) &&
		addDims >= 1
	const editDims = Number.parseInt(editDimensions, 10)
	const editValid = editProvider.trim().length >= 1 && Number.isFinite(editDims) && editDims >= 1

	async function executeConfirm(reason: string) {
		if (!confirm) return
		setPending(true)
		setError(null)
		try {
			switch (confirm.kind) {
				case 'chat':
					await adminApi.updateAiChatModel(confirm.tier, {
						gatewayModelId: confirm.gatewayModelId,
						label: confirm.label,
						description: confirm.description,
						estimatedUsdMicrosPer1kChars: confirm.estimatedUsdMicrosPer1kChars,
						active: confirm.active,
						reason
					})
					pushToast({ title: `Updated ${confirm.tier} model`, tone: 'success' })
					break
				case 'embedding-add':
					await adminApi.createAiEmbeddingModel({
						id: confirm.id,
						provider: confirm.provider,
						dimensions: confirm.dimensions,
						reason
					})
					setNewEmbeddingId('')
					setNewEmbeddingProvider('')
					setNewEmbeddingDimensions('')
					pushToast({ title: 'Embedding model added', tone: 'success' })
					break
				case 'embedding-update':
					await adminApi.updateAiEmbeddingModel({
						id: confirm.id,
						provider: confirm.provider,
						dimensions: confirm.dimensions,
						reason
					})
					setEditingId(null)
					pushToast({ title: 'Embedding model updated', tone: 'success' })
					break
				case 'embedding-delete':
					await adminApi.deleteAiEmbeddingModel({ id: confirm.id, reason })
					pushToast({ title: 'Embedding model deleted', tone: 'success' })
					break
				case 'embedding-activate':
					await adminApi.activateAiEmbeddingModel({ id: confirm.id, reason })
					pushToast({
						title: 'Embedding model activated',
						description: 'Backfill is queued for workspaces with existing chunks.',
						tone: 'success'
					})
					break
			}
			await queryClient.invalidateQueries({ queryKey: ['admin', 'ai', 'models'] })
			setConfirm(null)
		} catch (err) {
			setError(err instanceof AdminApiError ? err.message : 'Operation failed')
		} finally {
			setPending(false)
		}
	}

	const confirmTitle =
		confirm?.kind === 'chat'
			? `Update ${confirm.tier} model tier`
			: confirm?.kind === 'embedding-add'
				? `Add embedding model ${confirm.id}`
				: confirm?.kind === 'embedding-update'
					? `Update embedding model ${confirm.id}`
					: confirm?.kind === 'embedding-delete'
						? `Delete embedding model ${confirm.id}`
						: confirm?.kind === 'embedding-activate'
							? `Activate embedding model ${confirm.id}`
							: ''
	const confirmDescription =
		confirm?.kind === 'embedding-activate'
			? 'Switching the active Cloud embedding model queues a background re-embedding backfill for every workspace with existing chunks. Workspaces stay on their previous search model until cutover.'
			: 'AI catalog changes apply to new AI calls without restart and are recorded in the immutable Cloud audit log.'

	return (
		<div className="space-y-6">
			<div>
				<h1 className="text-xl font-semibold tracking-tight">AI Models &amp; Embeddings</h1>
				<p className="text-sm text-muted-foreground">
					Manage the Cloud chat tier slots (fast / balanced / deep) and the embedding model registry.
					Metadata-only operator surface.
				</p>
			</div>

			{modelsQuery.isLoading ? (
				<div className="space-y-3">
					<Skeleton className="h-40 w-full" />
					<Skeleton className="h-40 w-full" />
				</div>
			) : modelsQuery.error ? (
				<p role="alert" className="text-sm text-destructive">
					{(modelsQuery.error as Error).message}
				</p>
			) : data ? (
				<>
					<section className="space-y-3">
						<h2 className="text-sm font-semibold tracking-wide text-muted-foreground uppercase">
							Chat Model Catalog
						</h2>
						<div className="grid gap-4 lg:grid-cols-3">
							{data.chatModels.map((model) => (
								<ChatTierCard
									key={`${model.tier}:${model.updatedAt}`}
									model={model}
									canWrite={canWrite}
									onRequestSave={(target) => {
										setError(null)
										setConfirm(target)
									}}
								/>
							))}
						</div>
					</section>

					{data.embeddingSwitch ? <BackfillProgressCard embeddingSwitch={data.embeddingSwitch} /> : null}

					<section className="space-y-3">
						<div>
							<h2 className="text-sm font-semibold tracking-wide text-muted-foreground uppercase">
								Cloud Embedding Model Registry
							</h2>
							<p className="text-xs text-muted-foreground">
								Exactly one model is active. Semantic search reads at most one workspace override while a
								backfill is pending.
							</p>
						</div>

						<Card>
							<CardContent className="p-0">
								<Table>
									<TableHeader>
										<TableRow className="hover:bg-transparent">
											<TableHead>Model ID</TableHead>
											<TableHead>Provider</TableHead>
											<TableHead>Dims</TableHead>
											<TableHead>Chunks</TableHead>
											<TableHead>ANN Index</TableHead>
											<TableHead>Status</TableHead>
											<TableHead className="text-right">Actions</TableHead>
										</TableRow>
									</TableHeader>
									<TableBody>
										{data.embeddingModels.map((m: AdminAiEmbeddingModelDto) => {
											const isEditing = editingId === m.id
											return (
												<TableRow key={m.id}>
													<TableCell className="font-mono text-xs">{m.id}</TableCell>
													<TableCell>
														{isEditing ? (
															<Input
																aria-label={`Provider for ${m.id}`}
																value={editProvider}
																onChange={(e) => setEditProvider(e.target.value)}
																className="h-8 w-28 text-xs"
															/>
														) : (
															<span className="text-xs">{m.provider}</span>
														)}
													</TableCell>
													<TableCell>
														{isEditing ? (
															<Input
																aria-label={`Dimensions for ${m.id}`}
																type="number"
																min={1}
																max={16384}
																disabled={m.isActive}
																title={m.isActive ? 'Active model dimensions are locked' : undefined}
																value={editDimensions}
																onChange={(e) => setEditDimensions(e.target.value)}
																className="h-8 w-24 text-xs"
															/>
														) : (
															<span className="tnum text-xs">{m.dimensions}</span>
														)}
													</TableCell>
													<TableCell>
														<span className="tnum text-xs">{formatNumber(m.chunkCount)}</span>
													</TableCell>
													<TableCell>
														{m.hasHnswIndex ? (
															<Badge tone="success" className="text-[10px]">
																HNSW
															</Badge>
														) : (
															<Badge tone="warning" className="text-[10px]">
																Missing
															</Badge>
														)}
													</TableCell>
													<TableCell>
														{m.isActive ? (
															<Badge tone="success">ACTIVE</Badge>
														) : (
															<Badge tone="secondary">Inactive</Badge>
														)}
													</TableCell>
													<TableCell>
														<div className="flex flex-wrap justify-end gap-1.5">
															{isEditing ? (
																<>
																	<Button
																		size="sm"
																		disabled={!editValid}
																		onClick={() => {
																			setError(null)
																			setConfirm({
																				kind: 'embedding-update',
																				id: m.id,
																				provider: editProvider.trim(),
																				dimensions: editDims
																			})
																		}}
																	>
																		Save
																	</Button>
																	<Button size="sm" tone="outline" onClick={() => setEditingId(null)}>
																		Cancel
																	</Button>
																</>
															) : canWrite ? (
																<>
																	{!m.isActive ? (
																		<Button
																			size="sm"
																			title={
																				m.hasHnswIndex
																					? undefined
																					: 'A partial HNSW index migration is required before activation'
																			}
																			onClick={() => {
																				setError(null)
																				setConfirm({
																					kind: 'embedding-activate',
																					id: m.id
																				})
																			}}
																		>
																			<Zap className="size-3.5" aria-hidden />
																			Activate
																		</Button>
																	) : null}
																	<Button
																		size="sm"
																		tone="outline"
																		onClick={() => {
																			setEditingId(m.id)
																			setEditProvider(m.provider)
																			setEditDimensions(String(m.dimensions))
																		}}
																	>
																		Edit
																	</Button>
																	{!m.isActive ? (
																		<Button
																			size="sm"
																			tone="destructive"
																			disabled={m.chunkCount > 0}
																			title={
																				m.chunkCount > 0
																					? 'Referenced by chunk embeddings; delete is blocked'
																					: undefined
																			}
																			onClick={() => {
																				setError(null)
																				setConfirm({
																					kind: 'embedding-delete',
																					id: m.id
																				})
																			}}
																		>
																			<Trash2 className="size-3.5" aria-hidden />
																		</Button>
																	) : null}
																</>
															) : null}
														</div>
													</TableCell>
												</TableRow>
											)
										})}
									</TableBody>
								</Table>
							</CardContent>
						</Card>

						{canWrite ? (
							<Card>
								<CardHeader className="pb-2">
									<CardTitle className="text-sm">Add Embedding Model Row</CardTitle>
									<CardDescription>
										Added rows start inactive. Activation requires a partial HNSW index for the model id +
										dimension (add a migration first if missing).
									</CardDescription>
								</CardHeader>
								<CardContent className="grid gap-2 sm:grid-cols-4">
									<Input
										aria-label="Embedding model ID"
										placeholder="provider/model"
										value={newEmbeddingId}
										onChange={(e) => setNewEmbeddingId(e.target.value)}
										className="font-mono text-xs"
									/>
									<Input
										aria-label="Embedding model provider"
										placeholder="Provider"
										value={newEmbeddingProvider}
										onChange={(e) => setNewEmbeddingProvider(e.target.value)}
									/>
									<Input
										aria-label="Embedding model dimensions"
										placeholder="Dimensions"
										type="number"
										min={1}
										max={16384}
										value={newEmbeddingDimensions}
										onChange={(e) => setNewEmbeddingDimensions(e.target.value)}
									/>
									<Button
										disabled={!addValid}
										onClick={() => {
											setError(null)
											setConfirm({
												kind: 'embedding-add',
												id: newEmbeddingId.trim(),
												provider: newEmbeddingProvider.trim(),
												dimensions: addDims
											})
										}}
									>
										<Plus className="size-3.5" aria-hidden />
										Add Model
									</Button>
								</CardContent>
							</Card>
						) : null}
					</section>
				</>
			) : null}

			<ConfirmActionDialog
				open={Boolean(confirm)}
				onOpenChange={(open) => {
					if (!open) {
						setConfirm(null)
						setError(null)
					}
				}}
				title={confirmTitle}
				description={confirmDescription}
				confirmLabel="Apply Change"
				isTier1
				tone={confirm?.kind === 'embedding-delete' ? 'destructive' : 'default'}
				pending={pending}
				error={error}
				onConfirm={executeConfirm}
			/>
		</div>
	)
}

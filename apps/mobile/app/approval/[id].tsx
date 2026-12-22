import type { AgentApprovalDto, DecideApprovalResult } from '@huriro/contracts'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { ArrowLeft } from 'lucide-react-native'
import { useCallback, useEffect, useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { approvalOutcomeLabel } from '../../src/components/ai/ai-assistant-helpers'
import { Container } from '../../src/components/app/container'
import { AgentApprovalCard } from '../../src/components/inbox/agent-approval-card'
import { EmptyStateView, StatusBadge } from '../../src/components/ui'
import { useMobileRuntime } from '../../src/lib/runtime-context'
import { useHuriroColors } from '../../src/lib/theme'
import { MOBILE_PREVIEW_USER_ID, MOBILE_PREVIEW_WS_ID } from '../../src/lib/workspace-bootstrap'

function previewApproval(id: string): AgentApprovalDto {
	const now = new Date().toISOString()
	return {
		id,
		workspaceId: MOBILE_PREVIEW_WS_ID,
		agentId: '0190a0b1-0000-7000-8000-000000000902',
		agentName: 'Huriro Triage Assistant',
		ownerUserId: MOBILE_PREVIEW_USER_ID,
		tool: 'tasks.bulk_update',
		argsHash: 'preview_r2_hash',
		tokenScopes: ['tasks.write'],
		previewMd: 'Move ENG-1 and ENG-2 into Cycle 14 — Status: Todo → Ready',
		tier: 'R2',
		status: 'pending',
		decidedBy: null,
		decidedAt: null,
		decisionReason: null,
		expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
		errorCode: null,
		createdAt: now
	}
}

export default function ApprovalDetailScreen() {
	const router = useRouter()
	const insets = useSafeAreaInsets()
	const colors = useHuriroColors()
	const { runtime } = useMobileRuntime()
	const { id, workspace } = useLocalSearchParams<{ id: string; workspace?: string }>()
	const approvalId = typeof id === 'string' ? id : ''

	const [approval, setApproval] = useState<AgentApprovalDto | null>(null)
	const [loading, setLoading] = useState(true)
	const [busy, setBusy] = useState(false)
	const [outcome, setOutcome] = useState<DecideApprovalResult | null>(null)
	const [error, setError] = useState<string | null>(null)

	const workspaceMismatch =
		typeof workspace === 'string' &&
		workspace.length > 0 &&
		runtime !== null &&
		workspace !== runtime.engine.workspaceId

	const reload = useCallback(() => {
		if (!approvalId) {
			setLoading(false)
			setError('Approval not found')
			return
		}
		if (!runtime) {
			setLoading(false)
			return
		}
		if (runtime.isPreview) {
			setApproval((prev) => prev ?? previewApproval(approvalId))
			setLoading(false)
			return
		}
		if (workspaceMismatch) {
			setLoading(false)
			setError('This approval belongs to another workspace.')
			return
		}
		void runtime.api
			.getApproval(approvalId)
			.then((res) => {
				setApproval(res)
				setError(null)
			})
			.catch((err) => {
				const status = (err as { status?: number } | null)?.status
				setError(
					status === 404 ? 'Approval not found' : err instanceof Error ? err.message : 'Approval not found'
				)
			})
			.finally(() => setLoading(false))
	}, [approvalId, runtime, workspaceMismatch])

	useEffect(() => {
		reload()
	}, [reload])

	async function decide(decision: 'approve' | 'deny', reason?: string) {
		if (!approval || !runtime) return
		setBusy(true)
		setError(null)
		if (runtime.isPreview) {
			setOutcome({ status: decision === 'approve' ? 'executed' : 'denied' })
			setApproval({
				...approval,
				status: decision === 'approve' ? 'executed' : 'denied',
				decidedBy: MOBILE_PREVIEW_USER_ID,
				decidedAt: new Date().toISOString(),
				decisionReason: reason ?? null
			})
			setBusy(false)
			return
		}
		try {
			const result = await runtime.api.decideApproval(approvalId, {
				decision,
				...(reason ? { reason } : {})
			})
			setOutcome(result)
			if (result.status === 'failed') {
				setError(`Approval failed: ${String(result.executionResult ?? 'unknown')}`)
			}
			reload()
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to record decision')
		} finally {
			setBusy(false)
		}
	}

	return (
		<View className="flex-1" style={{ backgroundColor: colors.background, paddingTop: insets.top }}>
			<View className="flex-row items-center gap-2 px-4 py-3">
				<Pressable
					accessibilityRole="button"
					accessibilityLabel="Back"
					onPress={() => router.back()}
					className="h-9 w-9 items-center justify-center rounded-full"
					style={{ backgroundColor: colors.surfaceSecondary }}
				>
					<ArrowLeft size={17} color={colors.foreground} />
				</Pressable>
				<Text className="text-base font-semibold" style={{ color: colors.foreground }}>
					Approval detail
				</Text>
				{approval ? (
					<StatusBadge
						label={approval.status}
						tone={approval.status === 'executed' ? 'success' : approval.status === 'failed' ? 'danger' : 'ai'}
					/>
				) : null}
			</View>
			<ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}>
				<Container>
					{loading ? (
						<Text className="text-xs" style={{ color: colors.muted }}>
							Loading approval…
						</Text>
					) : !approval ? (
						<EmptyStateView
							icon={<ArrowLeft size={18} color={colors.muted} />}
							title="Approval unavailable"
							description={error ?? 'Approval not found'}
						/>
					) : (
						<View className="gap-3">
							{error ? (
								<Text className="text-xs" style={{ color: colors.danger }}>
									{error}
								</Text>
							) : null}
							<AgentApprovalCard
								approval={approval}
								busy={busy}
								onApprove={(approvalId) => {
									if (approvalId === approval.id) void decide('approve')
								}}
								onReject={(approvalId, reason) => {
									if (approvalId === approval.id) void decide('deny', reason)
								}}
							/>
							{outcome ? (
								<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
									{approvalOutcomeLabel(outcome)}
								</Text>
							) : null}
						</View>
					)}
				</Container>
			</ScrollView>
		</View>
	)
}

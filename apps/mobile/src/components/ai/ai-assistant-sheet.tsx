import type {
	AiAssistantCitationDto,
	AiAssistantMessageDto,
	AiCreditsSummaryDto,
	AiModelTier,
	AiScopedAvailabilityResponse,
	DecideApprovalResult
} from '@huriro/contracts'
import { useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import { useRouter } from 'expo-router'
import { ChevronDown, ChevronRight, RotateCcw, ShieldAlert, Sparkles } from 'lucide-react-native'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { parseHuriroDeepLink } from '../../lib/deep-links'
import { hapticLight, hapticSelection, hapticSuccess } from '../../lib/haptics'
import { useMobileRuntime } from '../../lib/runtime-context'
import { useHuriroColors } from '../../lib/theme'
import { useMobileUiStore } from '../../stores/mobile-ui-store'
import { ModalSheet, Pill, StatusBadge } from '../ui'
import {
	approvalOutcomeLabel,
	assistantMessageAuthorLabel,
	isLocalReplicaMessage,
	mobileAiUnavailableMessage,
	mobileAssistantErrorMessage,
	undoStaleMessage
} from './ai-assistant-helpers'

export function AiAssistantSheet({
	visible,
	onClose
}: {
	readonly visible: boolean
	readonly onClose: () => void
}) {
	const router = useRouter()
	const colors = useHuriroColors()
	const engine = useSyncEngine()
	const { runtime } = useMobileRuntime()

	const activeContextLabel = useMobileUiStore((s) => s.activeContextLabel)
	const lastActiveTab = useMobileUiStore((s) => s.lastActiveTab)
	const aiInitialPrompt = useMobileUiStore((s) => s.aiInitialPrompt)
	const clearAiInitialPrompt = useMobileUiStore((s) => s.clearAiInitialPrompt)

	const tasks = useCollectionItems(engine.collections.tasks).filter((i) => i.deletedAt === null)
	const notifications = useCollectionItems(engine.collections.notifications).filter(
		(n) => n.archivedAt === null && n.readAt === null
	)

	const [prompt, setPrompt] = useState('')
	const [threadId, setThreadId] = useState<string | undefined>(undefined)
	const [messages, setMessages] = useState<AiAssistantMessageDto[]>([])
	const [busy, setBusy] = useState(false)
	const [modelTier, setModelTier] = useState<AiModelTier>('balanced')
	const [credits, setCredits] = useState<AiCreditsSummaryDto | null>(null)
	const [availability, setAvailability] = useState<AiScopedAvailabilityResponse | null>(null)
	const [quotaError, setQuotaError] = useState<string | null>(null)
	const [expandedTraces, setExpandedTraces] = useState<Set<string>>(() => new Set())
	const [approvalOutcomes, setApprovalOutcomes] = useState<Record<string, DecideApprovalResult>>({})
	const [undoOutcomes, setUndoOutcomes] = useState<
		Record<string, { readonly ok: boolean; readonly label: string }>
	>({})
	const unavailableReason =
		availability && !availability.available ? (availability.reason ?? 'ai_unavailable') : null
	const activeWorkspaceId = runtime?.workspaceId ?? 'preview'
	const previousWorkspaceIdRef = useRef(activeWorkspaceId)

	// Workspace switch: never reuse the previous workspace's thread/outcomes.
	useEffect(() => {
		if (previousWorkspaceIdRef.current === activeWorkspaceId) return
		previousWorkspaceIdRef.current = activeWorkspaceId
		setThreadId(undefined)
		setMessages([])
		setApprovalOutcomes({})
		setUndoOutcomes({})
		setQuotaError(null)
		setAvailability(null)
	}, [activeWorkspaceId])

	useEffect(() => {
		if (!visible || !runtime || runtime.isPreview) return
		let cancelled = false
		void runtime.api
			.getAiAvailability()
			.then((a) => {
				if (!cancelled) setAvailability(a)
			})
			.catch(() => {})
		void runtime.api
			.getAiCreditsReadOnly()
			.then((c) => {
				if (cancelled || !c) return
				setCredits(c)
				setModelTier(c.defaultModelTier)
			})
			.catch(() => {})
		return () => {
			cancelled = true
		}
	}, [runtime, visible])

	const submitPrompt = useCallback(
		async (text: string) => {
			const trimmed = text.trim()
			if (!trimmed || busy || unavailableReason) return
			void hapticLight()
			setBusy(true)
			setQuotaError(null)
			setPrompt('')

			const now = new Date().toISOString()
			const userMsg: AiAssistantMessageDto = {
				id: `u-${Date.now()}`,
				threadId: threadId ?? 'local',
				role: 'user',
				content: trimmed,
				citations: [],
				toolCalls: [],
				model: null,
				createdAt: now
			}
			setMessages((prev) => [...prev, userMsg])

			try {
				if (runtime && !runtime.isPreview) {
					const res = await runtime.api.chatWithAssistant({
						...(threadId ? { threadId } : {}),
						message: trimmed,
						allowTools: true,
						...(credits ? { modelTier } : {})
					})
					setThreadId(res.thread.id)
					setMessages((prev) => [...prev.slice(0, -1), res.userMessage, res.assistantMessage])
					if (credits) {
						void runtime.api
							.getAiCreditsReadOnly()
							.then((c) => {
								if (c) setCredits(c)
							})
							.catch(() => {})
					}
					return
				}

				const highPriority = tasks.filter((i) => i.priority <= 2).slice(0, 3)
				const citations: AiAssistantCitationDto[] = highPriority.map((i) => ({
					entityType: 'task',
					entityId: i.id,
					label: `${i.identifier} · ${i.title}`,
					deepLink: `/tasks/${i.id}`
				}))
				const summaryLines = [
					`Context: ${activeContextLabel ?? lastActiveTab.toUpperCase()}`,
					`• Unread inbox items: ${notifications.length}`,
					`• Open workspace tasks: ${tasks.length}`,
					highPriority.length > 0
						? `• Top priorities: ${highPriority.map((i) => `${i.identifier} (${i.title})`).join(', ')}`
						: '• No urgent blockers in local replica.'
				]
				setMessages((prev) => [
					...prev,
					{
						id: `a-${Date.now()}`,
						threadId: 'local',
						role: 'assistant',
						content: summaryLines.join('\n'),
						citations,
						toolCalls: [
							{
								tool: 'replica.query_context',
								tier: 'r0',
								status: 'ok',
								summary: `Read ${tasks.length} tasks & ${notifications.length} notifications`
							}
						],
						model: 'local-replica-snapshot',
						createdAt: new Date().toISOString()
					}
				])
			} catch (err) {
				setQuotaError(mobileAssistantErrorMessage(err))
			} finally {
				setBusy(false)
			}
		},
		[
			activeContextLabel,
			busy,
			credits,
			modelTier,
			tasks,
			lastActiveTab,
			notifications.length,
			runtime,
			threadId,
			unavailableReason
		]
	)

	useEffect(() => {
		if (!visible || !aiInitialPrompt) return
		const initial = aiInitialPrompt
		clearAiInitialPrompt()
		void submitPrompt(initial)
	}, [aiInitialPrompt, clearAiInitialPrompt, submitPrompt, visible])

	const availableTiers: readonly AiModelTier[] =
		credits?.availableModelTiers && credits.availableModelTiers.length > 0
			? credits.availableModelTiers
			: (['fast', 'balanced', 'deep'] as const)

	return (
		<ModalSheet
			visible={visible}
			title="Huriro AI"
			subtitle={activeContextLabel ? `Grounded in ${activeContextLabel}` : 'Workspace Assistant'}
			accentBorder={`${colors.ai}60`}
			headerRight={<StatusBadge label="Agent" tone="ai" icon={<Sparkles size={11} color={colors.ai} />} />}
			onClose={onClose}
		>
			<View className="gap-3.5">
				{credits ? (
					<View className="flex-row flex-wrap items-center justify-between gap-2">
						<View className="flex-row items-center gap-1.5">
							{availableTiers.map((tier) => (
								<Pill
									key={tier}
									label={tier.toUpperCase()}
									tone={modelTier === tier ? 'ai' : 'default'}
									onPress={() => {
										void hapticSelection()
										setModelTier(tier)
									}}
								/>
							))}
						</View>
						<StatusBadge
							label={
								credits.limitsExempt ? 'Unlimited AI' : `${credits.remainingCredits.toLocaleString()} credits`
							}
							tone={!credits.limitsExempt && credits.warn80Pct ? 'warning' : 'ai'}
							icon={
								<Sparkles
									size={11}
									color={!credits.limitsExempt && credits.warn80Pct ? colors.warning : colors.ai}
								/>
							}
						/>
					</View>
				) : null}

				{unavailableReason ? (
					<View
						className="rounded-2xl p-3 border"
						style={{ backgroundColor: `${colors.warning}15`, borderColor: `${colors.warning}50` }}
					>
						<Text className="text-xs leading-5" style={{ color: colors.foreground }}>
							{mobileAiUnavailableMessage(unavailableReason)}
						</Text>
					</View>
				) : null}

				{quotaError ? (
					<View
						className="rounded-2xl p-3 border"
						style={{ backgroundColor: `${colors.warning}15`, borderColor: `${colors.warning}50` }}
					>
						<Text className="text-xs leading-5" style={{ color: colors.foreground }}>
							{quotaError}
						</Text>
					</View>
				) : null}

				<View className="flex-row flex-wrap gap-2">
					{[
						'Summarize unread inbox',
						'List high-priority tasks',
						'Extract action items',
						'Draft daily standup'
					].map((chip) => (
						<Pill
							key={chip}
							label={chip}
							tone="ai"
							icon={<Sparkles size={12} color={colors.ai} />}
							onPress={() => void submitPrompt(chip)}
						/>
					))}
				</View>

				{messages.length === 0 ? (
					<View
						className="rounded-2xl p-4 border"
						style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
					>
						<Text className="text-xs leading-5" style={{ color: colors.muted }}>
							Ask across your Tasks, Docs, Chat, and Mail. Any write action proposed by an agent pauses for
							your explicit 1-tap approval.
						</Text>
					</View>
				) : (
					<View className="gap-2.5">
						{messages.map((msg) => {
							const isAssistant = msg.role === 'assistant'
							const traceOpen = expandedTraces.has(msg.id)
							return (
								<View
									key={msg.id}
									className="rounded-2xl p-3.5 gap-2 border"
									style={{
										backgroundColor: isAssistant ? `${colors.ai}10` : colors.surfaceSecondary,
										borderColor: isAssistant ? `${colors.ai}35` : colors.border
									}}
								>
									<Text
										className="text-[11px] font-semibold"
										style={{
											color: isLocalReplicaMessage(msg)
												? colors.warning
												: isAssistant
													? colors.ai
													: colors.muted
										}}
									>
										{assistantMessageAuthorLabel(msg)}
									</Text>
									<Text className="text-sm leading-5" style={{ color: colors.foreground }}>
										{msg.content}
									</Text>

									{msg.citations.length > 0 ? (
										<View className="flex-row flex-wrap gap-1.5 pt-1">
											{msg.citations.map((cit, idx) => (
												<Pill
													key={`${msg.id}-cit-${cit.entityId}-${cit.label}`}
													label={`[${idx + 1}] ${cit.label}`}
													tone="ai"
													onPress={() => {
														const target = parseHuriroDeepLink(cit.deepLink)
														if (!target) return
														onClose()
														router.push(target.href as never)
													}}
												/>
											))}
										</View>
									) : null}

									{msg.toolCalls.length > 0 ? (
										<View className="pt-1 gap-1.5">
											<Pressable
												accessibilityRole="button"
												onPress={() => {
													void hapticSelection()
													setExpandedTraces((prev) => {
														const next = new Set(prev)
														if (next.has(msg.id)) next.delete(msg.id)
														else next.add(msg.id)
														return next
													})
												}}
												className="flex-row items-center gap-1"
											>
												{traceOpen ? (
													<ChevronDown size={13} color={colors.muted} />
												) : (
													<ChevronRight size={13} color={colors.muted} />
												)}
												<Text className="text-[11px] font-medium" style={{ color: colors.muted }}>
													Tool trace ({msg.toolCalls.length})
												</Text>
											</Pressable>
											{traceOpen
												? msg.toolCalls.map((tc) => (
														<View
															key={`${msg.id}-tc-${tc.tool}-${tc.approvalId ?? tc.summary}`}
															className="rounded-xl px-2.5 py-2 gap-1 border"
															style={{ backgroundColor: colors.surface, borderColor: colors.border }}
														>
															<View className="flex-row items-center justify-between gap-2">
																<Text className="text-[11px] font-mono" style={{ color: colors.foreground }}>
																	{tc.tool} ({tc.tier})
																</Text>
																<Text className="text-[10px] font-semibold" style={{ color: colors.ai }}>
																	{tc.status}
																</Text>
															</View>
															<Text className="text-[11px]" style={{ color: colors.muted }}>
																{tc.summary}
															</Text>
															{tc.undoId ? (
																undoOutcomes[tc.undoId] ? (
																	<Text
																		className="text-[11px] font-semibold mt-1"
																		style={{
																			color: undoOutcomes[tc.undoId]?.ok ? colors.success : colors.danger
																		}}
																	>
																		{undoOutcomes[tc.undoId]?.label}
																	</Text>
																) : (
																	<Pressable
																		accessibilityRole="button"
																		onPress={() => {
																			const undoId = tc.undoId
																			if (!undoId || !runtime || runtime.isPreview) return
																			void runtime.api
																				.undoAgentAction(undoId)
																				.then((res) => {
																					setUndoOutcomes((prev) => ({
																						...prev,
																						[undoId]: {
																							ok: res.undone,
																							label: res.undone ? 'Undone' : 'Undo unavailable'
																						}
																					}))
																					if (res.undone) void hapticSuccess()
																				})
																				.catch((err) => {
																					setUndoOutcomes((prev) => ({
																						...prev,
																						[undoId]: { ok: false, label: undoStaleMessage(err) }
																					}))
																				})
																		}}
																		className="self-start flex-row items-center gap-1 rounded-full px-3 py-1.5 mt-1"
																		style={{ backgroundColor: colors.surfaceSecondary }}
																	>
																		<RotateCcw size={12} color={colors.foreground} />
																		<Text
																			className="text-xs font-semibold"
																			style={{ color: colors.foreground }}
																		>
																			Undo
																		</Text>
																	</Pressable>
																)
															) : null}
															{tc.status === 'approval_required' && tc.approvalId ? (
																approvalOutcomes[tc.approvalId] ? (
																	<Text
																		className="text-[11px] font-semibold mt-1"
																		style={{
																			color:
																				approvalOutcomes[tc.approvalId]?.status === 'executed'
																					? colors.success
																					: colors.danger
																		}}
																	>
																		{approvalOutcomeLabel(
																			approvalOutcomes[tc.approvalId] as DecideApprovalResult
																		)}
																	</Text>
																) : (
																	<Pressable
																		accessibilityRole="button"
																		onPress={() => {
																			const approvalId = tc.approvalId
																			if (!approvalId || !runtime || runtime.isPreview) return
																			void runtime.api
																				.decideApproval(approvalId, { decision: 'approve' })
																				.then((result) => {
																					setApprovalOutcomes((prev) => ({
																						...prev,
																						[approvalId]: result
																					}))
																					if (result.status === 'executed') void hapticSuccess()
																				})
																				.catch((err) => {
																					const code = (err as { code?: string })?.code ?? 'request_failed'
																					setApprovalOutcomes((prev) => ({
																						...prev,
																						[approvalId]: {
																							status: 'failed',
																							executionResult: code
																						}
																					}))
																				})
																		}}
																		className="self-start flex-row items-center gap-1 rounded-full px-3 py-1.5 mt-1"
																		style={{ backgroundColor: colors.accent }}
																	>
																		<ShieldAlert size={12} color={colors.accentForeground} />
																		<Text
																			className="text-xs font-semibold"
																			style={{ color: colors.accentForeground }}
																		>
																			Approve Action
																		</Text>
																	</Pressable>
																)
															) : null}
														</View>
													))
												: null}
										</View>
									) : null}
								</View>
							)
						})}
					</View>
				)}

				<View className="flex-row items-center gap-2 pt-1">
					<TextInput
						value={prompt}
						onChangeText={setPrompt}
						placeholder={busy ? 'Thinking…' : 'Ask Huriro AI...'}
						placeholderTextColor={colors.inkTertiary}
						returnKeyType="send"
						onSubmitEditing={() => void submitPrompt(prompt)}
						className="flex-1 text-sm py-2.5 px-3.5 rounded-2xl"
						style={{
							color: colors.foreground,
							backgroundColor: colors.surfaceSecondary,
							borderWidth: 1,
							borderColor: colors.border
						}}
					/>
					<Pressable
						accessibilityRole="button"
						accessibilityLabel="Send prompt"
						disabled={!prompt.trim() || busy || Boolean(unavailableReason)}
						onPress={() => void submitPrompt(prompt)}
						className="h-11 px-4 rounded-2xl items-center justify-center"
						style={{ backgroundColor: colors.ai, opacity: unavailableReason ? 0.5 : 1 }}
					>
						<Sparkles size={16} color="#06141a" />
					</Pressable>
				</View>
			</View>
		</ModalSheet>
	)
}

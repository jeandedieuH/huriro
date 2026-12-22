import { afterEach, describe, expect, test } from 'bun:test'
import type { ChatMessageDto, MeetingQuotaDto, NotificationDto, TaskDto } from '@huriro/contracts'
import {
	buildInboxApprovalsWidgetSnapshot,
	buildMyWorkWidgetSnapshot,
	buildShareDestinationDraft,
	buildVoiceNoteMessagePayload,
	extractVoiceNoteMetadata,
	formatAudioDuration,
	isHuddleAvailableForChannel,
	MemoryReplicaStorage,
	nextPlaybackSpeed,
	normalizeSharedPayload,
	normalizeWaveformSamples,
	PUSH_ACTION_IDS,
	parseHuriroDeepLink,
	resolveInteractivePushAction,
	resolvePushHintTarget,
	resolveQuickAction,
	shouldRequireBiometricUnlock
} from '@huriro/sync-client'
import { publishWidgetSnapshots, readWidgetSnapshots } from '../lib/os-bridges'
import { handleInteractivePushResponse, type InteractivePushRuntimeLike } from '../lib/push'
import { createMobilePreviewSnapshot } from '../lib/workspace-bootstrap'
import { useMobileAudioStore } from '../stores/audio-store'

const WS_ID = '0190a0b1-0000-7000-8000-000000000001'
const WS_OTHER = '0190a0b1-0000-7000-8000-000000000099'
const USER_1 = '0190a0b1-0000-7000-8000-000000000002'

afterEach(() => {
	useMobileAudioStore.getState().closePlayer()
})

describe('Huriro Mobile Phase 3 Native Polish, Voice/Huddles & OS Bridges', () => {
	test('voice notes format duration, normalize waveform, build/extract metadata, and drive audio store', () => {
		expect(formatAudioDuration(0)).toBe('0:00')
		expect(formatAudioDuration(65)).toBe('1:05')
		expect(nextPlaybackSpeed(1)).toBe(1.5)
		expect(nextPlaybackSpeed(1.5)).toBe(2)
		expect(nextPlaybackSpeed(2)).toBe(1)

		const normalized = normalizeWaveformSamples([0, 0.5, 1.4, -0.2], 8)
		expect(normalized).toHaveLength(8)
		for (const sample of normalized) {
			expect(sample).toBeGreaterThanOrEqual(0.12)
			expect(sample).toBeLessThanOrEqual(1)
		}

		const payload = buildVoiceNoteMessagePayload({
			audioUrl: 'https://cdn.huriro.example/voice-1.m4a',
			durationSec: 42,
			waveform: [0.2, 0.8, 0.6],
			transcript: 'Deploy freeze starts at 4pm'
		})
		expect(payload.bodyText).toBe('Voice note (0:42): Deploy freeze starts at 4pm')

		const msg: Pick<ChatMessageDto, 'metadata' | 'attachments' | 'bodyText'> & { readonly body?: unknown } = {
			metadata: null,
			body: payload.body,
			attachments: [],
			bodyText: payload.bodyText
		}
		const extracted = extractVoiceNoteMetadata(msg)
		expect(extracted?.durationSec).toBe(42)
		expect(extracted?.transcript).toBe('Deploy freeze starts at 4pm')
		expect(extracted?.waveform).toHaveLength(24)

		useMobileAudioStore.getState().playClip({
			messageId: 'm-1',
			channelName: 'general',
			authorName: 'Sam',
			audioUrl: payload.metadata.audioUrl,
			durationSec: 42,
			waveform: payload.metadata.waveform,
			transcript: payload.metadata.transcript
		})
		expect(useMobileAudioStore.getState().isPlaying).toBe(true)
		useMobileAudioStore.getState().cycleSpeed()
		expect(useMobileAudioStore.getState().speed).toBe(1.5)
		useMobileAudioStore.getState().seekTo(20)
		expect(useMobileAudioStore.getState().positionSec).toBe(20)
		useMobileAudioStore.getState().togglePlay()
		expect(useMobileAudioStore.getState().isPlaying).toBe(false)
		useMobileAudioStore.getState().closePlayer()
		expect(useMobileAudioStore.getState().activeClip).toBeNull()
	})

	test('resolveInteractivePushAction handles QUICK_REPLY, MARK_READ, SNOOZE_1H, APPROVE_R2, and workspaceId', () => {
		const quickReply = resolveInteractivePushAction({
			actionIdentifier: PUSH_ACTION_IDS.QUICK_REPLY,
			userText: 'On it!',
			payload: {
				workspaceId: WS_OTHER,
				entityType: 'chat_channel',
				entityId: '0190a0b1-0000-7000-8000-000000000501'
			}
		})
		expect(quickReply).toEqual({
			kind: 'quick_reply',
			channelId: '0190a0b1-0000-7000-8000-000000000501',
			text: 'On it!',
			workspaceId: WS_OTHER
		})

		const markRead = resolveInteractivePushAction({
			actionIdentifier: PUSH_ACTION_IDS.MARK_READ,
			payload: { notificationId: 'n-1', entityType: 'task', entityId: 'i-1' }
		})
		expect(markRead?.kind).toBe('mark_read')

		const snooze = resolveInteractivePushAction({
			actionIdentifier: PUSH_ACTION_IDS.SNOOZE_1H,
			payload: { notificationId: 'n-2', entityType: 'mail_conversation', entityId: 'conv-1' },
			nowMs: Date.parse('2026-12-01T10:00:00Z')
		})
		expect(snooze).toEqual({
			kind: 'snooze',
			notificationId: 'n-2',
			entityType: 'mail_conversation',
			entityId: 'conv-1',
			snoozeUntilIso: '2026-12-01T11:00:00.000Z',
			workspaceId: null
		})

		const approve = resolveInteractivePushAction({
			actionIdentifier: PUSH_ACTION_IDS.APPROVE_R2,
			payload: { workspaceId: WS_ID, entityType: 'agent_approval', entityId: 'app-1' }
		})
		expect(approve).toEqual({
			kind: 'approve_r2',
			approvalId: 'app-1',
			requireBiometric: true,
			workspaceId: WS_ID
		})
	})

	test('handleInteractivePushResponse gates R2 approval behind biometric auth and switches workspace', async () => {
		const calls: string[] = []
		const runtime: InteractivePushRuntimeLike = {
			isPreview: false,
			workspaceId: WS_ID,
			api: {
				sendMessage: async (channelId, body) => {
					calls.push(`send:${channelId}:${body.bodyText}`)
					return {} as ChatMessageDto
				},
				archiveNotification: async (id) => {
					calls.push(`archive:${id}`)
				},
				decideApproval: async (id, body) => {
					calls.push(`approve:${id}:${body.decision}`)
					return { status: 'executed' as const }
				},
				updateMailConversation: async (id) => {
					calls.push(`snooze:${id}`)
					return {} as never
				}
			}
		}

		const blocked = await handleInteractivePushResponse({
			actionIdentifier: PUSH_ACTION_IDS.APPROVE_R2,
			payload: { workspaceId: WS_OTHER, entityType: 'agent_approval', entityId: 'app-9' },
			runtime,
			switchWorkspace: async (wsId) => {
				calls.push(`switch:${wsId}`)
			},
			authenticate: async () => ({ ok: false, reason: 'user_cancel' })
		})
		expect(blocked.blockedByBiometric).toBe(true)
		expect(calls).toEqual([`switch:${WS_OTHER}`])

		const approved = await handleInteractivePushResponse({
			actionIdentifier: PUSH_ACTION_IDS.APPROVE_R2,
			payload: { workspaceId: WS_ID, entityType: 'agent_approval', entityId: 'app-9' },
			runtime,
			authenticate: async () => ({ ok: true })
		})
		expect(approved.blockedByBiometric).toBeUndefined()
		expect(calls).toContain('approve:app-9:approve')

		const failedRuntime: InteractivePushRuntimeLike = {
			...runtime,
			api: {
				...runtime.api,
				decideApproval: async () => ({ status: 'failed' as const, executionResult: 'tool_timeout' })
			}
		}
		const failed = await handleInteractivePushResponse({
			actionIdentifier: PUSH_ACTION_IDS.APPROVE_R2,
			payload: { workspaceId: WS_ID, entityType: 'agent_approval', entityId: 'app-9' },
			runtime: failedRuntime,
			authenticate: async () => ({ ok: true })
		})
		expect(failed.notice).toBe('Approval failed: tool_timeout')
		expect(failed.navigateHref).toBe('/approval/app-9')
	})

	test('resolveQuickAction and parseHuriroDeepLink cover Phase 3 actions and routes', () => {
		expect(resolveQuickAction('new_task')).toEqual({ kind: 'open_sheet', sheet: 'quick-capture' })
		expect(resolveQuickAction('search')).toEqual({ kind: 'open_sheet', sheet: 'search' })
		expect(resolveQuickAction('voice_note')).toEqual({ kind: 'navigate', href: '/(tabs)/chat?recordVoice=1' })
		expect(resolveQuickAction('toggle_dnd')).toEqual({ kind: 'toggle_dnd' })
		expect(resolveQuickAction('unknown')).toBeNull()

		expect(parseHuriroDeepLink('huriro://share')?.kind).toBe('share')
		expect(parseHuriroDeepLink('huriro://approvals/app-123')?.kind).toBe('approval')
		expect(parseHuriroDeepLink('huriro://quick/voice_note')?.href).toBe('/(tabs)/chat?recordVoice=1')
		expect(resolvePushHintTarget({ entityType: 'agent_approval', entityId: 'app-123' })?.kind).toBe(
			'approval'
		)
	})

	test('normalizeSharedPayload rejects unsafe URLs and builds Task/Doc/Chat drafts', () => {
		const unsafe = normalizeSharedPayload({
			title: 'Malicious',
			url: 'javascript:alert(1)',
			text: 'Inspect this payload'
		})
		expect(unsafe.url).toBeNull()
		expect(unsafe.suggestedTarget).toBe('task')

		const safe = normalizeSharedPayload({
			url: 'https://huriro.xyz/docs/offline',
			text: 'Offline sync spec notes'
		})
		expect(safe.url).toBe('https://huriro.xyz/docs/offline')
		expect(safe.suggestedTarget).toBe('doc')

		expect(buildShareDestinationDraft(safe, 'task')).toEqual({
			kind: 'task',
			title: 'huriro.xyz',
			descriptionText: 'Offline sync spec notes\n\nSource: https://huriro.xyz/docs/offline'
		})
		const docDraft = buildShareDestinationDraft(safe, 'doc')
		expect(docDraft.kind).toBe('doc')
		if (docDraft.kind === 'doc') {
			expect(docDraft.markdown).toContain('# huriro.xyz')
		}
		const chatDraft = buildShareDestinationDraft(safe, 'chat')
		expect(chatDraft.kind).toBe('chat')
	})

	test('widget snapshot builders and publishWidgetSnapshots persist sanitized top-3 summaries', async () => {
		const snapshot = createMobilePreviewSnapshot()
		const baseTask = snapshot.tasks[0] as TaskDto
		const extraTasks: TaskDto[] = [
			...(snapshot.tasks as TaskDto[]),
			{
				...baseTask,
				id: '0190a0b1-0000-7000-8000-000000000299',
				identifier: 'ENG-99',
				title: 'Low priority cleanup',
				priority: 4,
				assigneeId: USER_1,
				closedAt: null
			},
			{
				...baseTask,
				id: '0190a0b1-0000-7000-8000-000000000298',
				identifier: 'ENG-98',
				title: 'Closed task should be excluded',
				priority: 1,
				assigneeId: USER_1,
				closedAt: '2026-12-01T10:00:00Z'
			}
		]

		const myWork = buildMyWorkWidgetSnapshot({
			tasks: extraTasks,
			currentUserId: USER_1,
			workspaceName: 'Acme Eng',
			nowIso: '2026-12-01T12:00:00Z'
		})
		expect(myWork.items).toHaveLength(3)
		expect(myWork.items[0]?.identifier).toBe('ENG-2')
		expect(myWork.items.some((i) => i.identifier === 'ENG-98')).toBe(false)

		const inbox = buildInboxApprovalsWidgetSnapshot({
			notifications: snapshot.notifications as NotificationDto[],
			pendingApprovalsCount: 2,
			workspaceName: 'Acme Eng',
			nowIso: '2026-12-01T12:00:00Z'
		})
		expect(inbox.unreadCount).toBe(2)
		expect(inbox.pendingApprovalsCount).toBe(2)

		const storage = new MemoryReplicaStorage()
		const fakeEngine = {
			currentUserId: USER_1,
			collections: {
				tasks: { toArray: extraTasks },
				notifications: { toArray: snapshot.notifications }
			}
		} as never

		await publishWidgetSnapshots({
			engine: fakeEngine,
			storage,
			workspaceName: 'Acme Eng',
			pendingApprovalsCount: 1
		})
		const loaded = await readWidgetSnapshots(storage)
		expect(loaded.myWork?.workspaceName).toBe('Acme Eng')
		expect(loaded.inboxApprovals?.pendingApprovalsCount).toBe(1)
	})

	test('biometric timeout policy and conditional huddle quota checks behave accurately', () => {
		expect(
			shouldRequireBiometricUnlock({
				enabled: false,
				timeoutMode: 'immediate',
				backgroundedAtMs: 1000,
				nowMs: 2000
			})
		).toBe(false)
		expect(
			shouldRequireBiometricUnlock({
				enabled: true,
				timeoutMode: 'immediate',
				backgroundedAtMs: 1000,
				nowMs: 1500
			})
		).toBe(true)
		expect(
			shouldRequireBiometricUnlock({
				enabled: true,
				timeoutMode: '1m',
				backgroundedAtMs: 10_000,
				nowMs: 40_000
			})
		).toBe(false)
		expect(
			shouldRequireBiometricUnlock({
				enabled: true,
				timeoutMode: '1m',
				backgroundedAtMs: 10_000,
				nowMs: 75_000
			})
		).toBe(true)

		expect(isHuddleAvailableForChannel({ quota: null, isPreview: true })).toBe(true)
		expect(isHuddleAvailableForChannel({ quota: null, isPreview: false })).toBe(false)
		const voiceDisabledQuota = { canStartVoice: false } as MeetingQuotaDto
		const voiceEnabledQuota = { canStartVoice: true } as MeetingQuotaDto
		expect(isHuddleAvailableForChannel({ quota: voiceDisabledQuota, isPreview: false })).toBe(false)
		expect(isHuddleAvailableForChannel({ quota: voiceEnabledQuota, isPreview: false })).toBe(true)
	})
})

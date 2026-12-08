/**
 * GetStream credential resolution for Cloud managed vs Self-Host BYOK (ADR-0039).
 */
import type { MeetingProviderConfigDto, UpsertStreamByokBody } from '@huriro/contracts'
import type { Queryable } from '@huriro/db'
import type { ActorContext } from '@huriro/domain'
import { decryptSecret, encryptSecret } from '../../api/crypto'
import { HttpError } from '../../api/error'
import { MEETINGS_EVENTS } from './events'
import { authorizeMeetingsManage } from './policy'
import type { MediaProviderCredentials } from './provider'

export interface MeetingsModuleConfig {
	readonly mode: 'selfhost' | 'cloud'
	readonly rootSecret: string
	readonly collabTicketSecret?: string | undefined
	readonly publicBaseUrl?: string | undefined
	readonly streamApiKey?: string | undefined
	readonly streamApiSecret?: string | undefined
	readonly streamWebhookSecret?: string | undefined
	readonly cloudMaxParticipants?: number | undefined
	readonly googleCalendarClientId?: string | undefined
	readonly googleCalendarClientSecret?: string | undefined
	readonly microsoftCalendarClientId?: string | undefined
	readonly microsoftCalendarClientSecret?: string | undefined
	readonly fetchImpl?: typeof fetch | undefined
	readonly resolver?: import('../../api/egress').DnsResolver | undefined
}

interface ProviderConfigRow {
	readonly id: string
	readonly apiKey: string
	readonly apiSecretEnc: string
	readonly webhookSecretEnc: string | null
	readonly enabled: boolean
	readonly updatedAt: string
}

function maskKey(key: string): string {
	if (key.length <= 6) return '***'
	return `${key.slice(0, 4)}…${key.slice(-3)}`
}

function aadFor(workspaceId: string, id: string): string {
	return `meeting-provider:${workspaceId}:${id}`
}

async function getWorkspaceProviderRow(
	tx: Queryable,
	workspaceId: string
): Promise<ProviderConfigRow | null> {
	const [row] = await tx<ProviderConfigRow[]>`
		SELECT
			id,
			api_key AS "apiKey",
			api_secret_enc AS "apiSecretEnc",
			webhook_secret_enc AS "webhookSecretEnc",
			enabled,
			updated_at::text AS "updatedAt"
		FROM meeting_provider_configs
		WHERE workspace_id = ${workspaceId}
	`
	return row ?? null
}

export async function getStreamProviderConfigStatus(
	tx: Queryable,
	actor: ActorContext,
	cfg: MeetingsModuleConfig
): Promise<MeetingProviderConfigDto> {
	authorizeMeetingsManage(actor)
	if (cfg.mode === 'cloud') {
		const configured = Boolean(cfg.streamApiKey && cfg.streamApiSecret)
		return {
			source: configured ? 'cloud' : 'unconfigured',
			provider: 'getstream',
			enabled: configured,
			apiKeyPreview: cfg.streamApiKey ? maskKey(cfg.streamApiKey) : null,
			hasApiSecret: Boolean(cfg.streamApiSecret),
			hasWebhookSecret: Boolean(cfg.streamWebhookSecret),
			byokAllowed: false,
			updatedAt: null
		}
	}

	const row = await getWorkspaceProviderRow(tx, actor.workspaceId)
	if (row) {
		return {
			source: 'workspace',
			provider: 'getstream',
			enabled: row.enabled,
			apiKeyPreview: maskKey(row.apiKey),
			hasApiSecret: Boolean(row.apiSecretEnc),
			hasWebhookSecret: Boolean(row.webhookSecretEnc),
			byokAllowed: true,
			updatedAt: row.updatedAt
		}
	}

	if (cfg.streamApiKey && cfg.streamApiSecret) {
		return {
			source: 'instance_env',
			provider: 'getstream',
			enabled: true,
			apiKeyPreview: maskKey(cfg.streamApiKey),
			hasApiSecret: true,
			hasWebhookSecret: Boolean(cfg.streamWebhookSecret),
			byokAllowed: true,
			updatedAt: null
		}
	}

	return {
		source: 'unconfigured',
		provider: 'getstream',
		enabled: false,
		apiKeyPreview: null,
		hasApiSecret: false,
		hasWebhookSecret: false,
		byokAllowed: true,
		updatedAt: null
	}
}

export async function upsertStreamByokConfig(
	tx: Queryable,
	actor: ActorContext,
	body: UpsertStreamByokBody,
	cfg: MeetingsModuleConfig
): Promise<MeetingProviderConfigDto> {
	authorizeMeetingsManage(actor)
	if (cfg.mode === 'cloud') {
		throw new HttpError(
			403,
			'forbidden',
			'BYOK GetStream keys are only supported in self-hosted mode; Huriro Cloud uses managed add-ons.'
		)
	}

	const existing = await getWorkspaceProviderRow(tx, actor.workspaceId)
	const id = existing?.id ?? crypto.randomUUID()
	const aad = aadFor(actor.workspaceId, id)

	let apiSecretEnc: string
	if (body.apiSecret?.trim()) {
		apiSecretEnc = encryptSecret(cfg.rootSecret, aad, body.apiSecret.trim())
	} else if (existing?.apiSecretEnc) {
		apiSecretEnc = existing.apiSecretEnc
	} else {
		throw new HttpError(422, 'validation_failed', 'GetStream API secret is required on initial setup')
	}

	let webhookSecretEnc: string | null = existing?.webhookSecretEnc ?? null
	if (body.webhookSecret === null) {
		webhookSecretEnc = null
	} else if (body.webhookSecret?.trim()) {
		webhookSecretEnc = encryptSecret(cfg.rootSecret, aad, body.webhookSecret.trim())
	}

	const enabled = body.enabled ?? existing?.enabled ?? true
	const [saved] = await tx<ProviderConfigRow[]>`
		INSERT INTO meeting_provider_configs (
			id, workspace_id, provider, api_key, api_secret_enc, webhook_secret_enc, enabled, updated_by
		)
		VALUES (
			${id}, ${actor.workspaceId}, 'getstream', ${body.apiKey.trim()}, ${apiSecretEnc},
			${webhookSecretEnc}, ${enabled}, ${actor.userId}
		)
		ON CONFLICT (workspace_id) DO UPDATE
		SET
			api_key = EXCLUDED.api_key,
			api_secret_enc = EXCLUDED.api_secret_enc,
			webhook_secret_enc = EXCLUDED.webhook_secret_enc,
			enabled = EXCLUDED.enabled,
			updated_by = EXCLUDED.updated_by,
			version = meeting_provider_configs.version + 1
		RETURNING
			id,
			api_key AS "apiKey",
			api_secret_enc AS "apiSecretEnc",
			webhook_secret_enc AS "webhookSecretEnc",
			enabled,
			updated_at::text AS "updatedAt"
	`
	if (!saved) throw new Error('Failed to save GetStream BYOK config')

	await tx`
		INSERT INTO audit_log (workspace_id, actor_type, actor_id, action, target_type, target_id, metadata)
		VALUES (
			${actor.workspaceId}, 'user', ${actor.userId}, 'meetings.byok.updated',
			'meeting_provider_config', ${saved.id}, ${tx.json({ enabled, provider: 'getstream' } as never)}
		)
	`
	await tx`
		INSERT INTO outbox (workspace_id, aggregate, aggregate_id, event_type, payload)
		VALUES (
			${actor.workspaceId}, 'meeting_provider_config', ${saved.id},
			${MEETINGS_EVENTS.ByokConfigured},
			${tx.json({ workspaceId: actor.workspaceId, enabled } as never)}
		)
	`

	return {
		source: 'workspace',
		provider: 'getstream',
		enabled: saved.enabled,
		apiKeyPreview: maskKey(saved.apiKey),
		hasApiSecret: true,
		hasWebhookSecret: Boolean(saved.webhookSecretEnc),
		byokAllowed: true,
		updatedAt: saved.updatedAt
	}
}

export async function resolveStreamCredentials(
	tx: Queryable,
	workspaceId: string,
	cfg: MeetingsModuleConfig
): Promise<MediaProviderCredentials | null> {
	if (cfg.mode === 'cloud') {
		if (!cfg.streamApiKey || !cfg.streamApiSecret) return null
		return {
			provider: 'getstream',
			apiKey: cfg.streamApiKey,
			apiSecret: cfg.streamApiSecret,
			webhookSecret: cfg.streamWebhookSecret ?? null
		}
	}

	const row = await getWorkspaceProviderRow(tx, workspaceId)
	if (row) {
		if (!row.enabled) return null
		const aad = aadFor(workspaceId, row.id)
		return {
			provider: 'getstream',
			apiKey: row.apiKey,
			apiSecret: decryptSecret(cfg.rootSecret, aad, row.apiSecretEnc),
			webhookSecret: row.webhookSecretEnc
				? decryptSecret(cfg.rootSecret, aad, row.webhookSecretEnc)
				: (cfg.streamWebhookSecret ?? null)
		}
	}

	if (cfg.streamApiKey && cfg.streamApiSecret) {
		return {
			provider: 'getstream',
			apiKey: cfg.streamApiKey,
			apiSecret: cfg.streamApiSecret,
			webhookSecret: cfg.streamWebhookSecret ?? null
		}
	}
	return null
}

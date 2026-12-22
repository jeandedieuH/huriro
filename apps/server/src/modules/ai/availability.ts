/**
 * Shared member-safe AI availability projection (P1-10).
 *
 * Every AI entry point (scoped panels, global assistant drawer, mobile sheet)
 * reads the same coarse availability contract so one surface never advertises
 * AI while another is disabled, unconfigured, out of credits, or behind the
 * Cloud kill switch. Responses intentionally expose no provider names, URLs,
 * key presence, ledger details, or ai.manage-only configuration.
 */
import type { AiModelTier, AiScopedAvailabilityResponse } from '@huriro/contracts'
import type { Sql } from '@huriro/db'
import { withWorkspace } from '@huriro/db'
import type { ActorContext } from '@huriro/domain'
import { loadCloudAiConfig, resolveEffectiveDefaultTier } from './cloud-config'
import { hasActiveCloudAiAccess } from './credits'
import type { GatewayDeps } from './gateway'
import { requirePerm } from './policy'
import { getAiFlags, getDefaultChatProvider } from './repo'

export type AiUnavailableReason = NonNullable<AiScopedAvailabilityResponse['reason']>

export interface AiAvailabilityProjectionInput {
	readonly aiEnabled: boolean
	readonly mode: 'selfhost' | 'cloud'
	readonly killSwitch: boolean
	readonly hasCloudAccess: boolean
	readonly hasProvider: boolean
	readonly defaultModelTier: AiModelTier
}

/** Pure projection shared by runtime probes and snapshot tests. */
export function projectAiAvailability(input: AiAvailabilityProjectionInput): AiScopedAvailabilityResponse {
	if (!input.aiEnabled) {
		return { available: false, reason: 'ai_disabled', defaultModelTier: input.defaultModelTier }
	}
	if (input.mode === 'cloud') {
		if (input.killSwitch) {
			return { available: false, reason: 'ai_unavailable', defaultModelTier: input.defaultModelTier }
		}
		if (!input.hasCloudAccess) {
			return { available: false, reason: 'ai_credits_exhausted', defaultModelTier: input.defaultModelTier }
		}
		return { available: true, defaultModelTier: input.defaultModelTier }
	}
	if (!input.hasProvider) {
		return {
			available: false,
			reason: 'ai_provider_unconfigured',
			defaultModelTier: input.defaultModelTier
		}
	}
	return { available: true, defaultModelTier: input.defaultModelTier }
}

export async function getAiAvailability(
	sql: Sql,
	actor: ActorContext,
	deps: GatewayDeps
): Promise<AiScopedAvailabilityResponse> {
	requirePerm(actor, 'ai.use')
	const cloudConfig = deps.mode === 'cloud' ? await loadCloudAiConfig(deps) : null
	const state = await withWorkspace(
		sql,
		{ workspaceId: actor.workspaceId, userId: actor.userId },
		async (tx) => {
			const flags = await getAiFlags(tx, actor.workspaceId)
			if (!flags.aiEnabled) {
				return { flags, hasProvider: false, hasCloudAccess: false }
			}
			if (deps.mode === 'cloud') {
				const active = await hasActiveCloudAiAccess(tx, actor.workspaceId)
				return { flags, hasProvider: true, hasCloudAccess: active }
			}
			const provider = await getDefaultChatProvider(tx, actor.workspaceId)
			return { flags, hasProvider: Boolean(provider), hasCloudAccess: false }
		}
	)
	return projectAiAvailability({
		aiEnabled: state.flags.aiEnabled,
		mode: deps.mode === 'cloud' ? 'cloud' : 'selfhost',
		killSwitch: cloudConfig?.killSwitch ?? false,
		hasCloudAccess: state.hasCloudAccess,
		hasProvider: state.hasProvider,
		defaultModelTier: cloudConfig
			? resolveEffectiveDefaultTier(cloudConfig, state.flags.defaultModelTier)
			: state.flags.defaultModelTier
	})
}

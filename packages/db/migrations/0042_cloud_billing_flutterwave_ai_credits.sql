-- 0042_cloud_billing_flutterwave_ai_credits.sql — Replace IremboPay with Flutterwave
-- (no-webhook pull verification), add Cloud AI smart credit ledger (Vercel AI Gateway),
-- expand billing intervals/grace periods, and support 5 first-class self-hosted AI BYOK providers.
--
-- Expand -> Migrate -> Contract with rollback note:
-- Rollback note: drop SECURITY DEFINER functions (list_flw_intents_due_for_verify,
-- list_momo_passes_needing_lifecycle, resolve_flw_intent_by_tx_ref); drop tables in reverse order
-- (ai_member_credit_caps -> ai_credit_ledger -> billing_ai_subscriptions ->
-- billing_payment_audit -> billing_payment_intents); drop added columns on ai_runs,
-- ai_providers, billing_addon_subscriptions, billing_subscriptions; drop cloud HNSW indexes
-- and seeded embedding_models rows; restore prior CHECK constraints if reverting to pre-0042.

-- ---------- 1. Expand & migrate billing_subscriptions & billing_addon_subscriptions ----------
DO $$
DECLARE
	c_name text;
BEGIN
	-- Drop provider, currency, payment_method CHECK constraints on billing_subscriptions
	FOR c_name IN
		SELECT con.conname
		FROM pg_constraint con
		JOIN pg_class rel ON rel.oid = con.conrelid
		JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
		WHERE nsp.nspname = 'public'
			AND rel.relname = 'billing_subscriptions'
			AND con.contype = 'c'
			AND (
				pg_get_constraintdef(con.oid) LIKE '%provider%'
				OR pg_get_constraintdef(con.oid) LIKE '%currency%'
				OR pg_get_constraintdef(con.oid) LIKE '%payment_method%'
			)
	LOOP
		EXECUTE format('ALTER TABLE public.billing_subscriptions DROP CONSTRAINT %I', c_name);
	END LOOP;

	-- Drop provider, currency CHECK constraints on billing_addon_subscriptions
	FOR c_name IN
		SELECT con.conname
		FROM pg_constraint con
		JOIN pg_class rel ON rel.oid = con.conrelid
		JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
		WHERE nsp.nspname = 'public'
			AND rel.relname = 'billing_addon_subscriptions'
			AND con.contype = 'c'
			AND (
				pg_get_constraintdef(con.oid) LIKE '%provider%'
				OR pg_get_constraintdef(con.oid) LIKE '%currency%'
			)
	LOOP
		EXECUTE format('ALTER TABLE public.billing_addon_subscriptions DROP CONSTRAINT %I', c_name);
	END LOOP;

	-- Drop provider CHECK constraint on billing_webhook_events
	FOR c_name IN
		SELECT con.conname
		FROM pg_constraint con
		JOIN pg_class rel ON rel.oid = con.conrelid
		JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
		WHERE nsp.nspname = 'public'
			AND rel.relname = 'billing_webhook_events'
			AND con.contype = 'c'
			AND pg_get_constraintdef(con.oid) LIKE '%provider%'
	LOOP
		EXECUTE format('ALTER TABLE public.billing_webhook_events DROP CONSTRAINT %I', c_name);
	END LOOP;
END
$$;

-- Migrate any legacy IremboPay rows cleanly before contracting CHECK constraints.
UPDATE billing_subscriptions
SET
	provider = 'manual',
	payment_method = CASE
		WHEN payment_method = 'irembopay_hosted' THEN 'flutterwave_hosted'
		ELSE payment_method
	END,
	metadata = jsonb_set(
		COALESCE(metadata, '{}'::jsonb),
		'{legacy_provider}',
		'"irembopay"'::jsonb,
		true
	)
WHERE provider = 'irembopay' OR payment_method = 'irembopay_hosted';

UPDATE billing_addon_subscriptions
SET provider = 'manual'
WHERE provider = 'irembopay';

DELETE FROM billing_webhook_events WHERE provider = 'irembopay';

ALTER TABLE billing_subscriptions
	ADD COLUMN IF NOT EXISTS billing_interval text NOT NULL DEFAULT 'monthly',
	ADD COLUMN IF NOT EXISTS grace_period_ends_at timestamptz,
	ADD COLUMN IF NOT EXISTS renewal_reminder_stage text;

ALTER TABLE billing_subscriptions
	ADD CONSTRAINT ck_billing_subscriptions_provider
		CHECK (provider IN ('polar', 'flutterwave', 'manual')),
	ADD CONSTRAINT ck_billing_subscriptions_currency
		CHECK (currency ~ '^[A-Z]{3}$'),
	ADD CONSTRAINT ck_billing_subscriptions_payment_method
		CHECK (
			payment_method IS NULL OR payment_method IN (
				'card',
				'mpesa',
				'mtn_momo',
				'airtel_money',
				'orange_money',
				'wave',
				'moov_money',
				'telecel_cash',
				'tigo_pesa',
				'halopesa',
				'zamtel_money',
				'free_money',
				'mobicash',
				'flooz',
				'tmoney',
				'flutterwave_hosted'
			)
		),
	ADD CONSTRAINT ck_billing_subscriptions_interval
		CHECK (billing_interval IN ('monthly', 'annual'));

ALTER TABLE billing_addon_subscriptions
	ADD COLUMN IF NOT EXISTS billing_interval text NOT NULL DEFAULT 'monthly',
	ADD COLUMN IF NOT EXISTS grace_period_ends_at timestamptz,
	ADD COLUMN IF NOT EXISTS renewal_reminder_stage text;

ALTER TABLE billing_addon_subscriptions
	ADD CONSTRAINT ck_billing_addon_subscriptions_provider
		CHECK (provider IN ('polar', 'flutterwave', 'manual')),
	ADD CONSTRAINT ck_billing_addon_subscriptions_currency
		CHECK (currency ~ '^[A-Z]{3}$'),
	ADD CONSTRAINT ck_billing_addon_subscriptions_interval
		CHECK (billing_interval IN ('monthly', 'annual'));

ALTER TABLE billing_webhook_events
	ADD CONSTRAINT ck_billing_webhook_events_provider
		CHECK (provider IN ('polar'));

-- ---------- 2. Webhook-less Payment Intents & Audit Log ----------
CREATE TABLE billing_payment_intents (
	id                    uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id          uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	actor_user_id         uuid REFERENCES users(id) ON DELETE SET NULL,
	idempotency_key       text,
	provider              text NOT NULL CHECK (provider IN ('flutterwave', 'polar')),
	tx_ref                text NOT NULL UNIQUE,
	provider_tx_id        text,
	item                  text NOT NULL CHECK (
		item IN (
			'pro_monthly',
			'pro_annual',
			'addon_voice_monthly',
			'addon_voice_annual',
			'addon_video_monthly',
			'addon_video_annual',
			'topup_minutes',
			'addon_ai_starter_monthly',
			'addon_ai_starter_annual',
			'addon_ai_pro_monthly',
			'addon_ai_pro_annual',
			'topup_ai_credits'
		)
	),
	country_code          text,
	network               text,
	payment_method        text,
	phone_number_masked   text,
	checkout_mode         text NOT NULL DEFAULT 'direct_charge' CHECK (checkout_mode IN ('direct_charge', 'hosted_checkout')),
	usd_cents             integer NOT NULL CHECK (usd_cents > 0),
	expected_amount       numeric(18, 2) NOT NULL CHECK (expected_amount > 0),
	expected_currency     text NOT NULL CHECK (expected_currency ~ '^[A-Z]{3}$'),
	fx_rate_snapshot      numeric(18, 6) NOT NULL CHECK (fx_rate_snapshot > 0),
	fx_source             text NOT NULL,
	fx_locked_until       timestamptz NOT NULL,
	status                text NOT NULL DEFAULT 'pending' CHECK (
		status IN ('pending', 'processing', 'awaiting_action', 'succeeded', 'failed', 'expired', 'canceled')
	),
	auth_mode             text,
	auth_redirect_url     text,
	auth_instructions     text,
	verify_attempts       integer NOT NULL DEFAULT 0,
	last_verified_at      timestamptz,
	next_verify_at        timestamptz,
	settled_at            timestamptz,
	failure_reason        text,
	expires_at            timestamptz NOT NULL,
	created_at            timestamptz NOT NULL DEFAULT now(),
	updated_at            timestamptz NOT NULL DEFAULT now(),
	version               int NOT NULL DEFAULT 1,
	UNIQUE (workspace_id, id)
);

-- Global anti-replay lock: a Flutterwave transaction ID can settle at most ONE intent across all workspaces.
CREATE UNIQUE INDEX uq_billing_payment_intents_provider_tx_id
	ON billing_payment_intents (provider_tx_id)
	WHERE provider_tx_id IS NOT NULL;

CREATE INDEX idx_billing_payment_intents_ws_created
	ON billing_payment_intents (workspace_id, created_at DESC);

CREATE INDEX idx_billing_payment_intents_reconcile_due
	ON billing_payment_intents (next_verify_at)
	WHERE provider = 'flutterwave' AND status IN ('pending', 'processing', 'awaiting_action');

CREATE TRIGGER trg_billing_payment_intents_updated_at
	BEFORE UPDATE ON billing_payment_intents
	FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE billing_payment_audit (
	id               uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id     uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	intent_id        uuid NOT NULL,
	event_kind       text NOT NULL CHECK (
		event_kind IN ('created', 'charge_initiated', 'verify_attempt', 'settled', 'rejected_invariant', 'manual_reconcile', 'expired')
	),
	provider_status  text,
	redacted_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
	created_at       timestamptz NOT NULL DEFAULT now(),
	UNIQUE (workspace_id, id),
	FOREIGN KEY (workspace_id, intent_id) REFERENCES billing_payment_intents (workspace_id, id) ON DELETE CASCADE
);

CREATE INDEX idx_billing_payment_audit_intent
	ON billing_payment_audit (workspace_id, intent_id, created_at DESC);

-- ---------- 3. Cloud AI Add-on Subscriptions, Smart Credit Ledger & Member Caps ----------
CREATE TABLE billing_ai_subscriptions (
	id                       uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id             uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	tier                     text NOT NULL DEFAULT 'none' CHECK (tier IN ('none', 'starter', 'pro')),
	status                   text NOT NULL DEFAULT 'inactive' CHECK (status IN ('inactive', 'active', 'past_due', 'canceled')),
	provider                 text NOT NULL DEFAULT 'polar' CHECK (provider IN ('polar', 'flutterwave', 'manual')),
	provider_subscription_id text,
	billing_interval         text NOT NULL DEFAULT 'monthly' CHECK (billing_interval IN ('monthly', 'annual')),
	currency                 text NOT NULL DEFAULT 'USD' CHECK (currency ~ '^[A-Z]{3}$'),
	monthly_included_credits bigint NOT NULL DEFAULT 0 CHECK (monthly_included_credits >= 0),
	period_credits_used      bigint NOT NULL DEFAULT 0 CHECK (period_credits_used >= 0),
	reserved_credits         bigint NOT NULL DEFAULT 0 CHECK (reserved_credits >= 0),
	topup_credits_balance    bigint NOT NULL DEFAULT 0 CHECK (topup_credits_balance >= 0),
	default_model_tier       text NOT NULL DEFAULT 'balanced' CHECK (default_model_tier IN ('fast', 'balanced', 'deep')),
	warned_80_pct_at         timestamptz,
	capped_100_pct_at        timestamptz,
	current_period_start     timestamptz,
	current_period_end       timestamptz,
	grace_period_ends_at     timestamptz,
	renewal_reminder_stage   text,
	cancel_at_period_end     boolean NOT NULL DEFAULT false,
	created_at               timestamptz NOT NULL DEFAULT now(),
	updated_at               timestamptz NOT NULL DEFAULT now(),
	version                  int NOT NULL DEFAULT 1,
	UNIQUE (workspace_id, id),
	UNIQUE (workspace_id)
);

CREATE INDEX idx_billing_ai_subs_provider_sub
	ON billing_ai_subscriptions (provider_subscription_id)
	WHERE provider_subscription_id IS NOT NULL;

CREATE TRIGGER trg_billing_ai_subscriptions_updated_at
	BEFORE UPDATE ON billing_ai_subscriptions
	FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE ai_credit_ledger (
	id                       uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id             uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	user_id                  uuid REFERENCES users(id) ON DELETE SET NULL,
	ai_run_id                uuid,
	entry_type               text NOT NULL CHECK (
		entry_type IN ('reserve', 'settle', 'refund', 'grant_monthly', 'grant_topup', 'adjustment')
	),
	credits_delta            bigint NOT NULL,
	provider_cost_usd_micros bigint,
	cost_multiplier          numeric(6, 3),
	gateway_generation_id    text,
	model                    text,
	tokens_in                integer,
	tokens_out               integer,
	cached_tokens            integer,
	metadata                 jsonb NOT NULL DEFAULT '{}'::jsonb,
	created_at               timestamptz NOT NULL DEFAULT now(),
	UNIQUE (workspace_id, id)
);

CREATE INDEX idx_ai_credit_ledger_ws_created
	ON ai_credit_ledger (workspace_id, created_at DESC);
CREATE INDEX idx_ai_credit_ledger_ws_user_created
	ON ai_credit_ledger (workspace_id, user_id, created_at DESC)
	WHERE user_id IS NOT NULL;

CREATE TABLE ai_member_credit_caps (
	id                 uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id       uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	user_id            uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	monthly_credit_cap bigint NOT NULL CHECK (monthly_credit_cap >= 0),
	updated_by         uuid REFERENCES users(id) ON DELETE SET NULL,
	created_at         timestamptz NOT NULL DEFAULT now(),
	updated_at         timestamptz NOT NULL DEFAULT now(),
	UNIQUE (workspace_id, id),
	UNIQUE (workspace_id, user_id)
);

CREATE TRIGGER trg_ai_member_credit_caps_updated_at
	BEFORE UPDATE ON ai_member_credit_caps
	FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------- 4. Expand AI Providers (5 self-host providers) & AI Runs ----------
DO $$
DECLARE
	c_name text;
BEGIN
	FOR c_name IN
		SELECT con.conname
		FROM pg_constraint con
		JOIN pg_class rel ON rel.oid = con.conrelid
		JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
		WHERE nsp.nspname = 'public'
			AND rel.relname = 'ai_providers'
			AND con.contype = 'c'
			AND pg_get_constraintdef(con.oid) LIKE '%kind%'
	LOOP
		EXECUTE format('ALTER TABLE public.ai_providers DROP CONSTRAINT %I', c_name);
	END LOOP;
END
$$;

ALTER TABLE ai_providers
	ADD CONSTRAINT ck_ai_providers_kind
		CHECK (kind IN ('openrouter', 'gemini', 'claude', 'openai', 'ollama', 'openai_compatible')),
	ADD COLUMN IF NOT EXISTS is_default_chat boolean NOT NULL DEFAULT false,
	ADD COLUMN IF NOT EXISTS is_default_embedding boolean NOT NULL DEFAULT false;

UPDATE ai_providers
SET
	is_default_chat = is_default,
	is_default_embedding = (is_default AND embedding_model IS NOT NULL)
WHERE is_default_chat = false AND is_default = true;

ALTER TABLE ai_runs
	ADD COLUMN IF NOT EXISTS credits_charged bigint,
	ADD COLUMN IF NOT EXISTS provider_cost_usd_micros bigint,
	ADD COLUMN IF NOT EXISTS gateway_generation_id text,
	ADD COLUMN IF NOT EXISTS model_tier text;

INSERT INTO embedding_models (id, provider, dimensions, is_active)
VALUES
	('openai/text-embedding-3-small', 'openai', 1536, true),
	('google/text-embedding-004', 'gemini', 768, true)
ON CONFLICT (id) DO NOTHING;

CREATE INDEX IF NOT EXISTS idx_chunk_vec_openai_small ON chunk_embeddings
	USING hnsw ((embedding::halfvec(1536)) halfvec_cosine_ops)
	WITH (m = 16, ef_construction = 64)
	WHERE model_id = 'openai/text-embedding-3-small';

CREATE INDEX IF NOT EXISTS idx_chunk_vec_gemini_004 ON chunk_embeddings
	USING hnsw ((embedding::halfvec(768)) halfvec_cosine_ops)
	WITH (m = 16, ef_construction = 64)
	WHERE model_id = 'google/text-embedding-004';

-- ---------- 5. SECURITY DEFINER helpers for Polar routing & webhook-less Flutterwave reconciliation ----------
CREATE OR REPLACE FUNCTION resolve_billing_workspace(
	p_customer_id text,
	p_subscription_id text
)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
	SELECT COALESCE(
		(
			SELECT bs.workspace_id
			FROM public.billing_subscriptions bs
			WHERE (p_subscription_id IS NOT NULL AND bs.provider_subscription_id = p_subscription_id)
				OR (p_customer_id IS NOT NULL AND bs.provider_customer_id = p_customer_id)
			LIMIT 1
		),
		(
			SELECT bas.workspace_id
			FROM public.billing_addon_subscriptions bas
			WHERE p_subscription_id IS NOT NULL AND bas.provider_subscription_id = p_subscription_id
			LIMIT 1
		),
		(
			SELECT bais.workspace_id
			FROM public.billing_ai_subscriptions bais
			WHERE p_subscription_id IS NOT NULL AND bais.provider_subscription_id = p_subscription_id
			LIMIT 1
		)
	);
$$;

CREATE OR REPLACE FUNCTION list_flw_intents_due_for_verify(p_limit int DEFAULT 100)
RETURNS TABLE (
	id uuid,
	workspace_id uuid,
	tx_ref text,
	provider_tx_id text,
	verify_attempts int,
	created_at timestamptz,
	expires_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
	SELECT bpi.id, bpi.workspace_id, bpi.tx_ref, bpi.provider_tx_id, bpi.verify_attempts, bpi.created_at, bpi.expires_at
	FROM public.billing_payment_intents bpi
	WHERE bpi.provider = 'flutterwave'
		AND bpi.status IN ('pending', 'processing', 'awaiting_action')
		AND COALESCE(bpi.next_verify_at, bpi.created_at) <= now()
	ORDER BY COALESCE(bpi.next_verify_at, bpi.created_at) ASC
	LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 100), 500));
$$;

CREATE OR REPLACE FUNCTION list_momo_passes_needing_lifecycle(p_limit int DEFAULT 250)
RETURNS TABLE (
	workspace_id uuid,
	kind text,
	status text,
	current_period_end timestamptz,
	grace_period_ends_at timestamptz,
	renewal_reminder_stage text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
	SELECT workspace_id, 'base_plan'::text AS kind, status, current_period_end, grace_period_ends_at, renewal_reminder_stage
	FROM public.billing_subscriptions
	WHERE provider = 'flutterwave'
		AND plan <> 'free'
		AND current_period_end IS NOT NULL
		AND (
			status IN ('active', 'past_due')
			OR current_period_end <= now() + interval '7 days'
		)
	UNION ALL
	SELECT workspace_id, 'meetings_addon'::text AS kind, status, current_period_end, grace_period_ends_at, renewal_reminder_stage
	FROM public.billing_addon_subscriptions
	WHERE provider = 'flutterwave'
		AND addon_tier <> 'none'
		AND current_period_end IS NOT NULL
		AND (
			status IN ('active', 'past_due')
			OR current_period_end <= now() + interval '7 days'
		)
	UNION ALL
	SELECT workspace_id, 'ai_addon'::text AS kind, status, current_period_end, grace_period_ends_at, renewal_reminder_stage
	FROM public.billing_ai_subscriptions
	WHERE provider = 'flutterwave'
		AND tier <> 'none'
		AND current_period_end IS NOT NULL
		AND (
			status IN ('active', 'past_due')
			OR current_period_end <= now() + interval '7 days'
		)
	LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 250), 1000));
$$;

CREATE OR REPLACE FUNCTION resolve_flw_intent_by_tx_ref(p_tx_ref text)
RETURNS TABLE (id uuid, workspace_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
	SELECT bpi.id, bpi.workspace_id
	FROM public.billing_payment_intents bpi
	WHERE bpi.tx_ref = p_tx_ref
	LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION list_active_cloud_meetings_past_grace(p_grace_cutoff timestamptz)
RETURNS TABLE (workspace_id uuid, meeting_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
	SELECT m.workspace_id, m.id AS meeting_id
	FROM public.meetings m
	WHERE m.status = 'active'
		AND m.started_at IS NOT NULL
		AND m.started_at <= p_grace_cutoff
	ORDER BY m.started_at ASC
	LIMIT 500;
$$;

REVOKE ALL ON FUNCTION resolve_billing_workspace(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION list_flw_intents_due_for_verify(int) FROM PUBLIC;
REVOKE ALL ON FUNCTION list_momo_passes_needing_lifecycle(int) FROM PUBLIC;
REVOKE ALL ON FUNCTION resolve_flw_intent_by_tx_ref(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION list_active_cloud_meetings_past_grace(timestamptz) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION resolve_billing_workspace(text, text) TO huriro_app;
GRANT EXECUTE ON FUNCTION list_flw_intents_due_for_verify(int) TO huriro_app;
GRANT EXECUTE ON FUNCTION list_momo_passes_needing_lifecycle(int) TO huriro_app;
GRANT EXECUTE ON FUNCTION resolve_flw_intent_by_tx_ref(text) TO huriro_app;
GRANT EXECUTE ON FUNCTION list_active_cloud_meetings_past_grace(timestamptz) TO huriro_app;

-- ---------- 6. ENABLE + FORCE RLS & tenant_isolation policies ----------
ALTER TABLE billing_payment_intents ENABLE ROW LEVEL SECURITY;
ALTER TABLE billing_payment_intents FORCE ROW LEVEL SECURITY;
CREATE POLICY billing_payment_intents_tenant_isolation ON billing_payment_intents
	USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
	WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

ALTER TABLE billing_payment_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE billing_payment_audit FORCE ROW LEVEL SECURITY;
CREATE POLICY billing_payment_audit_tenant_isolation ON billing_payment_audit
	USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
	WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

ALTER TABLE billing_ai_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE billing_ai_subscriptions FORCE ROW LEVEL SECURITY;
CREATE POLICY billing_ai_subscriptions_tenant_isolation ON billing_ai_subscriptions
	USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
	WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

ALTER TABLE ai_credit_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_credit_ledger FORCE ROW LEVEL SECURITY;
CREATE POLICY ai_credit_ledger_tenant_isolation ON ai_credit_ledger
	USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
	WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

ALTER TABLE ai_member_credit_caps ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_member_credit_caps FORCE ROW LEVEL SECURITY;
CREATE POLICY ai_member_credit_caps_tenant_isolation ON ai_member_credit_caps
	USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
	WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

-- ---------- 7. Grants ----------
GRANT SELECT, INSERT, UPDATE, DELETE ON
	billing_payment_intents,
	billing_ai_subscriptions,
	ai_member_credit_caps
TO huriro_app;

-- Append-only ledgers: no UPDATE/DELETE by app traffic.
GRANT SELECT, INSERT ON
	billing_payment_audit,
	ai_credit_ledger
TO huriro_app;

GRANT SELECT ON
	billing_payment_intents,
	billing_payment_audit,
	billing_ai_subscriptions,
	ai_credit_ledger,
	ai_member_credit_caps
TO huriro_maint;

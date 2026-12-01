-- 0032_m12_enterprise_ai_v2.sql — M12 AI Assistant v2, Enterprise SSO/SCIM & Compliance Holds
-- (advaced-features-plan §7.3, §8.5):
--   * Workspace SSO providers (`sso_providers`) for SAML 2.0 & OIDC + domain discovery helper
--   * SCIM 2.0 bearer tokens (`scim_tokens`, revoke-only)
--   * Legal retention holds (`retention_holds`) & scoped workspace_exports (`scope_type`, `scope_id`, `format`)
--   * AI Assistant v2 persistent threads and messages (`ai_assistant_threads`, `ai_assistant_messages`)
--
-- Expand-phase only. Every new tenant table has workspace_id, UNIQUE(workspace_id, id),
-- ENABLE + FORCE ROW LEVEL SECURITY, and tenant_isolation policy.
--
-- Rollback note: drop FUNCTION discover_sso_provider_by_domain(text); drop tables
-- in reverse dependency order (ai_assistant_messages -> ai_assistant_threads ->
-- retention_holds -> scim_tokens -> sso_providers); drop scope_type, scope_id,
-- and format columns on workspace_exports.

-- ---------- 1. Enterprise SSO providers (§8.5) ----------
CREATE TABLE sso_providers (
	id                uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id      uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	kind              text NOT NULL CHECK (kind IN ('saml', 'oidc')),
	name              text NOT NULL,
	enabled           boolean NOT NULL DEFAULT true,
	enforced          boolean NOT NULL DEFAULT false,
	verified_domains  text[] NOT NULL DEFAULT '{}',
	auto_join_role_id uuid,
	issuer_url        text,
	client_id         text,
	client_secret_enc text,
	discovery_url     text,
	saml_sso_url      text,
	saml_entity_id    text,
	saml_cert_pem     text,
	attribute_mapping jsonb NOT NULL DEFAULT '{}'::jsonb,
	created_at        timestamptz NOT NULL DEFAULT now(),
	updated_at        timestamptz NOT NULL DEFAULT now(),
	version           int NOT NULL DEFAULT 1,
	UNIQUE (workspace_id, id),
	UNIQUE (workspace_id, name),
	FOREIGN KEY (workspace_id, auto_join_role_id)
		REFERENCES roles (workspace_id, id) ON DELETE SET NULL (auto_join_role_id)
);

CREATE INDEX idx_sso_providers_ws_enabled ON sso_providers (workspace_id, enabled);
CREATE INDEX idx_sso_providers_domains ON sso_providers USING GIN (verified_domains);
CREATE TRIGGER trg_sso_providers_updated_at
	BEFORE UPDATE ON sso_providers
	FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------- 2. SCIM 2.0 provisioning tokens (§8.5) ----------
-- Revoke-only like agent_api_keys: huriro_app has no DELETE grant.
CREATE TABLE scim_tokens (
	id           uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	name         text NOT NULL,
	prefix       text NOT NULL,
	secret_hash  text NOT NULL,
	created_by   uuid REFERENCES users(id) ON DELETE SET NULL,
	last_used_at timestamptz,
	expires_at   timestamptz,
	revoked_at   timestamptz,
	created_at   timestamptz NOT NULL DEFAULT now(),
	UNIQUE (workspace_id, id),
	UNIQUE (workspace_id, prefix)
);

CREATE INDEX idx_scim_tokens_ws ON scim_tokens (workspace_id, created_at DESC);

-- ---------- 3. Compliance retention holds & scoped exports (§8.5) ----------
CREATE TABLE retention_holds (
	id           uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	name         text NOT NULL,
	reason       text NOT NULL DEFAULT '',
	scope_type   text NOT NULL CHECK (scope_type IN ('workspace', 'teamspace', 'mail_inbox', 'chat_channel')),
	scope_id     uuid,
	active       boolean NOT NULL DEFAULT true,
	created_by   uuid REFERENCES users(id) ON DELETE SET NULL,
	released_by  uuid REFERENCES users(id) ON DELETE SET NULL,
	released_at  timestamptz,
	created_at   timestamptz NOT NULL DEFAULT now(),
	updated_at   timestamptz NOT NULL DEFAULT now(),
	UNIQUE (workspace_id, id),
	CHECK ((scope_type = 'workspace' AND scope_id IS NULL) OR (scope_type <> 'workspace' AND scope_id IS NOT NULL)),
	CHECK (active = true OR released_at IS NOT NULL)
);

CREATE INDEX idx_retention_holds_ws_active ON retention_holds (workspace_id, active, scope_type);
CREATE TRIGGER trg_retention_holds_updated_at
	BEFORE UPDATE ON retention_holds
	FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE workspace_exports
	ADD COLUMN IF NOT EXISTS scope_type text NOT NULL DEFAULT 'workspace'
		CHECK (scope_type IN ('workspace', 'teamspace', 'mail_inbox')),
	ADD COLUMN IF NOT EXISTS scope_id uuid,
	ADD COLUMN IF NOT EXISTS format text NOT NULL DEFAULT 'json'
		CHECK (format IN ('json', 'csv', 'eml'));

-- ---------- 4. AI Assistant v2 threads & messages (§7.3) ----------
CREATE TABLE ai_assistant_threads (
	id           uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	title        text NOT NULL DEFAULT 'New conversation',
	context_type text,
	context_id   uuid,
	created_at   timestamptz NOT NULL DEFAULT now(),
	updated_at   timestamptz NOT NULL DEFAULT now(),
	UNIQUE (workspace_id, id)
);

CREATE INDEX idx_ai_assistant_threads_user ON ai_assistant_threads (workspace_id, user_id, updated_at DESC);
CREATE TRIGGER trg_ai_assistant_threads_updated_at
	BEFORE UPDATE ON ai_assistant_threads
	FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE ai_assistant_messages (
	id           uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	thread_id    uuid NOT NULL,
	role         text NOT NULL CHECK (role IN ('user', 'assistant')),
	content      text NOT NULL,
	citations    jsonb NOT NULL DEFAULT '[]'::jsonb,
	tool_calls   jsonb NOT NULL DEFAULT '[]'::jsonb,
	model        text,
	created_at   timestamptz NOT NULL DEFAULT now(),
	UNIQUE (workspace_id, id),
	FOREIGN KEY (workspace_id, thread_id)
		REFERENCES ai_assistant_threads (workspace_id, id) ON DELETE CASCADE
);

CREATE INDEX idx_ai_assistant_messages_thread ON ai_assistant_messages (workspace_id, thread_id, created_at ASC);

-- ---------- 5. Pre-auth SSO domain discovery helper ----------
CREATE OR REPLACE FUNCTION discover_sso_provider_by_domain(p_domain text)
RETURNS TABLE (
	workspace_id uuid,
	workspace_slug citext,
	provider_id uuid,
	kind text,
	name text,
	enforced boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
	SELECT
		sp.workspace_id,
		w.slug AS workspace_slug,
		sp.id AS provider_id,
		sp.kind,
		sp.name,
		sp.enforced
	FROM sso_providers sp
	JOIN workspaces w ON w.id = sp.workspace_id
	WHERE sp.enabled = true
		AND w.deleted_at IS NULL
		AND lower(p_domain) = ANY (sp.verified_domains)
	ORDER BY sp.enforced DESC, sp.created_at ASC
	LIMIT 1;
$$;

REVOKE ALL ON FUNCTION discover_sso_provider_by_domain(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION discover_sso_provider_by_domain(text) TO huriro_app;

-- ---------- 6. RLS (ENABLE + FORCE on every new tenant table) ----------
ALTER TABLE sso_providers ENABLE ROW LEVEL SECURITY;
ALTER TABLE sso_providers FORCE ROW LEVEL SECURITY;
CREATE POLICY sso_providers_tenant_isolation ON sso_providers
	USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
	WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

ALTER TABLE scim_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE scim_tokens FORCE ROW LEVEL SECURITY;
CREATE POLICY scim_tokens_tenant_isolation ON scim_tokens
	USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
	WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

ALTER TABLE retention_holds ENABLE ROW LEVEL SECURITY;
ALTER TABLE retention_holds FORCE ROW LEVEL SECURITY;
CREATE POLICY retention_holds_tenant_isolation ON retention_holds
	USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
	WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

ALTER TABLE ai_assistant_threads ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_assistant_threads FORCE ROW LEVEL SECURITY;
CREATE POLICY ai_assistant_threads_tenant_isolation ON ai_assistant_threads
	USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
	WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

ALTER TABLE ai_assistant_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_assistant_messages FORCE ROW LEVEL SECURITY;
CREATE POLICY ai_assistant_messages_tenant_isolation ON ai_assistant_messages
	USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
	WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

-- ---------- 7. Grants ----------
GRANT SELECT, INSERT, UPDATE, DELETE ON
	sso_providers,
	retention_holds,
	ai_assistant_threads,
	ai_assistant_messages
TO huriro_app;

GRANT SELECT, INSERT, UPDATE ON scim_tokens TO huriro_app;

GRANT SELECT ON
	sso_providers,
	scim_tokens,
	retention_holds,
	ai_assistant_threads,
	ai_assistant_messages
TO huriro_maint;

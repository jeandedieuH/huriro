-- 0033_meetings_huddles_stream_calendar.sql — GetStream Huddles, Video Meetings,
-- Cloud Add-On Billing, Self-Hosted BYOK & Two-Way Calendar Sync (ADR-0039).
--
-- Expand-phase only. Every new tenant table carries:
--   * workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE
--   * UNIQUE (workspace_id, id)
--   * composite foreign keys (workspace_id, <fk>)
--   * ENABLE + FORCE ROW LEVEL SECURITY + *_tenant_isolation policy
--
-- Rollback note: drop SECURITY DEFINER helper functions; drop system tables
-- (meeting_public_codes, stream_webhook_events); drop tenant tables in reverse
-- dependency order (calendar_busy_blocks -> calendar_event_mappings ->
-- calendar_connections -> billing_addon_subscriptions -> meeting_usage_ledger ->
-- meeting_chat_messages -> meeting_guest_requests -> meeting_participants ->
-- meetings -> meeting_provider_configs); remove meetings.* permissions from
-- role_permissions.

-- ---------- 1. Permissions catalog expansion ----------
INSERT INTO role_permissions (workspace_id, role_id, permission)
SELECT r.workspace_id, r.id, p.perm
FROM roles r
CROSS JOIN (
	VALUES
		('meetings.manage'),
		('meetings.create'),
		('meetings.join'),
		('meetings.host'),
		('meetings.calendar.manage')
) AS p(perm)
WHERE r.key IN ('owner', 'admin')
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (workspace_id, role_id, permission)
SELECT r.workspace_id, r.id, p.perm
FROM roles r
CROSS JOIN (
	VALUES
		('meetings.create'),
		('meetings.join'),
		('meetings.host'),
		('meetings.calendar.manage')
) AS p(perm)
WHERE r.key = 'member'
ON CONFLICT DO NOTHING;

-- ---------- 2. Self-host BYOK provider configuration ----------
CREATE TABLE meeting_provider_configs (
	id                 uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id       uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	provider           text NOT NULL DEFAULT 'getstream' CHECK (provider IN ('getstream')),
	api_key            text NOT NULL,
	api_secret_enc     text NOT NULL,
	webhook_secret_enc text,
	enabled            boolean NOT NULL DEFAULT true,
	updated_by         uuid REFERENCES users(id) ON DELETE SET NULL,
	created_at         timestamptz NOT NULL DEFAULT now(),
	updated_at         timestamptz NOT NULL DEFAULT now(),
	version            int NOT NULL DEFAULT 1,
	UNIQUE (workspace_id, id),
	UNIQUE (workspace_id)
);

CREATE TRIGGER trg_meeting_provider_configs_updated_at
	BEFORE UPDATE ON meeting_provider_configs
	FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------- 3. Unified Huddles & Meetings ----------
CREATE TABLE meetings (
	id                    uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id          uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	kind                  text NOT NULL CHECK (kind IN ('huddle', 'instant', 'scheduled')),
	tier                  text NOT NULL DEFAULT 'voice' CHECK (tier IN ('voice', 'video')),
	status                text NOT NULL DEFAULT 'active' CHECK (status IN ('scheduled', 'active', 'ended', 'canceled')),
	media_provider        text NOT NULL DEFAULT 'getstream' CHECK (media_provider IN ('getstream')),
	external_call_type    text NOT NULL DEFAULT 'huriro_voice' CHECK (external_call_type IN ('huriro_voice', 'huriro_video')),
	external_call_cid     text NOT NULL,
	channel_id            uuid,
	message_id            uuid,
	linked_doc_id         uuid,
	linked_issue_id       uuid,
	title                 text NOT NULL DEFAULT '',
	description           text NOT NULL DEFAULT '',
	scheduled_start_at    timestamptz,
	scheduled_end_at      timestamptz,
	timezone              text NOT NULL DEFAULT 'UTC',
	allow_external_guests boolean NOT NULL DEFAULT false,
	waiting_room_enabled  boolean NOT NULL DEFAULT true,
	passcode_hash         text,
	public_code           text,
	is_locked             boolean NOT NULL DEFAULT false,
	host_user_id          uuid REFERENCES users(id) ON DELETE SET NULL,
	started_at            timestamptz,
	ended_at              timestamptz,
	created_by            uuid REFERENCES users(id) ON DELETE SET NULL,
	created_at            timestamptz NOT NULL DEFAULT now(),
	updated_at            timestamptz NOT NULL DEFAULT now(),
	version               int NOT NULL DEFAULT 1,
	UNIQUE (workspace_id, id),
	UNIQUE (workspace_id, external_call_cid),
	UNIQUE (public_code),
	CHECK (scheduled_end_at IS NULL OR scheduled_start_at IS NULL OR scheduled_end_at > scheduled_start_at),
	FOREIGN KEY (workspace_id, channel_id) REFERENCES chat_channels (workspace_id, id) ON DELETE CASCADE,
	FOREIGN KEY (workspace_id, message_id) REFERENCES chat_messages (workspace_id, id) ON DELETE SET NULL,
	FOREIGN KEY (workspace_id, linked_doc_id) REFERENCES doc_pages (workspace_id, id) ON DELETE SET NULL,
	FOREIGN KEY (workspace_id, linked_issue_id) REFERENCES issues (workspace_id, id) ON DELETE SET NULL
);

CREATE INDEX idx_meetings_ws_status_start
	ON meetings (workspace_id, status, scheduled_start_at DESC);
CREATE INDEX idx_meetings_channel_active
	ON meetings (workspace_id, channel_id, started_at DESC)
	WHERE kind = 'huddle' AND status = 'active';
CREATE INDEX idx_meetings_call_cid
	ON meetings (external_call_cid);

CREATE TRIGGER trg_meetings_updated_at
	BEFORE UPDATE ON meetings
	FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------- 4. Meeting participants, waiting room & isolated chat ----------
CREATE TABLE meeting_participants (
	id             uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id   uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	meeting_id     uuid NOT NULL,
	principal_type text NOT NULL CHECK (principal_type IN ('user', 'guest', 'external_email')),
	user_id        uuid REFERENCES users(id) ON DELETE CASCADE,
	guest_name     text,
	guest_email    text,
	role           text NOT NULL DEFAULT 'participant' CHECK (role IN ('host', 'cohost', 'participant')),
	rsvp_status    text NOT NULL DEFAULT 'pending' CHECK (rsvp_status IN ('pending', 'accepted', 'declined', 'tentative')),
	joined_at      timestamptz,
	left_at        timestamptz,
	created_at     timestamptz NOT NULL DEFAULT now(),
	UNIQUE (workspace_id, id),
	FOREIGN KEY (workspace_id, meeting_id) REFERENCES meetings (workspace_id, id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX uq_meeting_participants_user
	ON meeting_participants (workspace_id, meeting_id, user_id)
	WHERE user_id IS NOT NULL;
CREATE UNIQUE INDEX uq_meeting_participants_email
	ON meeting_participants (workspace_id, meeting_id, lower(guest_email))
	WHERE guest_email IS NOT NULL;
CREATE INDEX idx_meeting_participants_active
	ON meeting_participants (workspace_id, meeting_id)
	WHERE joined_at IS NOT NULL AND left_at IS NULL;

CREATE TABLE meeting_guest_requests (
	id               uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id     uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	meeting_id       uuid NOT NULL,
	display_name     text NOT NULL,
	knock_token_hash text NOT NULL,
	status           text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'admitted', 'denied', 'expired')),
	decided_by       uuid REFERENCES users(id) ON DELETE SET NULL,
	decided_at       timestamptz,
	expires_at       timestamptz NOT NULL,
	created_at       timestamptz NOT NULL DEFAULT now(),
	updated_at       timestamptz NOT NULL DEFAULT now(),
	UNIQUE (workspace_id, id),
	UNIQUE (knock_token_hash),
	FOREIGN KEY (workspace_id, meeting_id) REFERENCES meetings (workspace_id, id) ON DELETE CASCADE
);

CREATE INDEX idx_meeting_guest_requests_lobby
	ON meeting_guest_requests (workspace_id, meeting_id, status, created_at ASC);

CREATE TRIGGER trg_meeting_guest_requests_updated_at
	BEFORE UPDATE ON meeting_guest_requests
	FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE meeting_chat_messages (
	id                    uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id          uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	meeting_id            uuid NOT NULL,
	sender_participant_id uuid,
	sender_name           text NOT NULL,
	body_text             text NOT NULL,
	created_at            timestamptz NOT NULL DEFAULT now(),
	UNIQUE (workspace_id, id),
	FOREIGN KEY (workspace_id, meeting_id) REFERENCES meetings (workspace_id, id) ON DELETE CASCADE,
	FOREIGN KEY (workspace_id, sender_participant_id) REFERENCES meeting_participants (workspace_id, id) ON DELETE SET NULL
);

CREATE INDEX idx_meeting_chat_messages_meeting
	ON meeting_chat_messages (workspace_id, meeting_id, created_at ASC);

-- ---------- 5. Participant-minute usage ledger & Cloud add-on subscriptions ----------
CREATE TABLE meeting_usage_ledger (
	id                   uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id         uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	meeting_id           uuid NOT NULL,
	provider_session_id  text NOT NULL,
	participant_key      text NOT NULL,
	media_tier           text NOT NULL CHECK (media_tier IN ('voice', 'video')),
	seconds_consumed     integer NOT NULL CHECK (seconds_consumed >= 0),
	minutes_billed       integer NOT NULL CHECK (minutes_billed >= 0),
	source               text NOT NULL DEFAULT 'webhook' CHECK (source IN ('webhook', 'sweep')),
	billing_period_start timestamptz NOT NULL,
	created_at           timestamptz NOT NULL DEFAULT now(),
	UNIQUE (workspace_id, id),
	UNIQUE (workspace_id, provider_session_id, participant_key),
	FOREIGN KEY (workspace_id, meeting_id) REFERENCES meetings (workspace_id, id) ON DELETE CASCADE
);

CREATE INDEX idx_meeting_usage_ledger_ws_period
	ON meeting_usage_ledger (workspace_id, billing_period_start DESC);

CREATE TABLE billing_addon_subscriptions (
	id                       uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id             uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	addon_tier               text NOT NULL DEFAULT 'none' CHECK (addon_tier IN ('none', 'voice', 'video')),
	status                   text NOT NULL DEFAULT 'inactive' CHECK (status IN ('inactive', 'active', 'past_due', 'canceled')),
	provider                 text NOT NULL DEFAULT 'polar' CHECK (provider IN ('polar', 'irembopay', 'manual')),
	provider_subscription_id text,
	currency                 text NOT NULL DEFAULT 'USD' CHECK (currency IN ('USD', 'RWF')),
	monthly_included_minutes integer NOT NULL DEFAULT 0 CHECK (monthly_included_minutes >= 0),
	period_minutes_used      integer NOT NULL DEFAULT 0 CHECK (period_minutes_used >= 0),
	topup_minutes_balance    integer NOT NULL DEFAULT 0 CHECK (topup_minutes_balance >= 0),
	warned_80_pct_at         timestamptz,
	capped_100_pct_at        timestamptz,
	current_period_start     timestamptz,
	current_period_end       timestamptz,
	cancel_at_period_end     boolean NOT NULL DEFAULT false,
	created_at               timestamptz NOT NULL DEFAULT now(),
	updated_at               timestamptz NOT NULL DEFAULT now(),
	version                  int NOT NULL DEFAULT 1,
	UNIQUE (workspace_id, id),
	UNIQUE (workspace_id)
);

CREATE INDEX idx_billing_addon_subs_provider_sub
	ON billing_addon_subscriptions (provider_subscription_id)
	WHERE provider_subscription_id IS NOT NULL;

CREATE TRIGGER trg_billing_addon_subscriptions_updated_at
	BEFORE UPDATE ON billing_addon_subscriptions
	FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------- 6. Two-way Google Calendar & Microsoft Graph connections ----------
CREATE TABLE calendar_connections (
	id              uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id    uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	provider        text NOT NULL CHECK (provider IN ('google', 'microsoft')),
	account_email   text NOT NULL,
	calendar_id     text NOT NULL DEFAULT 'primary',
	credentials_enc text NOT NULL,
	sync_cursor     text,
	sync_status     text NOT NULL DEFAULT 'active' CHECK (sync_status IN ('active', 'error', 'paused')),
	last_synced_at  timestamptz,
	last_error      text,
	created_at      timestamptz NOT NULL DEFAULT now(),
	updated_at      timestamptz NOT NULL DEFAULT now(),
	version         int NOT NULL DEFAULT 1,
	UNIQUE (workspace_id, id),
	UNIQUE (workspace_id, user_id, provider, account_email)
);

CREATE INDEX idx_calendar_connections_ws_user
	ON calendar_connections (workspace_id, user_id, sync_status);

CREATE TRIGGER trg_calendar_connections_updated_at
	BEFORE UPDATE ON calendar_connections
	FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE calendar_event_mappings (
	id                  uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id        uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	meeting_id          uuid NOT NULL,
	connection_id       uuid NOT NULL,
	external_event_id   text NOT NULL,
	external_etag       text,
	last_pushed_version integer NOT NULL DEFAULT 1,
	last_synced_at      timestamptz NOT NULL DEFAULT now(),
	UNIQUE (workspace_id, id),
	UNIQUE (workspace_id, connection_id, external_event_id),
	UNIQUE (workspace_id, meeting_id, connection_id),
	FOREIGN KEY (workspace_id, meeting_id) REFERENCES meetings (workspace_id, id) ON DELETE CASCADE,
	FOREIGN KEY (workspace_id, connection_id) REFERENCES calendar_connections (workspace_id, id) ON DELETE CASCADE
);

CREATE TABLE calendar_busy_blocks (
	id                uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id      uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	connection_id     uuid NOT NULL,
	user_id           uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	external_event_id text NOT NULL,
	starts_at         timestamptz NOT NULL,
	ends_at           timestamptz NOT NULL,
	summary_redacted  boolean NOT NULL DEFAULT true,
	updated_at        timestamptz NOT NULL DEFAULT now(),
	UNIQUE (workspace_id, id),
	UNIQUE (workspace_id, connection_id, external_event_id),
	CHECK (ends_at > starts_at),
	FOREIGN KEY (workspace_id, connection_id) REFERENCES calendar_connections (workspace_id, id) ON DELETE CASCADE
);

CREATE INDEX idx_calendar_busy_blocks_user_range
	ON calendar_busy_blocks (workspace_id, user_id, starts_at, ends_at);

CREATE TRIGGER trg_calendar_busy_blocks_updated_at
	BEFORE UPDATE ON calendar_busy_blocks
	FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------- 7. System tables (pre-tenant webhook inbox + public /meet/:code lookup) ----------
CREATE TABLE stream_webhook_events (
	provider_event_id text PRIMARY KEY,
	event_type        text NOT NULL,
	workspace_id      uuid REFERENCES workspaces(id) ON DELETE SET NULL,
	payload           jsonb NOT NULL,
	received_at       timestamptz NOT NULL DEFAULT now(),
	processed_at      timestamptz,
	last_error        text
);

CREATE TABLE meeting_public_codes (
	code              text PRIMARY KEY,
	workspace_id      uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	meeting_id        uuid NOT NULL,
	status            text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'active', 'ended', 'canceled')),
	requires_passcode boolean NOT NULL DEFAULT false,
	expires_at        timestamptz,
	FOREIGN KEY (workspace_id, meeting_id) REFERENCES meetings (workspace_id, id) ON DELETE CASCADE
);

-- ---------- 8. Migrate existing chat_huddle_sessions rows into meetings ----------
INSERT INTO meetings (
	id,
	workspace_id,
	kind,
	tier,
	status,
	media_provider,
	external_call_type,
	external_call_cid,
	channel_id,
	message_id,
	title,
	allow_external_guests,
	waiting_room_enabled,
	host_user_id,
	started_at,
	ended_at,
	created_by,
	created_at,
	updated_at,
	version
)
SELECT
	chs.id,
	chs.workspace_id,
	'huddle',
	'voice',
	chs.status,
	'getstream',
	'huriro_voice',
	'huriro_voice:ws_' || replace(chs.workspace_id::text, '-', '') || '_' || replace(chs.id::text, '-', ''),
	chs.channel_id,
	chs.message_id,
	'Channel huddle',
	false,
	false,
	chs.started_by,
	chs.started_at,
	chs.ended_at,
	chs.started_by,
	chs.created_at,
	chs.updated_at,
	chs.version
FROM chat_huddle_sessions chs
ON CONFLICT DO NOTHING;

-- ---------- 9. Narrow SECURITY DEFINER discovery helpers for background workers ----------
CREATE OR REPLACE FUNCTION list_idle_meetings_due(p_cutoff timestamptz)
RETURNS TABLE (workspace_id uuid, meeting_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
	SELECT m.workspace_id, m.id AS meeting_id
	FROM meetings m
	WHERE m.status = 'active'
		AND m.started_at IS NOT NULL
		AND m.started_at <= p_cutoff
		AND NOT EXISTS (
			SELECT 1
			FROM meeting_participants mp
			WHERE mp.workspace_id = m.workspace_id
				AND mp.meeting_id = m.id
				AND mp.joined_at IS NOT NULL
				AND mp.left_at IS NULL
		)
	ORDER BY m.started_at ASC
	LIMIT 500;
$$;

CREATE OR REPLACE FUNCTION list_calendar_connections_for_sync()
RETURNS TABLE (workspace_id uuid, connection_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
	SELECT workspace_id, id AS connection_id
	FROM calendar_connections
	WHERE sync_status = 'active'
	ORDER BY COALESCE(last_synced_at, to_timestamp(0)) ASC
	LIMIT 250;
$$;

CREATE OR REPLACE FUNCTION list_scheduled_meetings_for_reminder(p_window_end timestamptz)
RETURNS TABLE (workspace_id uuid, meeting_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
	SELECT workspace_id, id AS meeting_id
	FROM meetings
	WHERE kind = 'scheduled'
		AND status = 'scheduled'
		AND scheduled_start_at IS NOT NULL
		AND scheduled_start_at > now()
		AND scheduled_start_at <= p_window_end
	ORDER BY scheduled_start_at ASC
	LIMIT 250;
$$;

REVOKE ALL ON FUNCTION list_idle_meetings_due(timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION list_calendar_connections_for_sync() FROM PUBLIC;
REVOKE ALL ON FUNCTION list_scheduled_meetings_for_reminder(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION list_idle_meetings_due(timestamptz) TO huriro_app;
GRANT EXECUTE ON FUNCTION list_calendar_connections_for_sync() TO huriro_app;
GRANT EXECUTE ON FUNCTION list_scheduled_meetings_for_reminder(timestamptz) TO huriro_app;

-- Extend pre-tenant billing workspace resolver to cover add-on subscriptions & pending add-on/topup invoices.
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
				OR (p_subscription_id IS NOT NULL AND (bs.metadata->'pending_invoices') ? p_subscription_id)
			LIMIT 1
		),
		(
			SELECT bas.workspace_id
			FROM public.billing_addon_subscriptions bas
			WHERE p_subscription_id IS NOT NULL AND bas.provider_subscription_id = p_subscription_id
			LIMIT 1
		)
	);
$$;
REVOKE ALL ON FUNCTION resolve_billing_workspace(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION resolve_billing_workspace(text, text) TO huriro_app;

-- ---------- 10. ENABLE + FORCE RLS & tenant_isolation policies ----------
ALTER TABLE meeting_provider_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE meeting_provider_configs FORCE ROW LEVEL SECURITY;
CREATE POLICY meeting_provider_configs_tenant_isolation ON meeting_provider_configs
	USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
	WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

ALTER TABLE meetings ENABLE ROW LEVEL SECURITY;
ALTER TABLE meetings FORCE ROW LEVEL SECURITY;
CREATE POLICY meetings_tenant_isolation ON meetings
	USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
	WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

ALTER TABLE meeting_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE meeting_participants FORCE ROW LEVEL SECURITY;
CREATE POLICY meeting_participants_tenant_isolation ON meeting_participants
	USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
	WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

ALTER TABLE meeting_guest_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE meeting_guest_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY meeting_guest_requests_tenant_isolation ON meeting_guest_requests
	USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
	WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

ALTER TABLE meeting_chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE meeting_chat_messages FORCE ROW LEVEL SECURITY;
CREATE POLICY meeting_chat_messages_tenant_isolation ON meeting_chat_messages
	USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
	WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

ALTER TABLE meeting_usage_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE meeting_usage_ledger FORCE ROW LEVEL SECURITY;
CREATE POLICY meeting_usage_ledger_tenant_isolation ON meeting_usage_ledger
	USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
	WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

ALTER TABLE billing_addon_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE billing_addon_subscriptions FORCE ROW LEVEL SECURITY;
CREATE POLICY billing_addon_subscriptions_tenant_isolation ON billing_addon_subscriptions
	USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
	WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

ALTER TABLE calendar_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE calendar_connections FORCE ROW LEVEL SECURITY;
CREATE POLICY calendar_connections_tenant_isolation ON calendar_connections
	USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
	WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

ALTER TABLE calendar_event_mappings ENABLE ROW LEVEL SECURITY;
ALTER TABLE calendar_event_mappings FORCE ROW LEVEL SECURITY;
CREATE POLICY calendar_event_mappings_tenant_isolation ON calendar_event_mappings
	USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
	WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

ALTER TABLE calendar_busy_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE calendar_busy_blocks FORCE ROW LEVEL SECURITY;
CREATE POLICY calendar_busy_blocks_tenant_isolation ON calendar_busy_blocks
	USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
	WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

-- ---------- 11. Grants ----------
GRANT SELECT, INSERT, UPDATE, DELETE ON
	meeting_provider_configs,
	meetings,
	meeting_participants,
	meeting_guest_requests,
	meeting_chat_messages,
	billing_addon_subscriptions,
	calendar_connections,
	calendar_event_mappings,
	calendar_busy_blocks
TO huriro_app;

-- Append-only metering ledger: no UPDATE/DELETE by app traffic.
GRANT SELECT, INSERT ON meeting_usage_ledger TO huriro_app;

-- System tables read/written via withSystem by api/worker.
GRANT SELECT, INSERT, UPDATE, DELETE ON meeting_public_codes TO huriro_app;
GRANT SELECT, INSERT, UPDATE ON stream_webhook_events TO huriro_app;

GRANT SELECT ON
	meeting_provider_configs,
	meetings,
	meeting_participants,
	meeting_guest_requests,
	meeting_chat_messages,
	meeting_usage_ledger,
	billing_addon_subscriptions,
	calendar_connections,
	calendar_event_mappings,
	calendar_busy_blocks,
	stream_webhook_events,
	meeting_public_codes
TO huriro_maint;

GRANT DELETE ON stream_webhook_events TO huriro_maint;

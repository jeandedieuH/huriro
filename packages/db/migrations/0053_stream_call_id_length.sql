-- 0053_stream_call_id_length.sql — GetStream call IDs must fit Stream's
-- documented 64-character path-parameter limit.
--
-- ADR-0039 originally concatenated `ws_<workspace_uuid_no_dashes>_<meeting_uuid_no_dashes>`,
-- which is 68 characters, so Stream rejected every get-or-create-call request
-- with HTTP 400 before provisioning. The corrected runtime format is the two
-- UUID hex strings concatenated directly (32 + 32 = 64 chars). Calls using the
-- legacy shape could never have been created upstream, so rewriting the stored
-- provider reference is safe and does not orphan an active Stream call.
--
-- Rollback note: the inverse rewrite is
--   external_call_type || ':ws_' || replace(workspace_id::text, '-', '') || '_' || replace(id::text, '-', '')
-- but restoring that shape reintroduces the upstream HTTP 400 failure and is
-- not recommended except as a narrow database-level rollback of this migration.

UPDATE meetings
SET external_call_cid =
	external_call_type || ':' ||
	replace(workspace_id::text, '-', '') ||
	replace(id::text, '-', '')
WHERE external_call_cid =
	external_call_type || ':ws_' ||
	replace(workspace_id::text, '-', '') || '_' ||
	replace(id::text, '-', '');

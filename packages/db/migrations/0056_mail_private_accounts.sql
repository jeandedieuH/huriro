-- 0056_mail_private_accounts.sql — connected mail accounts become owner-scoped.
--
-- Every existing connected account with a known creator is switched to the
-- `private` visibility mode: only its creator (or an explicit ACL grant) can
-- list, read, sync, reconnect, or delete it. New accounts created through
-- /mail/accounts or OAuth default to `private` as well.
--
-- Expand-phase only: no columns change, so old readers keep working (they
-- already understood `config.visibility = 'private'`).
--
-- Rollback note: restore workspace visibility for accounts you want shared
-- again:
--   UPDATE mail_accounts
--   SET config = jsonb_set(config, '{visibility}', '"workspace"', true)
--   WHERE config ->> 'visibility' = 'private';
-- (This cannot distinguish accounts that were already private before 0056.)
-- Search rows removed for private accounts are rebuilt by the normal mail
-- message indexer on the next sync/event replay.

UPDATE mail_accounts
SET config = jsonb_set(config, '{visibility}', '"private"', true)
WHERE created_by IS NOT NULL
	AND COALESCE(config ->> 'visibility', 'workspace') <> 'private';

-- Private-account messages must not stay in the workspace-wide search index.
DELETE FROM search_documents sd
USING mail_messages m, mail_accounts a
WHERE sd.workspace_id = m.workspace_id
	AND sd.entity_type = 'mail_message'
	AND sd.entity_id = m.id
	AND a.workspace_id = m.workspace_id
	AND a.id = m.account_id
	AND COALESCE(a.config ->> 'visibility', 'workspace') = 'private';

-- 0060_mail_reply_to.sql — Persist RFC 5322 Reply-To headers on mail_messages
-- and repair existing conversations whose customer_email was overwritten by
-- the connected account or one of its own sending identities.
--
-- Expand-phase only: adds `mail_messages.reply_to_addrs` with default `[]`.
-- No new tables are added (inherits existing `mail_messages` ENABLE+FORCE RLS).
--
-- Rollback note: drop column `mail_messages.reply_to_addrs`. The data repair
-- only replaces self-owned `customer_email` values with an actual external
-- participant from that conversation's messages, so leaving it intact is safe.

ALTER TABLE mail_messages
	ADD COLUMN IF NOT EXISTS reply_to_addrs jsonb NOT NULL DEFAULT '[]'::jsonb;

-- Idempotent repair: restore customer_email for conversations where it was set
-- to the owning account's address or one of that account's identity addresses,
-- when an external participant exists in the conversation's messages.
UPDATE mail_conversations c
SET customer_email = repaired.external_email
FROM (
	SELECT
		conv.id,
		COALESCE(
			(
				SELECT lower(m.from_addr ->> 'email')
				FROM mail_messages m
				WHERE m.workspace_id = conv.workspace_id
					AND m.conversation_id = conv.id
					AND m.direction = 'inbound'
					AND NULLIF(btrim(m.from_addr ->> 'email'), '') IS NOT NULL
					AND lower(m.from_addr ->> 'email') <> lower(acct.address::text)
					AND NOT EXISTS (
						SELECT 1 FROM mail_identities iden
						WHERE iden.workspace_id = conv.workspace_id
							AND iden.account_id = conv.account_id
							AND lower(iden.address::text) = lower(m.from_addr ->> 'email')
					)
				ORDER BY m.received_at DESC, m.created_at DESC
				LIMIT 1
			),
			(
				SELECT lower(elem ->> 'email')
				FROM mail_messages m
				CROSS JOIN LATERAL jsonb_array_elements(
					CASE WHEN jsonb_typeof(m.to_addrs) = 'array' THEN m.to_addrs ELSE '[]'::jsonb END
				) AS elem
				WHERE m.workspace_id = conv.workspace_id
					AND m.conversation_id = conv.id
					AND NULLIF(btrim(elem ->> 'email'), '') IS NOT NULL
					AND lower(elem ->> 'email') <> lower(acct.address::text)
					AND NOT EXISTS (
						SELECT 1 FROM mail_identities iden
						WHERE iden.workspace_id = conv.workspace_id
							AND iden.account_id = conv.account_id
							AND lower(iden.address::text) = lower(elem ->> 'email')
					)
				ORDER BY m.received_at DESC, m.created_at DESC
				LIMIT 1
			)
		) AS external_email
	FROM mail_conversations conv
	JOIN mail_accounts acct
		ON acct.workspace_id = conv.workspace_id
		AND acct.id = conv.account_id
	WHERE conv.customer_email IS NOT NULL
		AND (
			lower(conv.customer_email::text) = lower(acct.address::text)
			OR EXISTS (
				SELECT 1 FROM mail_identities iden
				WHERE iden.workspace_id = conv.workspace_id
					AND iden.account_id = conv.account_id
					AND lower(iden.address::text) = lower(conv.customer_email::text)
			)
		)
) AS repaired
WHERE c.id = repaired.id
	AND repaired.external_email IS NOT NULL;

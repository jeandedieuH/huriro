-- 0037_enable_whiteboards_flag.sql — Enable the core collaborative whiteboards feature flag by default.
--
-- Rollback note:
--   UPDATE feature_flags SET enabled = false, rollout = 0 WHERE key = 'whiteboards';

UPDATE feature_flags
SET enabled = true, rollout = 100
WHERE key = 'whiteboards';

/**
 * Table classification for the RLS coverage test (§4.2: "no new tenant-scoped
 * table without … an RLS policy, and an entry in the RLS coverage test").
 *
 * Every table in `public` must appear in exactly one list below. Adding a table
 * without classifying it fails CI — that is the entry requirement.
 */

/** Tenant tables: workspace_id column, ENABLE+FORCE RLS, tenant_isolation policy. */
export const TENANT_TABLES = [
	'roles',
	'role_permissions',
	'memberships',
	'invitations',
	'acl_entries',
	'agent_principals',
	'agent_approvals',
	'agent_status_reports',
	'agent_tool_calls',
	'agent_undo_log',
	'agent_api_keys',
	'ai_providers',
	'ai_runs',
	'ai_cache',
	'chunk_embeddings',
	'workspace_seq',
	'change_log',
	'sync_cursors',
	'idempotency_keys',
	'files',
	'realtime_tickets',
	'projects',
	'project_statuses',
	'labels',
	'cycles',
	'task_counters',
	'tasks',
	'task_labels',
	'task_relations',
	'task_comments',
	'saved_views',
	'project_favorites',
	'saved_view_favorites',
	'project_label_links',
	'project_page_links',
	'cycle_daily_snapshots',
	'initiatives',
	'initiative_projects',
	'project_milestones',
	'project_updates',
	'search_documents',
	'notifications',
	'import_jobs',
	'import_mappings',
	'doc_pages', // includes W1 page_kind column (inherits existing doc_pages RLS)
	'doc_state',
	'doc_versions', // includes W1 preview_svg column (inherits existing doc_versions RLS)
	'doc_room_leases',
	'collab_tickets',
	'doc_comments', // includes W2 board comment anchor columns (inherits existing doc_comments RLS)
	'doc_favorites',
	'teamspaces',
	'teamspace_members',
	'doc_synced_blocks',
	'doc_suggestions',
	'doc_verifications',
	'doc_public_shares',
	'doc_databases',
	'doc_database_properties',
	'doc_database_rows',
	'doc_database_cell_values',
	'doc_database_views',
	'chat_channels',
	'chat_channel_members',
	'chat_messages',
	'chat_message_reactions',
	'chat_read_state',
	'chat_thread_read_state',
	'chat_message_attachments',
	'chat_link_previews',
	'chat_message_link_previews',
	'workspace_emojis',
	'chat_drafts',
	'chat_scheduled_messages',
	'chat_saved_items',
	'chat_sidebar_sections',
	'chat_sidebar_section_items',
	'chat_channel_bookmarks',
	'chat_pinned_messages',
	'user_workspace_profiles',
	'user_availability_windows',
	'user_groups',
	'user_group_members',
	'chat_polls',
	'chat_poll_votes',
	'file_transcripts',
	'chat_huddle_sessions',
	'notification_preferences',
	'notification_delivery_log',
	'web_push_subscriptions',
	'webhook_endpoints',
	'webhook_deliveries',
	'github_installations',
	'task_github_links',
	'mail_inboxes',
	'mail_accounts',
	'mail_identities',
	'mail_conversations',
	'mail_messages',
	'mail_conversation_events',
	'mail_conversation_comments',
	'mail_drafts',
	'mail_conversation_tasks',
	'mail_conversation_docs',
	'mail_message_attachments',
	'contact_organizations',
	'contacts',
	'mail_tags',
	'mail_conversation_tags',
	'mail_templates',
	'mail_macros',
	'mail_sla_policies',
	'mail_inbox_routing_state',
	'mobile_push_tokens',
	'billing_subscriptions',
	'billing_addon_subscriptions',
	'billing_ai_subscriptions',
	'billing_payment_intents',
	'billing_payment_audit',
	'billing_usage_snapshots',
	'ai_credit_ledger',
	'ai_member_credit_caps',
	'meeting_provider_configs',
	'meetings',
	'meeting_participants',
	'meeting_guest_requests',
	'meeting_chat_messages',
	'meeting_usage_ledger',
	'calendar_connections',
	'calendar_event_mappings',
	'calendar_busy_blocks',
	'workspace_exports',
	'retention_holds',
	'sso_providers',
	'scim_tokens',
	'ai_assistant_threads',
	'ai_assistant_messages',
	'entity_links',
	'whiteboard_vote_sessions',
	'whiteboard_votes',
	'automation_rules',
	'automation_runs',
	'automation_run_steps'
] as const

/**
 * Instance-level tables that still carry RLS (scoped visibility, not tenant
 * isolation): users (self + co-members), workspaces (member-visible),
 * audit_log (tenant rows scoped; NULL-workspace rows are maint-only).
 */
export const INSTANCE_RLS_TABLES = ['users', 'workspaces', 'audit_log'] as const

/**
 * System tables: no tenant RLS by design — internal plumbing never exposed over
 * the API (outbox, processed_events) or instance config (flags, settings,
 * migration bookkeeping). Workers read them cross-tenant BEFORE a workspace
 * context exists; huriro_maint owns their lifecycle.
 */
export const SYSTEM_TABLES = [
	'outbox',
	'processed_events',
	'feature_flags',
	'feature_flag_overrides',
	'instance_settings',
	'huriro_bootstrap',
	'schema_migrations',
	'github_webhook_events',
	'embedding_models',
	'billing_webhook_events',
	'stream_webhook_events',
	'meeting_public_codes',
	'platform_admins',
	'platform_admin_step_ups',
	'platform_admin_invites'
] as const

export type TableClass = 'tenant' | 'instance_rls' | 'system'

export function classifyTable(name: string): TableClass | null {
	if ((TENANT_TABLES as readonly string[]).includes(name)) return 'tenant'
	if ((INSTANCE_RLS_TABLES as readonly string[]).includes(name)) return 'instance_rls'
	if ((SYSTEM_TABLES as readonly string[]).includes(name)) return 'system'
	return null
}

import { describe, expect, test } from 'bun:test'
import { formatSnapshotAsCsv, formatSnapshotAsEmlBundle } from './service'

describe('Governance M12 compliance exports (§8.5)', () => {
	test('formatSnapshotAsCsv escapes quotes and includes scoped entities', () => {
		const csv = formatSnapshotAsCsv({
			workspace: null,
			members: [],
			projects: [],
			issues: [{ id: 'i1', title: 'Fix "SSO" bug', createdAt: '2026-12-01T00:00:00Z' }],
			docPages: [{ id: 'd1', title: 'Security Policy', createdAt: '2026-12-01T00:00:00Z' }],
			chatChannels: [],
			chatMessages: [],
			mailConversations: [{ id: 'm1', subject: 'Audit request', createdAt: '2026-12-01T00:00:00Z' }],
			mailMessages: [],
			auditSummary: []
		})
		expect(csv).toContain('section,id,title_or_subject,created_at')
		expect(csv).toContain('doc_page,"d1","Security Policy"')
		expect(csv).toContain('issue,"i1","Fix ""SSO"" bug"')
		expect(csv).toContain('mail_conversation,"m1","Audit request"')
	})

	test('formatSnapshotAsEmlBundle formats RFC 5322 messages', () => {
		const eml = formatSnapshotAsEmlBundle({
			workspace: null,
			members: [],
			projects: [],
			issues: [],
			docPages: [],
			chatChannels: [],
			chatMessages: [],
			mailConversations: [],
			mailMessages: [
				{
					id: 'msg-1',
					fromAddr: { email: 'customer@example.com' },
					toAddrs: [{ email: 'support@acme.com' }],
					subject: 'Compliance Inquiry',
					bodyText: 'Hello team',
					sentAt: '2026-12-01T10:00:00Z'
				}
			],
			auditSummary: []
		})
		expect(eml).toContain('From: customer@example.com')
		expect(eml).toContain('To: support@acme.com')
		expect(eml).toContain('Subject: Compliance Inquiry')
		expect(eml).toContain('Hello team')
	})
})

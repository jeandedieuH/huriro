import { describe, expect, test } from 'bun:test'
import { parseSearchQuery } from './search-query'

describe('parseSearchQuery', () => {
	test('detects leading > actions mode', () => {
		const q = parseSearchQuery('  > create task  ')
		expect(q.mode).toBe('actions')
		expect(q.freeText).toBe('create task')
	})

	test('extracts exact task key and typed operators', () => {
		const q = parseSearchQuery('in:eng is:open @alice label:"bug fix" priority:high type:task ENG-142 retry')
		expect(q.mode).toBe('all')
		expect(q.projectKey).toBe('ENG')
		expect(q.state).toBe('open')
		expect(q.assigneeHandle).toBe('alice')
		expect(q.labels).toEqual(['bug fix'])
		expect(q.priority).toBe(3)
		expect(q.entityType).toBe('task')
		expect(q.taskIdentifier).toEqual({ projectKey: 'ENG', number: 142 })
		expect(q.freeText).toBe('ENG-142 retry')
	})

	test('handles empty input safely', () => {
		const q = parseSearchQuery('   ')
		expect(q.mode).toBe('all')
		expect(q.freeText).toBe('')
		expect(q.taskIdentifier).toBeNull()
	})

	test('normalizes type:doc and type:doc_page to doc_page', () => {
		expect(parseSearchQuery('type:doc architecture').entityType).toBe('doc_page')
		expect(parseSearchQuery('type:doc_page runbook').entityType).toBe('doc_page')
	})

	test('supports #channel and type:message / type:chat operators', () => {
		const q = parseSearchQuery('#engineering type:chat outage')
		expect(q.channelName).toBe('engineering')
		expect(q.entityType).toBe('message')
		expect(q.freeText).toBe('outage')
		expect(parseSearchQuery('type:message hello').entityType).toBe('message')
	})
})

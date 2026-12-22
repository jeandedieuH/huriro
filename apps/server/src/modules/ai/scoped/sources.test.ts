import { describe, expect, test } from 'bun:test'
import { latestWindow, mailMessageWindow } from './sources'

describe('scoped evidence windows', () => {
	test('task/doc style recency window keeps newest items in chronological order', () => {
		const comments = Array.from({ length: 13 }, (_, i) => `comment-${i + 1}`)
		const window = latestWindow(comments, 12)
		expect(window.omitted).toBe(1)
		expect(window.items).toHaveLength(12)
		expect(window.items[0]).toBe('comment-2')
		expect(window.items.at(-1)).toBe('comment-13')
	})

	test('mail window keeps the first message plus the newest messages', () => {
		const messages = Array.from({ length: 31 }, (_, i) => `message-${i + 1}`)
		const window = mailMessageWindow(messages, 30)
		expect(window.omitted).toBe(1)
		expect(window.items).toHaveLength(30)
		expect(window.items[0]).toBe('message-1')
		expect(window.items[1]).toBe('message-3')
		expect(window.items.at(-1)).toBe('message-31')
		// Deterministic chronological ordering for prompt snapshots.
		expect(window.items).not.toContain('message-2')
	})

	test('windows below the cap are unchanged', () => {
		expect(latestWindow(['a', 'b'], 5)).toEqual({ items: ['a', 'b'], omitted: 0 })
		expect(mailMessageWindow(['a', 'b'], 5)).toEqual({ items: ['a', 'b'], omitted: 0 })
	})
})

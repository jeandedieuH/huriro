import { beforeEach, describe, expect, it } from 'vitest'
import {
	getStoredActiveWorkspaceId,
	resolveActiveWorkspaceId,
	setStoredActiveWorkspaceId
} from './active-workspace'

describe('active workspace resolution', () => {
	beforeEach(() => {
		window.localStorage.clear()
	})

	it('falls back to the first workspace when nothing is stored', () => {
		expect(resolveActiveWorkspaceId([{ id: 'ws-1' }, { id: 'ws-2' }])).toBe('ws-1')
	})

	it('returns null for an empty membership list', () => {
		expect(resolveActiveWorkspaceId([])).toBeNull()
	})

	it('honours the stored selection when it is still a valid membership', () => {
		setStoredActiveWorkspaceId('ws-2')
		expect(resolveActiveWorkspaceId([{ id: 'ws-1' }, { id: 'ws-2' }])).toBe('ws-2')
	})

	it('ignores a stored id the user no longer belongs to (cross-account safety)', () => {
		setStoredActiveWorkspaceId('ws-other-account')
		expect(resolveActiveWorkspaceId([{ id: 'ws-1' }])).toBe('ws-1')
	})

	it('round-trips the stored id through localStorage', () => {
		expect(getStoredActiveWorkspaceId()).toBeNull()
		setStoredActiveWorkspaceId('ws-9')
		expect(getStoredActiveWorkspaceId()).toBe('ws-9')
	})
})

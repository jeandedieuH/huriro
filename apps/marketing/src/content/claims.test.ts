import { describe, expect, it } from 'vitest'
import { getClaim } from './claims'

describe('claims register', () => {
	it('returns null for unverified claims — nothing renders unmeasured', () => {
		expect(getClaim('local-write-frame')).toBeNull()
		expect(getClaim('sync-cross-device')).toBeNull()
		expect(getClaim('selfhost-install')).toBeNull()
	})

	it('returns null for unknown ids', () => {
		expect(getClaim('does-not-exist')).toBeNull()
	})
})

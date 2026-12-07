import { describe, expect, it } from 'vitest'
import { parseFeatureFlagsResponse } from './sync-bootstrap'

describe('parseFeatureFlagsResponse', () => {
	it('parses the server keyed flag map into booleans', () => {
		expect(
			parseFeatureFlagsResponse({
				whiteboards: { enabled: true, rollout: 100 },
				whiteboards_ai: { enabled: false, rollout: 0 }
			})
		).toEqual({
			whiteboards: true,
			whiteboards_ai: false
		})
	})

	it('parses flat boolean maps and legacy flags arrays', () => {
		expect(parseFeatureFlagsResponse({ whiteboards: true, other: false })).toEqual({
			whiteboards: true,
			other: false
		})
		expect(
			parseFeatureFlagsResponse({
				flags: [
					{ key: 'whiteboards', enabled: true },
					{ key: 'whiteboards_import', enabled: false }
				]
			})
		).toEqual({
			whiteboards: true,
			whiteboards_import: false
		})
	})

	it('returns an empty map for empty, null, or undefined inputs', () => {
		expect(parseFeatureFlagsResponse(null)).toEqual({})
		expect(parseFeatureFlagsResponse(undefined)).toEqual({})
		expect(parseFeatureFlagsResponse({})).toEqual({})
		expect(parseFeatureFlagsResponse('invalid')).toEqual({})
	})
})

import { describe, expect, test } from 'bun:test'
import {
	availableProjectLabelIds,
	canKeepOrSetEstimate,
	canScheduleCycle,
	computeBlockedTaskIds,
	computeProgress,
	defaultProjectFeatures,
	ESTIMATE_POINTS,
	isDraftCycle,
	isTaskOverdue,
	isValidEstimateForPreset,
	normalizeProjectFeatures
} from './project-rules'

describe('project feature defaults (T2.1/T2.3)', () => {
	test('new projects enable core tools; extras stay opt-in', () => {
		const features = defaultProjectFeatures({ existing: false })
		expect(features).toEqual({
			overview: true,
			tasks: true,
			views: true,
			pages: true,
			cycles: false,
			modules: false,
			milestones: false,
			intake: false,
			updates: false
		})
	})

	test('existing projects mirror legacy flags and existing planning data', () => {
		const features = defaultProjectFeatures({
			existing: true,
			triageEnabled: true,
			cycleEnabled: false,
			hasMilestones: true,
			hasUpdates: false
		})
		expect(features.intake).toBe(true)
		expect(features.cycles).toBe(false)
		expect(features.milestones).toBe(true)
		expect(features.updates).toBe(false)
		expect(features.overview && features.tasks && features.views && features.pages).toBe(true)
	})

	test('patch merge ignores unknown keys and never disables core tools', () => {
		const base = defaultProjectFeatures({ existing: false })
		const merged = normalizeProjectFeatures(
			{ cycles: true, overview: false, tasks: false, bogus: true },
			base
		)
		expect(merged.cycles).toBe(true)
		expect(merged.overview).toBe(true)
		expect(merged.tasks).toBe(true)
		expect((merged as unknown as Record<string, unknown>)['bogus']).toBeUndefined()
	})
})

describe('estimate presets (T2.3)', () => {
	test('numeric accepts any bounded number, points accepts the point scale only', () => {
		expect(isValidEstimateForPreset('numeric', 0)).toBe(true)
		expect(isValidEstimateForPreset('numeric', 12.5)).toBe(true)
		expect(isValidEstimateForPreset('numeric', -1)).toBe(false)
		expect(isValidEstimateForPreset('numeric', 10000)).toBe(false)
		for (const point of ESTIMATE_POINTS) expect(isValidEstimateForPreset('points', point)).toBe(true)
		expect(isValidEstimateForPreset('points', 4)).toBe(false)
		expect(isValidEstimateForPreset('points', null)).toBe(true)
		expect(isValidEstimateForPreset('none', 3)).toBe(false)
		expect(isValidEstimateForPreset('none', null)).toBe(true)
	})

	test('existing values are preserved even when the preset no longer allows them', () => {
		expect(canKeepOrSetEstimate('none', 3, 3)).toBe(true)
		expect(canKeepOrSetEstimate('none', 2, 3)).toBe(false)
		expect(canKeepOrSetEstimate('points', 4, 4)).toBe(true)
		expect(canKeepOrSetEstimate('points', 4, 3)).toBe(false)
	})
})

describe('overview counting rules (T2.4)', () => {
	test('cancelled work is excluded from the denominator and empty scope yields null', () => {
		const empty = computeProgress({
			total: 0,
			completed: 0,
			cancelled: 0,
			totalEstimate: 0,
			completedEstimate: 0,
			unestimated: 0
		})
		expect(empty.percentCompleted).toBeNull()
		expect(empty.estimatePercent).toBeNull()
		const progress = computeProgress({
			total: 4,
			completed: 1,
			cancelled: 1,
			totalEstimate: 10,
			completedEstimate: 5,
			unestimated: 1
		})
		expect(progress.denominator).toBe(3)
		expect(progress.open).toBe(2)
		expect(progress.percentCompleted).toBe(33)
		expect(progress.estimatePercent).toBe(50)
	})

	test('overdue compares local date strings and ignores closed tasks', () => {
		expect(isTaskOverdue({ dueDate: '2026-01-01', closedAt: null }, '2026-01-02')).toBe(true)
		expect(isTaskOverdue({ dueDate: '2026-01-02', closedAt: null }, '2026-01-02')).toBe(false)
		expect(isTaskOverdue({ dueDate: '2026-01-01', closedAt: '2025-12-31T00:00:00Z' }, '2026-01-02')).toBe(
			false
		)
		expect(isTaskOverdue({ dueDate: null, closedAt: null }, '2026-01-02')).toBe(false)
	})

	test('blocked means an open task blocked by another open task', () => {
		const category = new Map<string, 'started' | 'completed' | 'backlog'>([
			['s-started', 'started'],
			['s-done', 'completed'],
			['s-backlog', 'backlog']
		])
		const tasks = [
			{ id: 't1', statusId: 's-started', deletedAt: null },
			{ id: 't2', statusId: 's-backlog', deletedAt: null },
			{ id: 't3', statusId: 's-done', deletedAt: null }
		]
		const relations = [
			{ sourceTaskId: 't1', targetTaskId: 't2', kind: 'blocks' as const },
			{ sourceTaskId: 't3', targetTaskId: 't1', kind: 'blocks' as const },
			{ sourceTaskId: 't1', targetTaskId: 't2', kind: 'relates_to' as const }
		]
		const blocked = computeBlockedTaskIds(tasks, category, relations)
		expect(blocked.has('t2')).toBe(true)
		// t3 is completed so it does not block t1.
		expect(blocked.has('t1')).toBe(false)
	})
})

describe('cycle draft and label availability rules (T2.3/T2.6)', () => {
	test('drafts are undated or explicitly draft; scheduling requires a valid window', () => {
		expect(isDraftCycle({ isDraft: true, startsAt: '2026-01-01', endsAt: '2026-01-14' })).toBe(true)
		expect(isDraftCycle({ isDraft: false, startsAt: null, endsAt: null })).toBe(true)
		expect(isDraftCycle({ isDraft: false, startsAt: '2026-01-01', endsAt: '2026-01-14' })).toBe(false)
		expect(canScheduleCycle({ startsAt: '2026-01-01', endsAt: '2026-01-14' })).toBe(true)
		expect(canScheduleCycle({ startsAt: '2026-01-14', endsAt: '2026-01-01' })).toBe(false)
		expect(canScheduleCycle({ startsAt: null, endsAt: '2026-01-14' })).toBe(false)
	})

	test('unrestricted projects allow all labels; restricted allow only linked ids', () => {
		expect([...availableProjectLabelIds({ labelsRestricted: false }, [], ['a', 'b'])]).toEqual(['a', 'b'])
		expect([...availableProjectLabelIds({ labelsRestricted: true }, ['a'], ['a', 'b'])]).toEqual(['a'])
	})
})

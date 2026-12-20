import { describe, expect, it } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
	buildRollbackWarning,
	canInstallUpdateNow,
	createRollbackGuardStore,
	DEFAULT_RELEASES_URL,
	INITIAL_ROLLBACK_GUARD_STATE,
	isAllowedReleaseUrl,
	recordAppLaunch,
	recordCleanShutdown,
	recordLaunchStabilized,
	recordPendingUpdateInstall,
	resolveUpdateFeedConfig,
	resolveUpdaterChannelOptions,
	shouldBlockAutoUpdate
} from './updater-policy'

describe('resolveUpdateFeedConfig', () => {
	it('disables updates in dev when no custom feed URL is set', () => {
		expect(resolveUpdateFeedConfig({ channel: 'stable', isPackaged: false })).toEqual({ enabled: false })
	})

	it('defaults packaged builds to GitHub Releases', () => {
		expect(resolveUpdateFeedConfig({ channel: 'stable', isPackaged: true })).toEqual({
			enabled: true,
			provider: 'github',
			owner: 'jeandedieuH',
			repo: 'huriro',
			channel: 'stable'
		})
	})

	it('accepts custom HTTPS generic feeds and rejects non-HTTPS or credentialed URLs', () => {
		expect(
			resolveUpdateFeedConfig({
				updateUrl: 'https://updates.example.com/desktop/',
				channel: 'beta',
				isPackaged: false
			})
		).toEqual({
			enabled: true,
			provider: 'generic',
			url: 'https://updates.example.com/desktop/',
			channel: 'beta'
		})
		expect(
			resolveUpdateFeedConfig({
				updateUrl: 'http://updates.example.com/desktop/',
				channel: 'stable',
				isPackaged: true
			})
		).toEqual({ enabled: false })
		expect(
			resolveUpdateFeedConfig({
				updateUrl: 'https://user:pass@updates.example.com/desktop/',
				channel: 'stable',
				isPackaged: true
			})
		).toEqual({ enabled: false })
		expect(
			resolveUpdateFeedConfig({
				updateUrl: 'not-a-url',
				channel: 'stable',
				isPackaged: true
			})
		).toEqual({ enabled: false })
	})
})

describe('resolveUpdaterChannelOptions', () => {
	it('maps stable and beta channels properly', () => {
		expect(resolveUpdaterChannelOptions('stable')).toEqual({
			channel: 'latest',
			allowPrerelease: false
		})
		expect(resolveUpdaterChannelOptions('beta')).toEqual({
			channel: 'beta',
			allowPrerelease: true
		})
	})
})

describe('canInstallUpdateNow', () => {
	it('allows restart only when update is ready and no call is active', () => {
		expect(canInstallUpdateNow({ status: 'ready', isCallActive: false })).toBe(true)
		expect(canInstallUpdateNow({ status: 'ready', isCallActive: true })).toBe(false)
		expect(canInstallUpdateNow({ status: 'downloading', isCallActive: false })).toBe(false)
		expect(canInstallUpdateNow({ status: 'idle', isCallActive: false })).toBe(false)
	})
})

describe('isAllowedReleaseUrl', () => {
	it('permits canonical GitHub release URLs and configured feed origin', () => {
		expect(isAllowedReleaseUrl(DEFAULT_RELEASES_URL)).toBe(true)
		expect(isAllowedReleaseUrl(`${DEFAULT_RELEASES_URL}/tag/desktop-v1.2.2`)).toBe(true)
		expect(
			isAllowedReleaseUrl('https://updates.example.com/releases/1.2.2', 'https://updates.example.com/feed/')
		).toBe(true)
	})

	it('rejects unrelated origins, non-HTTPS, and embedded credentials', () => {
		expect(isAllowedReleaseUrl('https://evil.example/releases')).toBe(false)
		expect(isAllowedReleaseUrl('http://github.com/jeandedieuH/huriro/releases')).toBe(false)
		expect(isAllowedReleaseUrl('javascript:alert(1)')).toBe(false)
		expect(isAllowedReleaseUrl('https://user:pass@github.com/jeandedieuH/huriro/releases')).toBe(false)
	})
})

describe('crash-loop rollback guard state machine', () => {
	it('blocks an update after two consecutive early crashes and points to last known good release', () => {
		let state = recordAppLaunch(INITIAL_ROLLBACK_GUARD_STATE, '1.2.2')
		state = recordLaunchStabilized(state, '1.2.2')
		expect(state.lastKnownGoodVersion).toBe('1.2.2')
		expect(state.pendingUpdateVersion).toBeNull()

		state = recordPendingUpdateInstall(state, '1.2.3')
		expect(state.pendingUpdateVersion).toBe('1.2.3')

		// First launch of 1.2.3 starts uncleanly (crash #1 simulated by next launch while cleanShutdown=false)
		state = recordAppLaunch(state, '1.2.3')
		expect(state.consecutiveEarlyCrashes).toBe(0)
		expect(state.blockedVersion).toBeNull()

		state = recordAppLaunch(state, '1.2.3')
		expect(state.consecutiveEarlyCrashes).toBe(1)
		expect(state.blockedVersion).toBeNull()

		state = recordAppLaunch(state, '1.2.3')
		expect(state.consecutiveEarlyCrashes).toBe(2)
		expect(state.blockedVersion).toBe('1.2.3')
		expect(shouldBlockAutoUpdate(state, '1.2.3')).toBe(true)
		expect(shouldBlockAutoUpdate(state, '1.2.4')).toBe(false)

		const warning = buildRollbackWarning(state)
		expect(warning).toEqual({
			blockedVersion: '1.2.3',
			previousReleaseUrl: `${DEFAULT_RELEASES_URL}/tag/desktop-v1.2.2`,
			consecutiveEarlyCrashes: 2
		})
	})

	it('does not count clean shutdowns within the stabilization window as crashes', () => {
		let state = recordLaunchStabilized(INITIAL_ROLLBACK_GUARD_STATE, '1.2.2')
		state = recordPendingUpdateInstall(state, '1.2.3')
		state = recordAppLaunch(state, '1.2.3')
		state = recordCleanShutdown(state)
		state = recordAppLaunch(state, '1.2.3')
		expect(state.consecutiveEarlyCrashes).toBe(0)
		expect(state.blockedVersion).toBeNull()
	})

	it('persists atomically and recovers safely from corrupt JSON', () => {
		const dir = mkdtempSync(join(tmpdir(), 'huriro-update-guard-'))
		try {
			const filePath = join(dir, 'update-guard.json')
			const store = createRollbackGuardStore(filePath)
			expect(store.get()).toEqual(INITIAL_ROLLBACK_GUARD_STATE)

			const next = recordLaunchStabilized(INITIAL_ROLLBACK_GUARD_STATE, '1.2.2')
			store.set(next)

			const reloaded = createRollbackGuardStore(filePath)
			expect(reloaded.get()).toEqual(next)

			writeFileSync(filePath, '{corrupt json', 'utf8')
			const recovered = createRollbackGuardStore(filePath)
			expect(recovered.get()).toEqual(INITIAL_ROLLBACK_GUARD_STATE)
		} finally {
			rmSync(dir, { recursive: true, force: true })
		}
	})
})

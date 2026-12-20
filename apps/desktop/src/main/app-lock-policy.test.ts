import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
	createAppLockController,
	createAppLockPassphraseStore,
	redactNotificationWhenLocked
} from './app-lock-policy'

let dir: string

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'huriro-lock-'))
})

afterEach(() => {
	rmSync(dir, { recursive: true, force: true })
})

describe('createAppLockPassphraseStore', () => {
	it('hashes passphrases with scrypt and never writes plaintext to disk', () => {
		const path = join(dir, 'app-lock.json')
		const store = createAppLockPassphraseStore(path)
		expect(store.hasPassphrase()).toBe(false)

		store.setPassphrase('hunter2!')
		expect(store.hasPassphrase()).toBe(true)
		expect(readFileSync(path, 'utf8')).not.toContain('hunter2!')
		expect(store.verify('hunter2!')).toBe(true)
		expect(store.verify('wrong')).toBe(false)

		const reloaded = createAppLockPassphraseStore(path)
		expect(reloaded.verify('hunter2!')).toBe(true)

		reloaded.clearPassphrase()
		expect(reloaded.hasPassphrase()).toBe(false)
	})
})

describe('createAppLockController & redactNotificationWhenLocked', () => {
	it('blocks enabling when neither biometric nor passphrase is configured', () => {
		const store = createAppLockPassphraseStore(join(dir, 'app-lock.json'))
		const controller = createAppLockController({
			enabled: false,
			timeoutMinutes: 5,
			enforcedByPolicy: false,
			availableMethod: 'none',
			passphraseStore: store,
			onStateChange: () => {}
		})

		expect(controller.canEnable()).toBe(false)
		controller.updateConfig({ enabled: true, timeoutMinutes: 5, enforcedByPolicy: false })
		expect(controller.getState().enabled).toBe(false)
		expect(controller.getState().error).toBeDefined()
	})

	it('locks on idle threshold or screen lock and unlocks via biometric or passphrase', async () => {
		const store = createAppLockPassphraseStore(join(dir, 'app-lock.json'))
		store.setPassphrase('123456')
		const transitions: boolean[] = []

		const controller = createAppLockController({
			enabled: true,
			timeoutMinutes: 5,
			enforcedByPolicy: false,
			availableMethod: 'touch-id',
			passphraseStore: store,
			onStateChange: (state) => transitions.push(state.locked)
		})

		controller.handleIdleSeconds(299)
		expect(controller.getState().locked).toBe(false)

		controller.handleIdleSeconds(300)
		expect(controller.getState().locked).toBe(true)

		expect(controller.unlockWithPassphrase('bad').locked).toBe(true)
		expect(controller.unlockWithPassphrase('123456').locked).toBe(false)

		controller.handleScreenLock()
		expect(controller.getState().locked).toBe(true)
		await controller.unlockWithBiometric(async () => false)
		expect(controller.getState().locked).toBe(true)
		await controller.unlockWithBiometric(async () => true)
		expect(controller.getState().locked).toBe(false)
		expect(transitions.length).toBeGreaterThanOrEqual(4)
	})

	it('redacts notification previews and disables actions/replies while locked', () => {
		const input = {
			title: 'Direct Message',
			body: 'Confidential contract terms',
			hasReply: true,
			actions: [{ id: 'approve', label: 'Approve', destructive: true }]
		}
		expect(redactNotificationWhenLocked(input, false)).toEqual(input)
		expect(redactNotificationWhenLocked(input, true)).toEqual({
			title: 'Direct Message',
			body: 'Unlock Huriro to view notification',
			hasReply: false,
			actions: []
		})
	})
})

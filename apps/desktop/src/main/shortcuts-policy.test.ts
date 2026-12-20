import { describe, expect, it } from 'bun:test'
import { type CallMuteAction, createCallMuteShortcutController } from './shortcuts-policy'

function createFakeDriver(options: { readonly allow?: boolean } = {}) {
	const registered = new Map<string, () => void>()
	const calls: Array<{ readonly op: 'register' | 'unregister'; readonly accel: string }> = []
	return {
		registered,
		calls,
		driver: {
			register(accel: string, cb: () => void) {
				calls.push({ op: 'register', accel })
				if (options.allow === false) return false
				registered.set(accel, cb)
				return true
			},
			unregister(accel: string) {
				calls.push({ op: 'unregister', accel })
				registered.delete(accel)
			}
		}
	}
}

describe('createCallMuteShortcutController', () => {
	it('registers only while a call is active and unregisters immediately when the call ends', () => {
		const fake = createFakeDriver()
		const actions: CallMuteAction[] = []
		const ctrl = createCallMuteShortcutController({
			driver: fake.driver,
			onAction: (action) => actions.push(action)
		})

		expect(ctrl.sync({ enabled: true, shortcut: 'CommandOrControl+Shift+M', mode: 'toggle' })).toEqual({
			registered: false
		})
		expect(fake.registered.size).toBe(0)

		expect(ctrl.setCallActive(true)).toEqual({ registered: true })
		expect(fake.registered.has('CommandOrControl+Shift+M')).toBe(true)

		fake.registered.get('CommandOrControl+Shift+M')?.()
		expect(actions).toEqual(['toggle-mute'])

		expect(ctrl.setCallActive(false)).toEqual({ registered: false })
		expect(fake.registered.size).toBe(0)
	})

	it('rejects invalid accelerators and reports OS registration conflicts', () => {
		const conflict = createFakeDriver({ allow: false })
		const ctrl = createCallMuteShortcutController({
			driver: conflict.driver,
			onAction: () => {}
		})

		expect(ctrl.sync({ enabled: true, shortcut: 'M', mode: 'toggle' }).error).toContain('modifier')
		ctrl.setCallActive(true)
		const status = ctrl.sync({ enabled: true, shortcut: 'CommandOrControl+Shift+M', mode: 'toggle' })
		expect(status.registered).toBe(false)
		expect(status.error).toContain('CommandOrControl+Shift+M')
	})

	it('supports push-to-talk unmute/release timer and cancels cleanly when call ends', () => {
		const fake = createFakeDriver()
		const actions: CallMuteAction[] = []
		let pendingTimer: (() => void) | null = null
		const ctrl = createCallMuteShortcutController({
			driver: fake.driver,
			onAction: (action) => actions.push(action),
			pttReleaseMs: 400,
			setTimeoutFn: (fn) => {
				pendingTimer = fn
				return 1 as unknown as ReturnType<typeof setTimeout>
			},
			clearTimeoutFn: () => {
				pendingTimer = null
			}
		})

		ctrl.sync({ enabled: true, shortcut: 'CommandOrControl+Shift+M', mode: 'push-to-talk' })
		ctrl.setCallActive(true)
		const trigger = fake.registered.get('CommandOrControl+Shift+M')
		expect(trigger).toBeDefined()

		trigger?.()
		trigger?.()
		expect(actions).toEqual(['unmute'])
		expect(pendingTimer).not.toBeNull()

		const fire = pendingTimer as unknown as (() => void) | null
		fire?.()
		expect(actions).toEqual(['unmute', 'mute'])

		trigger?.()
		ctrl.setCallActive(false)
		expect(pendingTimer).toBeNull()
		expect(actions).toEqual(['unmute', 'mute', 'unmute'])
	})
})

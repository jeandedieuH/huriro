import { describe, expect, test } from 'bun:test'
import type { Sql } from '@huriro/db'
import { canCreateWorkspace, getWorkspaceCreationPolicy, WORKSPACE_CREATION_SETTING_KEY } from './service'

/**
 * Policy resolution is pure SQL reads, so a tiny tagged-template stub over
 * instance_settings state pins the truth table: default/open/restricted x
 * admin/non-admin.
 */
function createSettingsTx(settings: Record<string, unknown>): Sql {
	const txFn = async (strings: TemplateStringsArray, ...values: unknown[]): Promise<unknown[]> => {
		const query = strings.join(' ? ').replace(/\s+/g, ' ').trim()
		if (query.startsWith('SELECT value FROM instance_settings')) {
			const key = String(values[0])
			return key in settings ? [{ value: settings[key] }] : []
		}
		throw new Error(`unexpected query in settings stub: ${query}`)
	}
	return Object.assign(txFn, { json: (v: unknown) => v }) as unknown as Sql
}

describe('workspace creation policy', () => {
	test('defaults to open when the setting row is absent', async () => {
		const tx = createSettingsTx({})
		expect(await getWorkspaceCreationPolicy(tx)).toBe('open')
		expect(await canCreateWorkspace(tx, 'any-user')).toBe(true)
	})

	test('open policy allows any authenticated user', async () => {
		const tx = createSettingsTx({ [WORKSPACE_CREATION_SETTING_KEY]: 'open' })
		expect(await canCreateWorkspace(tx, 'random-user')).toBe(true)
	})

	test('restricted policy allows only the instance admin', async () => {
		const tx = createSettingsTx({
			[WORKSPACE_CREATION_SETTING_KEY]: 'restricted',
			instance_admin_user_id: 'admin-1'
		})
		expect(await getWorkspaceCreationPolicy(tx)).toBe('restricted')
		expect(await canCreateWorkspace(tx, 'admin-1')).toBe(true)
		expect(await canCreateWorkspace(tx, 'member-2')).toBe(false)
	})

	test('restricted policy with no instance admin denies everyone', async () => {
		const tx = createSettingsTx({ [WORKSPACE_CREATION_SETTING_KEY]: 'restricted' })
		expect(await canCreateWorkspace(tx, 'admin-1')).toBe(false)
	})

	test('unknown values fall back to open rather than silently locking the instance', async () => {
		const tx = createSettingsTx({ [WORKSPACE_CREATION_SETTING_KEY]: 'bogus' })
		expect(await getWorkspaceCreationPolicy(tx)).toBe('open')
	})
})

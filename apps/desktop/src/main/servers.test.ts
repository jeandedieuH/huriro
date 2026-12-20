import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DESKTOP_MAX_SERVERS, HURIRO_CLOUD_ORIGIN } from '@huriro/contracts/desktop'
import { createServerRegistry, partitionForServer, serverIdForOrigin } from './servers'

let dir: string
let filePath: string

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'huriro-servers-'))
	filePath = join(dir, 'servers.json')
})

afterEach(() => {
	rmSync(dir, { recursive: true, force: true })
})

function makeRegistry(overrides: Partial<Parameters<typeof createServerRegistry>[0]> = {}) {
	return createServerRegistry({
		filePath,
		defaultServerUrl: HURIRO_CLOUD_ORIGIN,
		allowLocalHttp: false,
		now: () => new Date('2026-12-20T12:00:00.000Z'),
		...overrides
	})
}

describe('server ids and partitions', () => {
	it('derives a stable 16-hex id per origin and an isolated persistent partition', () => {
		const id = serverIdForOrigin('https://app.huriro.xyz')
		expect(id).toMatch(/^[0-9a-f]{16}$/)
		expect(serverIdForOrigin('https://app.huriro.xyz')).toBe(id)
		expect(serverIdForOrigin('https://huriro.acme.internal')).not.toBe(id)
		expect(partitionForServer(id)).toBe(`persist:server-${id}`)
	})
})

describe('createServerRegistry', () => {
	it('seeds Huriro Cloud on first run with no active server (first-run picker)', () => {
		const registry = makeRegistry()
		expect(registry.list()).toHaveLength(1)
		expect(registry.list()[0]).toMatchObject({
			origin: HURIRO_CLOUD_ORIGIN,
			isCloud: true,
			label: 'Huriro Cloud'
		})
		expect(registry.getActive()).toBeNull()
	})

	it('adds normalized self-hosted origins and rejects invalid/duplicate ones', () => {
		const registry = makeRegistry()
		const added = registry.add({ url: 'https://huriro.acme.internal/tasks?x=1', label: '  Acme   HQ ' })
		expect(added.ok).toBe(true)
		if (added.ok) {
			expect(added.server.origin).toBe('https://huriro.acme.internal')
			expect(added.server.label).toBe('Acme HQ')
			expect(added.server.isCloud).toBe(false)
		}
		expect(registry.add({ url: 'https://huriro.acme.internal' })).toEqual({ ok: false, reason: 'duplicate' })
		expect(registry.add({ url: 'http://huriro.acme.internal' })).toEqual({ ok: false, reason: 'invalid-url' })
		expect(registry.add({ url: 'http://127.0.0.1:3000' })).toEqual({ ok: false, reason: 'invalid-url' })
		expect(registry.add({ url: 'https://u:p@evil.com' })).toEqual({ ok: false, reason: 'invalid-url' })
	})

	it('enforces the server limit', () => {
		const registry = makeRegistry()
		for (let i = 1; i < DESKTOP_MAX_SERVERS; i++) {
			expect(registry.add({ url: `https://s${i}.example.com` }).ok).toBe(true)
		}
		expect(registry.add({ url: 'https://overflow.example.com' })).toEqual({
			ok: false,
			reason: 'limit-reached'
		})
	})

	it('allows loopback http only in dev and seeds the dev server', () => {
		const registry = makeRegistry({ allowLocalHttp: true, devServerUrl: 'http://127.0.0.1:3000' })
		expect(registry.list().map((s) => s.origin)).toContain('http://127.0.0.1:3000')
		expect(registry.add({ url: 'http://localhost:4000' }).ok).toBe(true)
	})

	it('persists active server + additions across reloads', () => {
		const first = makeRegistry()
		const added = first.add({ url: 'https://huriro.acme.internal' })
		if (!added.ok) throw new Error('expected add to succeed')
		first.markActive(added.server.id)

		const second = makeRegistry()
		expect(second.getActive()?.origin).toBe('https://huriro.acme.internal')
		expect(second.findByHost('HURIRO.ACME.INTERNAL')?.id).toBe(added.server.id)
	})

	it('clears the active pointer when the active server is removed', () => {
		const registry = makeRegistry()
		const cloud = registry.list()[0]
		if (!cloud) throw new Error('expected seeded cloud profile')
		registry.markActive(cloud.id)
		expect(registry.remove(cloud.id)?.id).toBe(cloud.id)
		expect(registry.getActive()).toBeNull()
		expect(registry.remove('missing')).toBeNull()
	})

	it('drops tampered profiles whose id or origin no longer validates', () => {
		const good = 'https://huriro.acme.internal'
		writeFileSync(
			filePath,
			JSON.stringify({
				version: 1,
				activeServerId: 'deadbeefdeadbeef',
				servers: [
					{ id: serverIdForOrigin(good), label: 'Acme', origin: good, isCloud: false, lastUsedAt: 'x' },
					// id does not match origin hash → dropped
					{
						id: 'deadbeefdeadbeef',
						label: 'Evil',
						origin: 'https://evil.com',
						isCloud: false,
						lastUsedAt: 'x'
					},
					// plain http in a production build → dropped
					{
						id: serverIdForOrigin('http://intranet'),
						label: 'Http',
						origin: 'http://intranet',
						isCloud: false,
						lastUsedAt: 'x'
					}
				]
			})
		)
		const warnings: string[] = []
		const registry = makeRegistry({ onWarn: (m) => warnings.push(m) })
		expect(registry.list().map((s) => s.origin)).toEqual([good])
		expect(registry.getActive()).toBeNull()
		expect(warnings).toHaveLength(2)
	})

	it('reseeds defaults when servers.json is corrupt', () => {
		writeFileSync(filePath, '{not json')
		const registry = makeRegistry()
		expect(registry.list()[0]?.origin).toBe(HURIRO_CLOUD_ORIGIN)
		expect(JSON.parse(readFileSync(filePath, 'utf8')).version).toBe(1)
	})

	it('enforces enterprise policy managed servers, disableCloudServer, and allowUserAddedServers', () => {
		const pinnedFp = 'A'.repeat(64)
		const registry = makeRegistry({
			enterprisePolicy: {
				disableCloudServer: true,
				allowUserAddedServers: false,
				managedServers: [
					{
						url: 'https://huriro.corp.internal',
						label: 'Corp HQ',
						customCaPath: '/etc/ssl/corp.pem',
						customCaFingerprint: pinnedFp
					}
				]
			}
		})

		const list = registry.list()
		expect(list).toHaveLength(1)
		expect(list[0]).toMatchObject({
			origin: 'https://huriro.corp.internal',
			label: 'Corp HQ',
			isManaged: true,
			customCaPath: '/etc/ssl/corp.pem',
			customCaFingerprint: pinnedFp
		})
		expect(registry.allowUserAddedServers).toBe(false)
		expect(registry.disableCloudServer).toBe(true)
		expect(registry.add({ url: 'https://other.example.com' })).toEqual({
			ok: false,
			reason: 'policy-blocked'
		})
		const managedId = list[0]?.id ?? ''
		expect(registry.remove(managedId)).toBeNull()
		expect(() => registry.setCustomCa(managedId, null)).toThrow(/managed server/i)
	})

	it('blocks adding Huriro Cloud when disableCloudServer is true and allows custom CA on user servers', () => {
		const registry = makeRegistry({
			enterprisePolicy: { disableCloudServer: true }
		})
		expect(registry.list()).toHaveLength(0)
		expect(registry.add({ url: HURIRO_CLOUD_ORIGIN })).toEqual({
			ok: false,
			reason: 'cloud-disabled'
		})
		const added = registry.add({ url: 'https://selfhost.example.com' })
		expect(added.ok).toBe(true)
		if (added.ok) {
			const fp = 'B'.repeat(64)
			const updated = registry.setCustomCa(added.server.id, { path: '/tmp/ca.pem', fingerprint: fp })
			expect(updated?.customCaFingerprint).toBe(fp)
			const cleared = registry.setCustomCa(added.server.id, null)
			expect(cleared?.customCaFingerprint).toBeUndefined()
		}
	})
})

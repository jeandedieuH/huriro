import { describe, expect, test } from 'bun:test'
import type { AxiosAdapter, InternalAxiosRequestConfig } from 'axios'
import { HuriroMobileApiClient } from '../lib/api-client'

describe('mobile profile & avatar client', () => {
	test('resolveAvatarSource attaches auth headers only for Huriro-hosted URLs and never leaks tokens to external OAuth hosts', () => {
		const api = new HuriroMobileApiClient({
			serverUrl: 'https://api.huriro.example',
			workspaceId: '0190a0b1-0000-7000-8000-000000000001',
			getToken: () => 'secret-session-token'
		})

		const managed = api.resolveAvatarSource('/api/v1/users/u1/avatar/0190a0b1.png')
		expect(managed?.uri).toBe('https://api.huriro.example/api/v1/users/u1/avatar/0190a0b1.png')
		expect(managed?.headers?.['authorization']).toBe('Bearer secret-session-token')

		const sameHost = api.resolveAvatarSource('https://api.huriro.example/api/v1/users/u1/avatar/0190a0b1.png')
		expect(sameHost?.headers?.['authorization']).toBe('Bearer secret-session-token')

		const google = api.resolveAvatarSource('https://lh3.googleusercontent.com/a/photo')
		expect(google).toEqual({ uri: 'https://lh3.googleusercontent.com/a/photo' })
		expect(google?.headers).toBeUndefined()

		const github = api.resolveAvatarSource('https://avatars.githubusercontent.com/u/42')
		expect(github).toEqual({ uri: 'https://avatars.githubusercontent.com/u/42' })
		expect(github?.headers).toBeUndefined()

		expect(api.resolveAvatarSource('javascript:alert(1)')).toBeNull()
		expect(api.resolveAvatarSource('//evil.example/a.png')).toBeNull()
		expect(api.resolveAvatarSource(null)).toBeNull()
	})

	test('uploadMyAvatar, deleteMyAvatar, and updateMyProfile hit the instance-level profile routes', async () => {
		const calls: Array<{
			method: string | undefined
			url: string | undefined
			contentType: string
		}> = []
		const adapter: AxiosAdapter = async (config: InternalAxiosRequestConfig) => {
			calls.push({
				method: config.method?.toUpperCase(),
				url: config.url,
				contentType: String(config.headers?.['content-type'] ?? config.headers?.['Content-Type'] ?? '')
			})
			return {
				status: 200,
				statusText: 'OK',
				headers: {},
				config,
				data: {
					id: '0190a0b1-0000-7000-8000-000000000002',
					email: 'u@huriro.example',
					displayName: 'Hagen',
					avatarUrl: config.method?.toUpperCase() === 'DELETE' ? null : '/api/v1/users/u/avatar/a.png'
				}
			}
		}

		const api = new HuriroMobileApiClient({
			serverUrl: 'https://api.huriro.example',
			workspaceId: '0190a0b1-0000-7000-8000-000000000001',
			getToken: () => 'tok',
			httpAdapter: adapter
		})

		const uploaded = await api.uploadMyAvatar(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), 'image/png')
		expect(uploaded.avatarUrl).toBe('/api/v1/users/u/avatar/a.png')

		const removed = await api.deleteMyAvatar()
		expect(removed.avatarUrl).toBeNull()

		const renamed = await api.updateMyProfile({ displayName: 'Hagen' })
		expect(renamed.displayName).toBe('Hagen')

		expect(calls).toEqual([
			{ method: 'PUT', url: '/api/v1/me/avatar', contentType: 'image/png' },
			{ method: 'DELETE', url: '/api/v1/me/avatar', contentType: 'application/json' },
			{ method: 'PATCH', url: '/api/v1/me/profile', contentType: 'application/json' }
		])
	})
})

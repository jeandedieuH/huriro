/**
 * Build-time app instance for Elysia AOT capture (elysia/plugin/aot/bun).
 *
 * The AOT plugin imports the entry module once during the build, with
 * `inAotBuild()` true, and captures every route it finds on the exported
 * `app`. That dry run must register the SAME route set as production, so this
 * builds the cloud superset (admin routes included) with auth present and
 * inert dependencies: nothing here connects to Postgres, better-auth, email,
 * or any external service. Only `createApp`'s route registration runs — no
 * handler is invoked.
 */
import type { Sql } from '@huriro/db'
import postgres from 'postgres'
import type { Auth } from '../modules/identity'
import { InMemoryPresenceRegistry } from '../realtime/presence-registry'
import { InProcessPubSub } from '../realtime/pubsub'
import { createApp } from './app'

export function createAotBuildApp() {
	const sql = postgres('postgres://127.0.0.1:1/huriro_aot', { max: 0 }) as unknown as Sql
	const auth = {
		options: { baseURL: 'http://localhost:3001', socialProviders: {} },
		api: {},
		handler: () => new Response(null, { status: 404 })
	} as unknown as Auth

	return createApp({
		sql,
		migrationsDir: '.',
		mode: 'cloud',
		auth,
		pubsub: new InProcessPubSub(),
		presence: new InMemoryPresenceRegistry(),
		allowedOrigins: ['http://localhost:3001'],
		rootSecret: 'a'.repeat(48)
	})
}

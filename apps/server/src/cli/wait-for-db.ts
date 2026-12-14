/**
 * Startup readiness wait for PostgreSQL (§19.2).
 *
 * Orchestrators like Docker Swarm (`docker stack deploy`) do not support
 * `depends_on.condition: service_healthy` and start containers concurrently.
 * Retrying transient connection/startup errors on boot prevents `huriro` from
 * crash-looping while Postgres initializes or accepts connections.
 */

import type { Sql } from '@huriro/db'

export type PingableSql =
	| Sql
	| ((strings: TemplateStringsArray, ...values: readonly unknown[]) => PromiseLike<unknown>)

export interface WaitForDatabaseOptions {
	readonly timeoutMs?: number
	readonly initialDelayMs?: number
	readonly maxDelayMs?: number
	readonly sleep?: (ms: number) => Promise<void>
	readonly now?: () => number
	readonly onRetry?: (attempt: number, error: unknown, delayMs: number) => void
}

const DEFAULT_TIMEOUT_MS = 60_000
const DEFAULT_INITIAL_DELAY_MS = 250
const DEFAULT_MAX_DELAY_MS = 2_000

const AUTH_ERROR_CODES = new Set(['28P01', '28000'])

const TRANSIENT_ERROR_CODES = new Set([
	'ECONNREFUSED',
	'ENOTFOUND',
	'EAI_AGAIN',
	'ETIMEDOUT',
	'ECONNRESET',
	'EPIPE',
	'CONNECT_TIMEOUT',
	'CONNECTION_CLOSED',
	'CONNECTION_ENDED',
	'57P03', // cannot_connect_now (PostgreSQL is starting up)
	'08001', // sqlclient_unable_to_establish_sqlconnection
	'08006' // connection_failure
])

function extractErrorCodes(error: unknown, depth = 0): string[] {
	if (!error || typeof error !== 'object' || depth > 4) return []
	const codes: string[] = []
	const record = error as {
		readonly code?: unknown
		readonly errno?: unknown
		readonly cause?: unknown
		readonly errors?: readonly unknown[]
	}
	if (typeof record.code === 'string') codes.push(record.code)
	if (typeof record.errno === 'string') codes.push(record.errno)
	if (record.cause) codes.push(...extractErrorCodes(record.cause, depth + 1))
	if (Array.isArray(record.errors)) {
		for (const nested of record.errors) {
			codes.push(...extractErrorCodes(nested, depth + 1))
		}
	}
	return codes
}

function isNonTransientAuthError(error: unknown): boolean {
	return extractErrorCodes(error).some((code) => AUTH_ERROR_CODES.has(code))
}

function isTransientDbError(error: unknown): boolean {
	if (isNonTransientAuthError(error)) return false
	if (extractErrorCodes(error).some((code) => TRANSIENT_ERROR_CODES.has(code))) return true
	const message = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase()
	return (
		message.includes('the database system is starting up') ||
		message.includes('connection terminated') ||
		message.includes('connection closed') ||
		message.includes('socket hang up') ||
		message.includes('econnrefused') ||
		message.includes('etimedout') ||
		message.includes('enotfound')
	)
}

function defaultSleep(ms: number): Promise<void> {
	return new Promise((resolve) => {
		setTimeout(resolve, ms)
	})
}

export async function waitForDatabase(sql: PingableSql, opts: WaitForDatabaseOptions = {}): Promise<void> {
	const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS
	const initialDelayMs = opts.initialDelayMs ?? DEFAULT_INITIAL_DELAY_MS
	const maxDelayMs = opts.maxDelayMs ?? DEFAULT_MAX_DELAY_MS
	const sleep = opts.sleep ?? defaultSleep
	const now = opts.now ?? Date.now

	const deadline = now() + timeoutMs
	let attempt = 0
	let delayMs = initialDelayMs

	while (true) {
		try {
			await sql`SELECT 1`
			return
		} catch (error) {
			if (isNonTransientAuthError(error) || !isTransientDbError(error)) {
				throw error
			}

			const remainingMs = deadline - now()
			if (remainingMs <= 0) {
				throw error
			}

			attempt += 1
			const waitMs = Math.min(delayMs, remainingMs)
			opts.onRetry?.(attempt, error, waitMs)
			await sleep(waitMs)
			delayMs = Math.min(delayMs * 2, maxDelayMs)
		}
	}
}

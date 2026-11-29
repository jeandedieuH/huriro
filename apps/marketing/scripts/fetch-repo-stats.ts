/**
 * prebuild: fetch GitHub repo stats (stars) and bake them into
 * src/content/repo-stats.gen.json. Network failure must NEVER fail the build —
 * on error we keep the last committed value (or null → the star count hides).
 */
import { marketingEn } from '@huriro/i18n/locales/marketing/en'

void marketingEn // type anchor — keeps this script inside the workspace graph

interface RepoStats {
	readonly stars: number | null
	readonly fetchedAt: string | null
}

const REPO = 'jeandedieuH/huriro'
const TARGET = `${import.meta.dir}/../src/content/repo-stats.gen.json`

async function readExisting(): Promise<RepoStats> {
	try {
		return (await Bun.file(TARGET).json()) as RepoStats
	} catch {
		return { stars: null, fetchedAt: null }
	}
}

async function main() {
	const existing = await readExisting()
	try {
		const res = await fetch(`https://api.github.com/repos/${REPO}`, {
			headers: { 'user-agent': 'huriro-marketing-build', accept: 'application/vnd.github+json' },
			signal: AbortSignal.timeout(10_000)
		})
		if (!res.ok) throw new Error(`GitHub API ${res.status}`)
		const data = (await res.json()) as { stargazers_count?: number }
		if (typeof data.stargazers_count !== 'number') throw new Error('no stargazers_count in response')
		const stats: RepoStats = { stars: data.stargazers_count, fetchedAt: new Date().toISOString() }
		await Bun.write(TARGET, `${JSON.stringify(stats, null, '\t')}\n`)
		console.log(`repo-stats: ${stats.stars} stars`)
	} catch (error) {
		// Deliberately NOT fatal: offline or rate-limited builds reuse the committed value.
		console.warn(`repo-stats: fetch failed (${(error as Error).message}) — keeping previous value`)
		if (!existing.fetchedAt) {
			await Bun.write(TARGET, `${JSON.stringify(existing, null, '\t')}\n`)
		}
	}
}

await main()

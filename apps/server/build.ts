/**
 * Production build with Elysia AOT (ahead-of-time route compilation).
 *
 * The aot() plugin dry-runs `src/index.ts` (imports it with inAotBuild() true)
 * to capture every route/validator/hook shape, emits the compiled manifest,
 * and prepends its registration to the entry. Run:
 *   bun build.ts   (from apps/server; also `bun run build`)
 */
import { aot } from 'elysia/plugin/aot/bun'

const result = await Bun.build({
	entrypoints: ['src/index.ts'],
	outdir: 'dist',
	target: 'bun',
	plugins: [aot('src/index.ts', { target: 'bun' })]
})

if (!result.success) {
	throw new Error(`server build failed:\n${result.logs.map((log) => String(log)).join('\n')}`)
}
process.exit(0)

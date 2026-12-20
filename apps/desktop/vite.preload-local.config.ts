import { defineConfig } from 'vite-plus/test/config'

export default defineConfig({
	resolve: { tsconfigPaths: true },
	build: {
		outDir: 'dist/preload',
		// Keep index.cjs emitted by vite.preload.config.ts.
		emptyOutDir: false,
		target: 'node22',
		lib: {
			entry: 'src/preload/local.ts',
			formats: ['cjs'],
			fileName: () => 'local.cjs'
		},
		rollupOptions: {
			external: ['electron', /^node:/]
		}
	}
})

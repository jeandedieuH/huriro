import { defineConfig } from 'vite-plus/test/config'

export default defineConfig({
	resolve: { tsconfigPaths: true },
	build: {
		outDir: 'dist/preload',
		emptyOutDir: true,
		target: 'node22',
		lib: {
			entry: 'src/preload/index.ts',
			formats: ['cjs'],
			fileName: () => 'index.cjs'
		},
		rollupOptions: {
			external: ['electron', /^node:/]
		}
	}
})

import { builtinModules } from 'node:module'
import { defineConfig } from 'vite-plus/test/config'

export default defineConfig({
	resolve: { tsconfigPaths: true },
	build: {
		outDir: 'dist/main',
		emptyOutDir: true,
		target: 'node22',
		lib: {
			entry: 'src/main/index.ts',
			formats: ['cjs'],
			fileName: () => 'index.cjs'
		},
		rollupOptions: {
			external: ['electron', /^node:/, ...builtinModules]
		}
	}
})

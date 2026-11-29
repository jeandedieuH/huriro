import { defineConfig } from 'vite-plus/test/config'

// Tests run under vitest + jsdom via the Vite+ toolchain (`vp test`), mirroring apps/platform.
export default defineConfig({
	test: {
		environment: 'jsdom',
		globals: true,
		setupFiles: './src/test-setup.ts',
		exclude: ['node_modules/**']
	}
})

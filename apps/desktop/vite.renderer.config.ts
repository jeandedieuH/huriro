import tailwindcss from '@tailwindcss/vite'
import viteReact from '@vitejs/plugin-react'
import { defineConfig } from 'vite-plus/test/config'

export default defineConfig({
	base: './',
	resolve: { tsconfigPaths: true },
	plugins: [tailwindcss(), viteReact()],
	build: {
		outDir: 'dist/renderer',
		emptyOutDir: true
	}
})

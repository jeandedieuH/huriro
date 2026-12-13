import tailwindcss from '@tailwindcss/vite'
import viteReact from '@vitejs/plugin-react'
import { defineConfig } from 'vite-plus/test/config'

export default defineConfig({
	resolve: { tsconfigPaths: true },
	server: {
		port: 3300,
		proxy: {
			'/api': { target: 'http://127.0.0.1:3001', changeOrigin: true }
		}
	},
	plugins: [tailwindcss(), viteReact()],
	build: {
		outDir: 'dist',
		rollupOptions: {
			output: {
				manualChunks(id) {
					if (id.includes('@tanstack/react-table')) return 'vendor-table'
					if (id.includes('@tanstack/react-query') || id.includes('@tanstack/react-router'))
						return 'vendor-tanstack'
					if (id.includes('lucide-react')) return 'vendor-icons'
					return undefined
				}
			}
		}
	},
	test: {
		environment: 'jsdom',
		globals: true,
		setupFiles: './src/lib/test-setup.ts',
		maxWorkers: 4,
		testTimeout: 30_000,
		exclude: ['node_modules/**']
	}
})

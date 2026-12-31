import { createFileRoute } from '@tanstack/react-router'
import { buildDocsManifest } from '@/lib/manifest'

export const Route = createFileRoute('/docs-manifest.json')({
	server: {
		handlers: {
			GET: () =>
				new Response(JSON.stringify(buildDocsManifest()), {
					headers: {
						'content-type': 'application/json; charset=utf-8'
					}
				})
		}
	}
})

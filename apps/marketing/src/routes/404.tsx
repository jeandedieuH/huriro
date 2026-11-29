import { createFileRoute } from '@tanstack/react-router'
import { NotFound } from '@/components/shared/not-found'

// Static 404 page — prerendered, then scripts/postbuild-static.ts copies it to
// 404.html, the file Cloudflare Pages serves for unknown paths.
export const Route = createFileRoute('/404')({
	component: NotFound
})

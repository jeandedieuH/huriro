import { createFileRoute, notFound } from '@tanstack/react-router'
import { DocsLayout } from 'fumadocs-ui/layouts/docs'
import { DocsBody, DocsDescription, DocsPage, DocsTitle } from 'fumadocs-ui/layouts/docs/page'
import { Suspense, use } from 'react'
import { useMDXComponents } from '@/components/mdx'
import { docs } from '@/lib/collections'
import { baseOptions } from '@/lib/layout.shared'
import { parseDocsSlugs, resolveDocsPage } from '@/lib/manifest'
import { buildHead } from '@/lib/seo'

export const Route = createFileRoute('/$')({
	component: Page,
	loader: async ({ params }) => {
		const slugs = parseDocsSlugs(params._splat)
		const page = await resolveDocsPage(slugs)
		if (!page) throw notFound()

		// Keep the loader fully isomorphic: the prerendered manifest resolves slugs
		// and the sidebar tree in the browser, while the MDX chunk loads lazily via
		// fumadocs-mdx's browser runtime without any server function endpoint.
		const entry = docs.getPage(page.path)
		await entry?.preload()
		return {
			path: page.path,
			url: page.url,
			title: entry?.title ?? page.title,
			description: entry?.description ?? page.description,
			pageTree: page.pageTree
		}
	},
	head: ({ loaderData }) => {
		const title = loaderData ? `${loaderData.title} | Huriro Docs` : 'Huriro Docs'
		return buildHead({
			title,
			description: loaderData?.description || 'Huriro documentation and reference material.',
			path: loaderData?.url || '/'
		})
	}
})

function Content({
	path,
	title,
	description
}: {
	readonly path: string
	readonly title: string
	readonly description?: string | undefined
}) {
	const page = docs.getPage(path)
	if (!page) throw new Error(`unknown page: ${path}`)

	const { toc } = use(page.load())
	const MDX = page.body

	return (
		<DocsPage toc={toc}>
			<DocsTitle>{page.title ?? title}</DocsTitle>
			<DocsDescription>{page.description ?? description}</DocsDescription>
			<DocsBody>
				<MDX components={useMDXComponents()} />
			</DocsBody>
		</DocsPage>
	)
}

function Page() {
	const data = Route.useLoaderData()

	return (
		<DocsLayout {...baseOptions()} tree={data.pageTree}>
			<Suspense>
				<Content path={data.path} title={data.title} description={data.description} />
			</Suspense>
		</DocsLayout>
	)
}

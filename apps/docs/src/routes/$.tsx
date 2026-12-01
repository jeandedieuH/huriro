import { createFileRoute, notFound } from '@tanstack/react-router'
import { DocsLayout } from 'fumadocs-ui/layouts/docs'
import { DocsBody, DocsDescription, DocsPage, DocsTitle } from 'fumadocs-ui/layouts/docs/page'
import { Suspense, use } from 'react'
import { useMDXComponents } from '@/components/mdx'
import { docs } from '@/lib/collections'
import { baseOptions } from '@/lib/layout.shared'
import { source } from '@/lib/source'

export const Route = createFileRoute('/$')({
	component: Page,
	loader: async ({ params }) => {
		const slugs = params._splat?.split('/') ?? []
		const page = source.getPage(slugs)
		if (!page) throw notFound()

		// Keep the loader fully isomorphic: the content manifest and plain page
		// tree are already client-serializable, so static navigation never needs a
		// server function endpoint after deployment.
		await docs.getPage(page.path)?.preload()
		return {
			path: page.path,
			pageTree: source.getPageTree()
		}
	}
})

function Content({ path }: { readonly path: string }) {
	const page = docs.getPage(path)
	if (!page) throw new Error(`unknown page: ${path}`)

	const { toc } = use(page.load())
	const MDX = page.body

	return (
		<DocsPage toc={toc}>
			<DocsTitle>{page.title}</DocsTitle>
			<DocsDescription>{page.description}</DocsDescription>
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
				<Content path={data.path} />
			</Suspense>
		</DocsLayout>
	)
}

import { Link } from '@tanstack/react-router'
import { HomeLayout } from 'fumadocs-ui/layouts/home'
import { baseOptions } from '@/lib/layout.shared'

/** Shared 404 view used by both the prerendered `/404` route and client-side `notFound()` fallbacks. */
export function NotFoundView() {
	return (
		<HomeLayout {...baseOptions()}>
			<main className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-start justify-center px-6 py-24">
				<p className="text-sm font-medium text-fd-primary">404</p>
				<h1 className="mt-3 text-4xl font-semibold tracking-tight">
					This documentation page does not exist.
				</h1>
				<p className="mt-4 text-fd-muted-foreground">
					The page may have moved, or the link may be incorrect. Search the documentation or return to the
					homepage.
				</p>
				<Link
					to="/"
					className="mt-8 rounded-lg bg-fd-primary px-4 py-2 text-sm font-medium text-fd-primary-foreground"
				>
					Go to documentation home
				</Link>
			</main>
		</HomeLayout>
	)
}

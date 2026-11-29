import { mt } from '@huriro/i18n/marketing'

/** Keyboard/AT users jump straight to <main id="content"> (§9.3). */
export function SkipLink() {
	return (
		<a
			href="#content"
			className="sr-only focus:not-sr-only focus:absolute focus:start-4 focus:top-4 focus:z-(--z-toast) focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground"
		>
			{mt('nav.skip-to-content')}
		</a>
	)
}

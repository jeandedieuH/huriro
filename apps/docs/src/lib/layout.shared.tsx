import type { BaseLayoutProps } from 'fumadocs-ui/layouts/shared'

export function baseOptions(): BaseLayoutProps {
	return {
		nav: {
			title: (
				<span className="inline-flex items-center gap-2 font-semibold">
					<img src="/brand/icon.svg" alt="" className="size-6" />
					<span>Huriro Docs</span>
				</span>
			),
			url: '/'
		},
		links: [
			{ text: 'Guides', url: '/guides' },
			{ text: 'Self-host', url: '/self-host' },
			{ text: 'Developers', url: '/developers' },
			{ text: 'API', url: '/api' }
		]
	}
}

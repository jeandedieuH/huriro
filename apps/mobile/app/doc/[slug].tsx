import type { DocPageDetailDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import { Stack, useLocalSearchParams } from 'expo-router'
import { Card, Chip } from 'heroui-native'
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { Container } from '../../src/components/app/container'
import DocDomEditor from '../../src/components/docs/doc-dom-editor'
import { useMobileRuntime } from '../../src/lib/runtime-context'
import { useHuriroColors } from '../../src/lib/theme'

export default function DocDetailScreen() {
	const params = useLocalSearchParams<{ slug?: string }>()
	const slug = typeof params['slug'] === 'string' ? params['slug'] : ''
	const { runtime } = useMobileRuntime()
	const engine = useSyncEngine()
	const colors = useHuriroColors()
	const pages = useCollectionItems(engine.collections.docPages)
	const summary = pages.find((p) => p.slug === slug || p.id === slug)
	const [detail, setDetail] = useState<DocPageDetailDto | null>(null)
	const [markdown, setMarkdown] = useState('# Engineering Handbook\n\nSynced offline-first via SQLite.')

	useEffect(() => {
		if (!runtime || runtime.isPreview || !slug) return
		let cancelled = false
		void (async () => {
			try {
				const loaded = await runtime.api.getDocBySlug(slug)
				if (cancelled) return
				setDetail(loaded)
				try {
					const exported = await runtime.api.exportDocMarkdown(loaded.page.id)
					if (!cancelled && exported.markdown) {
						setMarkdown(exported.markdown)
						return
					}
				} catch {
					// Fallback to plainText when Markdown export is unavailable.
				}
				if (!cancelled && loaded.plainText) setMarkdown(loaded.plainText)
			} catch {
				// Leave fallback content intact cleanly if unreachable offline.
			}
		})()
		return () => {
			cancelled = true
		}
	}, [runtime, slug])

	const activePage = detail?.page ?? summary

	return (
		<>
			<Stack.Screen options={{ headerShown: true, title: activePage?.title ?? t('mobile.docs.title') }} />
			<Container gap={12}>
				<Card className="p-4 rounded-2xl border border-default-soft-hover gap-2">
					<View className="flex-row items-center justify-between">
						<Card.Title className="text-lg font-bold flex-1">{activePage?.title ?? slug}</Card.Title>
						<Chip size="sm" variant="soft" color="accent">
							<Chip.Label>Light Editor</Chip.Label>
						</Chip>
					</View>
					<Card.Description className="text-xs font-mono">/{slug}</Card.Description>
				</Card>

				<Card className="rounded-2xl border border-default-soft-hover overflow-hidden p-1">
					<DocDomEditor
						dom={{ matchContents: true }}
						docId={activePage?.id ?? slug}
						initialMarkdown={markdown}
						themeColors={{
							background: colors.surface,
							foreground: colors.foreground,
							primary: colors.accent,
							primaryForeground: colors.accentForeground
						}}
						onSaveMarkdown={async (nextMd) => {
							setMarkdown(nextMd)
							if (summary) {
								await engine.updateDocPage(summary.id, { title: summary.title })
							}
						}}
					/>
				</Card>
			</Container>
		</>
	)
}

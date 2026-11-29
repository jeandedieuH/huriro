import { t } from '@huriro/i18n'
import { Stack, useRouter } from 'expo-router'
import { Alert, Card, Separator, Spinner } from 'heroui-native'
import { Building2, Check, Plus } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { Container } from '../../src/components/app/container'
import type { MobileWorkspaceListResult } from '../../src/lib/api-client'
import { useMobileRuntime } from '../../src/lib/runtime-context'
import { useHuriroColors } from '../../src/lib/theme'
import { setPendingSignIn } from '../../src/lib/workspace-join'
import { useMobileUiStore } from '../../src/stores/mobile-ui-store'

type WorkspacesState =
	| { readonly kind: 'loading' }
	| { readonly kind: 'error'; readonly message: string }
	| { readonly kind: 'ready'; readonly list: MobileWorkspaceListResult }

/**
 * In-app workspace switcher (Settings → Workspace). Switching reuses
 * `signInWithSession`: the session token is workspace-independent, so swapping
 * the workspaceId and rebooting the runtime is the whole mechanism — the sync
 * engine rebuilds against the target tenant's isolated SQLite replica.
 */
export default function SettingsWorkspacesScreen() {
	const router = useRouter()
	const { runtime, signInWithSession } = useMobileRuntime()
	const colors = useHuriroColors()
	const session = useMobileUiStore((s) => s.session)
	const [state, setState] = useState<WorkspacesState>({ kind: 'loading' })
	const [busyId, setBusyId] = useState<string | null>(null)

	useEffect(() => {
		if (!runtime || runtime.isPreview) return
		let cancelled = false
		void runtime.api
			.listWorkspaces()
			.then((list) => {
				if (!cancelled) setState({ kind: 'ready', list })
			})
			.catch((err) => {
				if (!cancelled) {
					setState({
						kind: 'error',
						message: err instanceof Error ? err.message : 'Unable to load workspaces'
					})
				}
			})
		return () => {
			cancelled = true
		}
	}, [runtime])

	if (!session || runtime?.isPreview) return null

	async function handleSwitch(workspaceId: string, workspaceName: string) {
		if (!session || workspaceId === session.workspaceId) return
		setBusyId(workspaceId)
		try {
			await signInWithSession({ ...session, workspaceId, workspaceName })
			router.replace('/(tabs)/inbox' as never)
		} catch {
			setBusyId(null)
		}
	}

	function handleCreate() {
		if (!session || state.kind !== 'ready') return
		// The create-workspace screen consumes the pending hand-off; reconstruct it
		// from the live session so the same screen serves both post-sign-in and
		// in-app creation.
		setPendingSignIn({
			serverUrl: session.serverUrl,
			token: session.token,
			userId: session.userId,
			email: session.email,
			displayName: session.displayName,
			workspaces: state.list.workspaces,
			canCreateWorkspace: state.list.canCreateWorkspace
		})
		router.push('/(auth)/create-workspace' as never)
	}

	return (
		<>
			<Stack.Screen options={{ headerShown: true, title: t('mobile.workspaces.switch') }} />
			<Container>
				{state.kind === 'loading' ? (
					<View className="items-center py-10">
						<Spinner size="lg" />
					</View>
				) : null}

				{state.kind === 'error' ? (
					<Alert status="danger">
						<Alert.Indicator />
						<Alert.Content>
							<Alert.Description>{state.message}</Alert.Description>
						</Alert.Content>
					</Alert>
				) : null}

				{state.kind === 'ready' ? (
					<Card className="p-2 rounded-2xl border border-border/60">
						{state.list.workspaces.map((ws, index) => {
							const isActive = ws.id === session.workspaceId
							return (
								<View key={ws.id}>
									{index > 0 ? <Separator /> : null}
									<Pressable
										disabled={busyId !== null || isActive}
										onPress={() => void handleSwitch(ws.id, ws.name)}
										className="flex-row items-center gap-3 px-3 py-3.5 active:opacity-70"
									>
										<View className="h-9 w-9 rounded-xl bg-accent items-center justify-center">
											<Building2 size={17} color={colors.accentForeground} />
										</View>
										<View className="flex-1">
											<Text className="text-base font-semibold text-foreground">{ws.name}</Text>
											<Text className="text-xs text-muted">
												/{ws.slug}
												{isActive ? ` · ${t('mobile.workspaces.current')}` : ''}
											</Text>
										</View>
										{busyId === ws.id ? (
											<Spinner size="sm" />
										) : isActive ? (
											<Check size={17} color={colors.accent} />
										) : null}
									</Pressable>
								</View>
							)
						})}
						{state.list.canCreateWorkspace ? (
							<>
								<Separator />
								<Pressable
									disabled={busyId !== null}
									onPress={handleCreate}
									className="flex-row items-center gap-3 px-3 py-3.5 active:opacity-70"
								>
									<View className="h-9 w-9 rounded-xl border border-dashed border-border items-center justify-center">
										<Plus size={17} color={colors.muted} />
									</View>
									<Text className="text-base font-medium text-foreground">
										{t('mobile.workspaces.create')}
									</Text>
								</Pressable>
							</>
						) : null}
					</Card>
				) : null}
			</Container>
		</>
	)
}

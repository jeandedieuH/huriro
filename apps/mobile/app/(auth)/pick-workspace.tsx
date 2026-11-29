import { t } from '@huriro/i18n'
import { useRouter } from 'expo-router'
import { Alert, Button, Card, Separator, Spinner } from 'heroui-native'
import { Building2, ChevronLeft, Plus } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { Container } from '../../src/components/app/container'
import { useMobileRuntime } from '../../src/lib/runtime-context'
import { useHuriroColors } from '../../src/lib/theme'
import { getPendingSignIn, setPendingSignIn } from '../../src/lib/workspace-join'

/**
 * Workspace picker shown after sign-in when the account belongs to more than
 * one workspace. Boots the picked tenant through the same `signInWithSession`
 * path as a single-workspace sign-in — the runtime rebuilds its engine against
 * that workspace's isolated SQLite replica.
 */
export default function PickWorkspaceScreen() {
	const router = useRouter()
	const { signInWithSession } = useMobileRuntime()
	const colors = useHuriroColors()
	const [busyId, setBusyId] = useState<string | null>(null)
	const [submitError, setSubmitError] = useState<string | null>(null)
	const pending = getPendingSignIn()

	useEffect(() => {
		if (!pending) router.replace('/(auth)/sign-in' as never)
	}, [pending, router])

	if (!pending) return null

	async function handlePick(workspaceId: string, workspaceName: string) {
		if (!pending) return
		setBusyId(workspaceId)
		setSubmitError(null)
		try {
			await signInWithSession({
				serverUrl: pending.serverUrl,
				token: pending.token,
				workspaceId,
				userId: pending.userId,
				email: pending.email,
				displayName: pending.displayName,
				workspaceName
			})
			setPendingSignIn(null)
			router.replace('/(tabs)/inbox' as never)
		} catch (err) {
			setSubmitError(err instanceof Error ? err.message : 'Unable to open workspace')
			setBusyId(null)
		}
	}

	function handleUseAnotherAccount() {
		setPendingSignIn(null)
		router.replace('/(auth)/sign-in' as never)
	}

	return (
		<Container edges={['top', 'bottom']} padding="lg" gap={20} justify="center" keyboardToolbar>
			<View className="gap-2">
				<Text className="text-2xl font-bold tracking-tight text-foreground">
					{t('mobile.workspaces.pick-title')}
				</Text>
				<Text className="text-sm text-muted">{t('mobile.workspaces.pick-subtitle')}</Text>
			</View>

			<Card className="p-2 rounded-3xl border border-border/60">
				{pending.workspaces.map((ws, index) => (
					<View key={ws.id}>
						{index > 0 ? <Separator /> : null}
						<Pressable
							disabled={busyId !== null}
							onPress={() => void handlePick(ws.id, ws.name)}
							className="flex-row items-center gap-3 px-3 py-3.5 active:opacity-70"
						>
							<View className="h-9 w-9 rounded-xl bg-accent items-center justify-center">
								<Building2 size={17} color={colors.accentForeground} />
							</View>
							<View className="flex-1">
								<Text className="text-base font-semibold text-foreground">{ws.name}</Text>
								<Text className="text-xs text-muted">/{ws.slug}</Text>
							</View>
							{busyId === ws.id ? <Spinner size="sm" /> : null}
						</Pressable>
					</View>
				))}
			</Card>

			{submitError ? (
				<Alert status="danger">
					<Alert.Indicator />
					<Alert.Content>
						<Alert.Description>{submitError}</Alert.Description>
					</Alert.Content>
				</Alert>
			) : null}

			{pending.canCreateWorkspace ? (
				<Button
					variant="secondary"
					size="md"
					isDisabled={busyId !== null}
					onPress={() => router.push('/(auth)/create-workspace' as never)}
				>
					<Plus size={16} color={colors.accentSoftForeground} />
					<Button.Label>{t('mobile.workspaces.create')}</Button.Label>
				</Button>
			) : null}

			<Button variant="ghost" size="sm" onPress={handleUseAnotherAccount}>
				<ChevronLeft size={14} color={colors.muted} />
				<Button.Label>{t('mobile.workspaces.back-sign-in')}</Button.Label>
			</Button>
		</Container>
	)
}

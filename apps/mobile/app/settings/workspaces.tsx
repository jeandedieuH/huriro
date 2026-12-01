import { useRouter } from 'expo-router'
import { Building2, Check, Plus, Server } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { Container } from '../../src/components/app/container'
import { hapticSelection } from '../../src/lib/haptics'
import { useMobileRuntime } from '../../src/lib/runtime-context'
import { useHuriroColors } from '../../src/lib/theme'
import { useMobileUiStore } from '../../src/stores/mobile-ui-store'

export default function WorkspacesSettingsScreen() {
	const router = useRouter()
	const colors = useHuriroColors()
	const { runtime, signInWithSession } = useMobileRuntime()
	const session = useMobileUiStore((s) => s.session)
	const isPreview = useMobileUiStore((s) => s.isPreview)

	const [workspaces, setWorkspaces] = useState<
		readonly { readonly id: string; readonly slug: string; readonly name: string; readonly roleKey: string }[]
	>([])
	const [canCreate, setCanCreate] = useState(false)
	const [busyId, setBusyId] = useState<string | null>(null)

	useEffect(() => {
		if (!runtime || runtime.isPreview) return
		let cancelled = false
		void runtime.api
			.listWorkspaces()
			.then((res) => {
				if (cancelled) return
				setWorkspaces(res.workspaces)
				setCanCreate(res.canCreateWorkspace)
			})
			.catch(() => {})
		return () => {
			cancelled = true
		}
	}, [runtime])

	async function handleSwitch(ws: { readonly id: string; readonly name: string }) {
		if (!session || busyId) return
		setBusyId(ws.id)
		try {
			await signInWithSession({
				...session,
				workspaceId: ws.id,
				workspaceName: ws.name
			})
			void hapticSelection()
			router.replace('/(tabs)/inbox' as never)
		} finally {
			setBusyId(null)
		}
	}

	return (
		<Container padding="md" gap={16}>
			<View
				className="rounded-2xl p-4 gap-1.5 border"
				style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
			>
				<View className="flex-row items-center gap-2">
					<Server size={15} color={colors.accent} />
					<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
						{session?.serverUrl ?? 'Offline Preview Mode'}
					</Text>
				</View>
				<Text className="text-xs" style={{ color: colors.muted }}>
					{isPreview
						? 'Running local SQLite preview replica.'
						: `Signed in as ${session?.email ?? session?.displayName ?? 'member'}`}
				</Text>
			</View>

			<View className="gap-2">
				<Text className="text-xs font-semibold px-1" style={{ color: colors.muted }}>
					Connected Workspaces
				</Text>
				{workspaces.length === 0 ? (
					<View
						className="flex-row items-center justify-between rounded-2xl p-4 border"
						style={{ backgroundColor: colors.surface, borderColor: colors.accent }}
					>
						<View className="flex-row items-center gap-2.5">
							<Building2 size={17} color={colors.accent} />
							<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
								{session?.workspaceName ?? 'Huriro Demo Workspace'}
							</Text>
						</View>
						<Check size={16} color={colors.accent} />
					</View>
				) : (
					workspaces.map((ws) => {
						const current = ws.id === session?.workspaceId
						return (
							<Pressable
								key={ws.id}
								accessibilityRole="button"
								disabled={current || busyId !== null}
								onPress={() => void handleSwitch(ws)}
								className="flex-row items-center justify-between rounded-2xl p-4 border min-h-13"
								style={{
									backgroundColor: colors.surface,
									borderColor: current ? colors.accent : colors.border
								}}
							>
								<View className="flex-row items-center gap-2.5 flex-1">
									<Building2 size={17} color={current ? colors.accent : colors.muted} />
									<View className="flex-1">
										<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
											{ws.name}
										</Text>
										<Text className="text-xs" style={{ color: colors.muted }}>
											/{ws.slug} · {ws.roleKey}
										</Text>
									</View>
								</View>
								{current ? <Check size={16} color={colors.accent} /> : null}
							</Pressable>
						)
					})
				)}
			</View>

			{canCreate ? (
				<Pressable
					accessibilityRole="button"
					onPress={() => router.push('/(auth)/create-workspace' as never)}
					className="flex-row items-center justify-center gap-2 rounded-2xl py-3.5 min-h-12"
					style={{ backgroundColor: colors.accent }}
				>
					<Plus size={15} color={colors.accentForeground} />
					<Text className="text-sm font-semibold" style={{ color: colors.accentForeground }}>
						Create new workspace
					</Text>
				</Pressable>
			) : null}
		</Container>
	)
}

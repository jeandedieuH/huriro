import { t } from '@huriro/i18n'
import { useRouter } from 'expo-router'
import { Alert, Button, Card, FieldError, Input, Label, Spinner, TextField } from 'heroui-native'
import { ChevronLeft } from 'lucide-react-native'
import { useEffect, useRef, useState } from 'react'
import { Platform, Text, View } from 'react-native'
import { z } from 'zod'
import { Container } from '../../src/components/app/container'
import { HuriroMobileApiClient, MobileApiError } from '../../src/lib/api-client'
import { useMobileRuntime } from '../../src/lib/runtime-context'
import { useHuriroColors } from '../../src/lib/theme'
import { getPendingSignIn, setPendingSignIn, slugifyWorkspaceName } from '../../src/lib/workspace-join'

const CreateWorkspaceSchema = z.object({
	name: z
		.string()
		.trim()
		.min(1, 'Enter a workspace name')
		.max(80, 'Workspace name must be 80 characters or fewer'),
	slug: z
		.string()
		.trim()
		.min(2, 'Slug must be at least 2 characters')
		.max(48, 'Slug must be 48 characters or fewer')
		.regex(/^[a-z0-9][a-z0-9-]*$/, 'Lowercase letters, numbers and dashes')
})

/**
 * Workspace creation for signed-in users with zero memberships (or who chose
 * "Create workspace" in the picker). Consumes the ephemeral pending sign-in —
 * on success the app boots straight into the freshly provisioned tenant.
 */
export default function CreateWorkspaceScreen() {
	const router = useRouter()
	const { signInWithSession } = useMobileRuntime()
	const colors = useHuriroColors()
	const [name, setName] = useState('')
	const [slug, setSlug] = useState('')
	const isSlugEdited = useRef(false)
	const [busy, setBusy] = useState(false)
	const [fieldErrors, setFieldErrors] = useState<{
		readonly name?: string | undefined
		readonly slug?: string | undefined
	}>({})
	const [submitError, setSubmitError] = useState<string | null>(null)
	const pending = getPendingSignIn()

	useEffect(() => {
		if (!pending) router.replace('/(auth)/sign-in' as never)
	}, [pending, router])

	if (!pending) return null

	function handleNameChange(value: string) {
		setName(value)
		if (!isSlugEdited.current) setSlug(slugifyWorkspaceName(value))
	}

	function handleSlugChange(value: string) {
		isSlugEdited.current = true
		setSlug(value)
	}

	async function handleCreate() {
		if (!pending) return
		const parsed = CreateWorkspaceSchema.safeParse({ name, slug })
		if (!parsed.success) {
			const nextErrors: { name?: string; slug?: string } = {}
			for (const issue of parsed.error.issues) {
				const key = issue.path[0]
				if (key === 'name') nextErrors.name = issue.message
				if (key === 'slug') nextErrors.slug = issue.message
			}
			setFieldErrors(nextErrors)
			return
		}
		setFieldErrors({})
		setBusy(true)
		setSubmitError(null)
		try {
			const client = new HuriroMobileApiClient({
				serverUrl: pending.serverUrl,
				workspaceId: '',
				platform: Platform.OS === 'android' ? 'android' : 'ios',
				getToken: () => pending.token
			})
			const created = await client.createWorkspace({ name: parsed.data.name, slug: parsed.data.slug })
			await signInWithSession({
				serverUrl: pending.serverUrl,
				token: pending.token,
				workspaceId: created.id,
				userId: pending.userId,
				email: pending.email,
				displayName: pending.displayName,
				workspaceName: created.name
			})
			setPendingSignIn(null)
			router.replace('/(tabs)/inbox' as never)
		} catch (err) {
			if (err instanceof MobileApiError && err.code === 'workspace_creation_restricted') {
				setSubmitError(t('mobile.workspaces.restricted'))
			} else {
				setSubmitError(err instanceof Error ? err.message : t('mobile.workspaces.create-failed'))
			}
			setBusy(false)
		}
	}

	function handleCancel() {
		// Zero-membership arrivals have nothing to go back to — return to sign-in.
		if (pending && pending.workspaces.length === 0) {
			setPendingSignIn(null)
			router.replace('/(auth)/sign-in' as never)
		} else {
			router.back()
		}
	}

	return (
		<Container edges={['top', 'bottom']} padding="lg" gap={20} justify="center" keyboardToolbar>
			<View className="gap-2">
				<Text className="text-2xl font-bold tracking-tight text-foreground">
					{t('mobile.workspaces.create-title')}
				</Text>
				<Text className="text-sm text-muted">{t('mobile.workspaces.create-subtitle')}</Text>
			</View>

			<Card className="p-5 rounded-3xl border border-border/60 gap-4">
				<TextField isInvalid={Boolean(fieldErrors.name)} isRequired>
					<Label>{t('auth.workspace-name')}</Label>
					<Input
						value={name}
						onChangeText={handleNameChange}
						placeholder={t('auth.setup.workspace-placeholder')}
					/>
					<FieldError>{fieldErrors.name}</FieldError>
				</TextField>

				<TextField isInvalid={Boolean(fieldErrors.slug)} isRequired>
					<Label>{t('auth.workspace-slug')}</Label>
					<Input
						value={slug}
						onChangeText={handleSlugChange}
						autoCapitalize="none"
						placeholder={t('auth.setup.slug-placeholder')}
					/>
					<FieldError>{fieldErrors.slug}</FieldError>
				</TextField>

				{submitError ? (
					<Alert status="danger">
						<Alert.Indicator />
						<Alert.Content>
							<Alert.Description>{submitError}</Alert.Description>
						</Alert.Content>
					</Alert>
				) : null}

				<Button variant="primary" size="lg" isDisabled={busy} onPress={() => void handleCreate()}>
					{busy ? <Spinner size="sm" /> : null}
					<Button.Label>{t('auth.onboarding.create-submit')}</Button.Label>
				</Button>
			</Card>

			<Button variant="ghost" size="sm" isDisabled={busy} onPress={handleCancel}>
				<ChevronLeft size={14} color={colors.muted} />
				<Button.Label>{t('common.back')}</Button.Label>
			</Button>
		</Container>
	)
}

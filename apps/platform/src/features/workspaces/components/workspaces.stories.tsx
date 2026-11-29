import { t } from '@huriro/i18n'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import type { BootstrappedWorkspace } from '@/lib/api-bridge'
import { WorkspaceProvider } from '@/lib/workspace'
import { CreateWorkspaceDialog } from './create-workspace-dialog'
import { WorkspaceCreateForm } from './workspace-create-form'
import { WorkspaceSwitcherItems } from './workspace-switcher-items'

const meta: Meta<typeof WorkspaceCreateForm> = {
	title: 'Workspaces/Multi-workspace',
	component: WorkspaceCreateForm
}
export default meta
type Story = StoryObj<typeof WorkspaceCreateForm>

/** Minimal boot double — the switcher only reads workspace identity fields. */
function fakeBoot(overrides: Partial<BootstrappedWorkspace>): BootstrappedWorkspace {
	return {
		workspaceId: 'ws-1',
		workspaceName: 'Acme',
		workspaces: [
			{ id: 'ws-1', slug: 'acme', name: 'Acme', roleKey: 'owner' },
			{ id: 'ws-2', slug: 'side-project', name: 'Side Project', roleKey: 'member' }
		],
		canCreateWorkspace: true,
		isPreview: false,
		...overrides
	} as unknown as BootstrappedWorkspace
}

export const CreateForm: Story = {
	render: () => (
		<div className="w-96">
			<WorkspaceCreateForm idPrefix="story" onCreated={fn()} />
		</div>
	),
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		const nameInput = canvas.getByLabelText(t('auth.workspace-name'))
		// Slug derivation is the form's signature behavior — typing a name fills the slug.
		await userEvent.type(nameInput, 'Acme Engineering')
		await expect(canvas.getByLabelText(t('auth.workspace-slug'))).toHaveValue('acme-engineering')
	}
}

export const SwitcherMultipleWorkspaces: Story = {
	render: () => (
		<WorkspaceProvider boot={fakeBoot({})}>
			<DropdownMenu open>
				<DropdownMenuTrigger>trigger</DropdownMenuTrigger>
				<DropdownMenuContent className="w-56">
					<WorkspaceSwitcherItems fallbackWorkspaceName="Acme" onCreateWorkspace={fn()} />
				</DropdownMenuContent>
			</DropdownMenu>
		</WorkspaceProvider>
	),
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		await expect(canvas.getByText('Acme')).toBeVisible()
		await expect(canvas.getByText('Side Project')).toBeVisible()
		await expect(canvas.getByText(t('shell.workspace-switcher.create'))).toBeVisible()
	}
}

export const SwitcherRestrictedCreation: Story = {
	render: () => (
		<WorkspaceProvider boot={fakeBoot({ canCreateWorkspace: false })}>
			<DropdownMenu open>
				<DropdownMenuTrigger>trigger</DropdownMenuTrigger>
				<DropdownMenuContent className="w-56">
					<WorkspaceSwitcherItems fallbackWorkspaceName="Acme" onCreateWorkspace={fn()} />
				</DropdownMenuContent>
			</DropdownMenu>
		</WorkspaceProvider>
	),
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		// Restricted self-hosts still show the affordance, but disabled with a hint.
		const item = canvas.getByText(t('shell.workspace-switcher.create')).closest('[role="menuitem"]')
		await expect(item).toHaveAttribute('aria-disabled', 'true')
	}
}

export const CreateDialog: Story = {
	render: () => <CreateWorkspaceDialog open onOpenChange={fn()} />,
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement.ownerDocument.body)
		await expect(await canvas.findByText(t('workspaces.create.title'))).toBeVisible()
		await expect(canvas.getByText(t('workspaces.create.subtitle'))).toBeVisible()
	}
}

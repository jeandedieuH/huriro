import { activateI18n, t } from '@huriro/i18n'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { AxiosResponse, InternalAxiosRequestConfig } from 'axios'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import type { BootstrappedWorkspace } from '@/lib/api-bridge'
import { api } from '@/lib/http'
import { expectNoViolations } from '@/lib/test-setup'
import { WorkspaceProvider } from '@/lib/workspace'
import { WorkspaceCreateForm } from './components/workspace-create-form'
import { WorkspaceSwitcherItems } from './components/workspace-switcher-items'

activateI18n('en')

class ResizeObserverStub {
	observe() {}
	unobserve() {}
	disconnect() {}
}

const originalAdapter = api.defaults.adapter

function stubApiAdapter(
	respond: (config: InternalAxiosRequestConfig) => { data: unknown; status?: number }
): {
	calls: { url: string; method: string; data: unknown }[]
} {
	const calls: { url: string; method: string; data: unknown }[] = []
	api.defaults.adapter = async (config): Promise<AxiosResponse> => {
		calls.push({ url: config.url ?? '', method: config.method ?? 'get', data: config.data })
		const out = respond(config)
		return { data: out.data, status: out.status ?? 200, statusText: 'OK', headers: {}, config }
	}
	return { calls }
}

/** Minimal boot double — the switcher only reads workspace identity fields. */
function fakeBoot(overrides: Partial<BootstrappedWorkspace>): BootstrappedWorkspace {
	return {
		workspaceId: 'ws-1',
		workspaceName: 'Acme',
		workspaces: [
			{ id: 'ws-1', slug: 'acme', name: 'Acme', roleKey: 'owner' },
			{ id: 'ws-2', slug: 'side', name: 'Side Project', roleKey: 'owner' }
		],
		canCreateWorkspace: true,
		isPreview: false,
		...overrides
	} as unknown as BootstrappedWorkspace
}

describe('WorkspaceCreateForm', () => {
	beforeEach(() => {
		vi.stubGlobal('ResizeObserver', ResizeObserverStub)
	})

	afterEach(() => {
		if (originalAdapter !== undefined) api.defaults.adapter = originalAdapter
		vi.unstubAllGlobals()
		vi.restoreAllMocks()
		window.localStorage.clear()
	})

	it('auto-derives the slug from the name until the slug is manually edited', async () => {
		render(<WorkspaceCreateForm idPrefix="test" onCreated={vi.fn()} />)
		const nameInput = screen.getByLabelText(t('auth.workspace-name'))
		fireEvent.change(nameInput, { target: { value: 'Acme Engineering' } })
		expect(screen.getByLabelText(t('auth.workspace-slug'))).toHaveValue('acme-engineering')

		const slugInput = screen.getByLabelText(t('auth.workspace-slug'))
		fireEvent.change(slugInput, { target: { value: 'custom-slug' } })
		fireEvent.change(nameInput, { target: { value: 'Renamed Workspace' } })
		expect(slugInput).toHaveValue('custom-slug')
	})

	it('posts to /api/v1/workspaces and reports the created workspace', async () => {
		const { calls } = stubApiAdapter(() => ({ data: { id: 'ws-new', slug: 'acme', name: 'Acme' } }))
		const onCreated = vi.fn()
		render(<WorkspaceCreateForm idPrefix="test" onCreated={onCreated} />)

		fireEvent.change(screen.getByLabelText(t('auth.workspace-name')), { target: { value: 'Acme' } })
		fireEvent.click(screen.getByRole('button', { name: t('auth.onboarding.create-submit') }))

		await waitFor(() => expect(onCreated).toHaveBeenCalledWith({ id: 'ws-new', slug: 'acme', name: 'Acme' }))
		const post = calls.find((c) => c.url.endsWith('/api/v1/workspaces') && c.method === 'post')
		expect(post).toBeDefined()
		expect(JSON.parse(String(post?.data))).toMatchObject({ name: 'Acme', slug: 'acme' })
	})

	it('surfaces slug conflict errors on the slug field and offers a one-click alternative', async () => {
		stubApiAdapter(() => ({ data: { detail: 'That workspace slug is already in use' }, status: 409 }))
		render(<WorkspaceCreateForm idPrefix="test" suggestedName="Ada's Workspace" onCreated={vi.fn()} />)

		expect(
			screen.getByRole('button', { name: t('auth.onboarding.use-suggestion', { name: "Ada's Workspace" }) })
		).toBeInTheDocument()

		fireEvent.change(screen.getByLabelText(t('auth.workspace-name')), { target: { value: 'Acme' } })
		fireEvent.click(screen.getByRole('button', { name: t('auth.onboarding.create-submit') }))

		expect(await screen.findByRole('alert')).toHaveTextContent('That workspace slug is already in use')
		const slugInput = screen.getByLabelText(t('auth.workspace-slug'))
		expect(slugInput).toHaveAttribute('aria-invalid', 'true')
		expect(slugInput).toHaveFocus()

		const suggestionBtn = screen.getByRole('button', {
			name: t('workspaces.create.slug-suggestion', { slug: 'acme-2' })
		})
		fireEvent.click(suggestionBtn)
		expect(slugInput).toHaveValue('acme-2')
	})
})

describe('WorkspaceSwitcherItems', () => {
	beforeEach(() => {
		vi.stubGlobal('ResizeObserver', ResizeObserverStub)
		window.localStorage.clear()
	})

	afterEach(() => {
		vi.unstubAllGlobals()
	})

	function renderInProvider(boot: BootstrappedWorkspace, onCreateWorkspace: () => void = vi.fn()) {
		return render(
			<WorkspaceProvider boot={boot}>
				<DropdownMenu open>
					<DropdownMenuTrigger>trigger</DropdownMenuTrigger>
					<DropdownMenuContent>
						<WorkspaceSwitcherItems fallbackWorkspaceName="Fallback" onCreateWorkspace={onCreateWorkspace} />
					</DropdownMenuContent>
				</DropdownMenu>
			</WorkspaceProvider>
		)
	}

	it('lists every membership with the active workspace checked', () => {
		renderInProvider(fakeBoot({}))
		expect(screen.getByText('Acme')).toBeInTheDocument()
		expect(screen.getByText('Side Project')).toBeInTheDocument()
	})

	it('persists the selection when another workspace is picked', () => {
		renderInProvider(fakeBoot({}))
		fireEvent.click(screen.getByText('Side Project'))
		expect(window.localStorage.getItem('huriro:active-workspace')).toBe('ws-2')
	})

	it('does not write storage when the active workspace is re-picked', () => {
		renderInProvider(fakeBoot({}))
		fireEvent.click(screen.getByText('Acme'))
		expect(window.localStorage.getItem('huriro:active-workspace')).toBeNull()
	})

	it('shows the create action when the server allows creation', () => {
		renderInProvider(fakeBoot({ canCreateWorkspace: true }))
		expect(screen.getByText(t('shell.workspace-switcher.create')).closest('[aria-disabled]')).toBeNull()
	})

	it('invokes the create callback when the create action is picked', () => {
		const onCreateWorkspace = vi.fn()
		renderInProvider(fakeBoot({ canCreateWorkspace: true }), onCreateWorkspace)
		fireEvent.click(screen.getByText(t('shell.workspace-switcher.create')))
		expect(onCreateWorkspace).toHaveBeenCalledTimes(1)
	})

	it('disables the create action when the instance restricts creation', () => {
		renderInProvider(fakeBoot({ canCreateWorkspace: false }))
		const item = screen.getByText(t('shell.workspace-switcher.create')).closest('[role="menuitem"]')
		expect(item).toHaveAttribute('aria-disabled', 'true')
	})

	it('falls back to a single disabled row outside a booted workspace', () => {
		render(
			<DropdownMenu open>
				<DropdownMenuTrigger>trigger</DropdownMenuTrigger>
				<DropdownMenuContent>
					<WorkspaceSwitcherItems fallbackWorkspaceName="Fallback Co" onCreateWorkspace={vi.fn()} />
				</DropdownMenuContent>
			</DropdownMenu>
		)
		expect(screen.getByText('Fallback Co')).toBeInTheDocument()
		expect(screen.queryByText(t('shell.workspace-switcher.create'))).toBeNull()
	})

	it('passes axe with a multi-workspace list', async () => {
		const { container } = render(
			<WorkspaceProvider boot={fakeBoot({})}>
				<DropdownMenu open>
					<DropdownMenuTrigger>trigger</DropdownMenuTrigger>
					<DropdownMenuContent>
						<WorkspaceSwitcherItems fallbackWorkspaceName="Fallback" onCreateWorkspace={vi.fn()} />
					</DropdownMenuContent>
				</DropdownMenu>
			</WorkspaceProvider>
		)
		await expectNoViolations(container)
	})
})

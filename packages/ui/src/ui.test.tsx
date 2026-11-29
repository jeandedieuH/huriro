import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Badge } from './badge'
import { Button } from './button'
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from './dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from './tabs'
import { expectNoViolations } from './test-setup'

describe('@huriro/ui primitives', () => {
	it('button renders semantic tones without axe violations', async () => {
		const { container } = render(<Button tone="default">Continue</Button>)
		expect(screen.getByRole('button', { name: 'Continue' })).toBeInTheDocument()
		await expectNoViolations(container)
	})

	it('badge renders tone variants', async () => {
		const { container } = render(<Badge tone="success">Included</Badge>)
		expect(screen.getByText('Included')).toBeInTheDocument()
		await expectNoViolations(container)
	})

	it('tabs switch content', () => {
		render(
			<Tabs defaultValue="a">
				<TabsList>
					<TabsTrigger value="a">Alpha</TabsTrigger>
					<TabsTrigger value="b">Beta</TabsTrigger>
				</TabsList>
				<TabsContent value="a">Panel A</TabsContent>
				<TabsContent value="b">Panel B</TabsContent>
			</Tabs>
		)
		expect(screen.getByText('Panel A')).toBeInTheDocument()
		expect(screen.queryByText('Panel B')).not.toBeInTheDocument()
	})

	it('dialog close button uses the provided localized label', async () => {
		render(
			<Dialog defaultOpen>
				<DialogTrigger>Open</DialogTrigger>
				<DialogContent closeLabel="Fermer">
					<DialogTitle>Title</DialogTitle>
				</DialogContent>
			</Dialog>
		)
		expect(await screen.findByRole('button', { name: 'Fermer' })).toBeInTheDocument()
	})
})

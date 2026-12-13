import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Badge } from './badge'
import { Button } from './button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './card'
import { Checkbox } from './checkbox'
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from './dialog'
import { Input } from './input'
import { Skeleton } from './skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from './tabs'
import { expectNoViolations } from './test-setup'
import { Textarea } from './textarea'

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

	it('renders card, input, textarea, checkbox, skeleton, and table cleanly with zero axe violations', async () => {
		const { container } = render(
			<Card>
				<CardHeader>
					<CardTitle>Metrics</CardTitle>
					<CardDescription>Daily summary</CardDescription>
				</CardHeader>
				<CardContent>
					<label htmlFor="u-in">Search</label>
					<Input id="u-in" placeholder="Filter..." />
					<label htmlFor="u-ta">Reason</label>
					<Textarea id="u-ta" placeholder="Enter reason" />
					<label htmlFor="u-cb">Confirm</label>
					<Checkbox id="u-cb" />
					<Skeleton className="h-4 w-20" />
					<Table>
						<TableHeader>
							<TableRow>
								<TableHead>Workspace</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							<TableRow>
								<TableCell>acme</TableCell>
							</TableRow>
						</TableBody>
					</Table>
				</CardContent>
			</Card>
		)
		expect(screen.getByText('acme')).toBeInTheDocument()
		await expectNoViolations(container)
	})
})

import type { DocDatabasePropertyDto, DocDatabaseRowDto, DocDatabaseViewDto } from '@huriro/contracts'
import { activateI18n } from '@huriro/i18n'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { expectNoViolations } from '@/lib/test-setup'
import { emptyCell } from './components/cell-editor'
import { PropertyConfigForm, ViewConfigForm } from './components/database-config'
import { DatabaseTableView } from './components/database-views'
import { DatabaseFilterBuilder } from './components/filter-builder'
import { FormulaEditor } from './components/formula-editor'

activateI18n('en')

const WS = '0190a0b1-9a9a-7000-8000-00000000d001'
const DB = '0190a0b1-9a9a-7000-8000-00000000d002'
const TARGET_DB = '0190a0b1-9a9a-7000-8000-00000000d099'
const USER = '0190a0b1-9a9a-7000-8000-00000000d003'
const NOW = '2026-01-01T00:00:00.000Z'

function id(n: number): string {
	return `0190a0b1-9a9a-7000-8000-${String(n).padStart(12, '0')}`
}

function property(
	n: number,
	name: string,
	propType: DocDatabasePropertyDto['propType'],
	overrides: Partial<DocDatabasePropertyDto> = {}
): DocDatabasePropertyDto {
	return {
		id: id(n),
		workspaceId: WS,
		databaseId: DB,
		name,
		propType,
		config: {},
		position: String(n).padStart(4, '0'),
		createdAt: NOW,
		updatedAt: NOW,
		version: 1,
		...overrides
	}
}

function row(n: number, title: string, cells: DocDatabaseRowDto['cells'] = {}): DocDatabaseRowDto {
	return {
		id: id(100 + n),
		workspaceId: WS,
		databaseId: DB,
		pageId: null,
		title,
		position: String(n).padStart(4, '0'),
		createdBy: USER,
		updatedBy: USER,
		archivedAt: null,
		createdAt: NOW,
		updatedAt: NOW,
		version: 1,
		cells
	}
}

describe('M10 database UI', () => {
	it('renders every configured table property, footer aggregations, and column reorder controls', async () => {
		const title = property(10, 'Name', 'title')
		const estimate = property(11, 'Estimate', 'number')
		const extras = Array.from({ length: 8 }, (_, index) => property(20 + index, `Field ${index + 1}`, 'text'))
		const properties = [title, estimate, ...extras]
		const rows = [
			row(1, 'Alpha', { [estimate.id]: { ...emptyCell(), number: 3 } }),
			row(2, 'Beta', { [estimate.id]: { ...emptyCell(), number: 4 } })
		]
		const onConfigChange = vi.fn()
		const { container } = render(
			<DatabaseTableView
				databaseId={DB}
				rows={rows}
				properties={properties}
				config={{ aggregations: { [estimate.id]: 'sum' }, columnWidths: { [estimate.id]: 180 } }}
				onConfigChange={onConfigChange}
				onCellCommit={() => {}}
			/>
		)

		expect(screen.getByText('Field 8')).toBeInTheDocument()
		expect(screen.getByText('Sum: 7')).toBeInTheDocument()
		fireEvent.click(screen.getByRole('button', { name: 'Move Estimate column right' }))
		expect(onConfigChange).toHaveBeenCalledWith({
			propertyOrder: [title.id, extras[0]!.id, estimate.id, ...extras.slice(1).map((item) => item.id)]
		})
		await expectNoViolations(container)
	})

	it('separates inline title editing from opening a row page and ignores empty cells in averages', () => {
		const title = property(10, 'Name', 'title')
		const estimate = property(11, 'Estimate', 'number')
		const onOpenRow = vi.fn()
		const onCellCommit = vi.fn()
		const rows = [
			row(1, 'Alpha', { [estimate.id]: { ...emptyCell(), number: 10 } }),
			row(2, 'Beta', { [estimate.id]: { ...emptyCell(), text: '' } })
		]
		render(
			<DatabaseTableView
				databaseId={DB}
				rows={rows}
				properties={[title, estimate]}
				config={{ aggregations: { [estimate.id]: 'avg' } }}
				onCellCommit={onCellCommit}
				onOpenRow={onOpenRow}
			/>
		)

		expect(screen.getByText('Average: 10')).toBeInTheDocument()
		const firstTitleInput = screen.getByDisplayValue('Alpha')
		fireEvent.click(firstTitleInput)
		expect(onOpenRow).not.toHaveBeenCalled()
		fireEvent.change(firstTitleInput, { target: { value: 'Alpha edited' } })
		fireEvent.blur(firstTitleInput)
		expect(onCellCommit).toHaveBeenCalledWith(rows[0]!.id, title.id, emptyCell(), 'Alpha edited')
		expect(onOpenRow).not.toHaveBeenCalled()

		fireEvent.click(screen.getAllByRole('button', { name: 'Open row page' })[0]!)
		expect(onOpenRow).toHaveBeenCalledWith(rows[0])
	})

	it('shows a deterministic live formula preview against a sample row', () => {
		const estimate = property(11, 'Estimate', 'number')
		const sample = row(1, 'Alpha', { [estimate.id]: { ...emptyCell(), number: 3 } })
		render(
			<FormulaEditor
				value='prop("Estimate") * 2'
				properties={[estimate]}
				sampleRow={sample}
				onChange={() => {}}
			/>
		)
		expect(screen.getByText('Preview:')).toBeInTheDocument()
		expect(screen.getByText('6')).toBeInTheDocument()
	})

	it('resolves rollup target properties from the selected relation target database', () => {
		const rel = property(12, 'Items', 'relation', {
			config: { targetType: 'database', targetDatabaseId: TARGET_DB }
		})
		const targetAmount = property(50, 'Amount', 'number', { databaseId: TARGET_DB })
		const onChange = vi.fn()
		render(
			<PropertyConfigForm
				propType="rollup"
				config={{ relationPropertyId: rel.id, aggregation: 'sum', targetPropertyId: targetAmount.id }}
				properties={[rel]}
				allProperties={[rel, targetAmount]}
				databases={[
					{ id: DB, title: 'Main' },
					{ id: TARGET_DB, title: 'Items' }
				]}
				onChange={onChange}
			/>
		)
		expect(screen.getByText('Amount')).toBeInTheDocument()
	})

	it('preserves existing sorts and clears removed filter in ViewConfigForm', async () => {
		const estimate = property(11, 'Estimate', 'number')
		const view: DocDatabaseViewDto = {
			id: id(90),
			workspaceId: WS,
			databaseId: DB,
			name: 'Table',
			viewType: 'table',
			config: {
				filter: { kind: 'predicate', propertyId: estimate.id, op: 'gte', value: 5 },
				sorts: [{ propertyId: estimate.id, direction: 'desc' }]
			},
			position: 'a',
			createdAt: NOW,
			updatedAt: NOW,
			version: 1
		}
		const onSave = vi.fn()
		render(<ViewConfigForm view={view} properties={[estimate]} onSave={onSave} />)
		fireEvent.click(screen.getByRole('button', { name: 'Remove filter' }))
		fireEvent.click(screen.getByRole('button', { name: 'Save' }))
		expect(onSave).toHaveBeenCalledTimes(1)
		const saved = onSave.mock.calls[0]![0] as Record<string, unknown>
		expect(saved['filter']).toBeUndefined()
		expect(saved['sorts']).toEqual([{ propertyId: estimate.id, direction: 'desc' }])
	})

	it('coerces numeric filter values in DatabaseFilterBuilder', () => {
		const estimate = property(11, 'Estimate', 'number')
		const onChange = vi.fn()
		render(
			<DatabaseFilterBuilder
				properties={[estimate]}
				value={{ kind: 'predicate', propertyId: estimate.id, op: 'gte', value: 5 }}
				onChange={onChange}
			/>
		)
		fireEvent.change(screen.getByLabelText('Filter value'), { target: { value: '12.5' } })
		expect(onChange).toHaveBeenCalledWith({
			kind: 'and',
			children: [{ kind: 'predicate', propertyId: estimate.id, op: 'gte', value: 12.5 }]
		})
	})
})

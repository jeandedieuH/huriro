import { describe, expect, test } from 'bun:test'
import { hapticLight, hapticMedium, hapticSelection, hapticSuccess, hapticWarning } from '../lib/haptics'
import { useMobileUiStore } from '../stores/mobile-ui-store'

describe('Huriro Mobile Phase 0 Shell & Store', () => {
	test('useMobileUiStore manages tab restoration, sheets, density, and contrast tiers', () => {
		const store = useMobileUiStore.getState()
		expect(store.lastActiveTab).toBe('inbox')
		expect(store.activeSheet).toBe('none')
		expect(store.isFabVisible).toBe(true)

		store.setLastActiveTab('tasks')
		expect(useMobileUiStore.getState().lastActiveTab).toBe('tasks')

		store.openSheet('ai')
		expect(useMobileUiStore.getState().activeSheet).toBe('ai')
		store.closeSheet()
		expect(useMobileUiStore.getState().activeSheet).toBe('none')

		store.setDensity('compact')
		store.setContrast('high')
		store.setFabVisible(false)
		store.setActiveContextLabel('ENG-142')

		const updated = useMobileUiStore.getState()
		expect(updated.density).toBe('compact')
		expect(updated.contrast).toBe('high')
		expect(updated.isFabVisible).toBe(false)
		expect(updated.activeContextLabel).toBe('ENG-142')
	})

	test('haptics helpers fail-safe cleanly when native expo-haptics is absent in tests', async () => {
		await expect(hapticSelection()).resolves.toBeUndefined()
		await expect(hapticLight()).resolves.toBeUndefined()
		await expect(hapticMedium()).resolves.toBeUndefined()
		await expect(hapticSuccess()).resolves.toBeUndefined()
		await expect(hapticWarning()).resolves.toBeUndefined()
	})
})

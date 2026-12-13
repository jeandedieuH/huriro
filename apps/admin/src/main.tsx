import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { AdminApp } from './router'
import './styles/globals.css'

const rootEl = document.getElementById('root')
if (rootEl) {
	createRoot(rootEl).render(
		<StrictMode>
			<AdminApp />
		</StrictMode>
	)
}

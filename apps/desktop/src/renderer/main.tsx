import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { DesktopShellApp } from './app'
import './styles.css'

const container = document.getElementById('root')
if (container) {
	createRoot(container).render(
		<StrictMode>
			<DesktopShellApp />
		</StrictMode>
	)
}

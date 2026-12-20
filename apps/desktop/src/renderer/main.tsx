import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { DesktopShellPlaceholder } from './app'
import './styles.css'

const container = document.getElementById('root')
if (container) {
	createRoot(container).render(
		<StrictMode>
			<DesktopShellPlaceholder />
		</StrictMode>
	)
}

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './i18n'
import './styles/global.css'
import { App } from './app/App'
import { registerServiceWorker } from './features/pwa/registerServiceWorker'
import { initInstallTracking } from './features/pwa/installController'

const container = document.getElementById('root')
if (!container) throw new Error('Root element #root not found')

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// Etapa 9B — production-only, SW-support-only; see registerServiceWorker's
// own doc comment for exactly why this is safe to call unconditionally here.
registerServiceWorker()

// Etapa 9C — safe to call unconditionally in any environment (browser-event
// listeners only, no SW/production gating needed); see installController's
// own doc comment.
initInstallTracking()

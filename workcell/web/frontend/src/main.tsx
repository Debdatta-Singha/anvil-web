import './index.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'

import { App } from './App'
import { PageError } from './components/PageError'

// A part of the page loaded on demand, gone from the box since an update replaced the build: the page is out of date,
// and the build the box serves now is the one to run. Once only: a part missing from that build too is said on the
// page rather than reloaded for ever.
const RELOADED_AT = 'anvil.preload-reload-at'
const RELOAD_AGAIN_AFTER_MS = 60_000
window.addEventListener('vite:preloadError', (event) => {
  const last = Number(sessionStorage.getItem(RELOADED_AT) ?? 0)
  if (Date.now() - last < RELOAD_AGAIN_AFTER_MS) return
  event.preventDefault()
  sessionStorage.setItem(RELOADED_AT, String(Date.now()))
  window.location.reload()
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PageError>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </PageError>
  </StrictMode>
)

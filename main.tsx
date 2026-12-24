/// <reference types="vite/client" />

import React from 'react'
import ReactDOM from 'react-dom/client'
import AuthGate from './AuthGate'
import './index.css'

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
      .then((registration) => registration.update())
      .catch(() => undefined)
  }, { once: true })
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AuthGate />
  </React.StrictMode>,
)

setTimeout(() => {
  const splash = document.getElementById('initial-splash')
  if (splash) {
    splash.style.transition = 'opacity 0.4s ease'
    splash.style.opacity = '0'
    setTimeout(() => splash.remove(), 400)
  }
}, 800)

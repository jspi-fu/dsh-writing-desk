import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { LocaleProvider } from './LocaleProvider'
import './styles/globals.css'
import { checkAndMigrate } from '../lib/migration'

void checkAndMigrate().then(changed => {
  if (changed) void chrome.runtime.sendMessage({ type: 'REFRESH_TARGETS' }).catch(() => {})
}).catch(() => console.warn('CMS migration incomplete; will retry')).finally(() => {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <LocaleProvider>
        <App />
      </LocaleProvider>
    </React.StrictMode>
  )
})

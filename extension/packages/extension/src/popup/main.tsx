import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { LocaleProvider } from './LocaleProvider'
import './styles/globals.css'
import { checkAndMigrate } from '../lib/migration'

// 首屏先等迁移结果；存储不可用时仍可打开侧栏，旧数据留给下次重试。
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

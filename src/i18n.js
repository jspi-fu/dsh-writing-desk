import { AsyncLocalStorage } from 'node:async_hooks'
import { EN } from './en.js'

const current = new AsyncLocalStorage()

export function normalizeLang(value) {
  return String(value ?? '').toLowerCase().startsWith('en') ? 'en' : 'zh'
}

export function withLang(lang, fn) {
  return current.run(normalizeLang(lang), fn)
}

export function currentLang() {
  return current.getStore() ?? 'zh'
}

export function tr(zh, vars) {
  const text = currentLang() === 'en' ? (EN[zh] ?? zh) : zh
  return vars ? text.replace(/\{(\w+)\}/g, (match, key) => (vars[key] === undefined ? match : String(vars[key]))) : text
}

export function byLang(zh, en) {
  return currentLang() === 'en' ? en : zh
}

const PLATFORM_EN = { 公众号: 'WeChat', 小红书: 'RedNote', 抖音: 'Douyin', B站: 'Bilibili', 视频号: 'WeChat Channels', TikTok: 'TikTok', Instagram: 'Instagram', YouTube: 'YouTube', X: 'X' }

export function platformName(platform) {
  if (!platform) return platform
  return currentLang() === 'en' ? (PLATFORM_EN[platform] ?? platform) : platform
}

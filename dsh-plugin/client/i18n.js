import React from 'react'
import { EN } from './en/index.js'

let preference = 'auto'
let hostGetLocale = null
let hostLang = readHostLang()
let hostTranslate = null
let revision = 0
const listeners = new Set()

function readHostLang() {
  const active = hostGetLocale?.().active
  if (active) return active.toLowerCase().startsWith('zh') ? 'zh' : 'en'
  if (typeof document === 'undefined') return 'zh'
  const tag = (document.documentElement.lang || navigator.language || 'zh').toLowerCase()
  return tag.startsWith('zh') ? 'zh' : 'en'
}

function notify() {
  revision++
  listeners.forEach(fn => fn())
}

export function lang() {
  return preference === 'auto' ? hostLang : preference
}

export function setLanguagePreference(value) {
  const next = value === 'zh' || value === 'en' ? value : 'auto'
  if (next === preference) return
  preference = next
  notify()
}

export function setHostLocaleBridge({ translate = null, getLocale = null } = {}) {
  hostTranslate = translate
  hostGetLocale = getLocale
  notifyLangChange()
}

export function notifyLangChange() {
  hostLang = readHostLang()
  notify()
}

export function subscribeLang(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function useLang() {
  React.useSyncExternalStore(subscribeLang, () => revision)
  return lang()
}

/**
 * 翻译一段界面文字。key 就是中文原文，{name} 是占位符。
 * @param {string} zh - 中文原文。
 * @param {Record<string, unknown>} [vars] - 占位符的值。
 * @returns {string} 当前语言的文字。
 */
export function t(zh, vars) {
  if (preference === 'auto' && hostTranslate) return hostTranslate(zh, vars)
  const text = lang() === 'en' ? (EN[zh] ?? zh) : zh
  return vars ? text.replace(/\{(\w+)\}/g, (match, key) => (vars[key] === undefined ? match : String(vars[key]))) : text
}

export function plural(n, one, other) {
  return n === 1 ? one : other
}

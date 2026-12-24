import { cmsAccountId, type CmsProtocol } from './cms-id'
import { migrateCmsAccountIds, passwordKey, RETIRED, retiredCmsIds, storedCmsAccounts, withCmsAccountLock, type StoredCmsAccount } from './cms-accounts'

const MIGRATION_KEY = 'v2_migration_done'
const SOURCE_KEY = 'accounts'

type LegacySite = { type: CmsProtocol; url: string; username: string; name: string; password: string }
export type UnresolvedCmsAccount = { id: string; host: string; username: string; type: CmsProtocol }
type Resolution = { id: string; action: 'restore' | 'discard' }

function readLegacySites(raw: string | null) {
  if (raw === null) return []
  let rows: unknown
  try { rows = JSON.parse(raw) } catch { throw new Error('Unreadable legacy CMS accounts') }
  if (!Array.isArray(rows)) throw new Error('Invalid legacy CMS accounts')
  return rows.map(original => {
    const p = original?.params
    if (!['wordpress', 'typecho'].includes(original?.type) || typeof p?.wpUrl !== 'string' || !p.wpUrl.trim() ||
      typeof p.wpUser !== 'string' || typeof p.wpPwd !== 'string') throw new Error('Invalid legacy CMS account')
    const site: LegacySite = { type: original.type, name: original.title || p.meta?.blogName || p.wpUrl, url: p.wpUrl, username: p.wpUser, password: p.wpPwd }
    return { original, site, id: cmsAccountId(site) }
  })
}

function describeAccount(id: string, { type, username, url }: LegacySite): UnresolvedCmsAccount {
  let host = ''
  try { host = new URL(url).host } catch {}
  return { id, type, username, host }
}

async function reconcileLegacy(resolution?: Resolution) {
  const idsChanged = await migrateCmsAccountIds()
  return withCmsAccountLock(async () => {
    const raw = localStorage.getItem(SOURCE_KEY)
    const rows = readLegacySites(raw)
    const legacy = new Map(rows.map(({ id, site }) => [id, site]))
    const storage = await chrome.storage.local.get([MIGRATION_KEY, 'cmsAccounts', RETIRED])
    const accounts = storedCmsAccounts(storage.cmsAccounts)
    const retired = new Set(retiredCmsIds(storage[RETIRED]))
    const done = Boolean(storage[MIGRATION_KEY])
    const expected = new Map<string, StoredCmsAccount>()
    let changed = false
    for (const account of accounts) {
      if (account.connectionStatus) { expected.set(account.id, account); continue }
      const status = account.lastError ? 'failed' : account.isConnected === true && !legacy.has(account.id) ? 'verified' : 'pending'
      expected.set(account.id, { ...account, connectionStatus: status, isConnected: status === 'verified' })
      changed = true
    }
    const required: Record<string, string> = {}
    const keys = [...legacy.keys()].map(passwordKey)
    const saved = keys.length ? await chrome.storage.local.get(keys) : {}
    const copies: Record<string, string> = {}
    const unresolved = new Map<string, UnresolvedCmsAccount>()
    const orphanKeys: string[] = []
    for (const [id, site] of legacy) {
      const key = passwordKey(id)
      if (!expected.has(id)) {
        if (retired.has(id) || (done && resolution?.id === id && resolution.action === 'discard')) {
          if (saved[key] !== undefined) orphanKeys.push(key)
          continue
        }
        if (done && !(resolution?.id === id && resolution.action === 'restore')) {
          unresolved.set(id, describeAccount(id, site))
          continue
        }
        expected.set(id, { id, type: site.type, name: site.name, url: site.url, username: site.username, connectionStatus: 'pending', isConnected: false })
        changed = true
      }
      if (saved[key] !== undefined && typeof saved[key] !== 'string') throw new Error('Invalid saved CMS password')
      required[key] = saved[key] || site.password
      if (saved[key] !== required[key]) copies[key] = required[key]
    }
    const next = [...expected.values()]
    if (changed || Object.keys(copies).length) await chrome.storage.local.set({ cmsAccounts: next, ...copies })
    if (raw !== null) {
      const persisted = await chrome.storage.local.get(['cmsAccounts', ...Object.keys(required)])
      const actual = storedCmsAccounts(persisted.cmsAccounts)
      const fields = ['id', 'name', 'type', 'url', 'username', 'connectionStatus', 'isConnected', 'lastError'] as const
      if (actual.length !== next.length || next.some((row, i) => fields.some(f => row[f] !== actual[i][f])) ||
        Object.entries(required).some(([key, value]) => persisted[key] !== value)) {
        throw new Error('CMS migration write incomplete; source retained')
      }
    }
    if (!done) await chrome.storage.local.set({ [MIGRATION_KEY]: Date.now() })
    if (raw !== null) {
      const verifySource = () => {
        if (localStorage.getItem(SOURCE_KEY) !== raw) throw new Error('Legacy CMS accounts changed during migration')
      }
      if (orphanKeys.length) {
        verifySource()
        await chrome.storage.local.remove(orphanKeys)
      }
      const kept = rows.filter(({ id }) => unresolved.has(id))
      verifySource()
      if (!kept.length) localStorage.removeItem(SOURCE_KEY)
      else if (kept.length !== rows.length) localStorage.setItem(SOURCE_KEY, JSON.stringify(kept.map(({ original }) => original)))
    }
    if (storage[RETIRED] !== undefined) await chrome.storage.local.remove(RETIRED)
    return { changed: idsChanged || changed, unresolved: [...unresolved.values()] }
  })
}

export async function checkAndMigrate(): Promise<boolean> {
  return (await reconcileLegacy()).changed
}

export async function listUnresolvedCmsAccounts(): Promise<UnresolvedCmsAccount[]> {
  return (await reconcileLegacy()).unresolved
}

export async function resolveLegacyCmsAccount(id: string, action: Resolution['action']): Promise<UnresolvedCmsAccount[]> {
  return (await reconcileLegacy({ id, action })).unresolved
}

export async function resetMigration(): Promise<void> {
  await chrome.storage.local.remove(MIGRATION_KEY)
}

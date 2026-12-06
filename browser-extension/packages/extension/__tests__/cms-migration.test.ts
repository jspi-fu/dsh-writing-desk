import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { chromeMock, mockStorage } from '../vitest.setup'
import { checkAndMigrate, listUnresolvedCmsAccounts, resolveLegacyCmsAccount } from '../src/lib/migration'
import { migrateCmsAccountIds } from '../src/lib/cms-accounts'
import { cmsAccountId } from '../src/lib/cms-id'
import { buildTargetSnapshot } from '../src/lib/targets'
import { useCMSStore } from '../src/popup/stores/cms'

const site = { type: 'wordpress' as const, name: 'Fixture blog', url: 'https://blog.example.test', username: 'fixture' }
const id = cmsAccountId(site)
const passwordKey = `cms_pwd_${id}`
const oldRecord = { type: site.type, title: site.name, params: { wpUrl: site.url, wpUser: site.username, wpPwd: 'fixture-only' } }
const oldMarker = 'v2_migration_done'
const source = new Map<string, string>()
const accounts = () => useCMSStore.getState()
const targets = () => buildTargetSnapshot({ cmsAccounts: mockStorage.cmsAccounts }).cms
const migrate = () => checkAndMigrate().catch(() => {})

beforeEach(() => {
  source.clear()
  source.set('accounts', JSON.stringify([oldRecord]))
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => source.get(key) ?? null,
    setItem: (key: string, value: string) => source.set(key, value),
    removeItem: (key: string) => source.delete(key),
  })
  let tail = Promise.resolve<unknown>(undefined)
  vi.stubGlobal('navigator', { locks: { request: (_: string, run: () => Promise<unknown>) => {
    const next = tail.then(run)
    tail = next.catch(() => {})
    return next
  } } })
  useCMSStore.setState({ accounts: [], loading: false })
})

afterEach(() => vi.unstubAllGlobals())

describe('legacy CMS account lifecycle', () => {
  it('keeps imported metadata pending until the real account action reports success; a later probe failure revokes availability', async () => {
    await checkAndMigrate()
    expect(targets()).toEqual([{ ...site, id, connected: false }])
    expect(mockStorage.cmsAccounts[0].connectionStatus).toBe('pending')
    expect(mockStorage[passwordKey]).toBe(oldRecord.params.wpPwd)
    expect(source.has('accounts')).toBe(false)
    await checkAndMigrate()
    expect(mockStorage.cmsAccounts).toHaveLength(1)
    expect(chromeMock.runtime.sendMessage).not.toHaveBeenCalled()

    chromeMock.runtime.sendMessage.mockResolvedValueOnce({ success: false, error: 'HTTP 403' })
    expect((await accounts().testConnection(id)).success).toBe(false)
    expect(targets()[0].connected).toBe(false)
    expect(mockStorage.cmsAccounts[0]).toMatchObject({ connectionStatus: 'failed', lastError: 'HTTP 403' })
    chromeMock.runtime.sendMessage.mockResolvedValueOnce({ success: true })
    expect((await accounts().testConnection(id)).success).toBe(true)
    expect(mockStorage.cmsAccounts[0].connectionStatus).toBe('verified')
    expect(targets()[0].connected).toBe(true)
    chromeMock.runtime.sendMessage.mockRejectedValueOnce(new Error('Worker unavailable'))
    expect((await accounts().testConnection(id)).success).toBe(false)
    expect(targets()[0].connected).toBe(false)
    expect(mockStorage.cmsAccounts[0].connectionStatus).toBe('failed')
    expect(JSON.stringify(targets())).not.toContain(oldRecord.params.wpPwd)
  })

  it('still verifies normal new accounts and never stores a rejected addition', async () => {
    source.clear()
    chromeMock.runtime.sendMessage.mockResolvedValueOnce({ success: false })
    expect((await accounts().addAccount({ ...site, password: 'new-fixture' })).success).toBe(false)
    expect(targets()).toEqual([])
    chromeMock.runtime.sendMessage.mockResolvedValueOnce({ success: true })
    expect((await accounts().addAccount({ ...site, password: 'new-fixture' })).success).toBe(true)
    await checkAndMigrate()
    expect(targets()).toEqual([{ ...site, id, connected: true }])
    expect(mockStorage[passwordKey]).toBe('new-fixture')
  })

  it('repairs a marked import, preserves its newer password and an unrelated tested user on the same site', async () => {
    const other = { ...site, username: 'other' }
    mockStorage[oldMarker] = 100
    mockStorage.cmsAccounts = [{ ...site, id, isConnected: true }, { ...other, id: cmsAccountId(other), isConnected: true }]
    mockStorage[passwordKey] = 'rotated-fixture'
    expect(targets()[0].connected).toBe(false) // Background can start before the side panel opens.
    await checkAndMigrate()
    expect(targets().map(a => [a.username, a.connected])).toEqual([['fixture', false], ['other', true]])
    expect(mockStorage[passwordKey]).toBe('rotated-fixture')
    expect(source.has('accounts')).toBe(false)
    await accounts().removeAccount(id)
    await checkAndMigrate()
    expect(targets().map(a => a.username)).toEqual(['other'])
    expect(mockStorage).not.toHaveProperty(passwordKey)
    expect(source.has('accounts')).toBe(false)
  })

  it('retains only the unproven same-site identity in its original location without enabling or copying it', async () => {
    const skipped = { ...oldRecord, params: { ...oldRecord.params, wpUser: 'second-user', wpPwd: 'second-fixture' }, uid: 'legacy-B' }
    source.set('accounts', JSON.stringify([oldRecord, skipped]))
    mockStorage[oldMarker] = 100
    mockStorage.cmsAccounts = [{ ...site, id, isConnected: true }]
    mockStorage[passwordKey] = 'rotated-fixture'
    await checkAndMigrate()
    await checkAndMigrate()
    expect(JSON.parse(source.get('accounts') ?? 'null')).toEqual([skipped])
    expect(targets().map(a => a.username)).toEqual([site.username])
    expect(mockStorage[passwordKey]).toBe('rotated-fixture')
    expect(JSON.stringify(mockStorage)).not.toContain('second-fixture')
    expect(chromeMock.runtime.sendMessage).not.toHaveBeenCalled()
  })

  it('cleans the matching backup when a per-account deletion journal proves retirement', async () => {
    mockStorage[oldMarker] = 100
    mockStorage.cmsAccounts = []
    mockStorage.cmsRetiredPasswordIds = [id]
    mockStorage[passwordKey] = 'left-by-interrupted-delete'
    await migrateCmsAccountIds()
    await checkAndMigrate()
    await checkAndMigrate()
    expect(source.has('accounts')).toBe(false)
    expect(targets()).toEqual([])
    expect(mockStorage).not.toHaveProperty(passwordKey)
    expect(mockStorage).not.toHaveProperty('cmsRetiredPasswordIds')
  })

  it('offers only non-secret identity fields; explicit restore is verified on disk and remains unavailable until tested', async () => {
    mockStorage[oldMarker] = 100
    const other = { ...site, username: 'other' }
    mockStorage.cmsAccounts = [{ ...other, id: cmsAccountId(other), connectionStatus: 'verified', isConnected: true }]
    expect(await listUnresolvedCmsAccounts()).toEqual([{ id, host: 'blog.example.test', username: site.username, type: site.type }])
    chromeMock.storage.local.set.mockRejectedValueOnce(new Error('Quota'))
    await expect(resolveLegacyCmsAccount(id, 'restore')).rejects.toThrow('Quota')
    expect(source.get('accounts')).toBe(JSON.stringify([oldRecord]))
    expect(targets().map(a => a.username)).toEqual(['other'])
    expect(await resolveLegacyCmsAccount(id, 'restore')).toEqual([])
    await resolveLegacyCmsAccount(id, 'discard')
    expect(targets().map(a => [a.username, a.connected])).toEqual([['other', true], [site.username, false]])
    expect(mockStorage[passwordKey]).toBe('fixture-only')
    expect(source.has('accounts')).toBe(false)
    expect(chromeMock.runtime.sendMessage).not.toHaveBeenCalled()
    await accounts().removeAccount(id)
    expect(await listUnresolvedCmsAccounts()).toEqual([])
    expect(mockStorage).not.toHaveProperty(passwordKey)
  })

  it('does not revive an old deletion and discards its source plus unused canonical key only on confirmation', async () => {
    mockStorage[oldMarker] = 100
    mockStorage.cmsAccounts = []
    mockStorage[passwordKey] = 'rotated-orphan'
    mockStorage.cms_pwd_other = 'unrelated'
    expect((await listUnresolvedCmsAccounts()).map(a => a.id)).toEqual([id])
    expect(targets()).toEqual([])
    expect(await resolveLegacyCmsAccount(id, 'discard')).toEqual([])
    await checkAndMigrate()
    expect(source.has('accounts')).toBe(false)
    expect(mockStorage).not.toHaveProperty(passwordKey)
    expect(mockStorage.cms_pwd_other).toBe('unrelated')
    expect(targets()).toEqual([])
  })

  it('preserves a concurrently replaced legacy row while an explicit discard waits on orphan cleanup', async () => {
    mockStorage[oldMarker] = 100
    mockStorage.cmsAccounts = []
    mockStorage[passwordKey] = 'orphan'
    const replacement = JSON.stringify([{ ...oldRecord, params: { ...oldRecord.params, wpUser: 'another-user' } }])
    chromeMock.storage.local.remove.mockImplementationOnce(async () => {
      delete mockStorage[passwordKey]
      source.set('accounts', replacement)
    })
    await expect(resolveLegacyCmsAccount(id, 'discard')).rejects.toThrow('changed during migration')
    expect(source.get('accounts')).toBe(replacement)
    expect((await listUnresolvedCmsAccounts()).map(a => a.username)).toEqual(['another-user'])
  })

  it('recovers a missing active password from a marked backup before scrubbing it', async () => {
    mockStorage[oldMarker] = 100
    mockStorage.cmsAccounts = [{ ...site, id, isConnected: true }]
    await checkAndMigrate()
    expect(mockStorage[passwordKey]).toBe('fixture-only')
    expect(source.has('accounts')).toBe(false)
  })

  it.each(['rejection', 'incomplete write'] as const)('retains source on %s and repairs on retry', async failure => {
    if (failure === 'rejection') chromeMock.storage.local.set.mockRejectedValueOnce(new Error('Quota'))
    else chromeMock.storage.local.set.mockImplementationOnce(async items => { mockStorage.cmsAccounts = items.cmsAccounts })
    await migrate()
    expect(source.get('accounts')).toBe(JSON.stringify([oldRecord]))
    await checkAndMigrate()
    expect(source.has('accounts')).toBe(false)
    expect(targets()).toEqual([{ ...site, id, connected: false }])
    expect(mockStorage[passwordKey]).toBe('fixture-only')
  })

  it('keeps an unreadable source or destination intact rather than treating it as empty', async () => {
    mockStorage.cmsAccounts = { unexpected: true }
    await migrate()
    expect(source.has('accounts')).toBe(true)
    expect(mockStorage.cmsAccounts).toEqual({ unexpected: true })
    delete mockStorage.cmsAccounts
    source.set('accounts', '[invalid')
    await migrate()
    expect(source.get('accounts')).toBe('[invalid')
  })

  it('retries interrupted legacy cleanup without downgrading an account that has since passed its probe', async () => {
    const fail = vi.spyOn(localStorage, 'removeItem').mockImplementationOnce(() => { throw new Error('Interrupted') })
    await expect(checkAndMigrate()).rejects.toThrow('Interrupted')
    expect(source.has('accounts')).toBe(true)
    expect(mockStorage[passwordKey]).toBe('fixture-only')
    fail.mockRestore()
    chromeMock.runtime.sendMessage.mockResolvedValueOnce({ success: true })
    await accounts().testConnection(id)
    await checkAndMigrate()
    expect(targets()[0].connected).toBe(true)
    expect(source.has('accounts')).toBe(false)
  })

  it('cleans a retired key on restart if deletion stopped after committing the metadata', async () => {
    await checkAndMigrate()
    chromeMock.storage.local.remove.mockRejectedValueOnce(new Error('Interrupted'))
    await expect(accounts().removeAccount(id)).rejects.toThrow('Interrupted')
    expect(targets()).toEqual([])
    expect(mockStorage[passwordKey]).toBe('fixture-only')
    await migrateCmsAccountIds() // background service worker starts again
    expect(mockStorage).not.toHaveProperty(passwordKey)
    expect(source.has('accounts')).toBe(false)
  })

  it('never restores a deleted account when a probe resolves after deletion', async () => {
    await checkAndMigrate()
    let resolve!: (v: { success: boolean }) => void
    const started = new Promise<void>(ready => chromeMock.runtime.sendMessage.mockImplementationOnce(() => {
      ready()
      return new Promise(done => { resolve = done })
    }))
    const pending = accounts().testConnection(id)
    await started
    await accounts().removeAccount(id)
    resolve({ success: true })
    expect((await pending).success).toBe(false)
    expect(targets()).toEqual([])
    expect(mockStorage).not.toHaveProperty(passwordKey)
  })

  it('does not lose a timestamp credential or delete the active key when canonical rows collide', async () => {
    mockStorage.cmsAccounts = [{ ...site, id: 'cms_old', isConnected: true }, { ...site, id, isConnected: true }]
    mockStorage.cms_pwd_cms_old = 'fixture-only'
    mockStorage[passwordKey] = 'rotated-fixture'
    chromeMock.storage.local.set.mockRejectedValueOnce(new Error('Quota'))
    await expect(migrateCmsAccountIds()).rejects.toThrow('Quota')
    expect(mockStorage.cms_pwd_cms_old).toBe('fixture-only')
    expect(mockStorage[passwordKey]).toBe('rotated-fixture')
    await checkAndMigrate()
    expect(mockStorage.cmsAccounts.map((a: {id: string}) => a.id)).toEqual([id])
    expect(mockStorage[passwordKey]).toBe('rotated-fixture')
    expect(mockStorage).not.toHaveProperty('cms_pwd_cms_old')
    expect(source.has('accounts')).toBe(false)
  })
})

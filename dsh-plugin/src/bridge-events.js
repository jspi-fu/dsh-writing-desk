import { statSync, watch } from 'node:fs'
import { basename, dirname } from 'node:path'
import { bridgePaths, bridgeStatusSnapshot } from './bridge.js'

function watchLocations(paths) {
  const directories = [paths.root, paths.connections, paths.inbox, paths.outbox, paths.receipts]
  const locations = new Map()
  for (const directory of directories) {
    let path = directory
    let child = null
    while (path) {
      try {
        const info = statSync(path)
        if (!info.isDirectory()) throw new Error('Bridge watch path is not a directory')
        let location = locations.get(path)
        if (!location) {
          location = { path, identity: `${info.dev}:${info.ino}`, all: false, names: new Set() }
          locations.set(path, location)
        }
        if (path === directory && directory !== paths.root) location.all = true
        if (child) location.names.add(basename(child))
        if (path === paths.root) {
          location.names.add(basename(paths.pairing ?? `${paths.root}/native.json`))
          location.names.add('catalog.json')
        }
      } catch (error) {
        if (error.code !== 'ENOENT') throw error
      }
      const parent = dirname(path)
      if (parent === path) break
      child = path
      path = parent
    }
  }
  if (!locations.size) throw new Error('Bridge watch ancestor unavailable')
  return locations
}

export function createBridgeEvents({ paths = bridgePaths, read = bridgeStatusSnapshot, watchImpl = watch, now = Date.now } = {}) {
  const getPaths = typeof paths === 'function' ? paths : () => paths
  const subscribers = new Set()
  let active = null
  let disposed = false

  const isActive = session => active === session && session.live

  const closeWatcher = entry => {
    entry.live = false
    try { entry.watcher.close() } catch {}
  }

  const stop = session => {
    session.live = false
    if (active === session) active = null
    if (session.expiry !== null) clearTimeout(session.expiry)
    session.expiry = null
    for (const entry of session.watchers.values()) closeWatcher(entry)
    session.watchers.clear()
  }

  const fail = session => {
    if (!isActive(session)) return
    const listeners = [...subscribers]
    subscribers.clear()
    stop(session)
    for (const subscription of listeners) {
      if (!subscription.live) continue
      subscription.live = false
      try { subscription.listener({ type: 'unavailable', data: {} }) } catch {}
    }
  }

  const emit = (session, data) => {
    if (!isActive(session)) return
    for (const subscription of [...subscribers]) {
      if (!subscription.live || !subscribers.has(subscription)) continue
      try { subscription.listener({ type: 'status', data }) } catch {
        subscription.live = false
        subscribers.delete(subscription)
      }
    }
    if (!subscribers.size && isActive(session)) stop(session)
  }

  const armExpiry = (session, expiresAt) => {
    if (session.expiry !== null) clearTimeout(session.expiry)
    session.expiry = null
    if (!Number.isFinite(expiresAt)) return
    session.expiry = setTimeout(() => {
      session.expiry = null
      if (isActive(session)) requestRead(session)
    }, Math.max(0, expiresAt - now()))
    session.expiry.unref?.()
  }

  const reconcile = session => {
    const locations = watchLocations(getPaths())
    for (const [path, entry] of session.watchers) {
      const location = locations.get(path)
      if (location?.identity === entry.location.identity) {
        entry.location = location
        locations.delete(path)
      } else {
        session.watchers.delete(path)
        closeWatcher(entry)
      }
    }
    for (const [path, location] of locations) {
      const entry = { location, watcher: null, live: true }
      const watcher = watchImpl(path, { persistent: false }, (event, filename) => {
        if (!entry.live || !isActive(session)) return
        const name = filename == null ? null : String(filename).replace(/\\/g, '/').split('/')[0]
        const relevant = entry.location.all ? name?.endsWith('.json') : entry.location.names.has(name)
        if (name && !relevant && !(event === 'rename' && name === basename(path))) return
        requestRead(session, event === 'rename' || !name)
      })
      entry.watcher = watcher
      session.watchers.set(path, entry)
      watcher.on('error', () => { if (entry.live) fail(session) })
      watcher.on('close', () => { if (entry.live) fail(session) })
    }
  }

  const drain = async session => {
    if (!isActive(session) || session.reading) return
    session.reading = true
    try {
      while (session.dirty && isActive(session)) {
        session.dirty = false
        if (session.reconcile) {
          session.reconcile = false
          reconcile(session)
        }
        const snapshot = await read({ now })
        if (!isActive(session)) return
        if (session.dirty) continue
        armExpiry(session, snapshot.expiresAt)
        emit(session, { ...snapshot.status, catalogAt: snapshot.catalogAt ?? null })
      }
    } catch {
      fail(session)
    } finally {
      session.reading = false
    }
  }

  const requestRead = (session, reconcileWatches = false) => {
    if (!isActive(session)) return
    session.dirty = true
    session.reconcile ||= reconcileWatches
    if (session.reading || session.queued) return
    session.queued = true
    queueMicrotask(() => {
      session.queued = false
      if (isActive(session)) drain(session)
    })
  }

  return {
    subscribe(listener) {
      if (disposed) {
        let cancelled = false
        queueMicrotask(() => {
          if (!cancelled) {
            try { listener({ type: 'unavailable', data: {} }) } catch {}
          }
        })
        return () => { cancelled = true }
      }
      const subscription = { listener, live: true }
      subscribers.add(subscription)
      if (!active) active = { live: true, watchers: new Map(), expiry: null, reading: false, queued: false, dirty: false, reconcile: true }
      requestRead(active)
      return () => {
        if (!subscription.live) return
        subscription.live = false
        subscribers.delete(subscription)
        if (!subscribers.size && active) stop(active)
      }
    },
    close() {
      disposed = true
      if (active) fail(active)
    },
    notify() {
      if (active && !disposed) requestRead(active)
    },
    get size() { return subscribers.size },
  }
}

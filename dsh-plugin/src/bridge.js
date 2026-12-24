import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, rename, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { applyOps, newId } from './ops.js'
import { readPairing } from './pairing.js'
import { dshHome } from './store.js'
import { tr } from './i18n.js'
import { isDispatchTarget, isStaticDispatchTarget, readDispatchTargets, targetLabel, targetsPath } from './targets.js'
import { MAX_DISPATCH_TARGETS } from './platforms.js'
import { isHttpUrl } from './url.js'
import { currentSnapshot } from './work.js'
import { normalizeCrops } from '../client/cover-crop.js'

export function bridgePaths() {
  const root = join(dshHome(), 'writing-desk', 'bridge')
  return {
    root,
    inbox: join(root, 'inbox'),
    outbox: join(root, 'outbox'),
    receipts: join(root, 'receipts'),
    catalog: join(root, 'catalog.json'),
    targets: targetsPath(),
    heartbeat: join(root, 'heartbeat'),
    presence: join(root, 'presence.json'),
    pairing: join(root, 'native.json'),
    connections: join(root, 'connections'),
  }
}

const CONNECTION_FRESH_MS = 9_000

async function readPresence(now, { strict = false } = {}) {
  const dir = bridgePaths().connections
  let names
  try { names = await readdir(dir) } catch (error) {
    if (error.code === 'ENOENT') return { connected: false, lastSeenAt: null, expiresAt: null }
    throw error
  }
  let connected = false, lastSeen = null, latestValidExpiry = null
  for (const name of names) {
    if (!/^[\w-]+\.json$/.test(name)) continue
    let content
    try { content = await readFile(join(dir, name), 'utf8') } catch (error) {
      if (error.code === 'ENOENT') continue
      throw error
    }
    let presence
    try { presence = JSON.parse(content) } catch (error) {
      if (strict) throw error
      continue
    }
    const at = Date.parse(presence?.at)
    if (!Number.isFinite(at)) continue
    if (lastSeen === null || at > lastSeen) lastSeen = at
    const age = now() - at
    if (age >= 0 && age < CONNECTION_FRESH_MS) {
      connected = true
      const expiry = at + CONNECTION_FRESH_MS
      if (latestValidExpiry === null || expiry > latestValidExpiry) latestValidExpiry = expiry
    }
  }
  return {
    connected,
    lastSeenAt: lastSeen === null ? null : new Date(lastSeen).toISOString(),
    expiresAt: latestValidExpiry,
  }
}

async function ensureBridgeDirs() {
  const paths = bridgePaths()
  for (const dir of [paths.root, paths.inbox, paths.outbox, paths.receipts]) {
    await mkdir(dir, { recursive: true })
  }
  return paths
}

export async function touchHeartbeat() {
  const paths = await ensureBridgeDirs()
  const now = new Date()
  try {
    await utimes(paths.heartbeat, now, now)
  } catch {
    await writeFile(paths.heartbeat, '')
  }
  return paths
}

async function claim(file) {
  try {
    await rename(file, `${file}.claiming`)
    return true
  } catch {
    return false
  }
}

async function readClaimed(file) {
  try {
    return JSON.parse(await readFile(`${file}.claiming`, 'utf8'))
  } catch {
    return null
  }
}

async function writeReceipt(name, body) {
  const paths = await ensureBridgeDirs()
  const file = join(paths.receipts, name)
  await writeFile(`${file}.tmp`, JSON.stringify({ ...body, at: new Date().toISOString() }))
  await rename(`${file}.tmp`, file)
}

function text(value, cap) {
  return typeof value === 'string' ? value.slice(0, cap) : undefined
}

function tagUpdate(value) {
  if (!Array.isArray(value)) return null
  const tags = []
  for (const raw of value) {
    if (typeof raw !== 'string') return null
    const tag = raw.trim().slice(0, 48)
    if (tag && !tags.includes(tag)) tags.push(tag)
  }
  return tags.length <= 12 ? tags : null
}

function publishTags(value) {
  if (!Array.isArray(value)) return []
  return [...new Set(value.filter(tag => typeof tag === 'string' && tag.trim()).map(tag => tag.trim().slice(0, 48)))].slice(0, 24)
}

async function normalizeCover(cover, filesDir) {
  if (typeof cover !== 'string' || !cover) return null
  const match = /^data:image\/(png|jpeg|webp);base64,([\w+/=]+)$/.exec(cover)
  if (match) {
    if (match[2].length > 1_000_000) throw new Error(tr('封面图片太大'))
    const buffer = Buffer.from(match[2], 'base64')
    const name = `${newId('b')}.${match[1] === 'jpeg' ? 'jpg' : match[1]}`
    await writeFile(join(filesDir, name), buffer)
    return `/writing-desk/files/${name}`
  }
  if (isHttpUrl(cover)) return cover
  throw new Error(tr('封面地址不受支持'))
}

export function normalizeCaptureUrl(url) {
  let parsed
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
  parsed.hash = ''
  for (const key of [...parsed.searchParams.keys()]) {
    if (/^(utm_\w+|fbclid|gclid)$/i.test(key)) parsed.searchParams.delete(key)
  }
  parsed.searchParams.sort()
  parsed.search = parsed.searchParams.toString()
  const cleanPath = parsed.pathname.length > 1 ? parsed.pathname.replace(/\/+$/, '') : parsed.pathname
  return `${parsed.origin}${cleanPath}${parsed.search}`
}

async function importOp(payload, filesDir, draft) {
  const url = typeof payload.url === 'string' ? payload.url.trim() : ''
  if (!isHttpUrl(url)) throw new Error(tr('链接必须是 http(s) 地址'))
  const tags = Array.isArray(payload.tags)
    ? payload.tags.filter(tag => typeof tag === 'string' && tag.trim()).map(tag => tag.trim().slice(0, 48)).slice(0, 12)
    : []
  const cover = await normalizeCover(payload.cover, filesDir)
  const fields = {
    kind: 'web',
    title: text(payload.title?.trim(), 300) || url,
    body: text(payload.body, 200000) ?? '',
    url,
    source: text(payload.siteName, 100),
    tags,
    media: cover ? { src: cover } : null,
    via: 'capture',
  }
  const replaceItemId = typeof payload.replaceItemId === 'string' ? payload.replaceItemId : ''
  if (replaceItemId && draft.items.some(row => row.id === replaceItemId)) {
    return { op: 'update_item', id: replaceItemId, ...fields }
  }
  const key = normalizeCaptureUrl(url)
  if (key) {
    const hit = draft.items.find(row => row.via === 'capture' && normalizeCaptureUrl(row.url) === key)
    if (hit) return { duplicateOf: hit.id }
  }
  return { op: 'add_item', ...fields }
}

const SEEN_CAP = 256

function digestHash(value) {
  return createHash('sha256').update(value).digest('hex')
}

function sameDigest(stored, digest) {
  return stored === digest || stored === digestHash(digest)
}

function rememberSeen(draft, operationId, digest, result) {
  const seen = draft.bridgeSeen ?? (draft.bridgeSeen = {})
  seen[operationId] = { digest: digestHash(digest), result, at: new Date().toISOString() }
  const keys = Object.keys(seen)
  for (const key of keys.slice(0, Math.max(0, keys.length - SEEN_CAP))) delete seen[key]
}

function importDigest(payload) {
  return JSON.stringify([
    payload.url, payload.title, payload.body, payload.siteName,
    Array.isArray(payload.tags) ? payload.tags : [], payload.cover ?? null,
    payload.replaceItemId ?? null,
  ])
}

function dispatchDigest(payload, version = 3) {
  return JSON.stringify([payload.itemId, payload.results ?? [], ...(version >= 3 ? [payload.snapshot ?? null] : [])])
}

function receiptSnapshot(value) {
  const snapshot = currentSnapshot(value)
  if (!snapshot) return undefined
  const sequenced = snapshot.dispatchSequence !== undefined
  if (sequenced && (!Number.isSafeInteger(snapshot.dispatchSequence) || snapshot.dispatchSequence < 1 || typeof snapshot.draftId !== 'string' || !snapshot.draftId)) return undefined
  if (typeof snapshot.article !== 'string' || !Number.isSafeInteger(snapshot.rev) || snapshot.rev < 0) {
    return sequenced ? { draftId: snapshot.draftId, dispatchSequence: snapshot.dispatchSequence } : undefined
  }
  if (!sequenced && (typeof snapshot.draftId !== 'string' || !snapshot.draftId)) snapshot.draftId = 'general'
  return snapshot
}

async function digestTagFile(store, file, name) {
  const payload = await readClaimed(file)
  const operationId = name.slice('tags-'.length, -'.json'.length)
  try {
    if (!payload || typeof payload.operationId !== 'string') throw new Error(tr('投递格式无效'))
    if (!isHttpUrl(payload.url)) throw new Error(tr('链接必须是 http(s) 地址'))
    const tags = tagUpdate(payload.tags)
    if (!tags) throw new Error(tr('标签格式无效'))
    const result = await store.mutate(tr('从浏览器更新标签'), (draft) => {
      const item = draft.items.find(row => row.url === payload.url)
      if (!item) throw Object.assign(new Error('item-not-found'), { itemNotFound: true })
      const { errors } = applyOps(draft, [{ op: 'update_item', id: item.id, tags }])
      if (errors.length) throw new Error(errors[0])
      return { id: item.id }
    }, { undoable: false })
    await writeReceipt(`tags-${operationId}.json`, { ok: true, itemId: result.id, operationId })
    await rm(`${file}.claiming`, { force: true })
    return true
  } catch (err) {
    await writeReceipt(`tags-${operationId}.json`, {
      ok: false,
      error: err.itemNotFound ? 'item-not-found' : String(err.message || err),
      operationId,
    })
    await rename(`${file}.claiming`, `${file}.failed`).catch(() => {})
    return false
  }
}

export async function digestInbox(store, filesDir) {
  const paths = await ensureBridgeDirs()
  await mkdir(filesDir, { recursive: true })
  let names = []
  try {
    names = (await readdir(paths.inbox)).filter(name => /^(import|tags)-[\w-]+\.json$/.test(name))
  } catch {
    return { imported: 0, failed: 0, updated: 0 }
  }
  let imported = 0
  let failed = 0
  let updated = 0
  for (const name of names) {
    const file = join(paths.inbox, name)
    if (!await claim(file)) continue
    if (name.startsWith('tags-')) {
      if (await digestTagFile(store, file, name)) updated += 1
      else failed += 1
      continue
    }
    const payload = await readClaimed(file)
    const operationId = name.slice('import-'.length, -'.json'.length)
    try {
      if (!payload || typeof payload.operationId !== 'string') throw new Error(tr('投递格式无效'))
      const label = text(payload.title?.trim(), 12) || text(payload.url, 12) || ''
      const result = await store.mutate(tr('从浏览器收下《{title}》', { title: label }), async (draft) => {
        const digest = importDigest(payload)
        const seen = draft.bridgeSeen?.[operationId]
        if (seen) {
          if (!sameDigest(seen.digest, digest)) throw new Error(tr('同一编号的投递内容与上次不同,拒绝处理'))
          return { id: seen.result?.id, ...(seen.result?.duplicate ? { duplicate: true } : {}), replaced: seen.result?.replaced, replay: true }
        }
        const op = await importOp(payload, filesDir, draft)
        if (op.duplicateOf) {
          const out = { id: op.duplicateOf, duplicate: true }
          rememberSeen(draft, operationId, digest, out)
          return out
        }
        const { receipts, errors } = applyOps(draft, [op])
        if (errors.length) throw new Error(errors[0])
        const out = { id: receipts[0]?.target, replaced: op.op === 'update_item' }
        rememberSeen(draft, operationId, digest, out)
        return out
      }, { undoable: false })
      await writeReceipt(`import-${operationId}.json`, {
        ok: true,
        itemId: result.id,
        operationId,
        ...(result.duplicate ? { duplicate: true } : {}),
        ...(result.replaced ? { replaced: true } : {}),
        ...(result.replay ? { replay: true } : {}),
      })
      imported += 1
      await rm(`${file}.claiming`, { force: true })
    } catch (err) {
      failed += 1
      await writeReceipt(`import-${operationId}.json`, { ok: false, error: String(err.message || err), operationId })
      await rename(`${file}.claiming`, `${file}.failed`).catch(() => {})
    }
  }
  return { imported, failed, updated }
}

export async function digestReceipts(store, { autoArchive = true } = {}) {
  const paths = await ensureBridgeDirs()
  const targets = await readDispatchTargets()
  let names = []
  try {
    names = (await readdir(paths.receipts)).filter(name => /^dispatch-[\w-]+\.json$/.test(name))
  } catch {
    return
  }
  for (const name of names) {
    const file = join(paths.receipts, name)
    if (!await claim(file)) continue
    const payload = await readClaimed(file)
    try {
      if (!payload || typeof payload.operationId !== 'string' || typeof payload.itemId !== 'string') {
        throw new Error(tr('回执格式无效'))
      }
      const results = Array.isArray(payload.results) ? payload.results : []
      const snapshot = receiptSnapshot(payload.snapshot)
      const ops = [], legacyResults = [], platforms = new Set()
      for (const [index, row] of results.entries()) {
        if (!row || !isDispatchTarget(row.platform, targets)) continue
        const url = typeof row.url === 'string' && row.url ? row.url : null
        const safeUrl = url && isHttpUrl(url) ? url : null
        const legacyRow = {
          platform: row.platform,
          ...(isStaticDispatchTarget(row.platform)
            ? {}
            : { label: text(row.platformName, 60) || targetLabel(row.platform, targets) }),
          ok: row.ok === true,
          ...(safeUrl ? { url: safeUrl } : {}),
          ...(row.ok !== true && typeof row.error === 'string' ? { error: row.error.slice(0, 200) } : {}),
        }
        if (index < 10) legacyResults.push(legacyRow)
        if (typeof row.ok !== 'boolean' || platforms.has(row.platform)) continue
        platforms.add(row.platform)
        const warning = row.ok && typeof row.warning === 'string' ? row.warning.trim() : ''
        const dispatch = warning ? { ...legacyRow, warning: warning.slice(0, 200) } : legacyRow
        ops.push({ op: 'record_work_dispatch', id: payload.itemId, operationId: payload.operationId, ...(snapshot ? { snapshot } : {}), dispatch })
        if (ops.length > MAX_DISPATCH_TARGETS) break
      }
      if (ops.length) {
        await store.mutate(tr('记下发布投递'), (draft) => {
          const currentResults = ops.map(op => op.dispatch)
          const digest = dispatchDigest({ itemId: payload.itemId, results: currentResults, snapshot })
          const seen = draft.bridgeSeen?.[payload.operationId]
          if (seen) {
            const version = seen.result?.receiptVersion ?? 1
            const compatible = version >= 3 ? digest : dispatchDigest({ itemId: payload.itemId, results: version === 2 ? currentResults : legacyResults }, 2)
            if (!sameDigest(seen.digest, compatible)) throw new Error(tr('同一编号的回执内容与上次不同,拒绝处理'))
            return { state: draft }
          }
          if (ops.length > MAX_DISPATCH_TARGETS) throw new Error(tr('每批最多投递 {n} 个目标', { n: MAX_DISPATCH_TARGETS }))
          const { errors } = applyOps(draft, ops, { autoArchive })
          if (errors.length) throw new Error(errors[0])
          rememberSeen(draft, payload.operationId, digest, { ok: true, receiptVersion: 3 })
          return { state: draft }
        }, { undoable: false })
      }
      await rm(`${file}.claiming`, { force: true })
    } catch {
      await rename(`${file}.claiming`, `${file}.failed`).catch(() => {})
    }
  }
}

export async function writePublishTask(task) {
  const paths = await ensureBridgeDirs()
  const targets = await readDispatchTargets()
  const platforms = [...new Set((Array.isArray(task.platforms) ? task.platforms : []).filter(p => isDispatchTarget(p, targets)))]
  if (!platforms.length) throw new Error(tr('没有可投递的平台'))
  if (platforms.length > MAX_DISPATCH_TARGETS) throw new Error(tr('每批最多投递 {n} 个目标', { n: MAX_DISPATCH_TARGETS }))
  const operationId = randomUUID()
  const articleHtml = typeof task.articleHtml === 'string' ? task.articleHtml : undefined
  const snapshot = currentSnapshot(task.snapshot)
  if (snapshot && (typeof snapshot.draftId !== 'string' || !snapshot.draftId
    || !Number.isSafeInteger(snapshot.rev) || snapshot.rev < 0
    || !Number.isSafeInteger(snapshot.contentRev) || snapshot.contentRev < 0
    || !Number.isSafeInteger(snapshot.dispatchSequence) || snapshot.dispatchSequence < 1
    || typeof snapshot.article !== 'string')) {
    throw new Error(tr('投递快照缺少稿件身份或顺序'))
  }
  const cover = text(task.cover, 200)
  const digest = text(task.digest, 120) || text(task.snapshot?.digest, 120)
  const tags = publishTags(task.tags ?? task.snapshot?.tags)
  const coverCrops = normalizeCrops(task.coverCrops) ?? undefined
  const payload = {
    kind: 'publish',
    operationId,
    itemId: String(task.itemId),
    title: text(task.title, 200) ?? '',
    articleMd: typeof task.articleMd === 'string' ? task.articleMd : '',
    ...(articleHtml ? { articleHtml } : {}),
    ...(cover ? { cover } : {}),
    ...(digest ? { digest } : {}),
    ...(tags.length ? { tags } : {}),
    ...(cover && coverCrops ? { coverCrops } : {}),
    ...(snapshot ? { snapshot } : {}),
    images: task.images ?? {},
    platforms,
  }
  const file = join(paths.outbox, `publish-${operationId}.json`)
  await writeFile(`${file}.tmp`, JSON.stringify(payload))
  await rename(`${file}.tmp`, file)
  return { operationId, file, platforms }
}

export async function writeCatalog(store, state) {
  const paths = await ensureBridgeDirs()
  const current = state ?? await store.read()
  const tags = []
  const seenTags = new Set()
  const entries = []
  for (const item of current.items ?? []) {
    const itemTags = (Array.isArray(item.tags) ? item.tags : []).filter(tag => typeof tag === 'string')
    for (const tag of itemTags) {
      if (!tag || seenTags.has(tag)) continue
      seenTags.add(tag)
      tags.push(tag)
    }
    if (typeof item.url === 'string' && item.url) entries.push([item.url, item.id, itemTags])
  }
  const sorted = entries.sort(([a], [b]) => a.localeCompare(b))
  const sortedUrls = Object.fromEntries(sorted.map(([url, id]) => [url, id]))
  const items = Object.fromEntries(sorted.map(([url, id, itemTags]) => [url, { id, tags: itemTags }]))
  try {
    const previous = JSON.parse(await readFile(paths.catalog, 'utf8'))
    if (JSON.stringify([previous.tags, previous.urls, previous.items]) === JSON.stringify([tags, sortedUrls, items])) return false
  } catch {}
  const body = { at: new Date().toISOString(), tags, urls: sortedUrls, items }
  const tmp = `${paths.catalog}.${process.pid}.tmp`
  await writeFile(tmp, JSON.stringify(body))
  await rename(tmp, paths.catalog)
  return true
}

async function readPairingSnapshot(file) {
  let raw
  try {
    raw = JSON.parse(await readFile(file, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
  const browsers = Object.entries(raw.vendors ?? {}).filter(([, ok]) => ok === true).map(([vendor]) => vendor)
  return {
    paired: raw.supported === true && browsers.length > 0,
    extensionId: typeof raw.extensionId === 'string' ? raw.extensionId : null,
    registeredAt: typeof raw.registeredAt === 'string' ? raw.registeredAt : null,
    browsers,
  }
}

const catalogAtCache = new Map()

async function readCatalogAt(paths) {
  let info
  try {
    info = await stat(paths.catalog)
  } catch {
    catalogAtCache.delete(paths.catalog)
    return null
  }
  const cached = catalogAtCache.get(paths.catalog)
  if (cached && cached.mtimeMs === info.mtimeMs && cached.size === info.size) return cached.at
  try {
    const raw = JSON.parse(await readFile(paths.catalog, 'utf8'))
    const at = typeof raw?.at === 'string' ? raw.at : null
    catalogAtCache.set(paths.catalog, { mtimeMs: info.mtimeMs, size: info.size, at })
    return at
  } catch {
    catalogAtCache.delete(paths.catalog)
    return null
  }
}

async function readBridgeStatus({ now = Date.now, strict = false } = {}) {
  const paths = bridgePaths()
  const count = async dir => {
    try {
      return (await readdir(dir)).filter(name => name.endsWith('.json')).length
    } catch (error) {
      if (strict && error.code !== 'ENOENT') throw error
      return 0
    }
  }
  const pairing = strict ? await readPairingSnapshot(paths.pairing) : await readPairing()
  const presence = await readPresence(now, { strict })
  return {
    status: {
      paired: pairing?.paired ?? false,
      connected: presence.connected,
      lastSeenAt: presence.lastSeenAt,
      extensionId: pairing?.extensionId ?? null,
      registeredAt: pairing?.registeredAt ?? null,
      browsers: pairing?.browsers ?? [],
      pending: {
        inbox: await count(paths.inbox),
        outbox: await count(paths.outbox),
        receipts: await count(paths.receipts),
      },
    },
    expiresAt: presence.expiresAt,
    catalogAt: await readCatalogAt(paths),
  }
}

export async function bridgeStatus(options = {}) {
  return (await readBridgeStatus(options)).status
}

export async function bridgeStatusSnapshot(options = {}) {
  return readBridgeStatus({ ...options, strict: true })
}

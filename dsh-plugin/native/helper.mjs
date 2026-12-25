import { randomBytes, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import os from 'node:os'
import { sanitizeTargetSnapshot } from '../src/targets-schema.js'
import { isHttpUrl } from '../src/url.js'

export const HOST_NAME = 'app.dswritesync.plugin'
export const EXTENSION_ID = 'hhkhkekbflmcnpbiiihpmgecpaicblbd'
export const PROTOCOL_VERSION = 1

export const CHUNK_B64 = 800_000
const CAPTURE_BODY_LIMIT = 4_000_000
const STALE_CLAIM_MS = 30 * 60 * 1000
const LEASE_NAME = /^publish-([\w-]+)\.json\.claiming\.([0-9a-z]+)\.[\w-]{16}$/
const DONE_NAME = /^publish-([\w-]+)\.done\.([\w-]{16})$/
const TRANSITION_ATTEMPTS = 4
const nonce = () => randomBytes(12).toString('base64url')
const DSH_FRESH_MS = 15_000
const HEARTBEAT_FRESH_MS = 45_000
const HEARTBEAT_INTERVAL_MS = 3_000
const LOG_MAX = 256_000

const MIME_TYPES = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp',
}

export function mailboxPaths(env = process.env) {
  const root = path.join(env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'writing-desk', 'bridge')
  return {
    root,
    inbox: path.join(root, 'inbox'),
    outbox: path.join(root, 'outbox'),
    receipts: path.join(root, 'receipts'),
    catalog: path.join(root, 'catalog.json'),
    targets: path.join(root, 'targets.json'),
    heartbeat: path.join(root, 'heartbeat'),
    connections: path.join(root, 'connections'),
    log: path.join(root, 'helper.log'),
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function coverCropsOf(value) {
  const rectOf = rect => (isPlainObject(rect) && ['x1', 'y1', 'x2', 'y2'].every(key => Number.isFinite(rect[key]))
    ? { x1: rect.x1, y1: rect.y1, x2: rect.x2, y2: rect.y2 }
    : null)
  if (!isPlainObject(value)) return null
  const head = rectOf(value.head)
  const card = rectOf(value.card)
  return head && card ? { head, card } : null
}

export async function writeJsonAtomic(file, value) {
  await fsp.mkdir(path.dirname(file), { recursive: true })
  const tmp = `${file}.${randomUUID()}.tmp`
  try {
    await fsp.writeFile(tmp, JSON.stringify(value))
    for (let attempt = 0; ; attempt++) {
      try {
        await fsp.rename(tmp, file)
        return
      } catch (error) {
        if (attempt === 4 || (error.code !== 'EPERM' && error.code !== 'EEXIST')) throw error
        await new Promise(resolve => setTimeout(resolve, 10 * 2 ** attempt))
      }
    }
  } catch (error) {
    await fsp.rm(tmp, { force: true }).catch(() => {})
    throw error
  }
}

export function safeOperationId(value) {
  return typeof value === 'string' && /^[\w-]{1,200}$/.test(value) ? value : null
}

function tagList(value) {
  if (!Array.isArray(value)) return null
  const tags = []
  for (const raw of value) {
    if (typeof raw !== 'string') return null
    const tag = raw.trim().slice(0, 48)
    if (tag && !tags.includes(tag)) tags.push(tag)
  }
  return tags.length <= 12 ? tags : null
}

export function originFromArgv(argv) {
  const marker = `chrome-extension://${EXTENSION_ID}/`
  return argv.find(arg => arg === marker) || null
}

export function writeMessage(value, fd = 1) {
  const body = Buffer.from(JSON.stringify(value), 'utf8')
  const frame = Buffer.concat([Buffer.from(new Uint32Array([body.length]).buffer), body])
  let offset = 0
  while (offset < frame.length) {
    offset += fs.writeSync(fd, frame, offset)
  }
}

export function createCore({ paths = mailboxPaths(), now = Date.now, startedAt = Date.now(), log = () => {} } = {}) {
  const blobCache = new Map()

  async function ensureDirs() {
    for (const dir of [paths.root, paths.inbox, paths.outbox, paths.receipts]) {
      await fsp.mkdir(dir, { recursive: true })
    }
  }

  async function readJson(file) {
    try {
      return JSON.parse(await fsp.readFile(file, 'utf8'))
    } catch {
      return null
    }
  }

  async function fileExists(file) {
    try { await fsp.stat(file); return true } catch (error) {
      if (error.code === 'ENOENT') return false
      throw error
    }
  }

  async function dshActive() {
    try {
      const info = await fsp.stat(paths.heartbeat)
      return now() - info.mtimeMs < HEARTBEAT_FRESH_MS
    } catch {
    }
    try {
      const info = await fsp.stat(paths.catalog)
      return now() - info.mtimeMs < DSH_FRESH_MS
    } catch {
      return false
    }
  }

  const presenceFile = path.join(paths.connections, `${randomUUID()}.json`)

  async function touchPresence(extra = {}) {
    await writeJsonAtomic(presenceFile, { ...extra, at: new Date(now()).toISOString(), pid: process.pid })
  }

  async function clearPresence() {
    await fsp.rm(presenceFile, { force: true })
  }

  async function ringLog(entry) {
    try {
      await ensureDirs()
      try {
        const info = await fsp.stat(paths.log)
        if (info.size > LOG_MAX) {
          await fsp.rm(`${paths.log}.1`, { force: true })
          await fsp.rename(paths.log, `${paths.log}.1`)
        }
      } catch {}
      await fsp.appendFile(paths.log, JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n')
    } catch {}
  }

  function base64Shards(b64) {
    const shards = Math.max(1, Math.ceil(b64.length / CHUNK_B64))
    return { shards }
  }

  const queuedTask = id => path.join(paths.outbox, `publish-${id}.json`)
  const receiptPath = id => path.join(paths.receipts, `dispatch-${id}.json`)
  const generation = (id, stamp) => `${queuedTask(id)}.claiming.${Math.trunc(stamp).toString(36)}.${nonce()}`

  // 每次续租换一个永不复用的目录名。只有移走所读代次的进程能提交，旧观察不能覆盖新结果。
  async function move(from, to) {
    try { await fsp.rename(from, to); return true } catch (error) {
      if (error.code === 'ENOENT') return false
      throw error
    }
  }

  async function removeEmpty(dir) {
    try { await fsp.rmdir(dir) } catch (error) {
      if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(error.code)) throw error
    }
  }

  async function adopt(id, file, stamp) {
    const dir = generation(id, stamp)
    await fsp.mkdir(dir)
    if (await move(file, path.join(dir, 'task'))) return dir
    await removeEmpty(dir)
    return null
  }

  // 旧助手留下的是一个普通 .claiming 文件；升级不重置它已有的闲置时间。
  async function migrateClaim(id) {
    const file = `${queuedTask(id)}.claiming`
    let info
    try { info = await fsp.stat(file) } catch (error) {
      if (error.code === 'ENOENT') return null
      throw error
    }
    const receipt = receiptPath(id)
    if (await fileExists(receipt) || await fileExists(`${receipt}.claiming`) || await fileExists(`${receipt}.failed`)) {
      await fsp.rm(file, { force: true })
      return null
    }
    return adopt(id, file, info.mtimeMs)
  }

  async function currentLease(id) {
    const names = await fsp.readdir(paths.outbox)
    for (const name of names) {
      if (LEASE_NAME.exec(name)?.[1] !== id) continue
      const dir = path.join(paths.outbox, name)
      if (await fileExists(path.join(dir, 'task'))) return dir
    }
    return migrateClaim(id)
  }

  async function loadTask(id) {
    const dir = await currentLease(id)
    const task = dir && await readJson(path.join(dir, 'task'))
    return task ? { dir, task } : {}
  }

  async function renewLease(id) {
    for (let attempt = 0; attempt < TRANSITION_ATTEMPTS; attempt++) {
      const dir = await currentLease(id)
      if (dir && await move(dir, generation(id, now()))) return true
    }
    return false
  }

  // 提交时只原子改名目录；目录名选定其中一份已完整写入的候选回执。
  // 恢复只移动同一个源文件。即使宿主已消费目标，它也不会被再造。
  async function deliver(id, dir, candidate) {
    await fsp.mkdir(paths.receipts, { recursive: true })
    await move(path.join(dir, candidate), receiptPath(id))
    await fsp.rm(dir, { recursive: true, force: true })
    blobCache.delete(id)
  }

  async function commitReceipt(id, dir, value) {
    const candidate = nonce()
    try { await fsp.writeFile(path.join(dir, candidate), JSON.stringify(value), { flag: 'wx' }) } catch (error) {
      if (error.code === 'ENOENT') return false
      throw error
    }
    const done = path.join(paths.outbox, `publish-${id}.done.${candidate}`)
    if (!(await move(dir, done))) return false
    await deliver(id, done, candidate)
    return true
  }

  async function blobsFor(operationId) {
    const cached = blobCache.get(operationId)
    if (cached) return cached
    const { task } = await loadTask(operationId)
    if (!task) throw new Error('task not found')
    const article = Buffer.from(String(task.articleMd ?? ''), 'utf8').toString('base64')
    const articleHtml = typeof task.articleHtml === 'string' ? Buffer.from(task.articleHtml, 'utf8').toString('base64') : ''
    const images = new Map()
    if (isPlainObject(task.images)) {
      for (const [ref, file] of Object.entries(task.images)) {
        if (!ref || typeof file !== 'string') continue
        try {
          const bytes = await fsp.readFile(file)
          const mime = MIME_TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream'
          images.set(ref, { mime, b64: bytes.toString('base64') })
        } catch (error) {
          log({ dir: 'note', message: `image unreadable: ${ref}: ${error.message}` })
        }
      }
    }
    const blobs = { task, article, articleHtml, images }
    blobCache.set(operationId, blobs)
    for (const key of [...blobCache.keys()].slice(0, Math.max(0, blobCache.size - 8))) blobCache.delete(key)
    return blobs
  }

  async function listTasks() {
    let names = []
    try {
      names = await fsp.readdir(paths.outbox)
    } catch {
      return []
    }
    const tasks = []
    for (const name of names) {
      if (!/^publish-[\w-]+\.json$/.test(name)) continue
      const operationId = name.slice('publish-'.length, -'.json'.length)
      const task = await readJson(path.join(paths.outbox, name))
      if (!task) continue
      tasks.push(await taskMeta(operationId, task))
    }
    return tasks
  }

  async function taskMeta(operationId, task) {
    const article = base64Shards(Buffer.from(String(task.articleMd ?? ''), 'utf8').toString('base64'))
    const articleHtml = typeof task.articleHtml === 'string' && task.articleHtml
      ? base64Shards(Buffer.from(task.articleHtml, 'utf8').toString('base64'))
      : null
    const coverCrops = coverCropsOf(task.coverCrops)
    const tags = Array.isArray(task.tags)
      ? [...new Set(task.tags.filter(tag => typeof tag === 'string' && tag.trim()).map(tag => tag.trim().slice(0, 48)))].slice(0, 24)
      : []
    const images = []
    if (isPlainObject(task.images)) {
      for (const [ref, file] of Object.entries(task.images)) {
        if (!ref || typeof file !== 'string') continue
        try {
          const info = await fsp.stat(file)
          const b64len = 4 * Math.ceil(info.size / 3)
          const shards = Math.max(1, Math.ceil(b64len / CHUNK_B64))
          images.push({ ref, mime: MIME_TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream', shards })
        } catch {
          log({ dir: 'note', message: `image unreadable: ${ref}` })
        }
      }
    }
    return {
      operationId,
      itemId: String(task.itemId ?? ''),
      title: String(task.title ?? ''),
      platforms: Array.isArray(task.platforms) ? task.platforms.filter(row => typeof row === 'string') : [],
      article: { shards: article.shards },
      ...(articleHtml ? { articleHtml } : {}),
      ...(typeof task.cover === 'string' && task.cover ? { cover: task.cover } : {}),
      ...(typeof task.digest === 'string' && task.digest ? { digest: task.digest } : {}),
      ...(tags.length ? { tags } : {}),
      ...(coverCrops ? { coverCrops } : {}),
      images,
    }
  }

  const handlers = {
    async status() {
      return { ok: true, version: PROTOCOL_VERSION, dshActive: await dshActive() }
    },

    async catalog() {
      const raw = await readJson(paths.catalog)
      if (!isPlainObject(raw)) return { ok: true, at: new Date().toISOString(), tags: [], urls: {}, items: {} }
      const tags = Array.isArray(raw.tags) ? raw.tags.filter(tag => typeof tag === 'string') : []
      const urls = {}
      if (isPlainObject(raw.urls)) {
        for (const [url, itemId] of Object.entries(raw.urls)) {
          if (typeof itemId === 'string') urls[url] = itemId
        }
      }
      const items = {}
      if (isPlainObject(raw.items)) {
        for (const [url, entry] of Object.entries(raw.items)) {
          if (!isPlainObject(entry) || typeof entry.id !== 'string') continue
          items[url] = {
            id: entry.id,
            tags: Array.isArray(entry.tags) ? entry.tags.filter(tag => typeof tag === 'string') : [],
          }
        }
      }
      return { ok: true, at: typeof raw.at === 'string' ? raw.at : new Date().toISOString(), tags, urls, items }
    },

    async capture(body) {
      if (!isPlainObject(body)) return { ok: false, error: 'payload required' }
      const operationId = safeOperationId(body.operationId)
      if (!operationId) return { ok: false, error: 'operationId required' }
      const serialized = JSON.stringify(body)
      if (serialized.length > CAPTURE_BODY_LIMIT) return { ok: false, error: 'payload too large' }
      await ensureDirs()
      await writeJsonAtomic(path.join(paths.inbox, `import-${operationId}.json`), { ...body, operationId })
      log({ dir: 'note', message: `captured ${operationId}` })
      return { ok: true, operationId, queued: true, dshActive: await dshActive() }
    },

    async tags(body) {
      if (!isPlainObject(body)) return { ok: false, error: 'payload required' }
      const operationId = safeOperationId(body.operationId)
      if (!operationId) return { ok: false, error: 'operationId required' }
      if (!isHttpUrl(body.url)) return { ok: false, error: 'url must be http(s)' }
      const tags = tagList(body.tags)
      if (!tags) return { ok: false, error: 'tags invalid' }
      await ensureDirs()
      await writeJsonAtomic(path.join(paths.inbox, `tags-${operationId}.json`), { operationId, url: body.url, tags })
      log({ dir: 'note', message: `tags ${operationId}` })
      return { ok: true, queued: true }
    },

    async tasks() {
      return { ok: true, tasks: await listTasks() }
    },

    async targets(body) {
      const snapshot = sanitizeTargetSnapshot(body)
      if (!snapshot) return { ok: false, error: 'payload required' }
      await ensureDirs()
      await writeJsonAtomic(paths.targets, snapshot)
      return { ok: true }
    },

    async claim(body) {
      const operationId = safeOperationId(body?.operationId)
      if (!operationId) return { ok: false, error: 'operationId required' }
      await ensureDirs()
      const file = queuedTask(operationId)
      if (await fileExists(file)) await adopt(operationId, file, now())
      const { task } = await loadTask(operationId)
      if (!task || !(await renewLease(operationId))) return { ok: false, error: 'task not found' }
      return { ok: true, task: await taskMeta(operationId, task) }
    },

    async content(body) {
      const operationId = safeOperationId(body?.operationId)
      if (!operationId) return { ok: false, error: 'operationId required' }
      const shard = Number(body?.shard)
      if (!Number.isInteger(shard) || shard < 0) return { ok: false, error: 'shard required' }
      let blobs
      try {
        blobs = await blobsFor(operationId)
      } catch {
        return { ok: false, error: 'task not found' }
      }
      let b64 = ''
      let mime = 'text/plain'
      if (body?.name === 'article') {
        b64 = blobs.article
      } else if (body?.name === 'article-html') {
        b64 = blobs.articleHtml
      } else if (typeof body?.name === 'string' && body.name.startsWith('images/')) {
        const image = blobs.images.get(body.name)
        if (!image) return { ok: false, error: 'unknown content name' }
        b64 = image.b64
        mime = image.mime
      } else {
        return { ok: false, error: 'unknown content name' }
      }
      const { shards } = base64Shards(b64)
      if (shard >= shards) return { ok: false, error: 'shard out of range' }
      if (!(await renewLease(operationId))) {
        blobCache.delete(operationId)
        return { ok: false, error: 'task not found' }
      }
      return { ok: true, name: body.name, shard, shards, mime, data: b64.slice(shard * CHUNK_B64, (shard + 1) * CHUNK_B64) }
    },

    async receipt(body) {
      const payload = isPlainObject(body?.payload) ? body.payload : null
      const operationId = safeOperationId(payload?.operationId)
      if (!operationId) return { ok: false, error: 'operationId required' }
      await ensureDirs()
      const next = snapshot => ({ ...payload, operationId, ...(isPlainObject(snapshot) ? { snapshot } : {}), at: new Date(now()).toISOString() })
      for (let attempt = 0; attempt < TRANSITION_ATTEMPTS; attempt++) {
        const { dir, task } = await loadTask(operationId)
        if (task && await commitReceipt(operationId, dir, next(task.snapshot))) return { ok: true }
      }
      // 退出发生在提交和交付之间时，重试也能补完原来的回执。无活租约不能再生回执。
      for (const name of await fsp.readdir(paths.outbox)) {
        const done = DONE_NAME.exec(name)
        if (done?.[1] === operationId) await deliver(operationId, path.join(paths.outbox, name), done[2])
      }
      const existing = await readJson(receiptPath(operationId))
      if (!existing) return { ok: false, error: 'task not found' }
      const canonical = value => {
        if (Array.isArray(value)) return value.map(canonical)
        if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]))
        return value
      }
      const same = JSON.stringify(canonical({ ...existing, at: null })) === JSON.stringify(canonical({ ...next(existing.snapshot), at: null }))
      return same ? { ok: true } : { ok: false, error: 'receipt conflict for same operationId' }
    },
  }

  async function recoverStaleClaims() {
    let names = []
    try {
      names = await fsp.readdir(paths.outbox)
    } catch {
      return
    }
    for (const name of names) {
      const done = DONE_NAME.exec(name)
      if (done) { await deliver(done[1], path.join(paths.outbox, name), done[2]); continue }
      let dir = path.join(paths.outbox, name)
      const legacy = /^publish-([\w-]+)\.json\.claiming$/.exec(name)
      if (legacy) dir = await migrateClaim(legacy[1])
      const lease = dir && LEASE_NAME.exec(path.basename(dir))
      if (!lease || now() - parseInt(lease[2], 36) < STALE_CLAIM_MS) continue
      const task = await readJson(path.join(dir, 'task'))
      if (!task) { await removeEmpty(dir); continue }
      const operationId = lease[1]
      const platforms = Array.isArray(task.platforms) ? task.platforms.filter(row => typeof row === 'string') : []
      if (await commitReceipt(operationId, dir, {
        operationId, itemId: String(task.itemId ?? ''), ok: false,
        ...(isPlainObject(task.snapshot) ? { snapshot: task.snapshot } : {}),
        results: platforms.map(platform => ({ platform, ok: false, error: '投递中断:扩展处理超时,请重新投递' })),
        at: new Date(now()).toISOString(),
      })) log({ dir: 'note', message: `stale claim recovered: ${operationId}` })
    }
  }

  async function pollCaptureResults(seen, send) {
    let names = []
    try {
      names = await fsp.readdir(paths.receipts)
    } catch {
      return
    }
    for (const name of names) {
      if (!/^import-[\w-]+\.json$/.test(name) || seen.has(name)) continue
      const file = path.join(paths.receipts, name)
      let info
      try {
        info = await fsp.stat(file)
      } catch {
        continue
      }
      seen.add(name)
      if (info.mtimeMs < startedAt - 2000) {
        await fsp.rm(file, { force: true }).catch(() => {})
        continue
      }
      const body = await readJson(file)
      if (!isPlainObject(body)) continue
      const operationId = typeof body.operationId === 'string'
        ? body.operationId
        : name.slice('import-'.length, -'.json'.length)
      send({ event: 'capture-result', payload: {
        operationId,
        ok: body.ok === true,
        ...(typeof body.itemId === 'string' ? { itemId: body.itemId } : {}),
        ...(typeof body.error === 'string' ? { error: body.error } : {}),
        ...(body.duplicate === true || body.replay === true ? { duplicate: true } : {}),
        ...(body.replaced === true ? { replaced: true } : {}),
      } })
      await fsp.rm(file, { force: true }).catch(() => {})
    }
  }

  return { handlers, ensureDirs, readJson, dshActive, touchPresence, clearPresence, ringLog, listTasks, taskMeta, recoverStaleClaims, pollCaptureResults, blobsFor, loadTask }
}

export async function main({ argv = process.argv, env = process.env, input = process.stdin, write = writeMessage, now = Date.now, timers = globalThis, watch = fs.watch } = {}) {
  const origin = originFromArgv(argv)
  if (!origin) {
    write({ ok: false, error: 'origin not allowed' })
    return
  }
  const paths = mailboxPaths(env)
  const core = createCore({ paths, startedAt: now(), now })
  const log = entry => core.ringLog({ dir: 'in', ...entry }).catch(() => {})

  await core.ensureDirs().catch(() => {})
  log({ message: `helper started (origin ok, pid ${process.pid})` })

  let outboxSeen = null
  let catalogAt
  const receiptsSeen = new Set()
  const send = value => write(value)
  let scanning = false
  let scanAgain = false
  const scan = async () => {
    if (scanning) {
      scanAgain = true
      return
    }
    scanning = true
    try {
      const names = await fsp.readdir(paths.outbox).catch(() => [])
      const fingerprint = names.filter(name => name.endsWith('.json')).sort().join(',')
      if (outboxSeen !== null && fingerprint !== outboxSeen) send({ event: 'task-available' })
      outboxSeen = fingerprint
      await core.recoverStaleClaims()
      await core.pollCaptureResults(receiptsSeen, send)
      const catalog = await core.readJson(paths.catalog)
      const at = typeof catalog?.at === 'string' ? catalog.at : null
      if (catalogAt !== undefined && at !== catalogAt) send({ event: 'catalog-changed', at })
      catalogAt = at
    } catch {} finally {
      scanning = false
      if (scanAgain) {
        scanAgain = false
        void scan()
      }
    }
  }

  let stopLongMode = null
  let heartbeatChallenge = null
  const startLongMode = () => {
    if (stopLongMode) return
    const watchers = []
    let debounce = null
    const schedule = () => {
      clearTimeout(debounce)
      debounce = setTimeout(() => {
        debounce = null
        void scan()
      }, 50)
      debounce.unref?.()
    }
    for (const target of [paths.outbox, paths.receipts]) {
      try { watchers.push(watch(target, schedule)) } catch {}
    }
    try {
      watchers.push(watch(paths.root, (event, filename) => {
        if (filename == null || String(filename) === 'catalog.json') schedule()
      }))
    } catch {}
    const pollTimer = timers.setInterval(scan, 10_000)
    const heartbeatTimer = timers.setInterval(async () => {
      const active = await core.dshActive()
      if (!stopLongMode) return
      heartbeatChallenge = randomUUID()
      send({ event: 'heartbeat', dshActive: active, challenge: heartbeatChallenge })
    }, HEARTBEAT_INTERVAL_MS)
    stopLongMode = () => {
      timers.clearInterval(pollTimer)
      timers.clearInterval(heartbeatTimer)
      clearTimeout(debounce)
      for (const watcher of watchers) watcher.close()
    }
    void scan()
  }

  try {
    let buffer = Buffer.alloc(0)
    const readFrame = () => {
      if (buffer.length < 4) return null
      const length = buffer.readUInt32LE(0)
      if (buffer.length < 4 + length) return null
      const body = buffer.subarray(4, 4 + length)
      buffer = buffer.subarray(4 + length)
      return body
    }
    for await (const chunk of input) {
      buffer = Buffer.concat([buffer, chunk])
      let frame
      while ((frame = readFrame())) {
        let message
        try {
          message = JSON.parse(frame.toString('utf8'))
        } catch {
          write({ ok: false, error: 'invalid json' })
          continue
        }
        if (isPlainObject(message) && message.method === 'connect') {
          await core.touchPresence({ origin })
          write({ ok: true, connected: true, dshActive: await core.dshActive() })
          startLongMode()
          continue
        }
        if (isPlainObject(message) && message.method === 'heartbeat') {
          if (stopLongMode && heartbeatChallenge && message.params?.challenge === heartbeatChallenge) {
            heartbeatChallenge = null
            await core.touchPresence({ origin })
            write({ ok: true })
          } else {
            write({ ok: false, error: 'heartbeat challenge mismatch' })
          }
          continue
        }
        const handler = isPlainObject(message) && typeof message.method === 'string'
          ? core.handlers[message.method]
          : null
        let response
        if (!handler) {
          response = { ok: false, error: `unknown method: ${isPlainObject(message) ? String(message.method) : '?'}` }
        } else {
          try {
            response = await handler(message.params ?? message.body ?? {})
          } catch (error) {
            response = { ok: false, error: error.message || String(error) }
            log({ level: 'error', message: `${message.method}: ${response.error}` }).catch(() => {})
          }
        }
        write(response)
      }
    }
  } finally {
    stopLongMode?.()
    stopLongMode = null
    await core.clearPresence().catch(() => {})
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main()
}

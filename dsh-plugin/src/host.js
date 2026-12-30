import { createReadStream, existsSync, watch } from 'node:fs'
import { execFile } from 'node:child_process'
import { copyFile, lstat, mkdir, readFile, readdir, rename, stat, writeFile } from 'node:fs/promises'
import { dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { isDispatchTarget, readDispatchTargets } from './targets.js'
import { bridgePaths, bridgeStatus, digestInbox, digestReceipts, touchHeartbeat, writeCatalog, writePublishTask } from './bridge.js'
import { createBridgeEvents } from './bridge-events.js'
import { defaultExportDir, resolveExportDir, saveProduction } from './export.js'
import { exportPublishPackage } from './publish.js'
import { harvest, harvestText } from './harvest.js'
import { applyOps, newId } from './ops.js'
import { migrateMediaDesk, summarizeMediaDesk } from './migrate.js'
import { DATA_COLLECTIONS, importData } from './transfer.js'
import { ensurePairing } from './pairing.js'
import { Settings, publicSettings } from './settings.js'
import { dshHome, Store } from './store.js'
import { currentLang, tr, withLang } from './i18n.js'
import { localizeSamples, samplesNeedLocale } from './seed.js'
import { createVersionCheck } from './version.js'
import { normalizeCrops } from '../client/cover-crop.js'
import { MAX_DISPATCH_TARGETS } from './platforms.js'
import { rememberKnownSites } from './platform-catalog.js'
import { GENERAL_DRAFT, currentSnapshot, draftOf, workDoc, workOfId, workTitle } from './work.js'

const ASSETS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets')
const MAX_JSON = 4_000_000
const MAX_UPLOAD = 250_000_000
const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.pdf': 'application/pdf' }
const UPLOAD_EXT = Object.fromEntries(Object.entries(MIME).filter(([ext]) => ext !== '.jpeg').map(([ext, type]) => [type, ext]))
const FILE_EXT = new Set([
  ...Object.keys(MIME), '.pdf', '.doc', '.docx', '.ppt', '.pptx', '.xls', '.xlsx', '.csv', '.txt', '.md', '.json',
  '.zip', '.epub', '.rtf', '.pages', '.key', '.numbers', '.mp3', '.aac', '.ogg',
])
const UNSAFE_EXT = new Set(['.html', '.htm', '.svg', '.js', '.mjs', '.cjs', '.exe', '.bat', '.cmd', '.ps1', '.sh', '.msi', '.dll'])

function json(res, status, body) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(body))
}

async function readBuffer(req, limit) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw Object.assign(new Error(tr('内容太大')), { status: 413 })
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

async function readJson(req) {
  const raw = await readBuffer(req, MAX_JSON)
  if (!raw.length) return {}
  try {
    return JSON.parse(raw.toString('utf8'))
  } catch {
    throw Object.assign(new Error(tr('请求不是有效的 JSON')), { status: 400 })
  }
}

function runExec(file, args, options = {}) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { windowsHide: true, timeout: 10 * 60 * 1000, maxBuffer: 1024 * 1024, ...options }, (error, stdout, stderr) => {
      if (error) {
        if (/cancel/i.test(String(stderr || error.message || ''))) return resolve('')
        if (file === 'zenity' && error.code === 1) return resolve('')
        return reject(Object.assign(new Error(tr('无法打开文件夹选择器')), { status: 500, cause: error }))
      }
      resolve(String(stdout ?? ''))
    })
  })
}

async function pickFolder(initial = '') {
  const chosen = value => {
    const path = String(value ?? '').trim()
    if (!path) return null
    if (!existsSync(path)) throw Object.assign(new Error(tr('文件夹不存在')), { status: 400 })
    return path
  }
  const start = typeof initial === 'string' ? initial : ''
  if (process.platform === 'win32') {
    const title = tr('选择成稿保存文件夹')
    const script = [
      'Add-Type -AssemblyName System.Windows.Forms',
      '$d = New-Object System.Windows.Forms.FolderBrowserDialog',
      `$d.Description = '${title.replace(/'/g, "''")}'`,
      '$d.UseDescriptionForTitle = $true',
      '$d.ShowNewFolderButton = $true',
      `$start = '${start.replace(/'/g, "''")}'`,
      'if ($start -and (Test-Path -LiteralPath $start)) { $d.SelectedPath = $start }',
      '$r = $d.ShowDialog()',
      'if ($r -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($d.SelectedPath) }',
    ].join('\n')
    const encoded = Buffer.from(script, 'utf16le').toString('base64')
    return chosen(await runExec('powershell.exe', ['-NoProfile', '-STA', '-EncodedCommand', encoded]))
  }
  if (process.platform === 'darwin') {
    const apple = start
      ? `POSIX path of (choose folder with prompt "${tr('选择成稿保存文件夹')}" default location POSIX file "${start.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}")`
      : `POSIX path of (choose folder with prompt "${tr('选择成稿保存文件夹')}")`
    return chosen(await runExec('osascript', ['-e', apple]))
  }
  const args = ['--file-selection', '--directory', `--title=${tr('选择成稿保存文件夹')}`]
  if (start) args.push(`--filename=${start}/`)
  return chosen(await runExec('zenity', args))
}

async function sendFile(req, res, file, { anyType = false } = {}) {
  const type = MIME[extname(file).toLowerCase()] ?? (anyType ? 'application/octet-stream' : null)
  if (!type) return json(res, 404, { error: tr('不支持的文件类型') })
  let info
  try {
    info = await lstat(file)
  } catch (err) {
    if (err.code !== 'ENOENT' && err.code !== 'ENOTDIR') throw err
    return json(res, 404, { error: tr('文件不存在') })
  }
  if (!info.isFile()) return json(res, 404, { error: tr('文件不存在') })
  res.setHeader('content-type', type)
  res.setHeader('accept-ranges', 'bytes')
  res.setHeader('cache-control', 'private, max-age=3600')
  res.setHeader('x-content-type-options', 'nosniff')
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '')
  if (range && (range[1] || range[2])) {
    const start = range[1] ? Number(range[1]) : Math.max(0, info.size - Number(range[2]))
    const end = range[1] && range[2] ? Math.min(Number(range[2]), info.size - 1) : info.size - 1
    if (start >= info.size || start > end) {
      res.statusCode = 416
      res.setHeader('content-range', `bytes */${info.size}`)
      return res.end()
    }
    res.statusCode = 206
    res.setHeader('content-range', `bytes ${start}-${end}/${info.size}`)
    res.setHeader('content-length', end - start + 1)
    return createReadStream(file, { start, end }).pipe(res)
  }
  res.statusCode = 200
  res.setHeader('content-length', info.size)
  if (req.method === 'HEAD') return res.end()
  return createReadStream(file).pipe(res)
}

export async function previewUrl(url, fetchImpl = fetch) {
  const info = await harvest(url, fetchImpl)
  return {
    url: info.url,
    title: info.title ?? '',
    description: info.description ?? '',
    image: info.image ?? '',
    siteName: info.siteName ?? '',
  }
}

async function addFromUrl(ctx, store, body) {
  const url = String(body.url || '').trim()
  const info = await harvest(url)
  const op = {
    op: 'add_item', kind: 'web', title: body.title || info.title || url, body: body.note || info.description || '', url: info.url,
    source: body.source || info.siteName, tags: Array.isArray(body.tags) ? body.tags : [], contentOrigin: body.contentOrigin,
    media: body.cover || info.image ? { src: body.cover || info.image } : null,
  }
  return store.mutate(tr('收藏《{title}》', { title: op.title.slice(0, 12) }), (draft) => {
    const { receipts, errors } = applyOps(draft, [op])
    return { receipts, errors, id: receipts[0]?.target, state: draft }
  })
}

async function handleUpload(req, store, res) {
  const type = (req.headers['content-type'] || '').split(';')[0].trim().toLowerCase()
  let declared = ''
  try { declared = decodeURIComponent(String(req.headers['x-writing-desk-name'] || '')) } catch { declared = '' }
  const byName = extname(declared).toLowerCase()
  const ext = UNSAFE_EXT.has(byName) ? '' : FILE_EXT.has(byName) ? byName : UPLOAD_EXT[type]
  if (!ext) return json(res, 415, { error: tr('不支持这种文件：{type}', { type: byName || type || tr('未知') }) })
  const buffer = await readBuffer(req, MAX_UPLOAD)
  await store.read()
  const name = `${newId('f')}${ext}`
  const tmp = join(store.filesDir, `${name}.${process.pid}.tmp`)
  await writeFile(tmp, buffer)
  await rename(tmp, join(store.filesDir, name))
  const kind = MIME[ext]?.startsWith('video/') ? 'video' : MIME[ext]?.startsWith('image/') ? 'image' : 'file'
  return json(res, 200, { src: `/writing-desk/files/${name}`, kind, name: declared || name, size: buffer.length })
}

function mediaDeskPaths() {
  const home = dshHome()
  return {
    home,
    state: join(home, 'media-desk', 'state.json'),
    roots: [join(home, 'media-desk', 'assets'), join(home, 'media-desk', 'files')],
  }
}

async function readMediaDesk() {
  const paths = mediaDeskPaths()
  try {
    const raw = JSON.parse(await readFile(paths.state, 'utf8'))
    if (!Array.isArray(raw.items)) throw Object.assign(new Error(tr('自媒体工作台的数据格式不认识')), { status: 400 })
    return { raw, paths }
  } catch (err) {
    if (err.code === 'ENOENT') throw Object.assign(new Error(tr('没有找到自媒体工作台的数据')), { status: 404 })
    throw err
  }
}

function safeBase(src) {
  const base = String(src || '').split(/[\\/]/).pop() || ''
  return /^[\w.-]+$/.test(base) ? base : ''
}

async function findAsset(paths, src) {
  const base = safeBase(src)
  if (!base) return null
  const candidates = [...paths.roots.map(root => join(root, base))]
  try {
    for (const name of await readdir(join(paths.home, 'profiles'))) {
      candidates.push(join(paths.home, 'profiles', name, 'node_modules', 'dsh-media-desk', 'assets', base))
      candidates.push(join(paths.home, 'profiles', name, 'node_modules', 'dsh-media-desk', 'files', base))
    }
  } catch {}
  for (const file of candidates) {
    try {
      if ((await stat(file)).isFile()) return file
    } catch {}
  }
  return null
}

async function copyMigrationMedia(raw, paths, filesDir) {
  const map = new Map()
  await mkdir(filesDir, { recursive: true })
  for (const item of raw.items) {
    for (const src of [item?.media?.src, item?.media?.poster]) {
      if (!src || map.has(src)) continue
      const file = await findAsset(paths, src)
      if (!file) continue
      const name = `md-${safeBase(src)}`
      await copyFile(file, join(filesDir, name))
      map.set(src, { src: `/writing-desk/files/${name}` })
    }
  }
  return map
}

let digesting = null
let digestAgain = false
let catalogPrimed = false
export function digestBridge(store, desk) {
  if (digesting) {
    digestAgain = true
    return digesting
  }
  digesting = (async () => {
    try {
      const inbox = await digestInbox(store, store.filesDir)
      const settings = await desk.settings.read()
      await digestReceipts(store, { autoArchive: settings.autoArchive !== false })
      const changed = inbox.imported > 0 || inbox.updated > 0
      if (changed || !catalogPrimed) {
        catalogPrimed = true
        await writeCatalog(store)
      }
    } catch {}
  })().finally(() => {
    digesting = null
    if (digestAgain) {
      digestAgain = false
      void digestBridge(store, desk)
    }
  })
  return digesting
}

function savedDraft(work, draftId, requested) {
  if (!work) throw Object.assign(new Error(tr('找不到这篇作品')), { status: 400 })
  const current = draftOf(work, draftId)
  if (!current) throw Object.assign(new Error(tr('找不到这份稿件')), { status: 400 })
  const snapshot = currentSnapshot({ ...current, draftId })
  if (requested !== undefined) {
    if (!requested || typeof requested !== 'object' || Array.isArray(requested) || requested.draftId !== draftId
      || !Number.isSafeInteger(requested.rev) || !Number.isSafeInteger(requested.contentRev)) {
      throw Object.assign(new Error(tr('投递稿件身份或修订号无效')), { status: 400 })
    }
    const candidate = currentSnapshot(requested)
    if (Object.entries(candidate).some(([field, value]) => field !== 'dispatchSequence' && !isDeepStrictEqual(value, snapshot[field]))) {
      throw Object.assign(new Error(tr('稿件已经变更，请重新读取后再发布')), { status: 409 })
    }
  }
  if (typeof snapshot.article !== 'string' || !snapshot.article.trim()) {
    throw Object.assign(new Error(tr('这份作品还没有正文')), { status: 400 })
  }
  if (!String(snapshot.title ?? '').trim() && draftId === GENERAL_DRAFT) snapshot.title = workTitle(work)
  return snapshot
}

function draftOwner(work, draftId) {
  return draftId === GENERAL_DRAFT ? work : work?.variants?.[draftId]
}

function nextDispatchSequence(work) {
  const publication = work.publication ?? {}
  const sequences = [...Object.values(publication.targets ?? {}), ...(publication.dispatches ?? [])]
    .map(entry => entry?.dispatchSequence)
    .filter(value => Number.isSafeInteger(value) && value > 0)
  const next = Number.isSafeInteger(publication.nextDispatchSequence) && publication.nextDispatchSequence > 0 ? publication.nextDispatchSequence : 1
  const sequence = Math.max(next, ...sequences.map(value => value + 1))
  if (!Number.isSafeInteger(sequence) || !Number.isSafeInteger(sequence + 1)) throw Object.assign(new Error(tr('投递序号已用尽')), { status: 409 })
  return sequence
}

async function exportWorkPackage(store, desk, workId, draftId = GENERAL_DRAFT) {
  const settings = await desk.settings.read()
  const state = await store.read()
  const work = workOfId(state, workId)
  const source = { ...workDoc(work, draftId), ...savedDraft(work, draftId) }
  const exported = await exportPublishPackage(source, {
    filesDir: store.filesDir,
    exportDir: resolveExportDir(settings.exportDir),
  })
  const next = await store.mutate(tr('导出发布包'), (draft) => {
    const target = draftOwner(workOfId(draft, workId), draftId)
    if (target) target.cliPath = exported.dir
    return draft
  }, { undoable: false })
  return { exported, next, work }
}

async function dispatchWorkPackage(store, desk, body, platforms) {
  const settings = await desk.settings.read()
  const draftId = body.draftId ?? GENERAL_DRAFT
  const prepared = await store.mutate(tr('准备发布投递'), async draft => {
    const work = workOfId(draft, body.id)
    const snapshot = savedDraft(work, draftId, body.snapshot)
    const exported = await exportPublishPackage(snapshot, {
      filesDir: store.filesDir,
      exportDir: resolveExportDir(settings.exportDir),
      immutable: true,
    })
    const dispatchSequence = nextDispatchSequence(work)
    snapshot.dispatchSequence = dispatchSequence
    work.publication = { ...(work.publication ?? { status: 'draft' }), nextDispatchSequence: dispatchSequence + 1 }
    return { exported, snapshot, state: draft }
  }, { undoable: false })
  const { exported, snapshot } = prepared
  const articleMd = await readFile(exported.articlePath, 'utf8')
  const articleHtml = typeof body.html === 'string' && body.html ? body.html : undefined
  const images = Object.fromEntries(exported.imageFiles.map(ref => [ref, join(exported.dir, ref)]))
  const coverRef = exported.imageFiles.find(ref => /^images\/cover\./.test(ref))
  const cover = typeof body.cover === 'string' && body.cover && coverRef ? coverRef : undefined
  const digestText = typeof body.digest === 'string'
    ? body.digest.trim().slice(0, 120)
    : typeof snapshot.digest === 'string' ? snapshot.digest.trim().slice(0, 120) : ''
  const tags = Array.isArray(body.tags) ? body.tags : Array.isArray(snapshot.tags) ? snapshot.tags : []
  const coverCrops = normalizeCrops(body.coverCrops) ?? undefined
  const task = await writePublishTask({
    itemId: body.id,
    title: snapshot.title,
    articleMd,
    articleHtml,
    images,
    platforms,
    snapshot,
    ...(cover ? { cover } : {}),
    ...(digestText ? { digest: digestText } : {}),
    ...(tags.length ? { tags } : {}),
    ...(cover && coverCrops ? { coverCrops } : {}),
  })
  return { operationId: task.operationId, platforms: task.platforms, dir: exported.dir, state: prepared.state, draftId, dispatchSequence: snapshot.dispatchSequence }
}

export async function serveBridgeEvents(events, req, res, { setHeartbeat = setInterval, clearHeartbeat = clearInterval } = {}) {
  return new Promise(resolve => {
    let closed = false, unsubscribe = null, heartbeat = null
    const cleanup = () => {
      if (closed) return
      closed = true
      if (heartbeat !== null) clearHeartbeat(heartbeat)
      heartbeat = null
      req.removeListener('aborted', onAbort)
      res.removeListener('close', cleanup)
      res.removeListener('finish', cleanup)
      res.removeListener('error', onError)
      const release = unsubscribe
      unsubscribe = null
      try { release?.() } catch {}
      resolve()
    }
    const close = hard => {
      cleanup()
      if (res.writableEnded || res.destroyed) return
      if (hard) res.destroy()
      else res.end()
    }
    const onAbort = () => close(true)
    const onError = () => close(true)
    const write = text => {
      if (closed) return false
      if (res.writableEnded || res.destroyed) { cleanup(); return false }
      try {
        if (!res.write(text)) { close(true); return false }
        return true
      } catch { close(true); return false }
    }
    const onEvent = event => {
      if (closed || (event.type !== 'status' && event.type !== 'unavailable')) return
      try {
        const body = event.type === 'unavailable' ? '{}' : JSON.stringify(event.data)
        if (write(`event: ${event.type}\ndata: ${body}\n\n`) && event.type === 'unavailable') close(false)
      } catch { close(true) }
    }
    req.once('aborted', onAbort)
    res.once('close', cleanup)
    res.once('finish', cleanup)
    res.once('error', onError)
    if (res.writableEnded || res.destroyed) { cleanup(); return }
    try {
      res.statusCode = 200
      res.setHeader('content-type', 'text/event-stream; charset=utf-8')
      res.setHeader('cache-control', 'no-cache, no-store')
      res.setHeader('connection', 'keep-alive')
      res.setHeader('x-accel-buffering', 'no')
      res.flushHeaders?.()
      const release = events.subscribe(onEvent)
      if (closed) { release?.(); return }
      unsubscribe = release
      heartbeat = setHeartbeat(() => write(': keepalive\n\n'), 5000)
      heartbeat.unref?.()
    } catch { close(true) }
  })
}

async function route(ctx, store, desk, events, req, res) {
  const url = new URL(req.url || '/', 'http://local')
  const path = url.pathname.replace(/^\/writing-desk\/?/, '')
  const method = req.method || 'GET'

  if ((method === 'GET' || method === 'HEAD') && path.startsWith('assets/')) {
    const name = path.slice('assets/'.length)
    if (!/^[\w.-]+$/.test(name)) return json(res, 400, { error: tr('路径无效') })
    return sendFile(req, res, join(ASSETS_DIR, name))
  }
  if ((method === 'GET' || method === 'HEAD') && path.startsWith('files/')) {
    const name = path.slice('files/'.length)
    if (!/^[\w.-]+$/.test(name)) return json(res, 400, { error: tr('路径无效') })
    await store.read()
    return sendFile(req, res, join(store.filesDir, name), { anyType: true })
  }
  if (method === 'GET') {
    if (path === 'bridge/events') return serveBridgeEvents(events, req, res)
    if (path === 'state') {
      await digestBridge(store, desk)
      let state = await store.read()
      if (samplesNeedLocale(state, currentLang())) state = await store.mutate('', draft => (localizeSamples(draft, currentLang()), draft), { undoable: false })
      return json(res, 200, { state, canUndo: store.undo.length > 0 })
    }
    if (path === 'settings') return json(res, 200, { ...publicSettings(await desk.settings.read()), defaultExportDir: defaultExportDir() })
    if (path === 'bridge/status') return json(res, 200, await bridgeStatus())
    if (path === 'bridge/targets') {
      const targets = await readDispatchTargets()
      if (targets) {
        const state = await store.read()
        const remembered = rememberKnownSites(state.knownSites, targets.cms)
        if (remembered.changed) await store.mutate('', draft => { draft.knownSites = remembered.knownSites }, { undoable: false })
      }
      return json(res, 200, { targets })
    }
    if (path === 'migrate/preview') {
      try {
        const { raw } = await readMediaDesk()
        const state = await store.read()
        return json(res, 200, { found: true, ...summarizeMediaDesk(raw), migratedAt: state.migrations?.['dsh-media-desk'] ?? null })
      } catch (err) {
        if (err.status === 404) return json(res, 200, { found: false, migratedAt: (await store.read()).migrations?.['dsh-media-desk'] ?? null })
        throw err
      }
    }
    if (path === 'version') return json(res, 200, await desk.versionCheck.read())
    return json(res, 404, { error: tr('接口不存在') })
  }
  if (method !== 'POST') return json(res, 405, { error: tr('不支持的方法') })

  const site = req.headers['sec-fetch-site']
  if (site && site !== 'same-origin' && site !== 'none') return json(res, 403, { error: tr('拒绝跨站请求') })

  if (path === 'upload') return handleUpload(req, store, res)
  if (path === 'migrate') {
    const body = await readJson(req)
    const { raw, paths } = await readMediaDesk()
    const media = await copyMigrationMedia(raw, paths, store.filesDir)
    const result = await store.mutate(tr('从自媒体工作台迁移'), (draft) => migrateMediaDesk(draft, raw, { media, selection: body.selection, selectionIds: body.selectionIds, includeSamples: body.includeSamples === true }))
    return json(res, 200, { ...result, state: await store.read() })
  }
  const body = await readJson(req)
  switch (path) {
    case 'data/import': {
      const payload = body?.data ?? body
      const data = payload?.data ?? payload
      const valid = data && typeof data === 'object' && !Array.isArray(data)
        && (DATA_COLLECTIONS.some(key => Array.isArray(data[key])) || Array.isArray(data.skillProse))
      if (!valid) return json(res, 400, { error: tr('导入文件格式不对，需要本插件导出的 JSON。') })
      const targets = await readDispatchTargets()
      const result = await store.mutate(tr('导入数据'), (draft) => importData(draft, data, { includeSamples: body.includeSamples === true, targets }))
      return json(res, 200, { ...result, state: await store.read() })
    }
    case 'ops': {
      const label = typeof body.label === 'string' ? body.label : tr('操作')
      const settings = await desk.settings.read()
      const targets = await readDispatchTargets()
      const result = await store.mutate(label, (draft) => {
        const applied = applyOps(draft, body.ops, { autoArchive: settings.autoArchive !== false, targets })
        return { ...applied, state: draft }
      }, { undoable: body.undoable !== false })
      return json(res, 200, result)
    }
    case 'undo': {
      const label = await store.undoLast()
      await writeCatalog(store).catch(() => {})
      return json(res, 200, { label, state: await store.read(), canUndo: store.undo.length > 0 })
    }
case 'pick-folder': {
      const path = await pickFolder(typeof body.initial === 'string' ? body.initial : '')
      return json(res, 200, path ? { path } : { canceled: true })
    }
    case 'work/save': {
      const settings = await desk.settings.read()
      const state = await store.read()
      const work = workOfId(state, body.id)
      const draftId = body.draftId ?? GENERAL_DRAFT
      const source = { ...workDoc(work, draftId), ...savedDraft(work, draftId) }
      const owner = draftOwner(work, draftId)
      let target
      if (body.pick) {
        const picked = await pickFolder(owner.savedPath || resolveExportDir(settings.exportDir))
        if (!picked) return json(res, 200, { canceled: true })
        target = picked
      }
      const saved = await saveProduction(source, { filesDir: store.filesDir, exportDir: resolveExportDir(settings.exportDir), target })
      const next = await store.mutate(tr('保存作品'), (draft) => {
        const target = draftOwner(workOfId(draft, body.id), draftId)
        if (target) {
          target.savedPath = saved.path
          target.savedHashes = saved.hashes
          target.savedAt = new Date().toISOString()
        }
        return draft
      }, { undoable: false })
      return json(res, 200, { ...saved, state: next })
    }
    case 'work/reveal': {
      const state = await store.read()
      const path = draftOwner(workOfId(state, body.id), body.draftId ?? GENERAL_DRAFT)?.savedPath
      if (!path) return json(res, 400, { error: tr('还没有保存过') })
      const command = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open'
      execFile(command, [path], () => {})
      return json(res, 200, { path })
    }
    case 'settings': {
      const updated = await desk.settings.update(body)
      return json(res, 200, { ...publicSettings(updated), defaultExportDir: defaultExportDir() })
    }
    case 'capture-url': return json(res, 200, await addFromUrl(ctx, store, body))
    case 'preview-url': return json(res, 200, await previewUrl(String(body.url || '').trim()))
    case 'harvest-text': {
      const urls = (Array.isArray(body.urls) ? body.urls : []).map(row => String(row).trim()).filter(Boolean).slice(0, 5)
      const failures = []
      const parts = []
      for (const url of urls) {
        try {
          const page = await harvestText(url)
          if (page.text.length >= 80) parts.push(`${page.title ?? ''}\n${page.text}`)
          else failures.push(tr('{url}：页面上几乎没有文字，可能需要登录', { url }))
        } catch (err) {
          failures.push(tr('{url}：{error}', { url, error: err.message }))
        }
      }
      return json(res, 200, { text: parts.join('\n\n---\n\n'), failures })
    }
    case 'work/export': {
      const { exported, next } = await exportWorkPackage(store, desk, body.id, body.draftId ?? GENERAL_DRAFT)
      return json(res, 200, { ...exported, state: next })
    }
    case 'work/dispatch': {
      const targets = await readDispatchTargets()
      const platforms = [...new Set((Array.isArray(body.platforms) ? body.platforms : []).filter(p => isDispatchTarget(p, targets)))]
      if (!platforms.length) return json(res, 400, { error: tr('至少选一个可投递的平台') })
      if (platforms.length > MAX_DISPATCH_TARGETS) return json(res, 400, { error: tr('每批最多投递 {n} 个目标', { n: MAX_DISPATCH_TARGETS }) })
      return json(res, 200, await dispatchWorkPackage(store, desk, body, platforms))
    }
    default: return json(res, 404, { error: tr('接口不存在') })
  }
}

export const name = '@jspi-fu/dsh-writing-desk'

export default {
  inject: ['webServer'],
  apply(ctx) {
    const store = new Store()
    const settings = new Settings(store.root)
    const desk = { settings, versionCheck: createVersionCheck(), store }
    const events = createBridgeEvents()
    const mutateState = store.mutate.bind(store)
    store.mutate = async (...args) => {
      const result = await mutateState(...args)
      if (await writeCatalog(store, result?.state).catch(() => false)) events.notify()
      return result
    }
    if (typeof ctx.provide !== 'function') throw new TypeError('writingDesk requires ctx.provide')
    ctx.provide('writingDesk', desk)
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: '/writing-desk',
    auth: 'required',
    handler: async (req, res, peer) => {
      try {
        if (peer?.principal?.kind !== 'owner') {
          json(res, 403, { error: tr('未授权') })
          return
        }
        await withLang(req.headers['x-writing-desk-lang'], () => route(ctx, store, desk, events, req, res))
      } catch (err) {
        if (res.headersSent) {
          res.end()
          return
        }
        json(res, err.status || 500, { error: err.message })
      }
    },
  }), '@jspi-fu/dsh-writing-desk: /writing-desk routes')
  ctx.effect(() => () => events.close(), '@jspi-fu/dsh-writing-desk: bridge events')
  ctx.effect(() => {
    let lastBeat = 0
    const timer = setInterval(() => {
      digestBridge(store, desk)
      if (Date.now() - lastBeat >= 10_000) {
        lastBeat = Date.now()
        touchHeartbeat().catch(() => {})
      }
    }, 15000)
    timer.unref?.()
    return () => clearInterval(timer)
  }, '@jspi-fu/dsh-writing-desk: bridge digest timer')
  ctx.effect(() => {
    const watchers = []
    const paths = bridgePaths()
    let timer = null
    let closed = false
    const schedule = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        timer = null
        digestBridge(store, desk)
      }, 50)
      timer.unref?.()
    }
    void (async () => {
      try {
        await touchHeartbeat()
        if (closed) return
        for (const dir of [paths.inbox, paths.receipts]) {
          try { watchers.push(watch(dir, schedule)) } catch {}
        }
      } catch {}
    })()
    return () => {
      closed = true
      clearTimeout(timer)
      for (const watcher of watchers) watcher.close()
    }
  }, '@jspi-fu/dsh-writing-desk: bridge inbox watch')
  ctx.effect(() => {
    ensurePairing().catch(error => console.error('[writing-desk] NM 配对失败:', error?.message ?? error))
  }, '@jspi-fu/dsh-writing-desk: nm pairing')
  },
}

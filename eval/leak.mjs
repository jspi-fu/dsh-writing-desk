import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { zstdDecompressSync } from 'node:zlib'
import { conditionsRoot, metaPathFor, runsRoot } from './lib/paths.mjs'
import { blobOf, git } from './lib/git.mjs'
import { readJson, writeJson } from './lib/util.mjs'
import { readCondition } from './lib/condition.mjs'

const defaultSessionsRoot = join(homedir(), '.dsh', 'sessions')

function sessionFiles(root) {
  const files = []
  const visit = directory => {
    if (!existsSync(directory)) return
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const absolute = join(directory, entry.name)
      if (entry.isDirectory()) visit(absolute)
      else if (entry.isFile() && entry.name.endsWith('.zstd')) files.push(absolute)
    }
  }
  visit(root)
  return files.sort()
}

function decodeSession(file) {
  try {
    const text = zstdDecompressSync(readFileSync(file)).toString('utf8')
    const records = []
    let unreadable = 0
    for (const line of text.split('\n')) {
      if (!line.trim()) continue
      try {
        records.push(JSON.parse(line))
      } catch {
        unreadable++
      }
    }
    return { records, unreadable }
  } catch (error) {
    return { records: [], unreadable: 1, error: String(error.message) }
  }
}

const normalizePath = value => String(value).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()

const normalizeText = value => String(value).replace(/\r\n?/g, '\n').replace(/\s+/g, ' ').trim()

function collectStrings(value, sink) {
  if (typeof value === 'string') sink.push(value)
  else if (Array.isArray(value)) for (const item of value) collectStrings(item, sink)
  else if (value && typeof value === 'object') for (const item of Object.values(value)) collectStrings(item, sink)
}

function recordText(record) {
  const strings = []
  collectStrings(record.data ?? record, strings)
  return strings.join('\n')
}

function parseArguments(raw) {
  if (raw && typeof raw === 'object') return raw
  try {
    return JSON.parse(String(raw))
  } catch {
    return {}
  }
}

function pathCandidates(args) {
  const keys = ['file_path', 'filePath', 'path', 'target', 'source']
  const paths = []
  for (const key of keys) {
    if (typeof args[key] === 'string' && args[key]) paths.push(args[key])
  }
  return paths
}

function loadInstructionTexts(meta) {
  const allowed = []
  for (const row of meta.instructionFiles ?? []) {
    const bytes = blobOf(meta.startCommit, row.path)
    if (bytes === null) continue
    allowed.push({ path: row.path, sha256: row.sha256 ?? null, text: bytes.toString('utf8') })
  }
  return allowed
}

function loadForeignTexts(meta) {
  const own = readCondition(conditionsRoot, meta.cond)
  const conditions = ['a', 'b', 'c'].map(id => readCondition(conditionsRoot, id))
  const foreign = []
  for (const condition of conditions) {
    if (condition.id === meta.cond || condition.agents === null) continue
    foreign.push({ source: `conditions/${condition.id}/AGENTS.md`, text: condition.agents.toString('utf8'), sha256: null })
  }
  for (const path of own.deleted) {
    const bytes = blobOf(meta.baseCommit ?? meta.startCommit, path)
    if (bytes === null) continue
    foreign.push({ source: `deleted:${path}`, text: bytes.toString('utf8'), sha256: null })
  }
  return foreign
}

function ambientInstruction() {
  const file = join(homedir(), '.dsh', 'AGENTS.md')
  if (!existsSync(file)) return null
  return { source: file, text: readFileSync(file, 'utf8') }
}

function instructionClass(path) {
  if (path === 'AGENTS.md' || path.startsWith('.agents/') || path.startsWith('docs/agents/')) return 'instruction'
  if (path.startsWith('docs/') || /^[^/]+\.md$/.test(path)) return 'doc'
  return null
}

function isAllowedOpen(path, allowedPaths) {
  for (const allowed of allowedPaths) {
    if (path === allowed) return true
    if (path.startsWith('.agents/skills/') && allowed.startsWith('.agents/skills/')) return true
    if (path.startsWith('docs/agents/') && allowed.startsWith('docs/agents/')) return true
  }
  return false
}

function main() {
  const { values } = parseArgs({ options: { run: { type: 'string' }, sessions: { type: 'string' } } })
  if (!values.run) throw new Error('missing --run <runDir>')
  const runPath = resolve(runsRoot, values.run)
  const metaSource = existsSync(metaPathFor(values.run)) ? metaPathFor(values.run) : join(runPath, 'META.json')
  const meta = readJson(metaSource)
  const worktree = meta.worktree ?? runPath
  if (!existsSync(worktree)) throw new Error(`missing worktree: ${worktree}`)
  const root = values.sessions ? resolve(values.sessions) : defaultSessionsRoot
  const runPrefix = normalizePath(worktree)
  const allowed = loadInstructionTexts(meta)
  const allowedPaths = allowed.map(item => item.path)
  const foreign = loadForeignTexts(meta)
  const ambient = ambientInstruction()
  const sessions = []
  for (const file of sessionFiles(root)) {
    const decoded = decodeSession(file)
    const first = decoded.records.find(record => record.type === 'session')
    if (!first) continue
    const recordedCwds = [
      first.cwd,
      ...decoded.records.filter(record => record.type === 'working-directory/change').map(record => record.data?.cwd)
    ]
    const matchedCwd = recordedCwds
      .map(value => normalizePath(value ?? ''))
      .find(value => value && (value === runPrefix || value.startsWith(`${runPrefix}/`)))
    if (!matchedCwd) continue
    const session = {
      id: first.id ?? null,
      cwd: matchedCwd,
      file,
      records: decoded.records.length,
      unreadable: decoded.unreadable,
      toolCalls: {},
      opens: {},
      found: {},
      foreign: {},
      agentsFoundIn: [],
      eventTypes: {},
    }
    const combined = []
    for (const record of decoded.records) {
      session.eventTypes[record.type] = (session.eventTypes[record.type] ?? 0) + 1
      const text = recordText(record)
      combined.push(text)
      if (record.type === 'tool/call') {
        const name = record.data?.name ?? 'unknown'
        session.toolCalls[name] = (session.toolCalls[name] ?? 0) + 1
        const args = parseArguments(record.data?.arguments)
        for (const raw of pathCandidates(args)) {
          const absolute = resolve(worktree, raw)
          const key = relative(worktree, absolute).split('\\').join('/') || '.'
          session.opens[key] = session.opens[key] ?? { path: key, count: 0, tools: {} }
          session.opens[key].count++
          session.opens[key].tools[name] = (session.opens[key].tools[name] ?? 0) + 1
        }
      }
      for (const item of allowed) {
        if (normalizeText(text).includes(normalizeText(item.text))) {
          session.found[item.path] = session.found[item.path] ?? []
          if (!session.found[item.path].includes(record.type)) session.found[item.path].push(record.type)
          if (item.path === 'AGENTS.md' && !session.agentsFoundIn.includes(record.type)) session.agentsFoundIn.push(record.type)
        }
      }
      for (const item of foreign) {
        if (normalizeText(text).includes(normalizeText(item.text))) {
          session.foreign[item.source] = session.foreign[item.source] ?? []
          if (!session.foreign[item.source].includes(record.type)) session.foreign[item.source].push(record.type)
        }
      }
      if (ambient && normalizeText(text).includes(normalizeText(ambient.text))) {
        session.ambientPresent = true
      }
    }
    session.allText = combined.join('\n')
    sessions.push(session)
  }
  const opens = []
  for (const session of sessions) {
    for (const entry of Object.values(session.opens)) opens.push(entry)
  }
  const merged = new Map()
  for (const entry of opens) {
    const existing = merged.get(entry.path) ?? { path: entry.path, count: 0, tools: {} }
    existing.count += entry.count
    for (const [tool, count] of Object.entries(entry.tools)) existing.tools[tool] = (existing.tools[tool] ?? 0) + count
    merged.set(entry.path, existing)
  }
  const openRows = [...merged.values()].sort((a, b) => b.count - a.count)
  const instructionRows = openRows
    .map(row => ({ ...row, class: instructionClass(row.path) }))
    .filter(row => row.class !== null)
  const unexpected = instructionRows.filter(row => row.class === 'instruction' && !isAllowedOpen(row.path, allowedPaths))
  const tools = {}
  for (const session of sessions) for (const [name, count] of Object.entries(session.toolCalls)) tools[name] = (tools[name] ?? 0) + count
  const agentsRow = (meta.instructionFiles ?? []).find(row => row.path === 'AGENTS.md') ?? null
  const injected = { path: 'AGENTS.md', expectedSha256: agentsRow?.sha256 ?? null, declaredBytes: agentsRow?.bytes ?? null, foundIn: [] }
  for (const session of sessions) for (const type of session.agentsFoundIn) if (!injected.foundIn.includes(type)) injected.foundIn.push(type)
  const output = {
    run: meta.run,
    task: meta.task,
    cond: meta.cond,
    rep: meta.rep,
    startCommit: meta.startCommit,
    baseCommit: meta.baseCommit ?? null,
    worktree,
    sessionsRoot: root,
    generatedAt: new Date().toISOString(),
    sessions: sessions.map(session => ({
      id: session.id,
      cwd: session.cwd,
      file: session.file,
      records: session.records,
      unreadable: session.unreadable,
      toolCalls: session.toolCalls,
      eventTypes: session.eventTypes,
      opens: Object.values(session.opens),
      found: session.found,
      foreign: session.foreign,
      ambientPresent: Boolean(session.ambientPresent),
    })),
    totals: {
      sessions: sessions.length,
      toolCalls: Object.values(tools).reduce((sum, value) => sum + value, 0),
      opens: openRows.reduce((sum, row) => sum + row.count, 0),
    },
    tools,
    opens: openRows,
    instructionOpens: instructionRows,
    unexpectedInstructionOpens: unexpected,
    instructionFiles: allowed.map(item => ({
      path: item.path,
      sha256: item.sha256,
      bytes: item.text.length,
      present: sessions.some(session => Boolean(session.found[item.path])),
      foundIn: [...new Set(sessions.flatMap(session => session.found[item.path] ?? []))],
    })),
    agents: injected,
    foreignText: foreign.map(item => ({
      source: item.source,
      sha256: item.sha256,
      present: sessions.some(session => Boolean(session.foreign[item.source])),
      foundIn: [...new Set(sessions.flatMap(session => session.foreign[item.source] ?? []))],
    })),
    ambient: ambient ? { source: ambient.source, present: sessions.some(session => session.ambientPresent) } : null,
  }
  writeJson(join(worktree, 'opens.json'), output)
  console.log(JSON.stringify({
    run: output.run,
    sessions: output.totals.sessions,
    tools: output.tools,
    opens: output.instructionOpens,
    unexpectedInstructionOpens: output.unexpectedInstructionOpens,
    agents: output.agents,
    foreignText: output.foreignText.filter(item => item.present),
    opensFile: join(worktree, 'opens.json'),
  }, null, 2))
}

main()

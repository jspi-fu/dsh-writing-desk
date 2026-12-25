import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { tr } from './i18n.js'
import { BRIDGE_ADAPTERS } from './platforms.js'
import { buildSeed, migrateState } from './seed.js'
import { ledgerPath, packageDir, skillPath, stylesDir, stylePath } from './skill-paths.js'
import { RULE_DESCRIPTION, SKILL_PACKAGE_NAME } from './skill-names.js'
import {
  applyLedger, emptyLedger, ledgerFor, parseLedger, parseSkillMd, parseStyleMd,
  ruleKey, serializeLedger, serializeSkillMd, serializeStyleMd,
} from './skill-package.js'

const MAX_UNDO = 30

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const keyed = list => list.every(row => isObject(row) && typeof row.id === 'string')

function revertList(before, after, current) {
  const was = new Map(before.map(row => [row.id, row]))
  const now = new Map(after.map(row => [row.id, row]))
  const result = current
    .filter(row => !(now.has(row.id) && !was.has(row.id)))
    .map(row => (was.has(row.id) && now.has(row.id) ? revertChange(was.get(row.id), now.get(row.id), row) : row))
  const present = new Set(result.map(row => row.id))
  before.forEach((row, index) => {
    if (now.has(row.id) || present.has(row.id)) return
    result.splice(Math.min(index, result.length), 0, structuredClone(row))
    present.add(row.id)
  })
  return result
}

export function revertChange(before, after, current) {
  if (same(before, after)) return current
  if (same(current, after)) return before === undefined ? undefined : structuredClone(before)
  if (isObject(before) && isObject(after) && isObject(current)) {
    const result = { ...current }
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
      const value = revertChange(before[key], after[key], current[key])
      if (value === undefined) delete result[key]
      else result[key] = value
    }
    return result
  }
  if (Array.isArray(before) && Array.isArray(after) && Array.isArray(current)) {
    if (keyed(before) && keyed(after) && keyed(current) && (before.length || after.length)) return revertList(before, after, current)
    if (before.length === after.length && after.length === current.length) return current.map((row, index) => revertChange(before[index], after[index], row))
  }
  return current
}

export function dshHome(env = process.env) {
  return env.DSH_HOME || join(homedir(), '.dsh')
}

const isFileBackedStyle = style => !style.sample
const isConfirmed = rule => !rule.sample && (rule.status === 'active' || rule.status === 'exported')
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

function diskStyles(disk, directory) {
  const rows = []
  for (const [path, text] of disk.files) if (dirname(path) === directory) rows.push(parseStyleMd(text))
  return rows
}

function assertStylePlatforms(styles) {
  const owners = new Map()
  for (const style of styles ?? []) {
    for (const platformId of style.platforms ?? []) {
      const previous = owners.get(platformId)
      if (previous) {
        const platform = BRIDGE_ADAPTERS[platformId] ?? platformId
        throw new Error(tr('平台「{platform}」同时绑定在《{a}》和《{b}》上；请先解除一张', { platform, a: previous.name, b: style.name }))
      }
      owners.set(platformId, style)
    }
  }
}

async function optional(read) {
  try { return await read() } catch (err) { if (err.code !== 'ENOENT') throw err }
}

const textOf = path => optional(async () => utf8.decode(await readFile(path)))
const conflict = () => Object.assign(new Error(tr('工作台文件在别处更新过，请重新读取后再试。')), { status: 409 })

function sameDisk(a, b) {
  if (!a || a.stylesPresent !== b.stylesPresent || a.files.size !== b.files.size) return false
  for (const [path, text] of a.files) if (b.files.get(path) !== text) return false
  return true
}

// 已有备份绝不覆盖；两份不同的旧档会各留一份，重试同一份则复用。
async function backup(path, raw) {
  const save = async target => {
    try { await writeFile(target, raw, { flag: 'wx' }); return true } catch (err) { if (err.code !== 'EEXIST') throw err }
    return (await readFile(target)).equals(Buffer.from(raw))
  }
  if (await save(`${path}.bak`)) return
  const hash = createHash('sha256').update(raw).digest('hex')
  if (!await save(`${path}.${hash}.bak`)) throw conflict()
}

async function replaceFile(path, oldText, newText) {
  if (newText === undefined) {
    if (await textOf(path) !== oldText) throw conflict()
    return rm(path)
  }
  const tmp = `${path}.${randomUUID()}.tmp`
  try {
    await writeFile(tmp, newText, { flag: 'wx' })
    if (await textOf(path) !== oldText) throw conflict()
    await rename(tmp, path)
  } finally { await rm(tmp, { force: true }) }
}

export class Store {
  constructor(root = join(dshHome(), 'writing-desk'), { home } = {}) {
    this.root = root
    this.file = join(root, 'state.json')
    this.filesDir = join(root, 'files')
    this.home = home ?? (basename(root) === 'writing-desk' ? dirname(root) : root)
    this.skillDir = packageDir(this.home)
    this.skillFile = skillPath(this.home)
    this.ledgerFile = ledgerPath(this.home)
    this.stylesDirectory = stylesDir(this.home)
    this.state = null
    this.disk = null
    this.undo = []
    this.queue = Promise.resolve()
  }

  async readDisk() {
    const names = await optional(() => readdir(this.stylesDirectory))
    const paths = [this.file, this.skillFile, this.ledgerFile,
      ...(names ?? []).filter(name => name.endsWith('.md')).sort().map(name => join(this.stylesDirectory, name))]
    const files = new Map()
    for (const path of paths) {
      const text = await textOf(path)
      if (text !== undefined) files.set(path, text)
    }
    return { files, stylesPresent: names !== undefined }
  }
  reconcileFiles(state, disk) {
    const skill = disk.files.get(this.skillFile)
    if (skill !== undefined) {
      const parsed = parseSkillMd(skill)
      const ledger = parseLedger(disk.files.get(this.ledgerFile)) ?? emptyLedger()
      const seen = new Set()
      const rules = applyLedger(parsed.rules, ledger).map(rule => {
        const base = rule.id || `k_${ruleKey(rule)}`
        let id = base
        for (let n = 2; seen.has(id); n++) id = `${base}#${n}`
        seen.add(id)
        return { ...rule, id, status: 'active' }
      })
      state.skills = [...(state.skills ?? []).filter(rule => rule.sample || rule.status === 'proposed'), ...rules]
      state.skillProse = parsed.prose ?? []
    } else {
      state.skillProse = []
    }
    if (disk.stylesPresent) {
      const stored = diskStyles(disk, this.stylesDirectory)
      const storedById = new Map(stored.map(style => [style.id, style]))
      for (const style of state.styles ?? []) {
        if (!isFileBackedStyle(style)) continue
        const diskStyle = storedById.get(style.id)
        if (!diskStyle) continue
        const platform = (style.platforms ?? []).find(id => !(diskStyle.platforms ?? []).includes(id))
        if (platform !== undefined) {
          throw new Error(tr('平台「{platform}」同时绑定在《{a}》和《{b}》上；请先解除一张', {
            platform: BRIDGE_ADAPTERS[platform] ?? platform,
            a: style.name || style.id,
            b: `${diskStyle.name || diskStyle.id}（styles/${style.id}.md）`,
          }))
        }
      }
      const present = new Set(stored.map(style => style.id))
      const pending = (state.styles ?? []).filter(style => isFileBackedStyle(style) && !present.has(style.id))
      state.styles = [...(state.styles ?? []).filter(style => !isFileBackedStyle(style)), ...stored, ...pending]
    }
    assertStylePlatforms(state.styles)
  }

  documents(state) {
    assertStylePlatforms(state.styles)
    const styles = state.styles ?? []
    const skills = state.skills ?? []
    const rules = skills.filter(isConfirmed)
    const docs = new Map([
      [this.skillFile, serializeSkillMd({ name: SKILL_PACKAGE_NAME, description: RULE_DESCRIPTION, rules, prose: state.skillProse ?? [] })],
      [this.ledgerFile, serializeLedger(ledgerFor(rules))],
    ])
    for (const style of styles.filter(isFileBackedStyle)) {
      if (!style.id || /[/\\:\0]/.test(style.id)) throw new Error('风格 ID 不能用作文件名')
      docs.set(stylePath(this.home, style.id), serializeStyleMd(style))
    }
    docs.set(this.file, JSON.stringify({ ...state, styles: styles.filter(style => !isFileBackedStyle(style)),
      skills: skills.filter(rule => rule.sample || rule.status === 'proposed') }))
    return docs
  }

  async refresh() {
    const disk = await this.readDisk()
    if (sameDisk(this.disk, disk)) return
    const raw = disk.files.get(this.file)
    const parsed = raw === undefined ? undefined : JSON.parse(raw.replace(/^\uFEFF/, ''))
    const legacy = raw !== undefined && !Array.isArray(parsed?.items)
    const staleStyles = raw !== undefined && (parsed?.presetVersion !== undefined || (parsed?.styles ?? []).some(row => row?.legacy === true))
    const skillText = disk.files.get(this.skillFile)
    const staleSkillMeta = typeof skillText === 'string' && (
      !/^name:\s*writing-desk-voice\s*$/m.test(skillText)
      || !/^user-invocable:\s*false\s*$/m.test(skillText)
      || !/^disable-model-invocation:\s*true\s*$/m.test(skillText)
    )
    // 先验证迁移能力。格式无法识别时，连初始化 skill 包都不能做。
    const state = raw === undefined ? buildSeed(new Date()) : migrateState(parsed)
    const migrating = raw !== undefined && (state.styles ?? []).some(isFileBackedStyle)
    const split = !disk.files.has(this.skillFile) && !disk.stylesPresent &&
      ((state.styles ?? []).some(isFileBackedStyle) || (state.skills ?? []).some(isConfirmed))
    this.reconcileFiles(state, disk)
    await mkdir(this.filesDir, { recursive: true })
    if (raw === undefined || legacy || split || staleStyles || migrating || staleSkillMeta) {
      await this.persist(state, null, disk, legacy, migrating, staleSkillMeta)
    } else {
      this.state = state
      this.disk = disk
    }
  }

  async persist(state, before, disk, legacy = false, styleMigration = false, forceSkill = false) {
    const next = this.documents(state)
    const previous = before && this.documents(before)
    const changes = new Map()
    for (const path of new Set([...(previous?.keys() ?? []), ...next.keys()])) {
      const text = next.get(path)
      if (previous ? previous.get(path) === text : path !== this.file && disk.files.has(path) && !(forceSkill && path === this.skillFile)) continue
      if (disk.files.get(path) !== text) changes.set(path, text)
    }
    // 文件锁把两个 Host 的「核对 → 替换」串起来；普通编辑器不持锁，因此替换前再核对目标原文。
    const lock = `${this.file}.lock`
    try { await writeFile(lock, `${process.pid}\n`, { flag: 'wx', mode: 0o600 }) } catch (err) {
      if (err.code !== 'EEXIST') throw err
      throw Object.assign(new Error(tr('另一个工作台正在写入，请稍后重新读取。若一直出现，请关闭所有宿主后移除 {lock}。', { lock })), { status: 409 })
    }
    try {
      if (!sameDisk(disk, await this.readDisk())) throw conflict()
      if (legacy) await backup(`${this.file}.v1`, disk.files.get(this.file))
      if (styleMigration && !legacy) await backup(this.file, disk.files.get(this.file))
      if (forceSkill && disk.files.has(this.skillFile)) await backup(this.skillFile, disk.files.get(this.skillFile))
      if (changes.has(this.ledgerFile) && disk.files.has(this.ledgerFile) && !parseLedger(disk.files.get(this.ledgerFile))) {
        await backup(this.ledgerFile, disk.files.get(this.ledgerFile))
      }
      if (!previous || [...changes.keys()].some(path => path !== this.file)) await mkdir(this.stylesDirectory, { recursive: true })
      const files = new Map(disk.files)
      for (const [path, text] of changes) {
        await replaceFile(path, disk.files.get(path), text)
        if (text === undefined) files.delete(path)
        else files.set(path, text)
      }
      this.disk = { files, stylesPresent: disk.stylesPresent || !previous || [...changes.keys()].some(path => path !== this.file) }
      this.state = state
    } finally {
      // 清理失败不能把已提交的操作变成失败回执，或遮盖写入本身的错误。
      try { await rm(lock, { force: true }) } catch (err) {
        process.emitWarning(`Cannot release writing desk lock ${lock}: ${err.message}`, { code: 'WRITING_DESK_LOCK_CLEANUP' })
      }
    }
  }
  run(task) {
    const next = this.queue.then(task, task)
    this.queue = next.catch(() => {})
    return next
  }

  read() {
    return this.run(async () => {
      await this.refresh()
      return this.state
    })
  }

  mutate(label, mutate, { undoable = true } = {}) {
    return this.run(async () => {
      await this.refresh()
      const before = this.state
      const draft = structuredClone(before)
      const result = await mutate(draft)
      await this.persist(draft, before, this.disk)
      if (undoable && !same(before, draft)) {
        this.undo.push({ label, before: JSON.stringify(before), after: JSON.stringify(draft) })
        if (this.undo.length > MAX_UNDO) this.undo.shift()
      }
      return result
    })
  }

  undoLast() {
    return this.run(async () => {
      const entry = this.undo.at(-1)
      if (!entry) return null
      await this.refresh()
      const draft = revertChange(JSON.parse(entry.before), JSON.parse(entry.after), this.state)
      await this.persist(draft, this.state, this.disk)
      this.undo.pop()
      return entry.label
    })
  }
}

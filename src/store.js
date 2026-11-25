// 持久化：$DSH_HOME/writing-desk/state.json。桌面端和 Web 端读同一份数据。
// 两个 Host 进程可能同时运行，所以每次写入前都按 mtime 判断是否需要重读。
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { buildSeed, migrateState } from './seed.js'
import { ledgerPath, packageDir, skillPath, stylesDir, stylePath } from './skill-paths.js'
import { RULE_DESCRIPTION } from './skill-names.js'
import {
  applyLedger, emptyLedger, ledgerFor, parseLedger, parseSkillMd, parseStyleMd,
  ruleKey, serializeLedger, serializeSkillMd, serializeStyleMd,
} from './skill-package.js'

// SKILL.md 的 description 与 provider 候选用同一句，前端编辑器也从这里取。
const SKILL_DESCRIPTION = RULE_DESCRIPTION

const MAX_UNDO = 30

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const keyed = list => list.every(row => isObject(row) && typeof row.id === 'string')

function revertList(before, after, current) {
  const was = new Map(before.map(row => [row.id, row]))
  const now = new Map(after.map(row => [row.id, row]))
  // 这一步新增的行撤掉，两边都有的行逐字段撤回，其余（之后才加的）原样保留
  const result = current
    .filter(row => !(now.has(row.id) && !was.has(row.id)))
    .map(row => (was.has(row.id) && now.has(row.id) ? revertChange(was.get(row.id), now.get(row.id), row) : row))
  // 这一步删掉的行放回原来的位置
  const present = new Set(result.map(row => row.id))
  before.forEach((row, index) => {
    if (now.has(row.id) || present.has(row.id)) return
    result.splice(Math.min(index, result.length), 0, structuredClone(row))
    present.add(row.id)
  })
  return result
}

/**
 * 三方合并式撤销：只撤回这一步改过、之后又没被别的操作改动的部分。
 * 撤销「切换风格」不会抹掉之后生成的成稿；撤销「改标题」不会把之后画好的图退回去。
 * @param {*} before - 这一步之前的值。
 * @param {*} after - 这一步之后的值。
 * @param {*} current - 现在的值。
 * @returns {*} 撤销后的值。
 */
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
  // 之后又被改过且无法逐项合并时，保留现在的值
  return current
}

export function dshHome(env = process.env) {
  return env.DSH_HOME || join(homedir(), '.dsh')
}

export class Store {
  /**
   * @param {string} root - state.json 所在目录。
   * @param {{home?: string}} [options] - home 决定 skill 包位置；测试传临时目录。
   */
  constructor(root = join(dshHome(), 'writing-desk'), { home } = {}) {
    this.root = root
    // 生产 root 是 <home>/writing-desk，home 取其父；测试传任意临时目录时包就放在该目录内，互不污染。
    this.file = join(root, 'state.json')
    this.filesDir = join(root, 'files')
    // skill 包是用户风格 + 已确认规则的唯一真源，state.json 只留其余。
    this.home = home ?? (basename(root) === 'writing-desk' ? dirname(root) : root)
    this.skillDir = packageDir(this.home)
    this.skillFile = skillPath(this.home)
    this.ledgerFile = ledgerPath(this.home)
    this.ledgerBroken = false
    this.stylesDirectory = stylesDir(this.home)
    this.state = null
    this.mtimeMs = 0
    this.skillSig = null
    this.undo = []
    this.queue = Promise.resolve()
  }

  /** 用户自己的风格（预设/示例不算，它们留在 state.json 由代码生成）。 */
  userStyles() {
    return (this.state?.styles ?? []).filter(style => !style.preset && !style.sample)
  }

  /** 已确认的规则（proposed 阶段只在 state.json 里流转，不落盘）。 */
  confirmedRules() {
    return (this.state?.skills ?? []).filter(skill =>
      !skill.sample && (skill.status === 'active' || skill.status === 'exported'))
  }

  /** 文件 mtime 签名：外部直接改 md 后靠它触发 refresh，不必重启。 */
  async skillSignature() {
    const parts = []
    try {
      parts.push(`K:${(await stat(this.skillFile)).mtimeMs}`)
    } catch {
      parts.push('K:-')
    }
    try {
      const names = (await readdir(this.stylesDirectory)).filter(name => name.endsWith('.md')).sort()
      for (const name of names) {
        try {
          parts.push(`S:${name}:${(await stat(join(this.stylesDirectory, name))).mtimeMs}`)
        } catch {
          // 文件在 readdir 与 stat 之间被删：视为不存在，下一行签名会变化。
        }
      }
    } catch {
      parts.push('S:-')
    }
    return parts.join('|')
  }

  /** 从文件重建 state 的这两段；文件缺失时把 state 里的内容一次性迁出去。 */
  async reconcileFiles() {
    const state = this.state
    if (!state) return
    const styles = Array.isArray(state.styles) ? state.styles : []
    const skills = Array.isArray(state.skills) ? state.skills : []
    const userStyles = styles.filter(style => !style.preset && !style.sample)
    const confirmed = skills.filter(skill => !skill.sample && (skill.status === 'active' || skill.status === 'exported'))
    const skillExists = await this.exists(this.skillFile)
    const dirExists = await this.exists(this.stylesDirectory)

    if (!skillExists && !dirExists) {
      if (userStyles.length || confirmed.length) await this.writeSkillPackage(userStyles, confirmed)
      return
    }
    if (!skillExists) state.skillProse = []
    if (skillExists) {
      const parsed = parseSkillMd(await readFile(this.skillFile, 'utf8'))
      let ledger = emptyLedger()
      if (await this.exists(this.ledgerFile)) {
        ledger = parseLedger(await readFile(this.ledgerFile, 'utf8'))
        if (!ledger) {
          // 账本坏了：只读这一次当成没有，写回前会先留 .bak，别让坏 JSON 静默吃掉证据。
          this.ledgerBroken = true
          ledger = emptyLedger()
        }
      }
      const seen = new Set()
      const rules = applyLedger(parsed.rules, ledger).map(rule => {
        let id = rule.id || `k_${ruleKey(rule)}`
        // 完全相同的两行规则会撞同一个键，撞了就加序号，React key 与撤销记录不能重复。
        if (seen.has(id)) {
          let n = 2
          while (seen.has(`${id}#${n}`)) n += 1
          id = `${id}#${n}`
        }
        seen.add(id)
        return { ...rule, id, status: 'active' }
      })
      const unfiled = skills.filter(skill => skill.sample || skill.status === 'proposed')
      state.skills = [...unfiled, ...rules]
      // 手写散文不进规则列表，但要跟着文件走：写回时原样带上，不然用户自己加的话会丢。
      state.skillProse = parsed.prose ?? []
    }
    if (dirExists) {
      const names = (await readdir(this.stylesDirectory)).filter(name => name.endsWith('.md'))
      const fromFiles = []
      for (const name of names) {
        fromFiles.push(parseStyleMd(await readFile(join(this.stylesDirectory, name), 'utf8')))
      }
      const presets = styles.filter(style => style.preset || style.sample)
      state.styles = [...presets, ...fromFiles]
    }
  }

  async exists(path) {
    try {
      await stat(path)
      return true
    } catch (err) {
      if (err.code === 'ENOENT') return false
      throw err
    }
  }

  async writeSkillPackage(styles, rules) {
    await mkdir(this.stylesDirectory, { recursive: true })
    if (!Array.isArray(this.state?.skillProse)) this.state.skillProse = []
    await writeFile(this.skillFile, serializeSkillMd({ description: SKILL_DESCRIPTION, rules, prose: this.state?.skillProse ?? [] }))
    if (this.ledgerBroken) {
      // 坏账本先原样留一份 .bak 再重写，用户还有机会手工捡回 observation/evidence。
      try {
        await writeFile(`${this.ledgerFile}.bak`, await readFile(this.ledgerFile))
      } catch (err) {
        if (err.code !== 'ENOENT') throw err
      }
      this.ledgerBroken = false
    }
    // 散文归人、账本归程序：来源与证据只落这里，散文行保持一句干净的话。
    await writeFile(this.ledgerFile, serializeLedger(ledgerFor(rules)))
    const keep = new Set(styles.map(style => `${style.id}.md`))
    for (const name of await readdir(this.stylesDirectory)) {
      if (name.endsWith('.md') && !keep.has(name)) await rm(join(this.stylesDirectory, name))
    }
    for (const style of styles) {
      await writeFile(stylePath(this.home, style.id), serializeStyleMd(style))
    }
  }

  /** 落 state.json 的投影：剥掉用户风格与已确认规则。 */
  stateForJson() {
    const state = this.state ?? {}
    return {
      ...state,
      styles: (state.styles ?? []).filter(style => style.preset || style.sample),
      skills: (state.skills ?? []).filter(skill => skill.sample || skill.status === 'proposed'),
    }
  }

  async refresh() {
    await mkdir(this.filesDir, { recursive: true })
    let info = null
    try {
      info = await stat(this.file)
    } catch (err) {
      if (err.code !== 'ENOENT') throw err
    }
    const sig = await this.skillSignature()
    if (!info) {
      this.state = buildSeed(new Date())
      await this.persist()
      return
    }
    // mtime 判等依赖文件系统的时间戳粒度:NTFS/APFS 足够细,秒级粒度的盘(exFAT 等)
    // 理论上可能把两次写判成没变;桌面场景可接受,不做内容 hash 抽样。
    // skillSig 单独比对:用户直接编辑 md 时 state.json 没动，也要重读文件。
    if (this.state && info.mtimeMs === this.mtimeMs && sig === this.skillSig) return
    this.state = migrateState(JSON.parse(await readFile(this.file, 'utf8')))
    await this.reconcileFiles()
    this.mtimeMs = info.mtimeMs
    this.skillSig = await this.skillSignature()
  }

  async persist() {
    const tmp = `${this.file}.${process.pid}.tmp`
    await writeFile(tmp, JSON.stringify(this.stateForJson()))
    await rename(tmp, this.file)
    await this.writeSkillPackage(this.userStyles(), this.confirmedRules())
    this.mtimeMs = (await stat(this.file)).mtimeMs
    this.skillSig = await this.skillSignature()
  }

  /** 串行执行，避免同一进程内的并发写互相覆盖。 */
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

  /**
   * @param {string} label - 显示在撤销入口上的说明。
   * @param {(state: object) => any} mutate - 就地修改状态。
   * @param {{undoable?: boolean}} [options]
   * @returns {Promise<any>} mutate 的返回值。
   */
  mutate(label, mutate, { undoable = true } = {}) {
    return this.run(async () => {
      await this.refresh()
      const before = undoable ? JSON.stringify(this.state) : null
      const result = await mutate(this.state)
      if (undoable) {
        const after = JSON.stringify(this.state)
        // 什么都没改的操作不占撤销位，免得用户点撤销却没反应
        if (after !== before) {
          this.undo.push({ label, before, after })
          if (this.undo.length > MAX_UNDO) this.undo.shift()
        }
      }
      await this.persist()
      return result
    })
  }

  undoLast() {
    return this.run(async () => {
      const entry = this.undo.pop()
      if (!entry) return null
      await this.refresh()
      this.state = revertChange(JSON.parse(entry.before), JSON.parse(entry.after), this.state)
      await this.persist()
      return entry.label
    })
  }
}

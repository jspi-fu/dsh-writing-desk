// 单一 skill 包(<DSH_HOME>/skills/writing-desk-voice/)的 md ⇄ 对象纯函数层。
// 这里不碰 fs、不碰 state：只管格式。文件读写由 store 负责，真源永远在文件。
// 两种文件各归各的受众：SKILL.md 与 styles/*.md 是散文(人写、模型读)，rules.meta.json 是账本(程序写、程序读)；
// 两边靠规则句子本身关联，散文里不含任何机器标记。

import { RULE_PROVIDER_NAME } from './skill-names.js'

/* ---------------------------------- frontmatter ---------------------------------- */

export function parseFrontmatter(text) {
  const source = String(text ?? '')
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(source)
  if (!match) return { data: {}, body: source }
  const data = {}
  for (const line of match[1].split(/\r?\n/)) {
    const at = line.indexOf(':')
    if (at < 0) continue
    const key = line.slice(0, at).trim()
    if (!key) continue
    data[key] = line.slice(at + 1).trim()
  }
  return { data, body: source.slice(match[0].length) }
}

export function serializeFrontmatter(data, body) {
  const lines = Object.entries(data)
    .filter(([, value]) => value !== undefined && value !== null)
    .map(([key, value]) => `${key}: ${String(value).replace(/\r?\n/g, ' ')}`)
  return `---\n${lines.join('\n')}\n---\n\n${String(body ?? '').replace(/^\n+/, '')}`
}

/* ---------------------------------- 规则行 ---------------------------------- */

// 规则文件是给人读的散文：一种写法，`- **名字**:正文`。没有隐藏注释、没有分档数字；
// 程序需要的来源与证据另存 rules.meta.json（见下），靠句子本身关联。

/** 规则在散文与账本之间的关联键：名字 + 正文，就是用户读到的那一整句。 */
export function ruleKey(rule) {
  const name = String(rule?.name ?? '').trim()
  const body = String(rule?.rule ?? '').trim().replace(/\s+/g, ' ')
  return `${name}: ${body}`
}

function cleanRule(raw) {
  return {
    id: raw.id ?? '',
    name: String(raw.name ?? '').trim(),
    rule: String(raw.rule ?? '').trim(),
    origin: raw.origin === 'distilled' ? 'distilled' : 'manual',
    observation: String(raw.observation ?? '').trim(),
    evidence: String(raw.evidence ?? '').trim(),
    support: Number.isFinite(raw.support) ? raw.support : 0,
  }
}

export function ruleToLine(rule) {
  const { name, rule: body } = cleanRule(rule)
  // 一行一条：正文里的换行和连续空白压成单空格，与 ruleKey 的归一化口径一致，
  // 否则写回时多行规则会被下一次解析截成第一行。
  return `- **${name}**:${body.replace(/\s+/g, ' ').trim()}`
}

const MODERN_LINE = /^\s*-\s+\*\*(.+?)\*\*:(.*)$/
// 旧文件里导出过 `- [硬规则·置信度高] **名**:正文 依据:证据`，仍读得进来，标签与依据丢弃。
const LEGACY_LINE = /^\s*-\s+\[[^\]]+\]\s+\*\*(.+?)\*\*:(.*)$/

export function lineToRule(line) {
  if (typeof line !== 'string') return null
  const modern = MODERN_LINE.exec(line)
  if (modern) {
    const name = modern[1].trim()
    const rule = modern[2].trim()
    return name && rule ? cleanRule({ name, rule }) : null
  }
  const legacy = LEGACY_LINE.exec(line)
  if (!legacy) return null
  const name = legacy[1].trim()
  const [body, ...rest] = legacy[2].split(/\s*依据[:：]\s*/)
  const rule = body.trim()
  // 旧文件把证据写在行尾，读进来放进账本，不让第一次落盘就把依据抹掉。
  const evidence = rest.join(' ').trim()
  return name && rule ? cleanRule({ name, rule, evidence }) : null
}

/* ---------------------------------- SKILL.md ---------------------------------- */

/** 散文行：既不是标题、描述，也不是规则行的那些字。用户手写的东西原样存回来。 */
function proseLines(body, { description = '', ruleLine = lineToRule } = {}) {
  const lines = String(body ?? '').split(/\r?\n/)
  const prose = []
  let titleSeen = false
  for (const line of lines) {
    if (ruleLine(line)) continue
    const trimmed = line.trim()
    if (!trimmed) continue
    if (trimmed.startsWith('#')) {
      // 只有开头的标题归格式，后面用户自己加的小标题算散文。
      if (!titleSeen) { titleSeen = true; continue }
      prose.push(line)
      continue
    }
    if (description && trimmed === description.trim()) continue
    prose.push(line)
  }
  return prose
}

function cleanProse(value) {
  return (Array.isArray(value) ? value : [])
    .map(line => String(line ?? '').replace(/\s+$/, ''))
    .filter(line => line.trim())
}

export function parseSkillMd(text) {
  const { data, body } = parseFrontmatter(text)
  const description = data.description || ''
  const rules = []
  const prose = proseLines(body, { description })
  for (const line of body.split(/\r?\n/)) {
    const rule = lineToRule(line)
    if (rule) rules.push(rule)
  }
  return {
    name: data.name || RULE_PROVIDER_NAME,
    description,
    rules,
    prose,
  }
}

export function serializeSkillMd({ name = RULE_PROVIDER_NAME, description = '', rules = [], prose = [] } = {}) {
  const ruleLines = rules.filter(rule => rule.status !== 'proposed').map(ruleToLine)
  const blocks = [
    `# ${name === RULE_PROVIDER_NAME ? '写作规则' : name}`,
    description,
    ruleLines.join('\n'),
    cleanProse(prose).join('\n'),
  ].filter(block => block.trim())
  return serializeFrontmatter({ name, description }, blocks.join('\n\n') + '\n')
}

/* ---------------------------------- 机器账本 ---------------------------------- */

// rules.meta.json 归程序：来源、提炼时的观察句、原文证据、样本篇数都放这里，散文里一个字都不加。
// 关联键是规则句子本身(ruleKey)：用户改写句子就对不上，那条规则退化成纯手写规则。

export const LEDGER_VERSION = 1

export function emptyLedger() {
  return { version: LEDGER_VERSION, rules: {} }
}

function cleanEntry(value) {
  return {
    id: String(value?.id ?? '').trim(),
    origin: value?.origin === 'distilled' ? 'distilled' : 'manual',
    observation: String(value?.observation ?? '').trim(),
    evidence: String(value?.evidence ?? '').trim(),
    support: Number.isFinite(value?.support) ? value.support : 0,
  }
}

export function parseLedger(text) {
  let parsed = null
  try {
    parsed = JSON.parse(String(text ?? ''))
  } catch {
    // 坏账本返回 null：调用方要保留原文件（并留备份），不能拿空账本覆盖掉证据。
    return null
  }
  if (!parsed || typeof parsed !== 'object') return null
  const source = parsed && typeof parsed === 'object' && parsed.rules && typeof parsed.rules === 'object' && !Array.isArray(parsed.rules) ? parsed.rules : {}
  const rules = {}
  for (const [key, value] of Object.entries(source)) rules[key] = cleanEntry(value)
  return { version: LEDGER_VERSION, rules }
}

/** 由已生效规则重建账本：规则删了，证据跟着删。 */
export function ledgerFor(rules) {
  const ledger = emptyLedger()
  for (const rule of rules ?? []) {
    const meta = cleanRule(rule)
    if (!meta.name || !meta.rule) continue
    ledger.rules[ruleKey(meta)] = cleanEntry({ ...meta, id: rule.id })
  }
  return ledger
}

export function serializeLedger(ledger) {
  const rules = {}
  for (const key of Object.keys(ledger?.rules ?? {}).sort()) rules[key] = cleanEntry(ledger.rules[key])
  return `${JSON.stringify({ version: LEDGER_VERSION, rules }, null, 2)}\n`
}

/** 把账本贴回从散文读出的规则：对不上键的规则按手写处理，不带任何证据。 */
export function applyLedger(rules, ledger) {
  const entries = ledger?.rules ?? {}
  return (rules ?? []).map(rule => {
    const entry = entries[ruleKey(rule)]
    const merged = { ...rule, ...cleanEntry(entry) }
    // 账本记得 id 就用它：改一个字不会让界面上的选中与撤销错位。
    if (!merged.id && entry?.id) merged.id = entry.id
    return merged
  })
}

/* ---------------------------------- 风格正文 ---------------------------------- */

const TEXT_FIELDS = [
  ['summary', '整体'], ['tone', '语气'], ['sentences', '句式'], ['opening', '开头'],
  ['structure', '结构'], ['logic', '逻辑'], ['story', '讲述'], ['flow', '衔接'],
]
const LIST_FIELDS = [
  ['words', '常用词'], ['avoid', '绝不要'], ['samples', '样句'],
]

// 正文键集合供前端编辑对话框与 md 解析共用，避免两处各写一份。
export const STYLE_BODY_FIELDS = [...TEXT_FIELDS, ...LIST_FIELDS].map(([key]) => key)

function parseStyleSource(body) {
  const lines = String(body ?? '').split(/\r?\n/)
  const result = {}
  const taken = new Array(lines.length).fill(false)
  let titleSeen = false
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    if (line.trim().startsWith('#')) {
      if (!titleSeen) { titleSeen = true; taken[i] = true }
      continue
    }
    let matched = false
    for (const [key, label] of TEXT_FIELDS) {
      const prefix = `${label}：`
      if (line.startsWith(prefix)) {
        result[key] = line.slice(prefix.length).trim()
        taken[i] = true
        matched = true
        break
      }
    }
    if (matched) continue
    for (const [key, label] of LIST_FIELDS) {
      const prefix = `${label}：`
      if (line.startsWith(prefix)) {
        const inline = line.slice(prefix.length).trim()
        const items = inline ? inline.split(/[、,]/).map(row => row.trim()).filter(Boolean) : []
        taken[i] = true
        if (!items.length) {
          for (let j = i + 1; j < lines.length; j += 1) {
            const bullet = /^\s*-\s+(.+)$/.exec(lines[j])
            if (!bullet) break
            taken[j] = true
            items.push(bullet[1].trim())
          }
        }
        result[key] = items
        matched = true
        break
      }
    }
  }
  const prose = lines.filter((line, index) => !taken[index] && line.trim())
  return { fields: result, prose }
}

export function parseStyleBody(body) {
  return parseStyleSource(body).fields
}

export function serializeStyleBody(style) {
  const blocks = []
  for (const [key, label] of TEXT_FIELDS) {
    if (style[key]) blocks.push(`${label}：${style[key]}`)
  }
  for (const [key, label] of LIST_FIELDS) {
    if (Array.isArray(style[key]) && style[key].length) blocks.push(`${label}：${style[key].join('、')}`)
  }
  return blocks.length ? blocks.join('\n\n') + '\n' : ''
}

/* ---------------------------------- 风格 md ---------------------------------- */

export function parseStyleMd(text) {
  const { data, body } = parseFrontmatter(text)
  const { fields, prose } = parseStyleSource(body)
  return {
    id: data.id || '',
    name: data.name || '',
    icon: data.icon || '',
    color: data.color || '',
    preset: data.preset === 'true',
    sample: data.sample === 'true',
    ...fields,
    prose,
  }
}

export function serializeStyleMd(style) {
  const blocks = [`# ${style.name || '未命名风格'}`]
  const fields = serializeStyleBody(style).trim()
  if (fields) blocks.push(fields)
  const prose = cleanProse(style.prose)
  if (prose.length) blocks.push(prose.join('\n'))
  return serializeFrontmatter({
    id: style.id || '',
    name: style.name || '',
    icon: style.icon || '',
    color: style.color || '',
    preset: Boolean(style.preset),
    sample: Boolean(style.sample),
  }, blocks.join('\n\n') + '\n')
}

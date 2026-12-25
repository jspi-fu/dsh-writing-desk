import { RULE_PROVIDER_NAME, SKILL_PACKAGE_NAME } from './skill-names.js'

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
  return `- **${name}**:${body.replace(/\s+/g, ' ').trim()}`
}

const MODERN_LINE = /^\s*-\s+\*\*(.+?)\*\*:(.*)$/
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
  const evidence = rest.join(' ').trim()
  return name && rule ? cleanRule({ name, rule, evidence }) : null
}

function proseLines(body, { description = '', ruleLine = lineToRule } = {}) {
  const lines = String(body ?? '').split(/\r?\n/)
  const prose = []
  let titleSeen = false
  for (const line of lines) {
    if (ruleLine(line)) continue
    const trimmed = line.trim()
    if (!trimmed) continue
    if (trimmed.startsWith('#')) {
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
    `# ${name === RULE_PROVIDER_NAME || name === SKILL_PACKAGE_NAME ? '写作规则' : name}`,
    description,
    ruleLines.join('\n'),
    cleanProse(prose).join('\n'),
  ].filter(block => block.trim())
  return serializeFrontmatter({ name, description, 'user-invocable': false, 'disable-model-invocation': true }, blocks.join('\n\n') + '\n')
}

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
    return null
  }
  if (!parsed || typeof parsed !== 'object') return null
  const source = parsed && typeof parsed === 'object' && parsed.rules && typeof parsed.rules === 'object' && !Array.isArray(parsed.rules) ? parsed.rules : {}
  const rules = {}
  for (const [key, value] of Object.entries(source)) rules[key] = cleanEntry(value)
  return { version: LEDGER_VERSION, rules }
}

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

export function applyLedger(rules, ledger) {
  const entries = ledger?.rules ?? {}
  return (rules ?? []).map(rule => {
    const entry = entries[ruleKey(rule)]
    const merged = { ...rule, ...cleanEntry(entry) }
    if (!merged.id && entry?.id) merged.id = entry.id
    return merged
  })
}

const TEXT_FIELDS = [
  ['summary', '整体'], ['tone', '语气'], ['sentences', '句式'], ['opening', '开头'],
  ['structure', '结构'], ['logic', '逻辑'], ['story', '讲述'], ['flow', '衔接'],
]
const LIST_FIELDS = [
  ['words', '常用词'], ['avoid', '绝不要'], ['samples', '样句'],
]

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
    platforms: parsePlatforms(data.platforms),
    ...fields,
    prose,
  }
}

function parsePlatforms(value) {
  const raw = String(value ?? '').trim()
  if (!raw) return []
  return raw.split(',').map(row => row.trim()).filter(Boolean)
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
    platforms: Array.isArray(style.platforms) && style.platforms.length ? style.platforms.join(',') : undefined,
  }, blocks.join('\n\n') + '\n')
}

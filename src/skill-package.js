// 单一 skill 包(<DSH_HOME>/skills/writing-desk-voice/)的 md ⇄ 对象纯函数层。
// 这里不碰 fs、不碰 state：只管格式。文件读写由 store 负责，真源永远在文件。
// 约定：规则元数据藏在行尾 HTML 注释里(渲染时不可见)，正文给人看，注释给程序还原。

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

const META_OPEN = '<!-- meta: '
const META_CLOSE = ' -->'

function fillRule(raw) {
  return {
    id: raw.id ?? '',
    name: String(raw.name ?? ''),
    rule: String(raw.rule ?? ''),
    kind: raw.kind === 'soft' ? 'soft' : 'hard',
    confidence: typeof raw.confidence === 'number' && Number.isFinite(raw.confidence) ? raw.confidence : 0.5,
    status: raw.status || 'active',
    source: raw.source === 'manual' ? 'manual' : 'distilled',
    evidence: String(raw.evidence ?? ''),
  }
}

export function ruleToLine(rule) {
  const meta = fillRule(rule)
  // 可见部分只放 name 与 rule，供人直接编辑；meta 只装可见文字表达不了的分类字段。
  // status 不落盘：写文件的都是已确认规则，读回来天然 active；proposed 只在 state 里。
  const { name, rule: body, status, ...hidden } = meta
  return `- **${name}**:${body} ${META_OPEN}${JSON.stringify(hidden)}${META_CLOSE}`
}

export function lineToRule(line) {
  if (typeof line !== 'string') return null
  const open = line.indexOf(META_OPEN)
  const close = open < 0 ? -1 : line.lastIndexOf(META_CLOSE)
  // 可见文字是名字与正文的权威：用户直接改 md 时，改的就是这几行。
  const visible = (open < 0 ? line : line.slice(0, open)).replace(/\s+$/, '')
  const matched = /^\s*-\s+\*\*(.+?)\*\*:(.*)$/.exec(visible)
  if (!matched) return null
  let meta = {}
  if (open >= 0 && close > open) {
    try {
      const parsed = JSON.parse(line.slice(open + META_OPEN.length, close))
      if (parsed && typeof parsed === 'object') meta = parsed
    } catch {
      // 注释坏了就当手写规则处理，正文仍生效
    }
  } else {
    // 没有 meta 行：用户在文件里手写的新规则，天然 source:manual、confirmed
    meta = { source: 'manual' }
  }
  const name = matched[1].trim() || meta.name
  const rule = matched[2].trim() || meta.rule
  if (!name || !rule) return null
  return fillRule({ ...meta, name, rule })
}
function legacyRule(line) {
  // 兼容旧 exportSkill 写出的 `- [硬规则·置信度高] **名**:正文 依据:证据`
  const matched = /^\s*-\s+\[([^\]]+)\]\s+\*\*(.+?)\*\*:(.*)$/.exec(line)
  if (!matched) return null
  const [, tag, name, rest] = matched
  const band = /低/.test(tag) ? 0.4 : /中/.test(tag) ? 0.7 : 0.9
  const at = rest.lastIndexOf(' 依据:')
  return fillRule({
    name,
    rule: at >= 0 ? rest.slice(0, at) : rest,
    kind: /软范式/.test(tag) ? 'soft' : 'hard',
    confidence: band,
    evidence: at >= 0 ? rest.slice(at + ' 依据:'.length) : '',
    status: 'active',
    source: 'distilled',
  })
}

/* ---------------------------------- SKILL.md ---------------------------------- */

export function parseSkillMd(text) {
  const { data, body } = parseFrontmatter(text)
  const rules = []
  for (const line of body.split(/\r?\n/)) {
    const rule = lineToRule(line) ?? legacyRule(line)
    if (rule) rules.push(rule)
  }
  return {
    name: data.name || RULE_PROVIDER_NAME,
    description: data.description || '',
    rules,
  }
}

export function serializeSkillMd({ name = RULE_PROVIDER_NAME, description = '', rules = [] }) {
  const lines = rules.filter(rule => rule.status !== 'proposed').map(ruleToLine)
  const body = [
    `# ${name === RULE_PROVIDER_NAME ? '写作规则' : name}`,
    '',
    description ? `${description}` : '',
    '',
    rules.length ? lines.join('\n') : '',
  ].filter((row, index, all) => !(row === '' && all[index - 1] === '')).join('\n')
  return serializeFrontmatter({ name, description }, body.trim() + '\n')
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

export function parseStyleBody(body) {
  const lines = String(body ?? '').split(/\r?\n/)
  const result = {}
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    let matched = false
    for (const [key, label] of TEXT_FIELDS) {
      const prefix = `${label}：`
      if (line.startsWith(prefix)) {
        result[key] = line.slice(prefix.length).trim()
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
        if (!items.length) {
          for (let j = i + 1; j < lines.length; j += 1) {
            const bullet = /^\s*-\s+(.+)$/.exec(lines[j])
            if (!bullet) break
            items.push(bullet[1].trim())
          }
        }
        result[key] = items
        matched = true
        break
      }
    }
  }
  return result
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
  const fields = parseStyleBody(body)
  return {
    id: data.id || '',
    name: data.name || '',
    icon: data.icon || '',
    preset: data.preset === 'true',
    sample: data.sample === 'true',
    ...fields,
  }
}

export function serializeStyleMd(style) {
  const title = `# ${style.name || '未命名风格'}\n\n`
  return serializeFrontmatter({
    id: style.id || '',
    name: style.name || '',
    icon: style.icon || '',
    preset: Boolean(style.preset),
    sample: Boolean(style.sample),
  }, title + serializeStyleBody(style))
}

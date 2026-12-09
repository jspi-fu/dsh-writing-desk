import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DEFAULT_OUT = 'audit'
const DEFAULT_BASELINE = 'HEAD'

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'coverage', 'build', '.next', '.runs', '.zcode', '参考项目', 'audit', 'eval'])
const HUMAN_DOCS = [
  'README.md',
  'README.en.md',
  'browser-extension/README.md',
  'dsh-plugin/README.md',
  'browser-extension/UPSTREAM.md',
  'docs/logo-final/LOGO.md',
]
const SOURCE_ROOTS = [
  'scripts',
  'test',
  'dsh-plugin/src',
  'dsh-plugin/client',
  'dsh-plugin/native',
  'dsh-plugin/scripts',
  'browser-extension/packages',
]
const SOURCE_EXTS = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.css', '.json', '.html', '.yml', '.yaml', '.bat', '.sh'])
const CODE_PATH_EXTS = new Set(['md', 'mjs', 'cjs', 'js', 'jsx', 'ts', 'tsx', 'css', 'json', 'html', 'svg', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'yml', 'yaml', 'toml', 'sh', 'bat', 'ps1', 'txt', 'lock', 'mod', 'zip', 'log', 'csv'])
const CONVENTIONAL_NAMES = new Set(['AGENTS.md', 'CLAUDE.md', 'SKILL.md', 'README.md', 'LICENSE', 'NOTICE', 'CHANGELOG.md', 'CONTRIBUTING.md'])
const KNOWN_PATH_PREFIXES = new Set(['.agents', '.githooks', '.git', '.zcode', '参考项目', 'browser-extension', 'dsh-plugin', 'docs', 'scripts', 'test', 'extension', 'native', 'src', 'client', 'assets', 'locale', 'packages', 'styles', 'vendor', 'prototype', 'cli'])
const LEGACY_PREFIXES = new Set(['extension', 'vendor'])
const CURRENT_REFERENCE = new Set(['DESIGN.md', 'GLOSSARY.md', 'PRODUCT.md'])
const PACKAGE_MANAGER = 'pnpm'
const UNVERIFIED_PX_MIN = 100
const RESIDENCY_NOTE = '只有 AGENTS.md 全文与每个 SKILL.md 的 frontmatter（name+description）注入常驻上下文；其余文件按需读取'
const TOKEN_METHOD = 'CJK 字符按 chars/1.6、其余按 UTF-8 字节/4，四舍五入'
const KINDS = ['broken-link', 'missing-path', 'dead-command', 'missing-identifier', 'unverified-number', 'duplicate-adr', 'identity-table', 'phantom-tool', 'historical-reference']
const CHECK_IDS = ['links', 'budget', 'pointers', 'skill-frontmatter', 'adr-format', 'design-frontmatter', 'icons', 'product-boundaries', 'private-colors', 'manifest-coverage']
const STATES = ['unchanged', 'modified', 'renamed', 'deleted', 'added']
const BASELINE_FILES = ['AGENTS.md', 'docs/agents/issue-tracker.md', '.agents/skills/delete-comment/SKILL.md', 'DESIGN.md', 'GLOSSARY.md']
const RENAMES = {
  'docs/adr/0031-dispatch-receipt-batch.md': 'docs/adr/0042-dispatch-receipt-batch.md',
}
const BASELINE_MEASUREMENT = {
  source: '剪枝前工作树实测',
  bytes: 424258,
  tokens: 93586,
  residentBytes: 1293,
  residentTokens: 315,
  fileBytes: {
    'AGENTS.md': 1044,
    'docs/agents/issue-tracker.md': 5132,
    '.agents/skills/delete-comment/SKILL.md': 2616,
    'DESIGN.md': 40557,
    'GLOSSARY.md': 36771,
  },
  note: 'baseline 字节取自 git blob（LF）；剪枝前工作树因部分文件 CRLF 检出略大，实测总 bytes 424258 / tokens≈93586 / 常驻 1293B；AGENTS、SKILL、DESIGN 与 blob 一致，issue-tracker（5132B）与 GLOSSARY（36771B）为 CRLF 检出值。findings 实测 59（lead 估算 60，差异来自历史引用归入 note 类与按行去重）',
}

const POLICY = {
  'AGENTS.md': {
    disposition: 'keep',
    targetBytes: 500,
    notes: '常驻头部；机械剪枝已完成：1044B→435B，删掉 Triage labels、Domain docs、UI overflow 三段，保留注释清理、议题、领域文档三条',
  },
  '.agents/skills/delete-comment/SKILL.md': {
    disposition: 'keep',
    targetBytes: 2650,
    notes: 'trim 已完成：NOTICE 链接改到 browser-extension/、npm run 改为 pnpm；常驻部分只有 frontmatter 的 name+description',
  },
  'docs/agents/issue-tracker.md': {
    disposition: 'keep',
    targetBytes: 950,
    notes: 'trim 已完成：5132B→809B，删掉 gh 命令食谱、Wayfinding、PR 面与上游仓库引用，保留 repo 特定约定与 gh 陷阱',
  },
  'docs/agents/triage-labels.md': {
    disposition: 'delete',
    targetBytes: 0,
    notes: '已从工作树删除：左右两列逐行完全相同的自映射表（identity table），零有效信息；AGENTS.md 的 Triage labels 段同步删除',
  },
  'docs/agents/domain.md': {
    disposition: 'delete',
    targetBytes: 0,
    notes: '已从工作树删除：引用不存在的 GLOSSARY-MAP.md 与 /domain-modeling、/grill-with-docs、/improve-codebase-architecture 等上游命令，多上下文布局与本仓单上下文矛盾',
  },
  'GLOSSARY.md': {
    disposition: 'trim',
    targetBytes: 32000,
    notes: '按需读取；部分词条复述实现字段名与内部结构（Work.current、publication.dispatches、nextSlot 等），与源码和 DESIGN.md 重复；整体 keep 还是 trim 由 lead 定',
  },
  'DESIGN.md': {
    disposition: 'keep',
    targetBytes: 34000,
    notes: 'convert 已完成：删除 frontmatter 的 colors/typography/rounded/spacing/components 令牌块（118 行）只留 name/description；正文未动，后续按 34000B 目标 trim',
  },
  'PRODUCT.md': {
    disposition: 'keep',
    targetBytes: null,
    notes: '产品边界正源，enforcer 的 product-boundaries 以此为准；篇幅克制，保留',
  },
  'docs/adr/0042-dispatch-receipt-batch.md': {
    disposition: 'keep',
    targetBytes: null,
    notes: 'ADR 是决策真源，按需读取；保留（由 0031-dispatch-receipt-batch.md 重命名并改标题，编号冲突已消除）',
  },
}

const USAGE = [
  'Usage: node scripts/agent-text-inventory.mjs [--baseline <git-ref>] [--ref <git-ref>] [--json] [--out <dir>]',
  '',
  `  --baseline <git-ref>  pre-prune snapshot used for before/after numbers and deleted-file records (default: ${DEFAULT_BASELINE})`,
  '  --ref <git-ref>       audit that snapshot as the main tree instead of the worktree',
  '  --json                print the machine-readable inventory to stdout',
  '  --out <dir>           output directory (default: audit)',
].join('\n')

function cmpText(a, b) {
  return a < b ? -1 : a > b ? 1 : 0
}

function posix(p) {
  return p.split(path.sep).join('/')
}

function abs(rel) {
  return path.join(ROOT, rel)
}

function gitText(args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 128 * 1024 * 1024 })
}

function indexTree(listed) {
  const files = new Set(listed)
  const dirs = new Set()
  for (const rel of listed) {
    let dir = path.posix.dirname(rel)
    while (dir && dir !== '.' && !dirs.has(dir)) {
      dirs.add(dir)
      dir = path.posix.dirname(dir)
    }
  }
  return { files, dirs }
}

function createRefTree(ref) {
  const sha = gitText(['rev-parse', ref]).trim()
  const listed = gitText(['ls-tree', '-r', '--name-only', '-z', ref]).split('\0').filter(Boolean).sort(cmpText)
  const index = indexTree(listed)
  const cache = new Map()
  return {
    kind: 'ref',
    label: ref,
    sha,
    listFiles: () => listed,
    hasFile: (rel) => index.files.has(rel),
    has: (rel) => rel === '.' || index.files.has(rel) || index.dirs.has(rel) || fs.existsSync(abs(rel)),
    read: (rel) => {
      if (!cache.has(rel)) cache.set(rel, gitText(['show', `${ref}:${rel}`]))
      return cache.get(rel)
    },
  }
}

function walkWorktreeFiles() {
  const out = []
  const stack = [ROOT]
  while (stack.length) {
    const dir = stack.pop()
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue
        stack.push(full)
        continue
      }
      out.push(posix(path.relative(ROOT, full)))
    }
  }
  return out.sort(cmpText)
}

function createWorktreeTree() {
  const listed = walkWorktreeFiles()
  const index = indexTree(listed)
  return {
    kind: 'worktree',
    label: 'worktree',
    sha: null,
    listFiles: () => listed,
    hasFile: (rel) => index.files.has(rel),
    has: (rel) => rel === '.' || index.files.has(rel) || index.dirs.has(rel) || fs.existsSync(abs(rel)),
    read: (rel) => fs.readFileSync(abs(rel), 'utf8'),
  }
}

function loadSelfHandles() {
  try {
    const url = execFileSync('git', ['remote', 'get-url', 'origin'], { cwd: ROOT, encoding: 'utf8' }).trim()
    const match = /github\.com[:/]([\w.-]+)\/([\w.-]+?)(?:\.git)?$/.exec(url)
    return match ? new Set([`${match[1]}/${match[2]}`]) : new Set()
  } catch {
    return new Set()
  }
}

function tryRefTree(ref) {
  if (!ref) return null
  try {
    return createRefTree(ref)
  } catch {
    return null
  }
}

function matchesAgentFacing(rel) {
  if (rel === 'AGENTS.md') return true
  if (rel.startsWith('.agents/skills/') && rel.endsWith('/SKILL.md')) return true
  if (/^docs\/agents\/[^/]+\.md$/.test(rel)) return true
  if (/^docs\/adr\/[^/]+\.md$/.test(rel)) return true
  if (rel === 'GLOSSARY.md' || rel === 'DESIGN.md' || rel === 'PRODUCT.md') return true
  return HUMAN_DOCS.includes(rel)
}

function classify(rel) {
  if (rel === 'AGENTS.md' || rel.startsWith('.agents/skills/') || rel.startsWith('docs/agents/')) return 'instruction'
  if (rel.startsWith('docs/adr/') || rel === 'GLOSSARY.md' || rel === 'DESIGN.md' || rel === 'PRODUCT.md') return 'reference'
  return 'human-doc'
}

function isCjk(codePoint) {
  return (
    (codePoint >= 0x2e80 && codePoint <= 0x9fff) ||
    (codePoint >= 0xf900 && codePoint <= 0xfaff) ||
    (codePoint >= 0xfe30 && codePoint <= 0xfe4f) ||
    (codePoint >= 0xff00 && codePoint <= 0xffef) ||
    (codePoint >= 0x3000 && codePoint <= 0x303f)
  )
}

function estimateTokens(text) {
  let cjk = 0
  for (const ch of text) {
    if (isCjk(ch.codePointAt(0))) cjk += 1
  }
  const bytes = Buffer.byteLength(text, 'utf8')
  const cjkBytes = cjk * 3
  const otherBytes = Math.max(0, bytes - cjkBytes)
  return Math.round(cjk / 1.6 + otherBytes / 4)
}

function splitLines(text) {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  if (lines.length && lines[lines.length - 1] === '') lines.pop()
  return lines
}

function scanFences(lines) {
  const prose = []
  let fence = null
  lines.forEach((text, index) => {
    const trimmed = text.trimStart()
    if (fence) {
      if (trimmed.startsWith(fence)) fence = null
      return
    }
    const marker = /^(`{3,}|~{3,})/.exec(trimmed)
    if (marker) {
      fence = marker[1]
      return
    }
    prose.push({ text, index })
  })
  return prose
}

function findLinks(prose) {
  const out = []
  for (const { text, index } of prose) {
    for (const match of text.matchAll(/!?\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      out.push({ line: index + 1, text: match[0], target: match[2] })
    }
  }
  return out
}

function findCodeSpans(prose) {
  const out = []
  for (const { text, index } of prose) {
    for (const match of text.matchAll(/`([^`\n]+)`/g)) {
      out.push({ line: index + 1, token: match[1].trim() })
    }
  }
  return out
}

function stripAnchor(target) {
  return target.split('#')[0].split('?')[0]
}

function resolveFrom(tree, fileRel, target, bases) {
  const clean = stripAnchor(target)
  if (!clean) return { ok: true, resolved: fileRel }
  if (clean.startsWith('/') || clean.startsWith('~') || clean.startsWith('http')) return { ok: false, external: true }
  const normalized = clean.replace(/\/+$/, '')
  for (const base of bases) {
    const joined = posix(path.normalize(path.join(base, normalized)))
    if (joined === '..' || joined.startsWith('../')) continue
    if (tree.has(joined)) return { ok: true, resolved: joined }
  }
  return { ok: false }
}

function linkBases(fileRel) {
  return [path.posix.dirname(fileRel)]
}

function codeBases(fileRel) {
  return [path.posix.dirname(fileRel), '.', 'browser-extension', 'browser-extension/packages', 'dsh-plugin']
}

function looksLikeCodePath(token) {
  if (!token || /\s/.test(token)) return false
  if (/[<>*?{}|"'=,;:()[\]…]/.test(token)) return false
  if (token.startsWith('~') || token.startsWith('/') || token.startsWith('$') || token.startsWith('@')) return false
  if (/^[a-z]+:\/\//.test(token)) return false
  if (/^\.{1,2}$/.test(token)) return false
  const last = token.split('/').filter(Boolean).pop() || ''
  const hasSlash = token.includes('/')
  if (hasSlash) return /^[\w.@-]+(\/[\w.@-]+)+\/?$/.test(token)
  const ext = path.posix.extname(last).replace('.', '').toLowerCase()
  return CODE_PATH_EXTS.has(ext) && /^[\w.-]+$/.test(token)
}

function handleShaped(token) {
  return /^[a-z0-9][\w.-]*\/[a-z0-9][\w.-]*$/.test(token) && !path.posix.extname(token.split('/')[1])
}

function buildDirIndex(tree) {
  const names = new Set()
  for (const rel of tree.listFiles()) {
    for (const part of rel.split('/').slice(0, -1)) names.add(part)
  }
  return names
}

function buildBasenameIndex(tree) {
  const index = new Map()
  for (const rel of tree.listFiles()) {
    const base = path.posix.basename(rel)
    if (!index.has(base)) index.set(base, [])
    index.get(base).push(rel)
  }
  return index
}

function suggestionFor(basenames, clean) {
  const parts = clean.split('/')
  const legacy = LEGACY_PREFIXES.has(parts[0])
  const tail = legacy ? parts.slice(1).join('/') : clean
  const candidates = (basenames.get(path.posix.basename(clean)) || []).filter((rel) => rel !== clean)
  const tailMatch = candidates.filter((rel) => rel.endsWith('/' + tail) || rel === tail)
  if (tailMatch.length) return tailMatch[0]
  if (!legacy && candidates.length === 1) return candidates[0]
  return null
}

function loadScripts(tree) {
  const files = new Set(['package.json'])
  for (const rel of tree.listFiles()) {
    if (rel.endsWith('/package.json') && (rel.startsWith('browser-extension/') || rel.startsWith('dsh-plugin/'))) files.add(rel)
  }
  const names = new Set()
  let packageManager = null
  for (const rel of [...files].sort(cmpText)) {
    if (!tree.hasFile(rel)) continue
    const json = JSON.parse(tree.read(rel))
    if (rel === 'package.json' && typeof json.packageManager === 'string') packageManager = json.packageManager
    for (const name of Object.keys(json.scripts || {})) names.add(name)
  }
  return { names, packageManager }
}

const PM_BUILTINS = new Set([
  'add', 'audit', 'bin', 'ci', 'config', 'create', 'dedupe', 'deploy', 'dlx', 'env', 'exec', 'fetch', 'help', 'i',
  'import', 'init', 'install', 'licenses', 'link', 'list', 'ls', 'outdated', 'pack', 'patch', 'patch-commit',
  'patch-remove', 'prune', 'publish', 'rebuild', 'remove', 'rm', 'root', 'server', 'setup', 'store', 'unlink',
  'uninstall', 'update', 'up', 'why',
])

function buildSourceIndex(workTree) {
  const files = workTree.listFiles()
    .filter((rel) => SOURCE_ROOTS.some((root) => rel === root || rel.startsWith(root + '/')) && SOURCE_EXTS.has(path.posix.extname(rel).toLowerCase()))
    .filter((rel) => rel !== 'scripts/agent-text-inventory.mjs')
    .sort(cmpText)
  let text = ''
  for (const rel of files) text += workTree.read(rel) + '\n'
  return {
    files,
    text,
    words: new Set(text.match(/[A-Za-z_$][\w$]*/g) || []),
  }
}

function escapeRe(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function numberForms(value, unit) {
  const forms = new Set([`${value}${unit}`, `${value} ${unit}`])
  const stripped = value.replace(/^0(?=\.)/, '')
  if (stripped !== value) {
    forms.add(`${stripped}${unit}`)
    forms.add(`${stripped} ${unit}`)
  }
  if (unit === 'ms') {
    const seconds = String(Number((Number(value) / 1000).toFixed(6)))
    forms.add(`${seconds}s`)
    forms.add(`${seconds.replace(/^0(?=\.)/, '')}s`)
  }
  return [...forms]
}

function numberIsVerified(source, value, unit) {
  for (const form of numberForms(value, unit)) {
    const pattern = new RegExp('(?<![\\d.])' + escapeRe(form) + '(?![\\d])')
    if (pattern.test(source.text)) return true
  }
  if (!value.includes('.')) {
    return new RegExp('(?<![\\d.])' + escapeRe(value) + '(?!\\d)').test(source.text)
  }
  return false
}

function truncate(text, max) {
  return text.length > max ? text.slice(0, max - 1) + '…' : text
}

function makeFinding(file, line, claim, kind, evidence) {
  const severity = kind === 'historical-reference' ? 'note' : 'error'
  return { file, line, claim: truncate(String(claim).trim(), 160), kind, severity, evidence }
}

function checkLinks(record, ctx) {
  const seen = new Set()
  for (const link of ctx.links) {
    const clean = stripAnchor(link.target)
    if (!clean || /[…{}<>]/.test(link.target)) continue
    const result = resolveFrom(record.tree, record.path, link.target, linkBases(record.path))
    if (result.ok || result.external) continue
    if (seen.has(clean)) continue
    seen.add(clean)
    const suggestion = suggestionFor(ctx.basenames, clean)
    const evidence = suggestion
      ? `相对链接目标不存在：${clean}（仓内同名文件：${suggestion}）`
      : `相对链接目标不存在：${clean}`
    record.findings.push(makeFinding(record.path, link.line, link.text, 'broken-link', evidence))
  }
}

function shouldCheckCodePath(record, token) {
  const first = token.split('/')[0]
  if (LEGACY_PREFIXES.has(first)) return true
  if (record.class === 'instruction' || CURRENT_REFERENCE.has(record.path)) return true
  return false
}

function checkCodePaths(record, ctx) {
  for (const span of ctx.codeSpans) {
    const token = span.token
    if (!looksLikeCodePath(token)) continue
    if (!shouldCheckCodePath(record, token)) continue
    const result = resolveFrom(record.tree, record.path, token, codeBases(record.path))
    if (result.ok) continue
    const clean = stripAnchor(token)
    if (ctx.selfHandles.has(clean)) continue
    const first = clean.split('/')[0]
    const legacy = LEGACY_PREFIXES.has(first)
    const phantom = record.class === 'instruction' && handleShaped(clean) && !KNOWN_PATH_PREFIXES.has(first)
    if (!legacy && !phantom) {
      if (!clean.includes('/')) {
        if (!/^[A-Z][A-Z0-9_-]*\.md$/.test(clean)) continue
        if (CONVENTIONAL_NAMES.has(clean)) continue
      } else if (!KNOWN_PATH_PREFIXES.has(first)) {
        continue
      }
    }
    const suggestion = suggestionFor(ctx.basenames, clean)
    const historical = record.class === 'reference' && legacy
    const kind = historical ? 'historical-reference' : phantom ? 'phantom-tool' : 'missing-path'
    const evidence = kind === 'historical-reference'
      ? `ADR 历史引用已删或改名的路径：${clean}${suggestion ? `（现行位置：${suggestion}）` : ''}`
      : kind === 'phantom-tool'
        ? `外部仓库或命令引用：${clean}，本仓无此目录、.agents/skills/ 与源码中也无定义`
        : suggestion
          ? `反引号路径在仓库中不存在：${clean}（仓内同名文件：${suggestion}）`
          : `反引号路径在仓库中不存在：${clean}`
    record.findings.push(makeFinding(record.path, span.line, token, kind, evidence))
  }
}

function checkCommands(record, ctx) {
  if (record.class !== 'instruction') return
  for (const { text, index } of ctx.all) {
    for (const match of text.matchAll(/\b(npm|pnpm|yarn)\s+(run\s+)?([a-z][\w:.-]*)/g)) {
      const pm = match[1]
      const explicitRun = Boolean(match[2])
      const name = match[3]
      if (PM_BUILTINS.has(name)) continue
      const command = match[0].replace(/\s+/g, ' ')
      if (explicitRun) {
        if (!ctx.scripts.names.has(name)) {
          record.findings.push(makeFinding(record.path, index + 1, command, 'dead-command', `package.json scripts 中没有 ${name}（已汇总根包与各 workspace 包）`))
          continue
        }
        if (pm !== PACKAGE_MANAGER) {
          record.findings.push(makeFinding(record.path, index + 1, command, 'dead-command', `仓库 packageManager 是 ${ctx.scripts.packageManager || PACKAGE_MANAGER}；scripts 里有 ${name}，应写 pnpm run ${name}`))
        }
        continue
      }
      if (pm === PACKAGE_MANAGER && !ctx.scripts.names.has(name)) {
        record.findings.push(makeFinding(record.path, index + 1, command, 'dead-command', `package.json scripts 中没有 ${name}（已汇总根包与各 workspace 包）`))
      }
    }
  }
}

function checkIdentifiers(record, ctx) {
  if (record.class !== 'instruction' && !CURRENT_REFERENCE.has(record.path)) return
  const dotted = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+$/
  const camel = /^[a-z][a-z0-9]*[A-Z][A-Za-z0-9]*$/
  const pascal = /^[A-Z][A-Za-z0-9]{3,}$/
  const screaming = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/
  const modifier = /^(?:is|has)-[a-z0-9]+(?:-[a-z0-9]+)*$/
  const skipDotted = new Set(['e.g', 'i.e', 'etc', 'vs', 'v1.0'])
  for (const span of ctx.codeSpans) {
    const token = span.token
    if (!token) continue
    if (looksLikeCodePath(token)) continue
    if (modifier.test(token)) {
      if (!ctx.source.text.includes(token)) {
        record.findings.push(makeFinding(record.path, span.line, token, 'missing-identifier', `源码语料中找不到状态修饰类 ${token}（CSS/TS 均无此选择器）`))
      }
      continue
    }
    let segments = null
    if (dotted.test(token) && !skipDotted.has(token)) {
      if (token.split('.').some((part) => /^\d/.test(part) || part.length === 0)) continue
      segments = token.split('.')
    } else if (camel.test(token)) {
      segments = [token]
    } else if (screaming.test(token)) {
      segments = [token]
    } else if (pascal.test(token) && !/^[A-Z0-9]+$/.test(token)) {
      segments = [token]
    } else {
      continue
    }
    const missing = segments.filter((part) => !ctx.source.words.has(part))
    if (!missing.length) continue
    const cleared = segments.filter((part) => ctx.source.words.has(part))
    const evidence = cleared.length
      ? `源码语料中找不到 ${missing.join('、')}（${cleared.join('、')} 存在）`
      : `源码语料中找不到 ${missing.join('、')}`
    record.findings.push(makeFinding(record.path, span.line, token, 'missing-identifier', evidence))
  }
}

function checkNumbers(record, ctx) {
  if (record.class !== 'instruction' && !CURRENT_REFERENCE.has(record.path)) return
  for (const { text, index } of ctx.all) {
    for (const match of text.matchAll(/(?<![\w.])(\d+(?:\.\d+)?)(px|ms)(?![\w])/g)) {
      const value = match[1]
      const unit = match[2]
      const token = value + unit
      if (unit === 'px' && Number(value) < UNVERIFIED_PX_MIN) continue
      if (numberIsVerified(ctx.source, value, unit)) continue
      const tried = numberForms(value, unit).join(' / ')
      record.findings.push(makeFinding(record.path, index + 1, token, 'unverified-number', `归一化（${tried}、纯数字整词边界）后仍未在源码语料找到 ${token}`))
    }
  }
}

function checkIdentityTables(record) {
  const lines = record.rawLines
  for (let i = 0; i < lines.length - 1; i += 1) {
    const header = lines[i].trim()
    if (!header.startsWith('|') || !header.endsWith('|')) continue
    const separator = lines[i + 1].trim()
    if (!/^\|[\s:|-]+\|$/.test(separator) || !separator.includes('-')) continue
    const cells = (row) => row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim())
    const head = cells(header)
    if (head.length < 2) continue
    const rows = []
    let cursor = i + 2
    while (cursor < lines.length) {
      const row = lines[cursor].trim()
      if (!row.startsWith('|')) break
      rows.push({ line: cursor + 1, cells: cells(row) })
      cursor += 1
    }
    if (rows.length < 2) continue
    const identical = rows.every((row) => row.cells.length >= 2 && row.cells[0] === row.cells[1] && row.cells[0] !== '')
    if (!identical) continue
    const values = [...new Set(rows.map((row) => row.cells[0]))].join('、')
    const evidence = `表头「${head[0]}」与「${head[1]}」的 ${rows.length} 行取值逐行相同（${values}），是恒等式映射表`
    record.findings.push(makeFinding(record.path, i + 1, `${head[0]} ↔ ${head[1]}`, 'identity-table', evidence))
    i = cursor - 1
  }
}

function checkPhantomTools(record, ctx) {
  if (record.class !== 'instruction') return
  for (const { text, index } of ctx.all) {
    for (const match of text.matchAll(/(?<![\w/$}.])\/([a-z][a-z0-9-]{2,})(?![\w/-])/g)) {
      const slug = match[1]
      if (ctx.dirs.has(slug)) continue
      if (ctx.skills.has(slug)) continue
      const defined = new RegExp('[\'"`]' + escapeRe(slug) + '[\'"`]').test(ctx.source.text)
      if (defined) continue
      record.findings.push(makeFinding(record.path, index + 1, '/' + slug, 'phantom-tool', `仓库没有 /${slug}：.agents/skills/ 下无此技能目录，源码里也无对应 skill 名`))
    }
    for (const match of text.matchAll(/(?<![\w/.-])([a-z0-9][a-z0-9-]{2,})\/skills(?![\w.-])/g)) {
      const handle = match[0]
      if (ctx.dirs.has(match[1])) continue
      if (ctx.selfHandles.has(handle)) continue
      record.findings.push(makeFinding(record.path, index + 1, handle, 'phantom-tool', `${handle} 是外部仓库引用，本仓没有该目录或子模块`))
    }
  }
}

function checkDuplicateAdr(records) {
  const byNumber = new Map()
  for (const record of records) {
    const match = /^docs\/adr\/(\d{4})-/.exec(record.path)
    if (!match) continue
    const number = match[1]
    if (!byNumber.has(number)) byNumber.set(number, [])
    byNumber.get(number).push(record)
  }
  for (const [number, group] of [...byNumber.entries()].sort((a, b) => cmpText(a[0], b[0]))) {
    if (group.length < 2) continue
    const names = group.map((record) => record.path).join('、')
    for (const record of group) {
      const title = record.rawLines[0] || `ADR ${number}`
      record.findings.push(makeFinding(record.path, 1, title, 'duplicate-adr', `编号 ${number} 被 ${names} 共用`))
    }
  }
}

function frontmatterResident(text) {
  const lines = splitLines(text)
  if (lines[0] === undefined || lines[0].trim() !== '---') return { bytes: 0, tokens: 0, keys: [] }
  let end = -1
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i].trim() === '---') {
      end = i
      break
    }
  }
  if (end < 0) return { bytes: 0, tokens: 0, keys: [] }
  const kept = []
  const keys = []
  let capturing = false
  for (const line of lines.slice(1, end)) {
    const key = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line)
    if (key) {
      capturing = key[1] === 'name' || key[1] === 'description'
      if (capturing) {
        kept.push(line)
        keys.push(key[1])
      }
      continue
    }
    if (capturing) kept.push(line)
  }
  const residentText = kept.join('\n')
  return {
    bytes: Buffer.byteLength(residentText, 'utf8'),
    tokens: estimateTokens(residentText),
    keys,
  }
}

function checksFor(entry) {
  const ids = new Set(['manifest-coverage', 'links'])
  if (entry.class === 'human-doc') return CHECK_IDS.filter((id) => ids.has(id))
  if (entry.class === 'instruction') {
    ids.add('budget')
    ids.add('pointers')
  }
  if (entry.path.endsWith('/SKILL.md')) ids.add('skill-frontmatter')
  if (entry.path.startsWith('docs/adr/')) {
    ids.add('adr-format')
    ids.add('pointers')
  }
  if (entry.path === 'DESIGN.md') {
    ids.add('pointers')
    ids.add('design-frontmatter')
    ids.add('icons')
    ids.add('private-colors')
  }
  if (entry.path === 'PRODUCT.md') {
    ids.add('pointers')
    ids.add('product-boundaries')
  }
  if (entry.path === 'GLOSSARY.md') ids.add('pointers')
  return CHECK_IDS.filter((id) => ids.has(id))
}

function surfaceFor(entry) {
  if (entry.path === 'AGENTS.md') return 'always-loaded'
  if (entry.path.endsWith('/SKILL.md')) return 'always-loaded'
  return 'on-demand'
}

function policyFor(entry) {
  const policy = POLICY[entry.path]
  if (policy) return { disposition: policy.disposition, targetBytes: policy.targetBytes, notes: policy.notes }
  if (entry.class === 'reference') {
    if (entry.path.startsWith('docs/adr/')) {
      return { disposition: 'keep', targetBytes: null, notes: 'ADR 是决策真源，按需读取；保留' }
    }
    return { disposition: 'keep', targetBytes: null, notes: '参考文档，按需读取；保留' }
  }
  if (entry.class === 'instruction') {
    return { disposition: 'trim', targetBytes: null, notes: '指令文件，按预算裁剪' }
  }
  return { disposition: 'keep', targetBytes: null, notes: '人读文档，只标不剪；仅跑 links 完整性检查' }
}

function buildSnapshot(tree, shared) {
  const ctx = { ...shared, dirs: buildDirIndex(tree), basenames: buildBasenameIndex(tree) }
  const records = tree.listFiles().filter(matchesAgentFacing).sort(cmpText).map((rel) => {
    const text = tree.read(rel)
    const bytes = Buffer.byteLength(text, 'utf8')
    const lines = splitLines(text)
    const prose = scanFences(lines)
    const links = findLinks(prose)
    const codeSpans = findCodeSpans(prose)
    const record = {
      path: rel,
      class: classify(rel),
      surface: surfaceFor({ path: rel }),
      bytes,
      lines: lines.length,
      tokens: estimateTokens(text),
      headings: prose.filter(({ text: line }) => /^ {0,3}#{1,6}\s/.test(line)).length,
      links: links.length,
      codePaths: codeSpans.filter((span) => looksLikeCodePath(span.token)).length,
      resident: { bytes: 0, tokens: 0 },
      findings: [],
      text,
      tree,
      rawLines: lines,
      allLines: lines.map((line, index) => ({ text: line, index })),
    }
    if (rel === 'AGENTS.md') record.resident = { bytes, tokens: record.tokens }
    if (rel.endsWith('/SKILL.md')) record.resident = frontmatterResident(text)
    const recordCtx = { ...ctx, links, codeSpans, all: record.allLines }
    if (record.class !== 'human-doc') {
      checkLinks(record, recordCtx)
      checkCodePaths(record, recordCtx)
      checkCommands(record, recordCtx)
      checkIdentifiers(record, recordCtx)
      checkNumbers(record, recordCtx)
      checkIdentityTables(record)
      checkPhantomTools(record, recordCtx)
    }
    record.findings.sort((a, b) => a.line - b.line || cmpText(a.kind, b.kind) || cmpText(a.claim, b.claim))
    return record
  })
  checkDuplicateAdr(records)
  for (const record of records) {
    record.findings = dedupeFindings(record.findings)
    const policy = policyFor(record)
    record.disposition = policy.disposition
    record.targetBytes = policy.targetBytes === null || policy.targetBytes === undefined ? record.bytes : policy.targetBytes
    record.notes = POLICY[record.path] ? policy.notes : [policy.notes, ...derivedNotes(record, record.findings)].filter(Boolean).join('；')
    record.checks = checksFor(record)
  }
  return records
}

function dedupeFindings(findings) {
  const seen = new Set()
  return findings
    .filter((finding) => {
      const key = [finding.file, finding.line, finding.kind, finding.claim].join('\u0000')
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .sort((a, b) => cmpText(a.file, b.file) || a.line - b.line || cmpText(a.kind, b.kind) || cmpText(a.claim, b.claim))
}

function derivedNotes(entry, findings) {
  const extra = []
  const has = (kind) => findings.some((finding) => finding.kind === kind)
  if (has('duplicate-adr')) extra.push('ADR 编号重复，需改号')
  if (has('broken-link')) extra.push('存在断链')
  if (has('dead-command')) extra.push('命令调用方式与仓库约定不一致')
  if (has('identity-table')) extra.push('表格是自映射，无法作为映射表使用')
  if (has('phantom-tool')) extra.push('引用了本仓不存在的命令或外部仓库')
  if (has('missing-path')) extra.push('反引号路径在仓库中不存在')
  if (has('historical-reference')) extra.push('历史引用已删或改名的路径，只作溯源记录（severity: note）')
  if (has('unverified-number')) extra.push('时序/尺寸数字无法在源码中机械验证')
  if (has('missing-identifier')) extra.push('标识符在源码语料中不存在')
  return extra
}

function findingsByKind(findings) {
  const counts = new Map(KINDS.map((kind) => [kind, 0]))
  for (const finding of findings) counts.set(finding.kind, (counts.get(finding.kind) || 0) + 1)
  return Object.fromEntries(KINDS.map((kind) => [kind, counts.get(kind)]))
}

function summarizeByKind(findings, baselineFindings) {
  const current = findingsByKind(findings)
  const before = baselineFindings ? findingsByKind(baselineFindings) : null
  return KINDS
    .filter((kind) => current[kind] || (before && before[kind]))
    .map((kind) => {
      const row = { kind, count: current[kind] || 0 }
      if (before) {
        row.baselineCount = before[kind] || 0
        row.delta = row.count - row.baselineCount
      }
      return row
    })
    .sort((a, b) => b.count - a.count || (b.baselineCount || 0) - (a.baselineCount || 0) || cmpText(a.kind, b.kind))
}

function sumResident(records) {
  return {
    bytes: records.reduce((sum, record) => sum + record.resident.bytes, 0),
    tokens: records.reduce((sum, record) => sum + record.resident.tokens, 0),
  }
}

function residentBreakdown(records) {
  const agents = records.find((record) => record.path === 'AGENTS.md')
  const skills = records.filter((record) => record.path.endsWith('/SKILL.md'))
  const skillSum = sumResident(skills)
  return {
    agents: agents ? agents.resident : { bytes: 0, tokens: 0 },
    skills: { bytes: skillSum.bytes, tokens: skillSum.tokens, files: skills.map((record) => record.path) },
  }
}

function buildResult(options) {
  const workTree = createWorktreeTree()
  const shared = {
    scripts: loadScripts(workTree),
    source: buildSourceIndex(workTree),
    selfHandles: loadSelfHandles(),
    skills: new Set(workTree.listFiles().filter((rel) => rel.startsWith('.agents/skills/') && rel.endsWith('/SKILL.md')).map((rel) => path.posix.basename(path.posix.dirname(rel)))),
  }
  const primaryTree = options.ref ? tryRefTree(options.ref) : workTree
  if (!primaryTree) throw new Error(`无法读取 git 引用：${options.ref}`)
  const baselineTree = options.ref ? null : tryRefTree(options.baseline)
  const primary = buildSnapshot(primaryTree, shared)
  const baseline = baselineTree ? buildSnapshot(baselineTree, shared) : null
  const primaryByPath = new Map(primary.map((record) => [record.path, record]))
  const baselineByPath = new Map((baseline || []).map((record) => [record.path, record]))

  for (const record of primary) {
    if (!baseline) {
      record.state = 'unchanged'
      record.baselineBytes = null
      continue
    }
    const before = baselineByPath.get(record.path)
    if (!before) {
      const renamedFrom = Object.entries(RENAMES).find(([, target]) => target === record.path)
      if (renamedFrom && baselineByPath.has(renamedFrom[0])) {
        record.state = 'renamed'
        record.renamedFrom = renamedFrom[0]
        record.baselineBytes = baselineByPath.get(renamedFrom[0]).bytes
        continue
      }
      record.state = 'added'
      record.baselineBytes = null
      continue
    }
    const same = record.text.replace(/\r\n/g, '\n') === before.text.replace(/\r\n/g, '\n')
    record.state = same ? 'unchanged' : 'modified'
    record.baselineBytes = same ? null : before.bytes
  }

  const deleted = (baseline || [])
    .filter((record) => !primaryByPath.has(record.path))
    .filter((record) => !(RENAMES[record.path] && primaryByPath.has(RENAMES[record.path])))
    .map((record) => {
      const policy = policyFor(record)
      const renamedTo = RENAMES[record.path]
      return {
        ...record,
        state: 'deleted',
        baselineBytes: record.bytes,
        findings: [],
        disposition: 'delete',
        targetBytes: 0,
        notes: renamedTo ? `已重命名为 ${renamedTo}；${policy.notes}` : policy.notes,
        checks: checksFor(record),
      }
    })

  const records = [...primary, ...deleted].sort((a, b) => cmpText(a.path, b.path))
  const present = records.filter((record) => record.state !== 'deleted')
  const findings = present.flatMap((record) => record.findings).sort((a, b) => cmpText(a.file, b.file) || a.line - b.line || cmpText(a.kind, b.kind) || cmpText(a.claim, b.claim))
  const resident = sumResident(present)
  const bytes = present.reduce((sum, record) => sum + record.bytes, 0)
  const baselineResident = baseline ? sumResident(baseline) : null
  const baselineBytes = baseline ? baseline.reduce((sum, record) => sum + record.bytes, 0) : null
  const totals = {
    files: records.length,
    presentFiles: present.length,
    deletedFiles: deleted.length,
    bytes,
    tokens: present.reduce((sum, record) => sum + record.tokens, 0),
    onDemandBytes: bytes - resident.bytes,
    residentBytes: resident.bytes,
    residentTokens: resident.tokens,
    residentBreakdown: residentBreakdown(present),
    deletedBytes: deleted.reduce((sum, record) => sum + record.bytes, 0),
    findings: findings.length,
  }
  const baselineBlock = baseline
    ? {
        label: baselineTree.label,
        sha: baselineTree.sha,
        files: baseline.length,
        bytes: baselineBytes,
        tokens: baseline.reduce((sum, record) => sum + record.tokens, 0),
        onDemandBytes: baselineBytes - baselineResident.bytes,
        residentBytes: baselineResident.bytes,
        residentTokens: baselineResident.tokens,
        residentBreakdown: residentBreakdown(baseline),
        findings: baseline.flatMap((record) => record.findings).length,
        findingsByKind: findingsByKind(baseline.flatMap((record) => record.findings)),
        fileBytes: Object.fromEntries(BASELINE_FILES.filter((rel) => baselineByPath.has(rel)).map((rel) => [rel, baselineByPath.get(rel).bytes])),
        fileResident: Object.fromEntries(BASELINE_FILES.filter((rel) => baselineByPath.has(rel) && baselineByPath.get(rel).resident.bytes > 0).map((rel) => [rel, baselineByPath.get(rel).resident])),
        measured: BASELINE_MEASUREMENT,
      }
    : null
  const byState = STATES
    .map((state) => {
      const group = records.filter((record) => record.state === state)
      return { state, files: group.length, paths: group.map((record) => record.path) }
    })
    .filter((row) => row.files)
  const byDisposition = [...new Set(records.map((record) => record.disposition))]
    .sort(cmpText)
    .map((disposition) => {
      const group = records.filter((record) => record.disposition === disposition)
      return {
        disposition,
        files: group.length,
        bytes: group.reduce((sum, record) => sum + record.bytes, 0),
        targetBytes: group.reduce((sum, record) => sum + record.targetBytes, 0),
      }
    })
  const base = { kind: primaryTree.kind, label: primaryTree.label, sha: primaryTree.sha }
  const files = records.map((record) => {
    const entry = {
      path: record.path,
      class: record.class,
      state: record.state,
      surface: record.surface,
      bytes: record.bytes,
      lines: record.lines,
      tokens: record.tokens,
      headings: record.headings,
      links: record.links,
      codePaths: record.codePaths,
      resident: record.resident,
      disposition: record.disposition,
      checks: record.checks,
      targetBytes: record.targetBytes,
      notes: record.notes,
      findings: record.findings.length,
    }
    if (record.baselineBytes !== null && record.baselineBytes !== undefined) entry.baselineBytes = record.baselineBytes
    if (record.renamedFrom) entry.renamedFrom = record.renamedFrom
    return entry
  })
  const inventory = {
    tool: 'agent-text-inventory',
    base,
    baseline: baselineBlock,
    method: {
      content: primaryTree.kind === 'worktree' ? '文档内容与字节数取自工作树；--baseline 提供剪枝前快照用于前后对比与已删文件记录' : `文档内容与字节数取自 ${primaryTree.label}（${primaryTree.sha}）`,
      source: '源码语料（标识符、数字、scripts）取自工作树当前代码',
      tokens: TOKEN_METHOD,
      lines: '按 \\n 切分，忽略末尾换行',
      classes: 'instruction（AGENTS.md、.agents/skills/**/SKILL.md、docs/agents/*.md）、reference（docs/adr/*.md、GLOSSARY.md、DESIGN.md、PRODUCT.md）、human-doc（README 系列与 LOGO.md，只标不剪）；generated 在枚举中保留，当前无此文件',
      findings: 'broken-link 覆盖 instruction 与 reference；missing-path、dead-command、missing-identifier、unverified-number、phantom-tool 只覆盖 instruction 与 DESIGN/GLOSSARY/PRODUCT（ADR 是历史记录，只查链接）；ADR 里指向已删或改名路径的反引号引用记为 historical-reference（severity: note）；human-doc 不做 claim 级核查',
      surface: RESIDENCY_NOTE,
      unverifiedNumber: `px 仅在数值 >= ${UNVERIFIED_PX_MIN} 时核对；ms/px 先归一化（160ms↔.16s、去前导零 .01ms、X px↔Xpx、纯整数按整词边界），任一形式命中即视为已验证`,
      checks: 'checks 使用 scripts/agent-text-lint.mjs 的 check id 集合',
      baseline: baselineBlock ? `baseline 取自 ${baselineBlock.label}（${baselineBlock.sha.slice(0, 7)}），已删文件的字节数也取自该快照` : '没有可用的 baseline 快照',
      reproduce: `node scripts/agent-text-inventory.mjs --baseline ${baselineTree ? baselineTree.sha.slice(0, 7) : 'HEAD'}`,
      output: '排序稳定，不含时间戳',
    },
    totals,
    byState,
    byDisposition,
    files,
    findings,
    summary: {
      byKind: summarizeByKind(findings, baseline ? baseline.flatMap((record) => record.findings) : null),
      bySeverity: ['error', 'note'].map((severity) => ({ severity, count: findings.filter((finding) => finding.severity === severity).length })),
    },
  }
  const manifest = {
    tool: 'agent-text-inventory',
    base,
    checks: CHECK_IDS,
    residency: RESIDENCY_NOTE,
    files: records.map((record) => ({
      path: record.path,
      class: record.class,
      surface: record.surface,
      bytes: record.bytes,
      disposition: record.disposition,
      checks: record.checks,
      targetBytes: record.targetBytes,
      notes: record.notes,
    })),
  }
  return { inventory, manifest, records }
}

function formatTable(headers, rows) {
  const head = `| ${headers.join(' | ')} |`
  const sep = `| ${headers.map(() => '---').join(' | ')} |`
  return [head, sep, ...rows.map((row) => `| ${row.join(' | ')} |`)].join('\n')
}

function stateLabel(record) {
  if (record.state === 'deleted') return `deleted（基准 ${record.bytes}B）`
  if (record.state === 'renamed') return `renamed from ${record.renamedFrom}`
  if (record.state === 'modified') return `modified（基准 ${record.baselineBytes}B）`
  return record.state
}

function renderMarkdown(result) {
  const { inventory, records } = result
  const sorted = [...records].sort((a, b) => {
    const deletedA = a.state === 'deleted' ? 1 : 0
    const deletedB = b.state === 'deleted' ? 1 : 0
    return deletedA - deletedB || b.bytes - a.bytes || cmpText(a.path, b.path)
  })
  const lines = []
  lines.push('# agent-facing 文本盘点')
  lines.push('')
  const base = inventory.base
  const baseLabel = base.kind === 'ref' ? `${base.label}（${base.sha}）` : '工作树'
  const totals = inventory.totals
  lines.push(`盘点基准：${baseLabel}。共 ${totals.files} 条记录（存在 ${totals.presentFiles}、已删 ${totals.deletedFiles}），存在文件合计 ${totals.bytes} 字节、估算 ${totals.tokens} tokens；常驻上下文 ${totals.residentBytes} 字节 / 估算 ${totals.residentTokens} tokens；on-demand ${totals.onDemandBytes} 字节。`)
  lines.push('')
  lines.push(`token 口径：${TOKEN_METHOD}。常驻口径：${RESIDENCY_NOTE}。`)
  lines.push('')
  if (inventory.baseline) {
    const before = inventory.baseline
    lines.push('## 剪枝前后对比')
    lines.push('')
    lines.push(formatTable(
      ['指标', `baseline（${before.label} ${before.sha.slice(0, 7)}）`, '当前', '变化'],
      [
        ['files', String(before.files), String(totals.presentFiles), String(totals.presentFiles - before.files)],
        ['bytes', String(before.bytes), String(totals.bytes), String(totals.bytes - before.bytes)],
        ['tokens≈', String(before.tokens), String(totals.tokens), String(totals.tokens - before.tokens)],
        ['常驻 bytes', String(before.residentBytes), String(totals.residentBytes), String(totals.residentBytes - before.residentBytes)],
        ['常驻 tokens≈', String(before.residentTokens), String(totals.residentTokens), String(totals.residentTokens - before.residentTokens)],
        ['on-demand bytes', String(before.onDemandBytes), String(totals.onDemandBytes), String(totals.onDemandBytes - before.onDemandBytes)],
        ['findings', String(before.findings), String(totals.findings), String(totals.findings - before.findings)],
      ],
    ))
    lines.push('')
    if (before.measured && before.measured.note) {
      lines.push(`注：${before.measured.note}`)
      lines.push('')
    }
    lines.push('常驻上下文按文件对比：')
    lines.push('')
    const residentPaths = [...new Set([...Object.keys(before.fileResident), ...records.filter((record) => record.resident.bytes > 0).map((record) => record.path)])].sort(cmpText)
    lines.push(formatTable(
      ['path', 'baseline bytes', '当前 bytes', 'baseline tok≈', '当前 tok≈'],
      residentPaths.map((rel) => {
        const beforeResident = before.fileResident[rel]
        const current = records.find((record) => record.path === rel)
        return [
          rel,
          beforeResident ? String(beforeResident.bytes) : '—',
          current && current.state !== 'deleted' ? String(current.resident.bytes) : '—',
          beforeResident ? String(beforeResident.tokens) : '—',
          current && current.state !== 'deleted' ? String(current.resident.tokens) : '—',
        ]
      }).concat([[
        '合计',
        String(before.residentBytes),
        String(totals.residentBytes),
        String(before.residentTokens),
        String(totals.residentTokens),
      ]]),
    ))
    lines.push('')
  }
  lines.push('## 逐文件清单（按 bytes 降序，已删文件排末）')
  lines.push('')
  lines.push(formatTable(
    ['path', 'class', 'bytes', 'tok≈', '常驻', 'findings', 'disposition', '工作树'],
    sorted.map((record) => [
      record.path,
      record.class,
      String(record.bytes),
      String(record.tokens),
      record.resident.bytes ? (record.path === 'AGENTS.md' ? '是（全文）' : `是（frontmatter ${record.resident.bytes}B）`) : '否',
      String(record.findings.length),
      record.disposition,
      stateLabel(record),
    ]),
  ))
  lines.push('')
  lines.push('## 工作树相对基准的差异')
  lines.push('')
  const changed = inventory.byState.filter((row) => row.state !== 'unchanged')
  if (!changed.length) {
    lines.push('（工作树与基准一致）')
  } else {
    lines.push(formatTable(
      ['state', 'files', 'paths'],
      changed.map((row) => [row.state, String(row.files), row.paths.join('<br>')]),
    ))
  }
  lines.push('')
  lines.push('## findings 汇总（按 kind 计数）')
  lines.push('')
  lines.push(formatTable(
    ['kind', 'baseline', '当前', '变化'],
    inventory.summary.byKind.map((row) => [row.kind, row.baselineCount === undefined ? '—' : String(row.baselineCount), String(row.count), row.delta === undefined ? '—' : String(row.delta)]),
  ))
  lines.push('')
  lines.push(formatTable(
    ['severity', 'count'],
    inventory.summary.bySeverity.map((row) => [row.severity, String(row.count)]),
  ))
  lines.push('')
  lines.push('## 处置汇总')
  lines.push('')
  lines.push(formatTable(
    ['disposition', 'files', 'bytes', 'targetBytes'],
    inventory.byDisposition.map((row) => [row.disposition, String(row.files), String(row.bytes), String(row.targetBytes)]),
  ))
  lines.push('')
  lines.push('## findings 明细')
  lines.push('')
  const findings = [...inventory.findings].sort((a, b) => cmpText(a.file, b.file) || a.line - b.line || cmpText(a.kind, b.kind) || cmpText(a.claim, b.claim))
  if (!findings.length) {
    lines.push('（无）')
  } else {
    lines.push(formatTable(
      ['file:line', 'kind', 'severity', 'claim', 'evidence'],
      findings.map((finding) => [
        `${finding.file}:${finding.line}`,
        finding.kind,
        finding.severity,
        finding.claim.replace(/\|/g, '\\|'),
        String(finding.evidence).replace(/\|/g, '\\|'),
      ]),
    ))
  }
  lines.push('')
  return lines.join('\n')
}

function parseArgs(argv) {
  const options = { json: false, out: DEFAULT_OUT, baseline: DEFAULT_BASELINE, ref: null }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--json') {
      options.json = true
      continue
    }
    if (arg === '--baseline') {
      const value = argv[i + 1]
      if (!value || value.startsWith('--')) throw new Error('--baseline 需要一个 git 引用参数')
      options.baseline = value
      i += 1
      continue
    }
    if (arg === '--ref') {
      const value = argv[i + 1]
      if (!value || value.startsWith('--')) throw new Error('--ref 需要一个 git 引用参数')
      options.ref = value
      i += 1
      continue
    }
    if (arg === '--out') {
      const value = argv[i + 1]
      if (!value || value.startsWith('--')) throw new Error('--out 需要一个目录参数')
      options.out = value
      i += 1
      continue
    }
    if (arg === '--help' || arg === '-h') {
      options.help = true
      continue
    }
    throw new Error(`未知参数：${arg}`)
  }
  return options
}

function main() {
  let options
  try {
    options = parseArgs(process.argv.slice(2))
  } catch (error) {
    console.error(String(error.message || error))
    console.error(USAGE)
    process.exitCode = 1
    return
  }
  if (options.help) {
    console.log(USAGE)
    return
  }
  const outDir = posix(path.normalize(options.out))
  let result
  try {
    result = buildResult(options)
  } catch (error) {
    console.error(`盘点失败：${String(error.message || error)}`)
    process.exitCode = 1
    return
  }
  fs.mkdirSync(abs(outDir), { recursive: true })
  fs.writeFileSync(abs(path.posix.join(outDir, 'inventory.json')), JSON.stringify(result.inventory, null, 2) + '\n')
  fs.writeFileSync(abs(path.posix.join(outDir, 'manifest.json')), JSON.stringify(result.manifest, null, 2) + '\n')
  fs.writeFileSync(abs(path.posix.join(outDir, 'inventory.md')), renderMarkdown(result))
  if (options.json) {
    console.log(JSON.stringify(result.inventory, null, 2))
    return
  }
  const { inventory } = result
  const rows = [...result.records]
    .sort((a, b) => (a.state === 'deleted' ? 1 : 0) - (b.state === 'deleted' ? 1 : 0) || b.bytes - a.bytes || cmpText(a.path, b.path))
    .map((record) => [
      record.path,
      String(record.bytes),
      String(record.tokens),
      record.resident.bytes ? (record.path === 'AGENTS.md' ? '是' : 'frontmatter') : '否',
      String(record.findings.length),
      record.disposition,
      record.state,
    ])
  console.log(formatTable(['path', 'bytes', 'tok≈', '常驻', 'findings', 'disposition', '工作树'], rows))
  console.log('')
  const totals = inventory.totals
  const base = inventory.base
  console.log(`base=${base.kind}:${base.label}${base.sha ? ':' + base.sha.slice(0, 7) : ''} present=${totals.presentFiles} deleted=${totals.deletedFiles} bytes=${totals.bytes} tokens=${totals.tokens} resident=${totals.residentBytes}B/${totals.residentTokens}tok onDemand=${totals.onDemandBytes}B findings=${totals.findings}`)
  if (inventory.baseline) {
    const before = inventory.baseline
    console.log(`baseline=${before.label}:${before.sha.slice(0, 7)} bytes=${before.bytes} resident=${before.residentBytes}B/${before.residentTokens}tok onDemand=${before.onDemandBytes}B findings=${before.findings}`)
  }
  console.log('by kind: ' + inventory.summary.byKind.map((row) => `${row.kind}=${row.count}${row.baselineCount === undefined ? '' : '/' + row.baselineCount}`).join(' '))
  console.log('by severity: ' + inventory.summary.bySeverity.map((row) => `${row.severity}=${row.count}`).join(' '))
  console.log('by disposition: ' + inventory.byDisposition.map((row) => `${row.disposition}=${row.files}`).join(' '))
  console.log('worktree: ' + inventory.byState.map((row) => `${row.state}=${row.files}`).join(' '))
  console.log(`written: ${posix(path.posix.join(outDir, 'inventory.json'))}, ${posix(path.posix.join(outDir, 'manifest.json'))}, ${posix(path.posix.join(outDir, 'inventory.md'))}`)
}

main()

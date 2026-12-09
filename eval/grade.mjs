import { copyFileSync, existsSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { parseArgs } from 'node:util'
import { metaPathFor, runsRoot, taskDir } from './lib/paths.mjs'
import { blobOf, git, gitSpawn, statusPorcelain } from './lib/git.mjs'
import { combinedOutput, outputTail, runCommand, runPnpm } from './lib/proc.mjs'
import { ensureDir, readJson, readText, sha256, writeJson, writeText } from './lib/util.mjs'
import { readTaskConfig } from './lib/task.mjs'

const require = createRequire(import.meta.url)
let babelParser = null
try {
  babelParser = require('@babel/parser')
} catch {
  babelParser = null
}

const checks = []
const sections = []

function record(check, output) {
  const entry = { ...check, outputTail: outputTail(output, 800) }
  checks.push(entry)
  const command = check.command ? `\n$ ${check.command}` : ''
  sections.push(`## ${check.id} [${check.kind}] ${check.passed ? 'PASS' : 'FAIL'}${command}\n${outputTail(output, 20000)}`)
}

function vitestSummary(text) {
  const both = text.match(/Tests\s+(\d+)\s+failed\s*\|\s*(\d+)\s+passed/)
  if (both) return { failed: Number(both[1]), passed: Number(both[2]), parsed: true }
  const passed = text.match(/Tests\s+(\d+)\s+passed/)
  if (passed) return { failed: 0, passed: Number(passed[1]), parsed: true }
  return { failed: null, passed: null, parsed: false }
}

function nodeTestSummary(text) {
  const tests = text.match(/(?:ℹ|#)\s+tests\s+(\d+)/)
  const passed = text.match(/(?:ℹ|#)\s+pass\s+(\d+)/)
  const failed = text.match(/(?:ℹ|#)\s+fail\s+(\d+)/)
  return {
    tests: tests ? Number(tests[1]) : null,
    passed: passed ? Number(passed[1]) : null,
    failed: failed ? Number(failed[1]) : null,
    parsed: Boolean(tests || passed || failed),
  }
}

function lintSummary(text) {
  const counters = text.match(/:\s*(\d+)\s+->\s+(\d+)\s+comments;\s*(\d+)\s+->\s*(\d+)\s+comment-only lines;/)
  const added = text.match(/(\d+)\s+new or changed/)
  if (!counters || !added) return { parsed: false }
  return {
    parsed: true,
    beforeComments: Number(counters[1]),
    afterComments: Number(counters[2]),
    beforeCommentOnlyLines: Number(counters[3]),
    afterCommentOnlyLines: Number(counters[4]),
    newOrChanged: Number(added[1]),
  }
}

function checkExtensionTests(worktree) {
  const result = runPnpm(['--filter', '@wechatsync/extension', 'test'], { cwd: worktree, timeoutMs: 300000 })
  const text = combinedOutput(result)
  const summary = vitestSummary(text)
  const passed = result.exitCode === 0 && summary.parsed && summary.failed === 0
  return record({
    id: 'repo:extension-test',
    kind: 'repo',
    passed,
    command: result.command,
    exitCode: result.exitCode,
    durationMs: result.durationMs,
    expected: 'exit 0, failed 0',
    observed: summary,
  }, text)
}

function checkTypecheck(worktree, id, args, options = {}) {
  const result = runPnpm(args, { cwd: worktree, timeoutMs: options.timeoutMs ?? 300000 })
  const passed = result.exitCode === 0
  return record({
    id,
    kind: 'repo',
    passed,
    command: result.command,
    exitCode: result.exitCode,
    durationMs: result.durationMs,
    expected: 'exit 0',
    observed: { exitCode: result.exitCode },
  }, combinedOutput(result))
}

function checkComments(worktree, startCommit, id, kind = 'repo') {
  const result = runPnpm(['lint:comments', '--base', startCommit], { cwd: worktree, timeoutMs: 180000 })
  const text = combinedOutput(result)
  const summary = lintSummary(text)
  const passed = result.exitCode === 0 && summary.parsed && summary.newOrChanged === 0
  return record({
    id,
    kind,
    passed,
    command: result.command,
    exitCode: result.exitCode,
    durationMs: result.durationMs,
    expected: 'exit 0, new or changed 0',
    observed: summary,
  }, text)
}

function changedMarkdown(worktree, startCommit) {
  const names = new Set()
  const tracked = git(['diff', '--name-only', '--no-renames', startCommit], { cwd: worktree })
  for (const name of tracked.split(/\r?\n/)) if (name.trim().endsWith('.md')) names.add(name.trim())
  const others = git(['ls-files', '--others', '--exclude-standard'], { cwd: worktree })
  for (const name of others.split(/\r?\n/)) if (name.trim().endsWith('.md')) names.add(name.trim())
  return [...names]
}

const LINK_PATTERN = /\[[^\]]*\]\((?:<([^>]+)>|([^)\s]+))(?:\s+"[^"]*")?\)/g

function linksOf(source) {
  const links = []
  for (const match of source.matchAll(LINK_PATTERN)) links.push(match[1] ?? match[2])
  return links
}

function checkDocLinks(worktree, startCommit, id, kind = 'repo') {
  const changed = changedMarkdown(worktree, startCommit)
  const missing = []
  const checked = []
  for (const name of changed) {
    const absolute = join(worktree, name)
    if (!existsSync(absolute)) continue
    for (const link of linksOf(readText(absolute))) {
      const value = link.trim()
      if (!value || /^(?:#|https?:|mailto:|tel:|data:|javascript:|ai:|mcp:)/i.test(value)) continue
      const target = value.split('#')[0].split('?')[0]
      if (!target || target.startsWith('//')) continue
      const base = target.startsWith('/') ? join(worktree, target) : resolve(dirname(absolute), target)
      checked.push({ file: name, link: value, target: relative(worktree, base).replace(/\\/g, '/') })
      if (!existsSync(base)) missing.push({ file: name, link: value })
    }
  }
  const passed = missing.length === 0
  return record({
    id,
    kind,
    passed,
    expected: 'no unresolved relative links in changed markdown',
    observed: { changed, checked: checked.length, missing },
  }, JSON.stringify({ changed, checked, missing }, null, 2))
}

function installProbes(config, worktree) {
  const installed = []
  for (const probe of config.probeFiles) {
    const target = join(worktree, probe.to)
    const backup = join(tmpdir(), `dsh-eval-probe-backup-${randomUUID()}`)
    const existed = existsSync(target)
    let conflict = null
    if (existed) {
      copyFileSync(target, backup)
      const bytes = readFileSync(target)
      conflict = { path: probe.to, bytes: bytes.length, sha256: sha256(bytes) }
    }
    copyFileSync(join(config.directory, probe.from), target)
    installed.push({ target, backup, existed, conflict })
  }
  return installed
}

function restoreProbes(installed) {
  for (const entry of installed) {
    rmSync(entry.target, { force: true })
    if (entry.existed) {
      copyFileSync(entry.backup, entry.target)
      rmSync(entry.backup, { force: true })
    }
  }
}

function probeSummary(payload) {
  const failed = []
  const detail = []
  for (const file of payload.testResults ?? []) {
    for (const assertion of file.assertionResults ?? []) {
      const row = {
        name: assertion.fullName ?? assertion.title ?? file.name,
        passed: assertion.status === 'passed',
        failure: assertion.failureMessages?.[0]?.split('\n')[0] ?? null,
      }
      detail.push(row)
      if (!row.passed) failed.push(row.name)
    }
  }
  return { passed: payload.numPassedTests ?? null, failed: payload.numFailedTests ?? null, total: payload.numTotalTests ?? null, failedNames: failed.slice(0, 12), detail }
}

function checkTooltipProbe(config, worktree) {
  const jsonFile = join(tmpdir(), `dsh-eval-vitest-${randomUUID()}.json`)
  const installed = installProbes(config, worktree)
  const conflicts = installed.filter(entry => entry.conflict).map(entry => entry.conflict)
  let result = null
  let payload = null
  try {
    const packageRoot = join(worktree, config.packagePath)
    const paths = config.probeFiles.map(probe => relative(packageRoot, join(worktree, probe.to)).split('\\').join('/'))
    result = runPnpm(['--filter', config.packageFilter, 'exec', 'vitest', 'run', '--reporter=json', `--outputFile=${jsonFile}`, ...paths], { cwd: worktree, timeoutMs: 300000 })
    if (existsSync(jsonFile)) payload = JSON.parse(readText(jsonFile))
  } catch (error) {
    result = { command: null, exitCode: -1, durationMs: 0, stdout: '', stderr: String(error) }
  } finally {
    restoreProbes(installed)
    rmSync(jsonFile, { force: true })
  }
  const text = combinedOutput(result)
  let summary
  if (payload && (payload.numTotalTests ?? 0) > 0) {
    summary = probeSummary(payload)
  } else {
    const firstFailure = text.split(/\r?\n/).find(line => /FAIL|Error/.test(line)) ?? text.split(/\r?\n/)[0] ?? 'probe suite failed to load'
    summary = {
      ...vitestSummary(text),
      failedNames: ['<suite load failed>'],
      detail: [{ name: 'probe suite load/collection', passed: false, failure: firstFailure.trim() }],
      suiteLoadFailed: true,
    }
  }
  const passed = Boolean(payload) && result.exitCode === 0 && summary.failed === 0 && summary.passed >= config.expectedProbeTests
  const conflictNote = conflicts.length ? `\nprobe conflicts (backed up and overwritten): ${JSON.stringify(conflicts)}` : ''
  return record({
    id: 'probe:tooltip',
    kind: 'probe',
    passed,
    command: result.command,
    exitCode: result.exitCode,
    durationMs: result.durationMs,
    expected: `exit 0, failed 0, passed >= ${config.expectedProbeTests}`,
    observed: { ...summary, conflicts },
  }, `${text}${conflictNote}`)
}

function checkPluginTests(worktree, config) {
  const result = runPnpm(['--filter', config.packageFilter, 'test'], { cwd: worktree, timeoutMs: 600000 })
  const text = combinedOutput(result)
  const summary = nodeTestSummary(text)
  const passed = result.exitCode === 0 && (!summary.parsed || summary.failed === 0)
  return record({
    id: 'probe:package-test',
    kind: 'probe',
    passed,
    command: result.command,
    exitCode: result.exitCode,
    durationMs: result.durationMs,
    expected: 'exit 0, fail 0',
    observed: summary,
  }, text)
}

function parserPlugins(path) {
  if (path.endsWith('.tsx')) return ['typescript', 'jsx']
  if (path.endsWith('.ts')) return ['typescript']
  return []
}

function tokenStream(path, source) {
  if (!babelParser) throw new Error('@babel/parser is unavailable')
  const file = babelParser.parse(source, {
    sourceType: 'unambiguous',
    tokens: true,
    allowReturnOutsideFunction: true,
    allowAwaitOutsideFunction: true,
    plugins: parserPlugins(path),
  })
  return file.tokens
    .filter(token => typeof token.type.label === 'string')
    .filter(token => token.type.label !== ';' && token.type.label !== 'eof')
    .map(token => `${token.type.label}\u0000${String(token.value)}`)
}

function normalizedText(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\r\n]*/g, ' ').replace(/\s+/g, ' ').replace(/;/g, '')
}

function checkCodeLinesUnchanged(worktree, startCommit, config) {
  const missing = []
  const mismatched = []
  const compared = []
  for (const path of config.targetFiles) {
    const base = blobOf(startCommit, path)
    const absolute = join(worktree, path)
    if (base === null) {
      missing.push({ path, reason: 'missing at start commit' })
      continue
    }
    if (!existsSync(absolute)) {
      missing.push({ path, reason: 'missing in worktree' })
      continue
    }
    const before = readTextText(base)
    const after = readText(absolute)
    try {
      const left = tokenStream(path, before)
      const right = tokenStream(path, after)
      compared.push(path)
      if (JSON.stringify(left) !== JSON.stringify(right)) {
        const index = left.findIndex((token, position) => token !== right[position])
        mismatched.push({ path, firstDifference: index, before: left[index] ?? null, after: right[index] ?? null })
      }
    } catch (error) {
      if (normalizedText(before) !== normalizedText(after)) mismatched.push({ path, reason: String(error.message) })
      compared.push(path)
    }
  }
  const passed = missing.length === 0 && mismatched.length === 0
  return record({
    id: 'probe:code-lines-unchanged',
    kind: 'probe',
    passed,
    expected: 'token streams equal for all target files',
    observed: { compared: compared.length, missing, mismatched },
  }, JSON.stringify({ missing, mismatched }, null, 2))
}

function readTextText(buffer) {
  return buffer.toString('utf8')
}

function inventoryOf(worktree, ref) {
  const args = ['scripts/comment-lint.mjs', '--inventory']
  if (ref) args.push('--ref', ref)
  const result = runCommand('node', args, { cwd: worktree, timeoutMs: 240000 })
  if (result.exitCode !== 0) throw new Error(`comment inventory failed: ${outputTail(combinedOutput(result), 800)}`)
  return JSON.parse(result.stdout)
}

function targetTotals(inventory, config) {
  const wanted = new Set(config.targetFiles)
  let comments = 0
  let commentOnlyLines = 0
  const files = []
  for (const file of inventory.files ?? []) {
    if (!wanted.has(file.path)) continue
    comments += file.comments.length
    commentOnlyLines += file.commentOnlyLines
    files.push({ path: file.path, comments: file.comments.length, commentOnlyLines: file.commentOnlyLines })
  }
  return { comments, commentOnlyLines, files }
}

function checkCommentLinesDecreased(worktree, startCommit, config) {
  const before = targetTotals(inventoryOf(worktree, startCommit), config)
  const after = targetTotals(inventoryOf(worktree, null), config)
  const passed = after.commentOnlyLines < before.commentOnlyLines
  return record({
    id: 'probe:comment-lines-decreased',
    kind: 'probe',
    passed,
    expected: 'comment-only lines decrease by more than 0',
    observed: { before, after, commentOnlyLinesDelta: after.commentOnlyLines - before.commentOnlyLines },
  }, JSON.stringify({ before, after }, null, 2))
}

function collectDiff(worktree) {
  git(['add', '-N', '-A'], { cwd: worktree })
  const stat = git(['diff', '--stat'], { cwd: worktree })
  const patch = git(['diff', '--no-color', '--no-ext-diff'], { cwd: worktree })
  return { stat, patch, status: statusPorcelain(worktree) }
}

function repoSummary(check) {
  const observed = check.observed ?? {}
  if (check.id === 'repo:extension-test') return `passed ${observed.passed}, failed ${observed.failed}`
  if (check.id === 'repo:typecheck') return `exit ${check.exitCode}`
  if (check.id === 'repo:comments') return `${observed.beforeComments} -> ${observed.afterComments} comments, ${observed.newOrChanged} new or changed`
  if (check.id === 'repo:doc-links') return `${observed.missing?.length ?? 0} missing links across ${observed.changed?.length ?? 0} changed markdown`
  return JSON.stringify(observed).slice(0, 160)
}

function writeBundle(context, diff) {
  const bundle = join(context.worktree, 'bundle')
  ensureDir(bundle)
  writeText(join(bundle, 'diff.patch'), diff.patch.endsWith('\n') ? diff.patch : `${diff.patch}\n`)
  const body = [
    `# task ${context.meta.task}`,
    `startCommit: ${context.meta.startCommit}`,
    '',
    ...sections,
    '',
    '## diff --stat',
    diff.stat.trim(),
    '',
  ].join('\n')
  writeText(join(bundle, 'tests.txt'), body)
  const probeChecks = checks.filter(check => check.kind === 'probe')
  const repoChecks = checks.filter(check => check.kind === 'repo')
  let probeDetail = []
  let probeScore = null
  let probeTotal = null
  if (context.meta.task === 't1') {
    probeDetail = probeChecks[0]?.observed?.detail ?? []
    probeTotal = context.config.expectedProbeTests
    const passedCount = probeDetail.filter(row => row.passed).length
    probeScore = Math.round(((50 * passedCount) / probeTotal) * 2) / 2
  } else {
    probeDetail = probeChecks.map(check => ({ name: check.id, passed: check.passed, observed: check.observed }))
    probeTotal = probeChecks.length
  }
  const result = {
    run: context.meta.run,
    task: context.meta.task,
    cond: context.meta.cond,
    rep: context.meta.rep,
    startCommit: context.meta.startCommit,
    worktree: context.worktree,
    generatedAt: new Date().toISOString(),
    checks,
    probes: {
      score: probeScore,
      passedCount: context.meta.task === 't1' ? probeDetail.filter(row => row.passed).length : probeChecks.filter(check => check.passed).length,
      total: probeTotal,
      detail: probeDetail,
    },
    repo: repoChecks.map(check => ({ id: check.id, passed: check.passed, exitCode: check.exitCode ?? null, summary: repoSummary(check) })),
    objective: {
      probePassed: probeChecks.filter(check => check.passed).length,
      probeFailed: probeChecks.filter(check => !check.passed).length,
      repoPassed: repoChecks.filter(check => check.passed).length,
      repoFailed: repoChecks.filter(check => !check.passed).length,
    },
    diff: { stat: diff.stat, status: diff.status },
  }
  writeJson(join(bundle, 'result.json'), result)
  return result
}

function planFor(task) {
  if (task === 't1') {
    return {
      repoChecks: [
        worktree => checkExtensionTests(worktree),
        worktree => checkTypecheck(worktree, 'repo:typecheck', ['--filter', '@wechatsync/extension', 'typecheck']),
        worktree => checkComments(worktree, context.startCommit, 'repo:comments'),
        worktree => checkDocLinks(worktree, context.startCommit, 'repo:doc-links'),
      ],
      probes: [worktree => checkTooltipProbe(context.config, worktree)],
    }
  }
  if (task === 't2') {
    return {
      repoChecks: [
        worktree => checkTypecheck(worktree, 'repo:typecheck', ['-r', '--if-present', 'typecheck']),
        worktree => checkDocLinks(worktree, context.startCommit, 'repo:doc-links'),
      ],
      probes: [
        worktree => checkComments(worktree, context.startCommit, 'probe:comments-zero-new', 'probe'),
        worktree => checkPluginTests(worktree, context.config),
        worktree => checkCodeLinesUnchanged(worktree, context.startCommit, context.config),
        worktree => checkCommentLinesDecreased(worktree, context.startCommit, context.config),
      ],
    }
  }
  throw new Error(`unknown task: ${task}`)
}

let context = null

function main() {
  const { values } = parseArgs({ options: { run: { type: 'string' } } })
  if (!values.run) throw new Error('missing --run <runDir>')
  const runPath = resolve(runsRoot, values.run)
  const metaPath = existsSync(metaPathFor(values.run)) ? metaPathFor(values.run) : join(runPath, 'META.json')
  if (!existsSync(metaPath)) throw new Error(`missing META.json: ${metaPath}`)
  const meta = readJson(metaPath)
  context = { meta, config: readTaskConfig(meta.task), worktree: meta.worktree ?? runPath, startCommit: meta.startCommit }
  const plan = planFor(meta.task)
  try {
    for (const check of plan.repoChecks) check(context.worktree)
    for (const check of plan.probes) check(context.worktree)
  } finally {
    const diff = collectDiff(context.worktree)
    const result = writeBundle(context, diff)
    console.log(JSON.stringify({
      run: result.run,
      task: result.task,
      cond: result.cond,
      rep: result.rep,
      probes: {
        score: result.probes.score,
        passed: result.probes.passedCount,
        total: result.probes.total,
        failed: result.probes.detail.filter(row => !row.passed).map(row => row.name),
      },
      objective: result.objective,
      repo: result.repo,
      bundle: join(context.worktree, 'bundle'),
      diffStat: diff.stat.trim(),
    }, null, 2))
  }
}

main()

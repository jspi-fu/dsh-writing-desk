import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { copyFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { reapStaleVerificationProcesses } from './reap.mjs'
import { waitForGuiReady } from './readiness.mjs'

const PLUGIN_DIR = fileURLToPath(new URL('..', import.meta.url))
const REAP_SCRIPT = fileURLToPath(new URL('./reap.mjs', import.meta.url))
const READY = /dsh web: (?<url>http:\/\/\S+)/
const CLI_TIMEOUT = 240_000
const STARTUP_MIN_AGE = 600
const EXIT_MIN_AGE = 30

const livePids = new Set()
let cleanupInstalled = false

function killTreeSync(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
  else { try { process.kill(-pid, 'SIGKILL') } catch {} }
}

function installCleanup() {
  if (cleanupInstalled) return
  cleanupInstalled = true
  const cleanup = () => {
    for (const pid of livePids) killTreeSync(pid)
    livePids.clear()
    try {
      const reaper = spawn(process.execPath, [REAP_SCRIPT, '--min-age', String(EXIT_MIN_AGE)], { detached: true, stdio: 'ignore', windowsHide: true })
      reaper.unref()
    } catch {}
  }
  process.on('exit', cleanup)
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.once(signal, () => { cleanup(); process.exit(1) })
  }
  process.once('uncaughtException', error => { cleanup(); console.error(error); process.exit(1) })
  process.once('unhandledRejection', error => { cleanup(); console.error(error); process.exit(1) })
}

const quote = value => (/[\s"]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value)

function run(command, env, timeout = CLI_TIMEOUT) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, { env, shell: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => { child.kill(); reject(new Error(`命令超时：${command}`)) }, timeout)
    child.stdout.on('data', chunk => { stdout += chunk })
    child.stderr.on('data', chunk => { stderr += chunk })
    child.on('error', error => { clearTimeout(timer); reject(error) })
    child.on('close', code => {
      clearTimeout(timer)
      if (code === 0) resolve(stdout)
      else reject(new Error(`${command} 退出码 ${code}\n${stdout}\n${stderr}`))
    })
  })
}

function dshCli() {
  if (process.env.DSH_CLI) return process.env.DSH_CLI
  const install = process.env.DSH_INSTALL_DIR
  if (install) {
    const resources = join(install, '..', '..', '..', '..', '..')
    for (const name of ['dsh.cmd', 'dsh']) {
      const candidate = join(resources, 'runtime', 'cli', 'bin', name)
      if (existsSync(candidate)) return candidate
    }
  }
  return process.platform === 'win32' ? 'dsh.cmd' : 'dsh'
}

async function installProfile(cli, profile, env) {
  await run(`${quote(cli)} ${profile} --from-default-profile web --dump-config`, env)
  await run(`${quote(cli)} plugin --profile ${profile} add ${quote(`link:${PLUGIN_DIR}`)}`, env)
}

function bootServer(cli, profile, env) {
  const child = spawn(`${quote(cli)} --profile ${profile} --port 0 --no-open`, { env, shell: true, stdio: ['ignore', 'pipe', 'pipe'] })
  installCleanup()
  if (Number.isInteger(child.pid)) livePids.add(child.pid)
  const url = new Promise((resolve, reject) => {
    let output = ''
    const timer = setTimeout(() => { child.kill(); reject(new Error(`等待 web 地址超时\n${output}`)) }, CLI_TIMEOUT)
    const read = chunk => {
      output += chunk
      const match = READY.exec(output)
      if (!match) return
      clearTimeout(timer)
      resolve(match.groups.url.trim())
    }
    child.stdout.on('data', read)
    child.stderr.on('data', read)
    child.on('error', error => { clearTimeout(timer); reject(error) })
    child.on('close', code => { clearTimeout(timer); reject(new Error(`web 服务提前退出（${code}）\n${output}`)) })
  })
  return { child, url }
}

function stopServer(child) {
  if (!child) return
  livePids.delete(child.pid)
  if (child.exitCode !== null) return
  if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
  else child.kill('SIGTERM')
}

const CONFIG_FILES = ['settings.yaml', '.credentials.yaml']

async function seedConfig(home) {
  const source = process.env.DSH_HOME
  if (!source) return
  for (const name of CONFIG_FILES) {
    const from = join(source, name)
    if (!existsSync(from)) continue
    await copyFile(from, join(home, name))
  }
}

export async function startDshGui({ cli, profile = 'gui-test', home: preset, readOnly = false } = {}) {
  if (process.env.DSH_GUI_URL) {
    if (!readOnly) throw new Error('写入式 GUI 用例不复用 DSH_GUI_URL；请去掉该变量让套件自建临时实例')
    return { url: process.env.DSH_GUI_URL, home: process.env.DSH_HOME, stop: async () => {} }
  }
  await reapStaleVerificationProcesses({ minAgeSeconds: STARTUP_MIN_AGE })
  const command = cli ?? dshCli()
  const home = preset ?? await mkdtemp(join(tmpdir(), 'dsh-gui-'))
  await seedConfig(home)
  const env = { ...process.env, DSH_HOME: home }
  await installProfile(command, profile, env)
  const { child, url } = bootServer(command, profile, env)
  return {
    url: await url,
    home,
    stop: async () => {
      stopServer(child)
      await rm(home, { recursive: true, force: true }).catch(() => {})
    },
  }
}

export async function launchBrowser() {
  const { chromium } = await import('playwright-core')
  const failures = []
  for (const options of [{}, { channel: 'chrome' }, { channel: 'msedge' }]) {
    try {
      return await chromium.launch(options)
    } catch (error) {
      failures.push(error.message.split('\n')[0])
    }
  }
  throw new Error(`无法启动 Chromium，请先运行 npx playwright install chromium\n${failures.join('\n')}`)
}

export async function openDesk(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } })
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await waitForGuiReady(page)
  const expand = page.locator('[data-sidebar-right-expand]').first()
  await expand.click()
  const tab = page.getByText('图文创作台').filter({ visible: true }).first()
  await tab.waitFor({ state: 'visible', timeout: 30_000 })
  await tab.click()
  await page.waitForSelector('.md-root', { timeout: 30_000 })
  return page
}

export function missingPrerequisite({ readOnly = false } = {}) {
  if (!readOnly && process.env.DSH_GUI_URL) return '写入式 GUI 用例不复用 DSH_GUI_URL；请去掉该变量让套件自建临时实例'
  if (!process.env.DSH_GUI_URL) {
    const cli = dshCli()
    if ((cli.includes('/') || cli.includes('\\')) && !existsSync(cli)) return `找不到 dsh CLI：${cli}`
  }
  return undefined
}

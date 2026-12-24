import { spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const home = process.env.DSH_VERIFY_HOME ?? join(root, '.dsh-verify')
const port = process.argv[2] ?? '4311'
const plugin = join(root, 'dsh-plugin')

mkdirSync(home, { recursive: true })

const env = { ...process.env, DSH_HOME: home }
for (const key of ['DSH_SESSION_ID', 'DSH_SHELL', 'DSH_WEB_URL', 'DSH_PROFILE', 'DSH_PROFILE_DIR']) delete env[key]

const quote = process.platform === 'win32'
  ? value => `"${value}"`
  : value => `'${value.replaceAll("'", `'\\''`)}'`

function run(command, ...args) {
  const result = spawnSync([command, ...args].map(quote).join(' '), { cwd: root, env, stdio: 'inherit', shell: true })
  if (result.status !== 0) process.exit(result.status ?? 1)
}

console.log(`verify-install: DSH_HOME=${home}`)
run('pnpm', 'build')
run('dsh', 'plugin', '--profile', 'web', 'add', `file:${plugin}`)
run('dsh', '--profile', 'web', '--no-open', '--port', port)

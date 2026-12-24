import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'

const exec = promisify(execFile)
const root = fileURLToPath(new URL('../', import.meta.url))

test('the packed host loads outside the source tree without client dependencies', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'wd-packed-host-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const args = ['pack', '--ignore-scripts', '--silent']
  const options = { cwd: root, env: { ...process.env, npm_config_pack_destination: dir } }
  const execPath = process.env.npm_execpath ?? ''
  if (/npm-cli\.js$/i.test(execPath)) await exec(process.execPath, [execPath, ...args], options)
  else if (process.platform === 'win32') await exec('cmd.exe', ['/d', '/c', 'npm', ...args], options)
  else await exec('npm', args, options)
  const archives = (await readdir(dir)).filter(name => name.endsWith('.tgz'))
  assert.equal(archives.length, 1)
  await exec('tar', ['-xzf', archives[0]], { cwd: dir })
  const { default: plugin } = await import(pathToFileURL(join(dir, 'package', 'src', 'host.js')))
  const services = new Map()
  plugin.apply({ provide: (name, value) => services.set(name, value), effect: () => {} })
  assert.equal(typeof services.get('writingDesk')?.store?.read, 'function')
  const { apply: registerSkills } = await import(pathToFileURL(join(dir, 'package', 'src', 'preset-skill.js')))
  let provider
  registerSkills({ get: name => services.get(name), skills: { registerProvider: factory => { provider = factory() } } })
  const candidates = await provider.list()
  assert.equal(candidates.length, 9)
  for (const candidate of candidates.filter(row => row.name !== 'writing-desk-rules')) {
    const skill = await provider.get(candidate)
    assert.equal(skill.name, candidate.name)
    assert.equal(skill.resourceBase.kind, 'directory')
    assert.ok(skill.content.trim())
    assert.match(await readFile(join(skill.resourceBase.path, 'SKILL.md'), 'utf8'), /^---\r?\nname: writing-desk-/)
    assert.match(await readFile(join(skill.resourceBase.path, '..', 'shared', 'context.md'), 'utf8'), /稿件上下文/)
  }
})

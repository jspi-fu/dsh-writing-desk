import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import { build } from 'esbuild'
import { options } from '../scripts/build.mjs'

const require = createRequire(import.meta.url)
const result = await build({
  ...options,
  absWorkingDir: fileURLToPath(new URL('../', import.meta.url)),
  write: false,
  minify: false,
  metafile: true,
})
const bundle = result.outputFiles[0].text

function loadClient() {
  const registrations = [], requests = []
  const sandbox = {
    window: { __ModuleLoader__: { load: registration => registrations.push(registration) } },
    navigator: { userAgent: '', platform: '', language: 'zh-CN' },
    console,
    setTimeout,
    clearTimeout,
  }
  runInNewContext(bundle, sandbox)
  assert.equal(registrations.length, 1)
  assert.equal(registrations[0].id, '@jspi-fu/dsh-writing-desk')
  assert.deepEqual(requests, [])
  const plugin = registrations[0].factory(id => {
    requests.push(id)
    assert.ok(['react', 'react-dom'].includes(id), `unexpected module request: ${id}`)
    return require(id)
  })
  return { plugin, requests }
}

function contextHarness() {
  const active = new Set(), disposers = []
  const own = (key, dispose = () => {}) => {
    assert.ok(!active.has(key), `duplicate registration: ${key}`)
    active.add(key)
    let live = true
    const release = () => {
      if (!live) return
      live = false
      active.delete(key)
      dispose()
    }
    disposers.push(release)
    return release
  }
  const ctx = {
    effect(callback, label) { return own(`effect:${label}`, callback()) },
    inject(_names, callback) { callback(ctx) },
    get(name) { return ctx[name] },
    locale: {
      register(namespace) { return own(`locale:${namespace}`) },
      bind: () => key => key,
      getSnapshot: () => ({ active: 'en', revision: 0 }),
      subscribe() { return own('locale:subscription') },
    },
    slots: {
      inject(name, callback) { return own(`slot-scope:${name}`, callback()) },
      register({ name, id, key }) { return own(`slot:${name}:${id ?? key}`) },
    },
    sidebarRightTabs: { register({ id }) { return own(`tab:${id}`) } },
    layout: {},
    uiWorkspace: {},
    workspaces: { list: { getSnapshot: () => ({ items: [] }) } },
  }
  return { ctx, active, dispose: () => { for (const dispose of disposers.toReversed()) dispose() } }
}

test('client bundle registers lazily and shares both React runtime module ids', () => {
  const { plugin, requests } = loadClient()
  assert.equal(typeof plugin.apply, 'function')
  assert.ok(requests.includes('react'))
  assert.ok(requests.includes('react-dom'))
  assert.ok(Object.keys(result.metafile.inputs).every(file => !/node_modules\/react(?:-dom)?\//.test(file)))
})

test('apply owns slot, locale, tab and workspace lifetimes across repeated activation', () => {
  const { plugin } = loadClient()
  assert.deepEqual(Array.from(plugin.inject), ['slots', 'layout', 'sidebarRightTabs', 'locale'])
  for (let pass = 0; pass < 2; pass++) {
    const harness = contextHarness()
    plugin.apply(harness.ctx)
    for (const key of [
      'slot:main:writing-desk',
      'slot:conversation.input.dock:writing-desk-dock',
      'slot:shell.overlay:writing-desk-reminder',
      'slot:sidebar.right.pane.tab:dsh-writing-desk',
      'locale:writing-desk',
      'locale:subscription',
      'tab:dsh-writing-desk',
      'effect:@jspi-fu/dsh-writing-desk: session workspace',
    ]) assert.ok(harness.active.has(key), key)
    harness.dispose()
    assert.deepEqual([...harness.active], [])
    harness.dispose()
  }
})

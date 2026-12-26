import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import { build } from 'esbuild'
import React from 'react'

const require = createRequire(import.meta.url)
const compiled = await build({
  stdin: {
    contents: [
      "export { ProducePicker } from './produce-picker.jsx'",
      "export { getDesk, setDesk } from './desk.js'",
    ].join('\n'),
    resolveDir: fileURLToPath(new URL('../client/', import.meta.url)),
    loader: 'jsx',
  },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  external: ['react', 'react-dom'],
  loader: { '.css': 'text', '.png': 'dataurl' },
  write: false,
  logLevel: 'silent',
})

function harness(t) {
  const frames = new Map()
  let active
  const unstable = []
  const slot = initialize => {
    const index = active.index++
    if (!Object.hasOwn(active.slots, index)) active.slots[index] = initialize()
    return [active.slots, index]
  }
  t.mock.method(React, 'useState', initial => {
    const [slots, index] = slot(() => typeof initial === 'function' ? initial() : initial)
    return [slots[index], next => { slots[index] = typeof next === 'function' ? next(slots[index]) : next }]
  })
  t.mock.method(React, 'useRef', initial => {
    const [slots, index] = slot(() => ({ current: initial }))
    return slots[index]
  })
  t.mock.method(React, 'useReducer', (reduce, initial) => {
    const [slots, index] = slot(() => initial)
    return [slots[index], action => { slots[index] = reduce(slots[index], action) }]
  })
  t.mock.method(React, 'useMemo', compute => compute())
  t.mock.method(React, 'useEffect', () => {})
  t.mock.method(React, 'useLayoutEffect', () => {})
  t.mock.method(React, 'useSyncExternalStore', (_subscribe, getSnapshot) => {
    const first = getSnapshot()
    const second = getSnapshot()
    if (!Object.is(first, second)) unstable.push({ first, second })
    return first
  })
  const module = { exports: {} }
  runInNewContext(compiled.outputFiles[0].text, {
    module, exports: module.exports, require,
    navigator: { userAgent: '', platform: '', language: 'zh-CN' },
    window: {}, setTimeout, clearTimeout, AbortController, Response,
    fetch: (...args) => globalThis.fetch(...args),
  })
  const render = (type, props = {}, key = type.name) => {
    if (!frames.has(key)) frames.set(key, { slots: [], index: 0 })
    active = frames.get(key)
    active.index = 0
    return type(props)
  }
  return { ...module.exports, render, unstable }
}

const emptyState = () => ({ styles: [], siteIcons: {}, knownSites: [], items: [], works: [], capsules: [] })

test('成稿目标弹窗的 useDesk 快照在无目标与单目标回退时都保持稳定', t => {
  const h = harness(t)
  h.setDesk({ state: emptyState(), dispatchTargets: null, produce: { input: {} }, produceTarget: null, produceTargets: [] })
  let element = h.render(h.ProducePicker)
  assert.equal(element?.props?.width, 460)
  assert.deepEqual(h.unstable, [], '无目标时选择器不能在每次读取快照时返回新数组')

  h.setDesk({ produceTarget: 'weixin' })
  element = h.render(h.ProducePicker, {}, 'ProducePicker#fallback')
  assert.equal(element?.props?.width, 460)
  assert.deepEqual(h.unstable, [], '单目标回退时选择器不能在每次读取快照时返回新数组')

  h.setDesk({ produceTargets: ['weixin', 'zhihu'] })
  element = h.render(h.ProducePicker, {}, 'ProducePicker#targets')
  assert.equal(element?.props?.width, 460)
  assert.deepEqual(h.unstable, [], '已有目标列表时选择器应直接返回原数组')
})

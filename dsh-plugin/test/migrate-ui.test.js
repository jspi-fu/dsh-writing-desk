import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { buildSync } from 'esbuild'

const ENTRY = `
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ImportDialog, MigrationStep } from './settings.jsx'
export function renderImport(migration) {
  return renderToStaticMarkup(React.createElement(ImportDialog, { migration, onBack() {} }))
}
export function render(migration, includeSamples, partial = true) {
  return renderToStaticMarkup(React.createElement(MigrationStep, { migration, includeSamples, partial, onBack() {}, onDone() {}, onChoosePartial() {} }))
}
`

function renderer() {
  const dir = mkdtempSync(join(tmpdir(), 'wd-migrate-ui-'))
  writeFileSync(join(dir, 'entry.jsx'), ENTRY)
  buildSync({
    stdin: { contents: ENTRY, resolveDir: fileURLToPath(new URL('../client/', import.meta.url)), loader: 'jsx', sourcefile: 'entry.jsx' },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outfile: join(dir, 'bundle.cjs'),
    loader: { '.js': 'jsx', '.jsx': 'jsx' },
    jsx: 'transform',
    logLevel: 'silent',
  })
  const loaded = createRequire(import.meta.url)(join(dir, 'bundle.cjs'))
  return { ...loaded, cleanup: () => rmSync(dir, { recursive: true, force: true }) }
}

const SUMMARY = { found: true, total: 25, media: 19, samples: 3, scheduled: 9, published: 4, angles: 2, people: 1, styles: 1 }
const ENTRIES = {
  items: [
    { key: '0', name: '一条灵感', sample: false, media: true, scheduled: true, published: true },
    { key: '1', name: '第二条', sample: false, media: false, scheduled: false, published: false },
    { key: '2', name: '示例灵感', sample: true, media: false, scheduled: false, published: false },
  ],
  angles: [{ key: '0', name: '真实案例', sample: false }, { key: '1', name: '反常识观点', sample: false }],
  people: [{ key: '0', name: '想入门的小林', sample: false }],
  styles: [{ key: '0', name: 'AI 科技博主', sample: false }],
}

const count = (html, re) => (html.match(re) ?? []).length

test('本地导入始终可用；旧数据探测中、无源和空源都不显示迁移入口', () => {
  const { renderImport, cleanup } = renderer()
  try {
    for (const migration of [null, { found: false }, { found: true, total: 0, angles: 0, people: 0, styles: 0 }]) {
      const html = renderImport(migration)
      assert.match(html, /导入本地数据/)
      assert.doesNotMatch(html, /从自媒体工作台迁移|正在识别|没有找到/)
    }
    for (const name of ['total', 'angles', 'people', 'styles']) assert.match(renderImport({ found: true, [name]: 1 }), /从自媒体工作台迁移/)
  } finally { cleanup() }
})

test('迁移源先给一键全部和部分两个动作；部分页复述实际有内容的组数', () => {
  const { render, cleanup } = renderer()
  try {
    const migration = { found: true, total: 2, entries: { items: ENTRIES.items.slice(0, 2), angles: [], people: [], styles: [] } }
    const full = render(migration, false, false)
    assert.match(full, /全部迁移/)
    assert.match(full, /只迁移部分…/)
    assert.doesNotMatch(full, /md-migrate-ideas/)
    assert.match(render(migration, false), /迁移这 1 组/)
  } finally { cleanup() }
})

test('迁移步骤：三个分组默认打开，逐条清单只列非示例行', () => {
  const { render, cleanup } = renderer()
  try {
    const html = render({ ...SUMMARY, entries: ENTRIES }, false)
    for (const group of ['ideas', 'taxonomy', 'styles']) {
      assert.match(html, new RegExp(`id="md-migrate-${group}"[^>]+aria-label="[^"]+"`), `${group} 组复选框要有分组名称，不靠 tooltip 命名`)
    }
    assert.equal(count(html, /id="md-migrate-(ideas|taxonomy|styles)"/g), 3, '只有三个顶层分组')
    assert.equal(count(html, /checked=""/g) >= 3, true, '默认三组全勾')
    assert.match(html, /aria-expanded="false"/, '明细默认折叠，点标题才展开')
    assert.match(html, /id="md-item-0"/, '灵感可逐条勾选')
    assert.match(html, /id="md-sched-0"/, '已排期的灵感可以单独挑排期')
    assert.match(html, /id="md-tax-a-0"/, '角度可逐条勾选')
    assert.match(html, /id="md-tax-p-0"/, '读者可逐条勾选')
    assert.match(html, /id="md-style-0"/, '风格可逐条勾选')
    assert.doesNotMatch(html, /id="md-item-2"/, '示例行默认不列')
    assert.doesNotMatch(html, /条是示例数据/, '示例计数只在包含示例数据时出现')
    assert.doesNotMatch(html, /只能按组迁移/, '新 Host 不该提示重启')
  } finally {
    cleanup()
  }
})

test('迁移步骤：打开包含示例数据后列出示例行并显示计数', () => {
  const { render, cleanup } = renderer()
  try {
    const html = render({ ...SUMMARY, entries: ENTRIES }, true)
    assert.match(html, /id="md-item-2"/)
    assert.match(html, /3 条是示例数据/)
  } finally {
    cleanup()
  }
})

test('迁移步骤：空组默认仍勾选，展开后提示没有可迁移的内容', () => {
  const { render, cleanup } = renderer()
  try {
    const html = render({
      ...SUMMARY, total: 0, media: 0, angles: 0, people: 0, styles: 0,
      entries: { items: [], angles: [], people: [], styles: [] },
    }, false)
    for (const group of ['ideas', 'taxonomy', 'styles']) {
      assert.match(html, new RegExp(`id="md-migrate-${group}"[^>]*checked`), `${group} 空组默认也勾选`)
    }
    assert.equal(count(html, /暂无可迁移的内容/g), 3, '三个空组都给出明确提示，不像卡住')
  } finally {
    cleanup()
  }
})

test('迁移步骤：旧 Host 没有逐条清单时整组仍可点，并提示重启', () => {
  const { render, cleanup } = renderer()
  try {
    const html = render(SUMMARY, false)
    assert.equal(count(html, /id="md-migrate-(ideas|taxonomy|styles)"/g), 3)
    assert.equal(count(html, /checked=""/g), 3, '旧 Host 下三组默认也全勾')
    assert.match(html, /22 条灵感/, '没有清单时从概览扣除未选的示例')
    assert.match(render(SUMMARY, true), /25 条灵感/)
    assert.doesNotMatch(html, /id="md-item-0"/, '没有清单时不渲染逐条勾选')
    assert.match(html, /只能按组迁移/, '要让用户知道重启后才有逐条清单')
  } finally {
    cleanup()
  }
})

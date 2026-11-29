// 冒烟：把迁移步骤真正渲染成 HTML，确认新 Host（带 entries）与旧 Host（不带 entries）下都能出现可点的分组开关。
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MigrationStep } from '../client/settings.jsx'

const noop = () => {}

const withEntries = {
  found: true,
  total: 25,
  media: 19,
  samples: 2,
  scheduled: 9,
  published: 4,
  angles: 2,
  people: 1,
  styles: 1,
  entries: {
    items: [
      { key: '0', name: '一条灵感', sample: false, media: true, scheduled: true, published: true },
      { key: '1', name: '第二条', sample: false, media: false, scheduled: false, published: false },
      { key: '2', name: '示例灵感', sample: true, media: false, scheduled: false, published: false },
    ],
    angles: [{ key: '0', name: '真实案例', sample: false }, { key: '1', name: '反常识', sample: false }],
    people: [{ key: '0', name: '想入门的小林', sample: false }],
    styles: [{ key: '0', name: 'AI 科技博主', sample: false }],
  },
}

const oldHost = { found: true, total: 25, media: 19, samples: 25, scheduled: 9, published: 4, angles: 8, people: 4, styles: 15 }

function check(label, html, expect) {
  for (const [name, test] of Object.entries(expect)) {
    if (!test(html)) throw new Error(`${label}: ${name} 不成立`)
  }
  console.log(`ok - ${label}`)
}

const modern = renderToStaticMarkup(React.createElement(MigrationStep, { migration: withEntries, includeSamples: false, onBack: noop, onDone: noop }))
check('新 Host 带逐条清单', modern, {
  出现逐条入口: html => html.includes('选择具体内容'),
  逐条只列两条非示例: html => (html.match(/id="md-migrate-items-[0-9]+"/g) ?? []).length === 2,
  三个分组默认勾选: html => (html.match(/checked=""/g) ?? []).length >= 4,
  示例计数默认隐藏: html => !html.includes('条是示例数据'),
})

const legacy = renderToStaticMarkup(React.createElement(MigrationStep, { migration: oldHost, includeSamples: false, onBack: noop, onDone: noop }))
check('旧 Host 无 entries 仍可点', legacy, {
  每个分组一个复选框: html => (html.match(/id="md-migrate-(items|schedule|taxonomy|styles)"\s/g) ?? []).length === 4,
  默认四组全勾: html => (html.match(/checked=""/g) ?? []).length === 4,
  没有空壳折叠区: html => !html.includes('选择具体内容'),
  用概览数字当提示: html => html.includes('25 条灵感') && html.includes('8 个角度'),
})

const sampled = renderToStaticMarkup(React.createElement(MigrationStep, { migration: withEntries, includeSamples: true, onBack: noop, onDone: noop }))
check('打开包含示例数据', sampled, {
  示例行出现: html => (html.match(/id="md-migrate-items-[0-9]+"/g) ?? []).length === 3,
  出现示例计数: html => html.includes('2 条是示例数据'),
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { classifyGuiState, waitForGuiReady } from '../gui/readiness.mjs'
import { missingPrerequisite, startDshGui } from '../gui/harness.mjs'

test('写入式 GUI 用例拒绝复用 DSH_GUI_URL，只读用例才可复用', async () => {
  const previous = process.env.DSH_GUI_URL
  process.env.DSH_GUI_URL = 'http://127.0.0.1:1'
  try {
    assert.match(missingPrerequisite(), /不复用 DSH_GUI_URL/)
    assert.equal(missingPrerequisite({ readOnly: true }), undefined)
    await assert.rejects(() => startDshGui(), /不复用 DSH_GUI_URL/)
  } finally {
    if (previous === undefined) delete process.env.DSH_GUI_URL
    else process.env.DSH_GUI_URL = previous
  }
})

test('Host 登录与待批准页先于侧栏和安全取消，明确要求人工鉴权', () => {
  const state = {
    headings: ['连接到此 Host', '输入登录令牌或链接'],
    sidebarReady: true,
    dialogs: [{ title: '欢迎', text: '可选介绍', hasForm: false, buttons: [{ name: '取消', selector: '#cancel' }] }],
  }
  assert.equal(classifyGuiState(state).kind, 'auth-required')
  assert.equal(classifyGuiState({ ...state, headings: ['连接到此 Host', '配对此设备', '配对码'] }).kind, 'auth-required')
})

test('普通欢迎引导只选择明确的取消动作，永不选择继续', () => {
  assert.deepEqual(classifyGuiState({
    headings: [], sidebarReady: false,
    dialogs: [{
      title: '欢迎使用', text: '可选介绍', hasForm: false, role: 'dialog',
      buttons: [{ name: '继续', selector: '#continue' }, { name: '稍后', selector: '#later' }],
    }],
  }), { kind: 'dismiss', selector: '#later' })
})

test('预览版说明只允许点继续，其他普通引导仍不选继续', () => {
  assert.deepEqual(classifyGuiState({
    headings: [], sidebarReady: false,
    dialogs: [{
      title: '预览版说明', text: 'DSH 仍处于预览阶段', hasForm: false, role: 'dialog',
      buttons: [{ name: '继续', selector: '#continue' }],
    }],
  }), { kind: 'dismiss', selector: '#continue' })
  assert.equal(classifyGuiState({
    headings: [], sidebarReady: false,
    dialogs: [{
      title: '欢迎使用', text: '可选介绍', hasForm: false, role: 'dialog',
      buttons: [{ name: '继续', selector: '#continue' }],
    }],
  }).kind, 'blocked')
})

test('发布说明写入确认期间按钮禁用，保持等待而不是判成阻塞', () => {
  assert.deepEqual(classifyGuiState({
    headings: [], sidebarReady: false,
    dialogs: [{
      title: '预览版说明', text: 'DSH 仍处于预览阶段', hasForm: false, role: 'dialog',
      buttons: [{ name: '继续', disabled: true, selector: '#continue' }],
    }],
  }), { kind: 'loading' })
})

test('已就绪侧栏不会掩盖表单、权限、删除确认或未知弹窗', () => {
  for (const dialog of [
    { title: '欢迎', text: '', hasForm: true },
    { title: '可选权限', text: '允许通知' },
    { title: '介绍', text: '删除全部数据' },
    { title: '操作失败', text: '未知阻塞' },
    { title: '欢迎', text: '', role: 'alertdialog' },
    { title: '欢迎', text: '', buttons: [{ name: '继续', selector: '#continue' }] },
  ]) {
    assert.equal(classifyGuiState({
      headings: [], sidebarReady: true,
      dialogs: [{ hasForm: false, role: 'dialog', buttons: [{ name: '取消', selector: '#cancel' }], ...dialog }],
    }).kind, 'blocked')
  }
  assert.equal(classifyGuiState({ headings: [], sidebarReady: true, dialogs: [] }).kind, 'ready')
})

test('就绪流程观察后关闭引导，等待可观测变化后才能返回', async () => {
  const loading = { headings: [], sidebarReady: false, dialogs: [] }
  const welcome = {
    headings: [], sidebarReady: false,
    dialogs: [{ title: '欢迎', text: '', hasForm: false, buttons: [{ name: '跳过', selector: '#skip' }] }],
  }
  const ready = { headings: [], sidebarReady: true, dialogs: [] }
  let current = loading
  let waiting = false
  const actions = []
  const page = {
    async evaluate() { assert.equal(waiting, false); return current },
    async click(selector) { assert.equal(current, welcome); actions.push(selector); waiting = true },
    async waitForFunction(predicate, argument, options) {
      assert.equal(typeof predicate, 'function')
      assert.ok(options.timeout > 0)
      assert.equal(argument.changedFrom, JSON.stringify(current))
      current = current === loading ? welcome : ready
      waiting = false
    },
  }
  await waitForGuiReady(page)
  assert.deepEqual(actions, ['#skip'])
  assert.equal(current, ready)
})

test('登录和未知阻塞在任何动作或等待前报错', async () => {
  for (const [state, code] of [
    [{ headings: ['连接到此 Host'], sidebarReady: false, dialogs: [] }, 'GUI_AUTH_REQUIRED'],
    [{ headings: [], sidebarReady: true, dialogs: [{ title: '确认删除', text: '', buttons: [{ name: '取消', selector: '#cancel' }] }] }, 'GUI_BLOCKED_DIALOG'],
  ]) {
    const page = {
      async evaluate() { return state },
      async click() { assert.fail('阻塞时不得点击') },
      async waitForFunction() { assert.fail('已知阻塞无需继续等待') },
    }
    await assert.rejects(waitForGuiReady(page), error => error.code === code)
  }
})

test('关闭没有可观测结果时报告超时，不重复点击或发送按键', async () => {
  let clicks = 0
  const page = {
    async evaluate() {
      return { headings: [], sidebarReady: false, dialogs: [{ title: '欢迎', text: '', buttons: [{ name: '关闭', selector: '#close' }] }] }
    },
    async click() { clicks += 1 },
    async waitForFunction() { throw new Error('Timeout') },
  }
  await assert.rejects(waitForGuiReady(page), { code: 'GUI_NOT_READY' })
  assert.equal(clicks, 1)
})

import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { test } from 'node:test'
import { killTree, reapStaleVerificationProcesses, selectVerificationProcesses } from '../gui/reap.mjs'

const WINDOWS = process.platform === 'win32'

function alive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

test('进程筛选按年龄、排除表与当前进程过滤，不接触真实进程', () => {
  const rows = [
    { Id: 11, Age: 601, Cmd: 'marked older' },
    { Id: 12, Age: 599, Cmd: 'marked fresh' },
    { Id: process.pid, Age: 999, Cmd: 'self' },
    { Id: 14, Age: 999, Cmd: 'excluded' }
  ]
  assert.deepEqual(selectVerificationProcesses(rows, { minAgeSeconds: 600, exclude: [14] }).map(row => row.id), [11])
})

test('回收只终止进程源返回的行，并可注入替代实现', async () => {
  const queried = []
  const killed = []
  const result = await reapStaleVerificationProcesses({
    minAgeSeconds: 600,
    exclude: [5],
    listProcesses: async options => {
      queried.push(options)
      return [{ id: 21, age: 601, command: 'marked older' }]
    },
    killProcess: async id => {
      killed.push(id)
      return true
    }
  })
  assert.deepEqual(queried, [{ minAgeSeconds: 600, exclude: [5] }])
  assert.deepEqual(killed, [21])
  assert.deepEqual(result.map(row => row.id), [21])
})

test('真实终止只作用于本测试启动的 PID', { skip: !WINDOWS, timeout: 10_000 }, async () => {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true })
  try {
    await new Promise(resolve => setTimeout(resolve, 200))
    assert.equal(alive(child.pid), true)
    assert.equal(await killTree(child.pid), true)
    await new Promise(resolve => setTimeout(resolve, 200))
    assert.equal(alive(child.pid), false)
  } finally {
    await killTree(child.pid).catch(() => {})
  }
})

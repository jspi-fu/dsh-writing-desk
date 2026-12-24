import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { test } from 'node:test'
import { killTree, listVerificationProcesses, reapStaleVerificationProcesses } from '../gui/reap.mjs'

const WINDOWS = process.platform === 'win32'

function spawnMarked() {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', '--', '--profile', 'gui-test'], { stdio: 'ignore', windowsHide: true })
  return child
}

function alive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

test('回收验证残留：只收标记进程，不碰别的', { skip: !WINDOWS, timeout: 30_000 }, async () => {
  const ours = spawnMarked()
  const bystander = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true })
  try {
    assert.ok(Number.isInteger(ours.pid), '标记进程要起来')
    await new Promise(resolve => setTimeout(resolve, 300))

    const found = await listVerificationProcesses({ minAgeSeconds: 0 })
    assert.ok(found.some(row => row.id === ours.pid), `回收器应认出标记进程 ${ours.pid}`)
    assert.ok(!found.some(row => row.id === bystander.pid), '没有标记的进程不该被认出')

    const killed = await reapStaleVerificationProcesses({ minAgeSeconds: 0 })
    assert.ok(killed.some(row => row.id === ours.pid), '标记进程应被回收')
    await new Promise(resolve => setTimeout(resolve, 300))
    assert.equal(alive(ours.pid), false, '被回收的进程要真的退出')
    assert.equal(alive(bystander.pid), true, '旁观进程必须活着')
  } finally {
    await killTree(ours.pid).catch(() => {})
    bystander.kill()
  }
})

test('年龄门槛保护正在跑的实例', { skip: !WINDOWS, timeout: 30_000 }, async () => {
  const fresh = spawnMarked()
  try {
    await new Promise(resolve => setTimeout(resolve, 300))
    const killed = await reapStaleVerificationProcesses({ minAgeSeconds: 600 })
    assert.ok(!killed.some(row => row.id === fresh.pid), '刚起来不到 10 分钟的实例不能被回收')
    assert.equal(alive(fresh.pid), true)
  } finally {
    await killTree(fresh.pid).catch(() => {})
  }
})